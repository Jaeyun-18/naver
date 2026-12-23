# 네이버를 실제로 호출하지 않는다.
import io
import json
import unittest
import urllib.error
import urllib.parse
from unittest import mock

import naver

# 공식 문서(https://apicenter.commerce.naver.com/docs/auth)의 예시 값
ID, SECRET = "aaaabbbbcccc", "$2a$10$abcdefghijklmnopqrstuv"


def http_error(status, body):
    return urllib.error.HTTPError("https://example.test", status, "", {}, io.BytesIO(body))


class NaverTest(unittest.TestCase):
    def test_서명은_공식_문서_예시와_같다(self):
        self.assertEqual(naver.sign(ID, SECRET, 1643961623299),
                         "JDJhJDEwJGFiY2RlZmdoaWprbG1ub3BxcnN0dXVCVldZSk42T0VPdEx1OFY0cDQxa2IuTnpVaUEzbmsy")

    def test_잘못된_시크릿은_내용을_드러내지_않고_알린다(self):
        with self.assertRaises(naver.NaverError) as caught:
            naver.sign(ID, "wrong-secret", 1)
        self.assertNotIn("wrong-secret", str(caught.exception))

    def test_토큰_요청에는_SELF를_쓰고_시크릿과_account_id를_넣지_않는다(self):
        with mock.patch("urllib.request.urlopen") as urlopen:
            urlopen.return_value.__enter__.return_value.read.return_value = b'{"access_token": "T"}'
            self.assertEqual(naver.issue_token(ID, SECRET), "T")
        request = urlopen.call_args.args[0]
        sent = urllib.parse.parse_qs(request.data.decode())
        self.assertEqual(request.full_url, "https://api.commerce.naver.com/external/v1/oauth2/token")
        self.assertEqual(sorted(sent), ["client_id", "client_secret_sign", "grant_type", "timestamp", "type"])
        self.assertEqual(sent["type"], ["SELF"])
        self.assertNotIn(SECRET, urllib.parse.unquote(request.data.decode()))

    def test_오류를_이해할_수_있게_알린다(self):
        cases = [
            (http_error(403, json.dumps({"code": "GW.IP_NOT_ALLOWED", "message": "x"}).encode()), "IP"),
            (http_error(400, json.dumps({"code": "BadRequest", "message": "timestamp 오류"}).encode()), "timestamp 오류"),
            (http_error(502, b"<html>"), "HTTP 502"),
            (urllib.error.URLError("offline"), "인터넷"),
            (TimeoutError(), "인터넷"),
        ]
        for error, expected in cases:
            with mock.patch("urllib.request.urlopen", side_effect=error), self.assertRaises(naver.NaverError) as caught:
                naver.get_account("T")
            self.assertIn(expected, str(caught.exception))

    def test_요청이_많다는_답을_받으면_간격을_두고_다시_한다(self):
        ok = mock.MagicMock()
        ok.__enter__.return_value.read.return_value = b'[{"id": "1", "wholeCategoryName": "A>B"}]'
        limit = http_error(429, b'{"code": "GW.RATE_LIMIT"}')
        with mock.patch("urllib.request.urlopen", side_effect=[limit, ok]) as urlopen, mock.patch("time.sleep") as sleep:
            self.assertEqual(naver.get_categories("T"), [{"id": "1", "name": "A>B"}])
        self.assertTrue(urlopen.call_args.args[0].full_url.endswith("/v1/categories?last=true"))
        sleep.assert_called_once_with(1)

    def test_주소록은_모든_쪽에서_출고지와_반품지만_고른다(self):
        def book(no, kind):
            return {"addressBookNo": no, "name": "n", "address": "주소", "addressType": kind}
        pages = [{"addressBooks": [book(1, "RELEASE"), book(2, "GENERAL")], "totalPage": 2},
                 {"addressBooks": [book(3, "REFUND_OR_EXCHANGE")], "totalPage": 2}]
        with mock.patch("naver.get", side_effect=pages):
            result = naver.get_addresses("T")
        self.assertEqual(result, {"release": [{"id": 1, "name": "n (주소)"}], "refund": [{"id": 3, "name": "n (주소)"}]})

    def test_속성은_값과_묶고_범위형과_사용대상은_뺀다(self):
        attributes = [
            {"attributeSeq": 1, "attributeName": "핏", "attributeClassificationType": "SINGLE_SELECT", "attributeValueMaxMatchingCount": 0},
            {"attributeSeq": 2, "attributeName": "소재", "attributeClassificationType": "MULTI_SELECT", "attributeValueMaxMatchingCount": 5},
            {"attributeSeq": 3, "attributeName": "충전량", "attributeClassificationType": "RANGE"},
            {"attributeSeq": 4, "attributeName": "사용대상", "attributeClassificationType": "SINGLE_SELECT"}]
        values = [{"attributeSeq": 1, "attributeValueSeq": 12, "minAttributeValue": "루즈핏", "exposureOrder": 2},
                  {"attributeSeq": 1, "attributeValueSeq": 11, "minAttributeValue": "기본핏", "exposureOrder": 1},
                  {"attributeSeq": 2, "attributeValueSeq": 21, "minAttributeValue": "울", "exposureOrder": 1}]
        with mock.patch("naver.get", side_effect=[attributes, values]):
            result = naver.get_attributes("T", "5")
        self.assertEqual([a["name"] for a in result], ["핏", "소재"])
        self.assertEqual([v["name"] for v in result[0]["values"]], ["기본핏", "루즈핏"])
        self.assertEqual((result[1]["multi"], result[1]["max"]), (True, 5))

    def test_앱에서_등록할_수_없는_카테고리를_알려_준다(self):
        for kinds, expected in ((["SAFE_CRITERION", "MANUFACTURE_DEFINE_NO"], ""), (["KC_CERTIFICATION"], "KC 인증"), (None, "")):
            with mock.patch("naver.get", return_value={"exceptionalCategories": kinds}), mock.patch("naver.get_attributes", return_value=[]):
                self.assertEqual(naver.get_category("T", "5"), {"blocked": expected, "attributes": [], "standard": None})

    def test_표준형_옵션은_공통_사이즈를_먼저_두고_화면에서_쓰는_값만_준다(self):
        size = lambda name, no: {"attributeName": name, "groupName": "사이즈", "standardOptionAttributes": [{"attributeId": no, "attributeValueId": no * 10, "attributeValueName": "55"}]}
        color = {"attributeName": "색상", "groupName": "색상", "standardOptionAttributes": [{"attributeId": 3, "attributeValueId": 30, "attributeValueName": "레드", "attributeColorCode": "#FF0000"}]}
        with mock.patch("naver.get", return_value={"useStandardOption": True, "standardOptionCategoryGroups": [size("사이즈(미국)", 1), size("사이즈(공통)", 2), color]}):
            self.assertEqual(naver.get_standard_options("T", "5"), [
                {"name": "사이즈", "values": [{"attributeId": 2, "id": 20, "name": "55", "color": None}]},
                {"name": "사이즈", "values": [{"attributeId": 1, "id": 10, "name": "55", "color": None}]},
                {"name": "색상", "values": [{"attributeId": 3, "id": 30, "name": "레드", "color": "#FF0000"}]}])
        with mock.patch("naver.get", return_value={"useStandardOption": False}):
            self.assertIsNone(naver.get_standard_options("T", "5"))

    def test_속성이_없는_카테고리는_빈_목록이다(self):
        with mock.patch("naver.get", side_effect=naver.NaverError("없음", "NOT_FOUND")):
            self.assertEqual(naver.get_attributes("T", "5"), [])

    def test_사진은_실제_형식에_맞춰_보낸다(self):
        with mock.patch("urllib.request.urlopen") as urlopen, mock.patch("time.sleep"):
            urlopen.return_value.__enter__.return_value.read.return_value = b'{"images": [{"url": "https://x/1.png"}]}'
            self.assertEqual(naver.upload_image("T", b"\x89PNGdata"), "https://x/1.png")
        request = urlopen.call_args.args[0]
        self.assertTrue(request.full_url.endswith("/v1/product-images/upload"))
        boundary = request.get_header("Content-type").split("boundary=")[1].encode()
        head, content = request.data.split(b"\r\n\r\n", 1)
        self.assertIn(b'name="imageFiles"; filename="image.png"', head)
        self.assertIn(b"Content-Type: image/png", head)
        self.assertEqual(content, b"\x89PNGdata\r\n--" + boundary + b"--\r\n")

    def test_다른_형식의_사진은_보내지_않는다(self):
        with mock.patch("urllib.request.urlopen") as urlopen, self.assertRaises(naver.NaverError):
            naver.upload_image("T", b"RIFF....WEBP")
        urlopen.assert_not_called()

    def test_등록은_JSON으로_한_번만_보낸다(self):
        for error in (TimeoutError(), http_error(504, b'{"code": "GW.TIMEOUT.01", "message": "x"}')):
            with mock.patch("urllib.request.urlopen", side_effect=error) as urlopen, self.assertRaises(naver.NaverError) as caught:
                naver.create_product("T", {"originProduct": {"name": "니트"}})
            self.assertEqual(caught.exception.code, "NO_RESPONSE")
            urlopen.assert_called_once()
        request = urlopen.call_args.args[0]
        self.assertEqual((request.full_url, request.get_method()), ("https://api.commerce.naver.com/external/v2/products", "POST"))
        self.assertEqual(json.loads(request.data), {"originProduct": {"name": "니트"}})

    def test_잘못된_항목을_함께_알려_준다(self):
        body = json.dumps({"code": "BAD_REQUEST", "message": "잘못된 요청", "invalidInputs": [{"name": "salePrice", "message": "10원 단위"}]})
        with mock.patch("urllib.request.urlopen", side_effect=http_error(400, body.encode())), self.assertRaises(naver.NaverError) as caught:
            naver.create_product("T", {})
        self.assertIn("salePrice: 10원 단위", str(caught.exception))
        self.assertEqual(caught.exception.code, "BAD_REQUEST")
        self.assertEqual(caught.exception.inputs, [{"name": "salePrice", "message": "10원 단위"}])


if __name__ == "__main__":
    unittest.main()
