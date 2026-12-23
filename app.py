"""상품 등록 화면을 Windows 창으로 띄우고, 기본값과 등록 기록을 PC 파일로 저장한다."""
import base64
import json
import os
import threading
from pathlib import Path

import webview
from keyring.backends.Windows import WinVaultKeyring

import idf
import naver

HERE = Path(__file__).resolve().parent
SERVICE = "naver-register"  # Windows 자격 증명 관리자에 저장되는 이름


class Api:
    """화면(JavaScript)에서 부르는 함수. 밑줄로 시작하는 이름은 화면에 공개되지 않는다."""

    def __init__(self, path, vault=None):
        self._path = Path(path)
        self._vault = vault or WinVaultKeyring()
        self._token = None
        self._lock = threading.Lock()  # pywebview는 호출마다 스레드를 따로 쓴다.

    def load(self):
        with self._lock:
            return self._read()

    def save(self, key, value):
        with self._lock:
            data = self._read()
            data[key] = value
            self._path.parent.mkdir(parents=True, exist_ok=True)
            # 쓰는 도중 꺼져도 기존 파일이 깨지지 않게 새 파일을 쓴 뒤 바꾼다.
            temp = self._path.with_suffix(".tmp")
            temp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
            os.replace(temp, self._path)
        return True

    def connection(self):
        """저장된 애플리케이션 ID. 시크릿은 화면에 돌려주지 않는다."""
        return self._vault.get_password(SERVICE, "client_id")

    def connect(self, client_id="", client_secret=""):
        """연결을 확인한다. 새로 입력한 값은 연결에 성공했을 때만 저장한다."""
        client_id, client_secret = client_id.strip(), client_secret.strip()
        entered = bool(client_id or client_secret)
        if not entered:
            client_id = self._vault.get_password(SERVICE, "client_id")
            client_secret = self._vault.get_password(SERVICE, "client_secret")
        if not client_id or not client_secret:
            return {"ok": False, "message": "애플리케이션 ID와 시크릿을 모두 입력해 주세요."}
        try:
            token = naver.issue_token(client_id, client_secret)
            account = naver.get_account(token)
        except naver.NaverError as error:
            return {"ok": False, "message": str(error)}
        self._token = token
        if entered:
            self._vault.set_password(SERVICE, "client_id", client_id)
            self._vault.set_password(SERVICE, "client_secret", client_secret)
        return {"ok": True, "message": f"네이버에 연결되었습니다. 계정: {account.get('accountId', '')}"}

    def disconnect(self):
        """이 PC에 저장된 애플리케이션 ID와 시크릿을 지운다."""
        self._token = None
        for name in ("client_secret", "client_id"):
            if self._vault.get_password(SERVICE, name) is not None:
                self._vault.delete_password(SERVICE, name)

    def categories(self):
        return self._ask(naver.get_categories)

    def addresses(self):
        return self._ask(naver.get_addresses)

    def category(self, category_id):
        """카테고리에 맞는 속성과, 앱에서 등록할 수 없는 이유(없으면 빈 글자)."""
        return self._ask(naver.get_category, category_id)

    def upload(self, data_url):
        """사진 한 장. 화면은 'data:...;base64,내용' 형태로 보낸다."""
        return self._ask(naver.upload_image, base64.b64decode(data_url.partition(",")[2]))

    def register(self, payload):
        """상품을 등록한다. 화면이 무엇을 보내든 항상 전시 중지로만 올린다."""
        payload["smartstoreChannelProduct"]["channelProductDisplayStatusType"] = "SUSPENSION"
        payload.pop("windowChannelProduct", None)
        return self._ask(naver.create_product, payload)

    def idf_search(self, code):
        """IDF MALL에서 품번이 같은 상품을 찾는다. 없으면 data가 None이다."""
        return self._read_idf(idf.find, code)

    def idf_photo(self, path):
        return self._read_idf(idf.get_photo, path)

    def _read_idf(self, function, *args):
        try:
            return {"ok": True, "data": function(*args)}
        except idf.IdfError as error:
            return {"ok": False, "message": str(error)}

    def _ask(self, function, *args):
        """저장된 정보로 네이버에 조회한다. 토큰이 만료됐으면 새로 받아 한 번만 다시 한다."""
        try:
            if self._token:
                try:
                    return {"ok": True, "data": function(self._token, *args)}
                except naver.NaverError as error:
                    if error.code != "GW.AUTHN":
                        raise
            client_id = self._vault.get_password(SERVICE, "client_id")
            client_secret = self._vault.get_password(SERVICE, "client_secret")
            if not client_id or not client_secret:
                return {"ok": False, "message": "네이버에 먼저 연결해 주세요."}
            self._token = naver.issue_token(client_id, client_secret)
            return {"ok": True, "data": function(self._token, *args)}
        except naver.NaverError as error:
            return {"ok": False, "message": str(error), "unknown": error.code == "NO_RESPONSE", "errors": error.inputs}

    def _read(self):
        try:
            data = json.loads(self._path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except FileNotFoundError:
            return {}
        except ValueError:
            pass
        # 읽을 수 없는 파일은 덮어쓰지 않고 따로 남긴다.
        os.replace(self._path, self._path.with_suffix(".broken.json"))
        return {}


if __name__ == "__main__":
    api = Api(Path(os.environ["APPDATA"]) / "naver-register" / "data.json")
    webview.create_window("스마트스토어 상품 등록", (HERE / "web" / "index.html").as_uri(), js_api=api,
                          width=1400, height=900, min_size=(800, 600))
    webview.start()
