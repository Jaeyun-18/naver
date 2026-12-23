# 실행: .venv\Scripts\python -m unittest discover tests
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import naver
from app import Api


class FakeVault:
    def __init__(self):
        self.values = {}

    def get_password(self, service, name):
        return self.values.get(name)

    def set_password(self, service, name, value):
        self.values[name] = value

    def delete_password(self, service, name):
        del self.values[name]


class ApiTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "sub" / "data.json"

    def test_다시_열어도_값이_남는다(self):
        self.assertEqual(Api(self.path).load(), {})
        Api(self.path).save("defaults", {"brand": "샘플"})
        Api(self.path).save("history", [{"name": "니트"}])
        self.assertEqual(Api(self.path).load(), {"defaults": {"brand": "샘플"}, "history": [{"name": "니트"}]})

    def test_깨진_파일은_따로_남기고_빈_값으로_시작한다(self):
        self.path.parent.mkdir()
        self.path.write_text("{깨짐", encoding="utf-8")
        self.assertEqual(Api(self.path).load(), {})
        self.assertEqual(self.path.with_suffix(".broken.json").read_text(encoding="utf-8"), "{깨짐")


class ConnectTest(unittest.TestCase):
    def setUp(self):
        self.vault = FakeVault()
        self.api = Api("unused.json", self.vault)

    def test_연결에_성공하면_저장하고_다음에는_저장된_값을_쓴다(self):
        with mock.patch("naver.issue_token", return_value="T") as issue, \
                mock.patch("naver.get_account", return_value={"accountId": "store"}):
            result = self.api.connect(" id ", " secret ")
            self.assertTrue(result["ok"])
            self.assertNotIn("secret", str(result))
            self.assertTrue(self.api.connect()["ok"])
        self.assertEqual(issue.call_args_list, [mock.call("id", "secret")] * 2)
        self.assertEqual(self.api.connection(), "id")

    def test_실패하면_기존에_저장한_값을_유지한다(self):
        self.vault.values = {"client_id": "old", "client_secret": "old-secret"}
        with mock.patch("naver.issue_token", side_effect=naver.NaverError("인증 실패")):
            self.assertEqual(self.api.connect("new", "new-secret"), {"ok": False, "message": "인증 실패"})
        self.assertEqual(self.vault.values, {"client_id": "old", "client_secret": "old-secret"})

    def test_하나라도_비어_있으면_요청하지_않는다(self):
        with mock.patch("naver.issue_token") as issue:
            self.assertFalse(self.api.connect("id", "")["ok"])
            self.assertFalse(self.api.connect()["ok"])
        issue.assert_not_called()

    def test_삭제하면_ID와_시크릿과_토큰이_모두_없어진다(self):
        self.vault.values = {"client_id": "id", "client_secret": "secret"}
        self.api._token = "T"
        self.api.disconnect()
        self.api.disconnect()  # 이미 없어도 오류가 나지 않는다.
        self.assertEqual(self.vault.values, {})
        self.assertIsNone(self.api.connection())
        with mock.patch("naver.get_categories") as get:
            self.assertFalse(self.api.categories()["ok"])
        get.assert_not_called()


class AskTest(unittest.TestCase):
    def setUp(self):
        vault = FakeVault()
        vault.values = {"client_id": "id", "client_secret": "secret"}
        self.api = Api("unused.json", vault)

    def test_토큰이_만료되면_새로_받아_한_번만_다시_한다(self):
        expired = naver.NaverError("만료", "GW.AUTHN")
        with mock.patch("naver.issue_token", side_effect=["T1", "T2"]) as issue, \
                mock.patch("naver.get_categories", side_effect=[["a"], expired, ["b"]]) as get:
            self.assertEqual(self.api.categories(), {"ok": True, "data": ["a"]})
            self.assertEqual(self.api.categories(), {"ok": True, "data": ["b"]})
        self.assertEqual([c.args[0] for c in get.call_args_list], ["T1", "T1", "T2"])
        self.assertEqual(issue.call_count, 2)

    def test_다른_오류는_이유를_돌려준다(self):
        with mock.patch("naver.issue_token", return_value="T"), \
                mock.patch("naver.get_addresses", side_effect=naver.NaverError("권한 없음", "X")):
            self.assertEqual(self.api.addresses(), {"ok": False, "message": "권한 없음", "unknown": False, "errors": []})

    def test_항상_전시_중지로만_등록한다(self):
        payload = {"originProduct": {}, "smartstoreChannelProduct": {"channelProductDisplayStatusType": "ON"}, "windowChannelProduct": {}}
        with mock.patch("naver.issue_token", return_value="T"), mock.patch("naver.create_product", return_value={"originProductNo": 1}) as create:
            self.assertTrue(self.api.register(payload)["ok"])
        self.assertEqual(create.call_args.args[1],
                         {"originProduct": {}, "smartstoreChannelProduct": {"channelProductDisplayStatusType": "SUSPENSION"}})

    def test_응답이_없으면_다시_보내지_않고_결과를_모른다고_알린다(self):
        payload = {"smartstoreChannelProduct": {}}
        with mock.patch("naver.issue_token", return_value="T"), \
                mock.patch("naver.create_product", side_effect=naver.NaverError("응답 없음", "NO_RESPONSE")) as create:
            self.assertEqual(self.api.register(payload), {"ok": False, "message": "응답 없음", "unknown": True, "errors": []})
        create.assert_called_once()

    def test_사진은_내용_그대로_넘긴다(self):
        with mock.patch("naver.issue_token", return_value="T"), mock.patch("naver.upload_image", return_value="https://x/1.jpg") as upload:
            self.assertEqual(self.api.upload("data:image/jpeg;base64,/9j/"), {"ok": True, "data": "https://x/1.jpg"})
        self.assertEqual(upload.call_args.args[1], b"\xff\xd8\xff")


if __name__ == "__main__":
    unittest.main()
