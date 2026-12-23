"""네이버 커머스API 연결. 시크릿과 토큰은 오류 메시지나 로그에 넣지 않는다."""
import base64
import json
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request

import bcrypt

BASE = "https://api.commerce.naver.com/external"

# https://apicenter.commerce.naver.com/docs/trouble-shooting
MESSAGES = {
    "GW.AUTHN": "네이버 인증에 실패했습니다. 애플리케이션 ID와 시크릿을 확인해 주세요.",
    "GW.IP_NOT_ALLOWED": "지금 인터넷의 IP가 등록되어 있지 않습니다. 커머스API센터의 애플리케이션 설정에서 API 호출 IP를 확인해 주세요.",
    "GW.RATE_LIMIT": "요청이 너무 많습니다. 잠시 뒤에 다시 시도해 주세요.",
}


class NaverError(Exception):
    """사용자에게 그대로 보여 줄 수 있는 오류."""

    def __init__(self, message, code="", inputs=()):
        super().__init__(message)
        self.code = code
        self.inputs = list(inputs)  # 네이버가 알려 준 잘못된 항목: [{"name", "message"}]


def _standard_salt(secret):
    """공식 문서 예시처럼 마지막 글자가 표준 표기가 아닌 시크릿은 bcrypt가 거부한다. 뜻이 같은 표준 글자로 바꾼다."""
    alphabet = "./ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    if len(secret) == 29 and secret[-1] in alphabet:
        return secret[:-1] + alphabet[alphabet.index(secret[-1]) & 0b110000]
    return secret


def sign(client_id, client_secret, timestamp):
    try:
        hashed = bcrypt.hashpw(f"{client_id}_{timestamp}".encode(), _standard_salt(client_secret).encode())
    except ValueError:
        # 원래 오류를 이어 붙이지 않아 시크릿이 딸려 나가지 않게 한다.
        raise NaverError("애플리케이션 ID나 시크릿의 형식이 올바르지 않습니다. 빠진 글자가 없는지 확인해 주세요.") from None
    return base64.b64encode(hashed).decode()


def issue_token(client_id, client_secret):
    timestamp = int(time.time() * 1000)
    body = urllib.parse.urlencode({
        "client_id": client_id,
        "timestamp": timestamp,
        "client_secret_sign": sign(client_id, client_secret, timestamp),
        "grant_type": "client_credentials",
        "type": "SELF",
    }).encode()
    request = urllib.request.Request(BASE + "/v1/oauth2/token", data=body,
                                     headers={"Content-Type": "application/x-www-form-urlencoded"})
    return _send(request)["access_token"]


def get(token, path, **query):
    url = BASE + path + ("?" + urllib.parse.urlencode(query) if query else "")
    return _call(urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"}))


def _call(request):
    """요청이 많다는 답(429)은 처리되지 않은 것이므로 간격을 두고 다시 한다. 다른 오류는 다시 하지 않는다."""
    for wait in (1, 2):
        try:
            return _send(request)
        except NaverError as error:
            if error.code != "GW.RATE_LIMIT":
                raise
            time.sleep(wait)
    return _send(request)


# 네이버는 확장자가 아니라 실제 파일 내용으로 형식을 확인한다.
IMAGE_TYPES = [(b"\xff\xd8\xff", "jpg", "image/jpeg"), (b"\x89PNG", "png", "image/png"),
               (b"GIF8", "gif", "image/gif"), (b"BM", "bmp", "image/bmp")]


def upload_image(token, content):
    """사진 한 장을 올리고 주소를 받는다. 네이버는 한 스토어의 업로드를 한 번에 하나씩만 받는다."""
    found = next((t for t in IMAGE_TYPES if content.startswith(t[0])), None)
    if not found:
        raise NaverError("JPG, PNG, GIF, BMP 형식이 아닌 사진입니다. 이름만 바뀐 파일일 수 있으니 다시 저장해 주세요.")
    boundary = secrets.token_hex(16)
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="imageFiles"; filename="image.{found[1]}"\r\n'
            f"Content-Type: {found[2]}\r\n\r\n").encode() + content + f"\r\n--{boundary}--\r\n".encode()
    url = _call(urllib.request.Request(BASE + "/v1/product-images/upload", data=body, headers={
        "Authorization": f"Bearer {token}", "Content-Type": f"multipart/form-data; boundary={boundary}"}))["images"][0]["url"]
    time.sleep(0.5)  # API별 초당 2회 이하
    return url


def create_product(token, payload):
    return _call(urllib.request.Request(BASE + "/v2/products", data=json.dumps(payload).encode(), headers={
        "Authorization": f"Bearer {token}", "Content-Type": "application/json"}))


def get_account(token):
    return get(token, "/v1/seller/account")


def get_categories(token):
    return [{"id": c["id"], "name": c["wholeCategoryName"]} for c in get(token, "/v1/categories", last="true")]


def get_addresses(token):
    """출고지와 반품/교환지."""
    books, page, total = [], 1, 1
    while page <= total:
        data = get(token, "/v1/seller/addressbooks-for-page", page=page)
        books += data["addressBooks"]
        page, total = page + 1, data["totalPage"]
    pick = lambda kind: [{"id": b["addressBookNo"], "name": f"{b['name']} ({b['address']})"}
                         for b in books if b["addressType"] == kind]
    return {"release": pick("RELEASE"), "refund": pick("REFUND_OR_EXCHANGE")}


# 앱에서 입력받지 않는 정보가 필요한 카테고리. 의류 카테고리에는 해당하지 않는다.
BLOCKED = {"KC_CERTIFICATION": "KC 인증", "CHILD_CERTIFICATION": "어린이제품 인증", "GREEN_PRODUCTS": "친환경 인증",
           "CHEMICAL_CERTIFICATION": "생활화학·살생물제 인증", "UNIT_PRICE": "단위가격", "ADULT": "성인 상품", "E_COUPON": "E쿠폰"}


def get_category(token, category_id):
    kinds = get(token, f"/v1/categories/{category_id}").get("exceptionalCategories") or []
    return {"blocked": ", ".join(BLOCKED[k] for k in kinds if k in BLOCKED), "attributes": get_attributes(token, category_id),
            "standard": get_standard_options(token, category_id)}


def get_standard_options(token, category_id):
    """색상 동그라미와 사이즈 버튼으로 나오는 표준형 옵션에서 고를 수 있는 값. 지원하지 않는 카테고리는 None."""
    data = get(token, "/v1/options/standard-options", categoryId=category_id)
    if not data.get("useStandardOption"):
        return None
    # 사이즈는 공통, 미국, 유럽 등 여러 묶음이 있다. 44, 55, 66이 있는 공통을 먼저 쓴다.
    groups = sorted(data["standardOptionCategoryGroups"], key=lambda g: g["attributeName"] != "사이즈(공통)")
    return [{"name": g["groupName"], "values": [{"attributeId": v["attributeId"], "id": v["attributeValueId"], "name": v["attributeValueName"],
                                                 "color": v.get("attributeColorCode")} for v in g["standardOptionAttributes"]]} for g in groups]


def get_attributes(token, category_id):
    """선택형 속성과 고를 수 있는 값. 숫자를 직접 넣는 범위형(충전량 등)과 쓰지 않는 사용대상은 뺀다."""
    try:
        attributes = get(token, "/v1/product-attributes/attributes", categoryId=category_id)
        values = get(token, "/v1/product-attributes/attribute-values", categoryId=category_id)
    except NaverError as error:
        if error.code == "NOT_FOUND":  # 속성이 없는 카테고리
            return []
        raise
    values.sort(key=lambda v: v.get("exposureOrder", 0))
    return [{
        "id": a["attributeSeq"],
        "name": a["attributeName"],
        "multi": a["attributeClassificationType"] == "MULTI_SELECT",
        "max": a.get("attributeValueMaxMatchingCount") or 0,
        "values": [{"id": v["attributeValueSeq"], "name": v["minAttributeValue"]}
                   for v in values if v["attributeSeq"] == a["attributeSeq"]],
    } for a in attributes if a["attributeClassificationType"] != "RANGE" and a["attributeName"] != "사용대상"]


def _send(request):
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as error:
        raise _explain(error) from None
    except (OSError, ValueError):
        raise NaverError("네이버에서 응답을 받지 못했습니다. 인터넷 연결을 확인해 주세요.", "NO_RESPONSE") from None


def _explain(error):
    try:
        body = json.loads(error.read())
        code, message = body.get("code", ""), body.get("message", "")
        inputs = [{"name": i.get("name") or "", "message": i.get("message") or ""} for i in body.get("invalidInputs") or []]
        message = "\n".join([message, *(f"{i['name']}: {i['message']}" for i in inputs)])
    except (OSError, ValueError, AttributeError):
        code, message, inputs = "", "", []
    if error.code >= 500:  # 처리 도중 끊긴 것일 수 있어 결과를 알 수 없다.
        return NaverError(f"네이버 서버 오류 (HTTP {error.code} {code}): {message or '설명 없음'}", "NO_RESPONSE")
    return NaverError(MESSAGES.get(code) or f"네이버 오류 (HTTP {error.code} {code}): {message or '설명 없음'}", code, inputs)
