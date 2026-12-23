"""IDF MALL(www.idfmall.co.kr)에서 품번으로 상품 정보를 읽는다. 로그인 없이 공개된 페이지만 쓴다."""
import base64
import html
import json
import re
import urllib.error
import urllib.request

BASE = "https://www.idfmall.co.kr"
CHANGED = "IDF MALL 페이지의 구조가 바뀌어 읽지 못했습니다. 상품 정보를 직접 입력해 주세요."

# IDF MALL의 색상 코드. 옵션에는 영어 이름이, 사진 목록에는 코드가 적혀 있어 둘을 잇는 데 쓴다.
# 같은 코드라도 product.js의 COLOR_NAMES와 뜻이 다를 수 있다. (예: MT는 여기서 머스타드)
COLORS = {
    "AM": ("ALMOND", "아몬드"), "AQ": ("AQUA", "아쿠아"), "AZ": ("AZURE", "애저"),
    "BE": ("BEIGE", "베이지"), "BK": ("BLACK", "블랙"), "BC": ("BLACK2", "블랙2"),
    "BL": ("BLUE", "블루"), "BI": ("BRICK", "브릭"), "BS": ("BRIGHT SILVER", "브라이트실버"),
    "BR": ("BROWN", "브라운"), "BA": ("BROWN SUGAR", "브라운슈가"), "BU": ("BUTTER", "버터"),
    "CA": ("CAMEL", "카멜"), "CG": ("CAMEL BEIGE", "카멜베이지"), "CH": ("CHARCOAL", "차콜"),
    "CB": ("CHOCO BROWN", "초코브라운"), "CM": ("CHROME", "크롬"), "BB": ("COAL BLACK", "콜블랙"),
    "CK": ("COAL BLACK", "콜블랙"), "CC": ("COCOA", "코코아"), "CF": ("COFFEE", "커피"),
    "CY": ("COOL GREY", "쿨그레이"), "CO": ("CORAL", "코랄"), "CR": ("CREAM", "크림"),
    "DB": ("DARK BEIGE", "다크베이지"), "DL": ("DARK BLUE", "다크블루"), "DW": ("DARK BROWN", "다크브라운"),
    "DG": ("DARK GRAY", "다크그레이"), "DE": ("DARK GREEN", "다크그린"), "DK": ("DARK KHAKI", "다크카키"),
    "DN": ("DARK NAVY", "다크네이비"), "DO": ("DARK ORANGE", "다크오렌지"), "DI": ("DARK PINK", "다크핑크"),
    "DP": ("DARK PURPLE", "다크퍼플"), "DR": ("DARK RED", "다크레드"), "DS": ("DARK SEPIA", "다크세피아"),
    "DV": ("DARK VIOLET", "다크바이올렛"), "DY": ("DARK YELLOW", "다크옐로우"), "EC": ("ECRU", "에크루"),
    "EB": ("ESPRESSO BROWN", "에스프레소브라운"), "GO": ("GOLD", "골드"), "GR": ("GRAY", "그레이"),
    "GB": ("GRAY BEIGE", "그레이베이지"), "GM": ("GRAY MINT", "그레이민트"), "GV": ("GRAY VIOLET", "그레이바이올렛"),
    "GY": ("GRAY YELLOW", "그레이옐로우"), "GN": ("GREEN", "그린"), "IM": ("ICE MINT", "아이스민트"),
    "ID": ("INDIGO", "인디고"), "IV": ("IVORY", "아이보리"), "IW": ("IVORY WHITE", "아이보리화이트"),
    "KH": ("KHAKI", "카키"), "KB": ("KHAKI BEIGE", "카키베이지"), "KE": ("KHAKI BEIGE", "카키베이지"),
    "KW": ("KHAKI BROWN", "카키브라운"), "KG": ("KHAKI GREY", "카키그레이"), "LT": ("LATTE", "라떼"),
    "LB": ("LIGHT BEIGE", "라이트베이지"), "LL": ("LIGHT BLUE", "라이트블루"), "LW": ("LIGHT BROWN", "라이트브라운"),
    "LG": ("LIGHT GRAY", "라이트그레이"), "LN": ("LIGHT GREEN", "라이트그린"), "LK": ("LIGHT KHAKI", "라이트카키"),
    "LM": ("LIGHT MELANGE", "라이트멜란지"), "LA": ("LIGHT NAVY", "라이트네이비"), "LO": ("LIGHT ORANGE", "라이트오렌지"),
    "LP": ("LIGHT PINK", "라이트핑크"), "LS": ("LIGHT SEPIA", "라이트세피아"), "LV": ("LIGHT VIOLET", "라이트바이올렛"),
    "LY": ("LIGHT YELLOW", "라이트옐로우"), "LI": ("LIME", "라임"), "MA": ("MAGENTA", "마젠타"),
    "ME": ("MELANGE BEIGE", "멜란지베이지"), "ML": ("MELANGE BLUE", "멜란지블루"), "MB": ("MELANGE BROWN", "멜란지브라운"),
    "MG": ("MELANGE GRAY", "멜란지그레이"), "MR": ("MELANGE GREEN", "멜란지그린"), "MK": ("MELANGE KHAKI", "멜란지카키"),
    "MN": ("MELANGE NAVY", "멜란지네이비"), "MP": ("MELANGE PINK", "멜란지핑크"), "GG": ("MIDNIGHT GREEN", "미드나잇그린"),
    "MI": ("MINT", "민트"), "MU": ("MULTI", "멀티"), "MT": ("MUSTARD", "머스타드"),
    "NA": ("NAVY", "네이비"), "NV": ("NAVY VIOLET", "네이비바이올렛"), "NU": ("NUGA", "누가"),
    "NT": ("NUT", "넛"), "OT": ("OATMEAL", "오트밀"), "OM": ("OATMEAL", "오트밀"),
    "OW": ("OFF WHITE", "오프화이트"), "OL": ("OLIVE", "올리브"), "OK": ("OLIVE KHAKI", "올리브카키"),
    "OR": ("ORANGE", "오렌지"), "OB": ("ORANGE BROWN", "오렌지브라운"), "PN": ("PALE GREEN", "페일그린"),
    "PE": ("PEACH", "피치"), "PI": ("PINK", "핑크"), "PB": ("PINK BEIGE", "핑크베이지"),
    "PG": ("PINK GRAY", "핑크그레이"), "PR": ("PINK RED", "핑크레드"), "PK": ("PINK2", "핑크2"),
    "PC": ("POPCORN", "팝콘"), "PU": ("PURPLE", "퍼플"), "PW": ("PURPLE WINE", "퍼플와인"),
    "RE": ("RED", "레드"), "RB": ("RED BROWN", "레드브라운"), "RW": ("ROSE BROWN", "로즈브라운"),
    "RT": ("RUST", "러스트"), "SR": ("SAGE GREEN", "세이지그린"), "SD": ("SAND BEIGE", "샌드베이지"),
    "SE": ("SEPIA", "세피아"), "SN": ("SEPIA BROWN", "세피아브라운"), "SG": ("SEPIA GREY", "세피아그레이"),
    "SI": ("SILVER", "실버"), "SB": ("SMOKE BLUE", "스모크블루"), "SW": ("SNOW WHITE", "스노우화이트"),
    "NG": ("STEEL GOLD", "스틸골드"), "SU": ("SUGAR BEIGE", "슈가베이지"), "TP": ("TAUPE", "토프"),
    "TE": ("TAUPE GREY", "토프그레이"), "TB": ("TEAL BLUE", "틸블루"), "TG": ("TEAL GREEN", "틸그린"),
    "VI": ("VIOLET", "바이올렛"), "WG": ("WARM GREY", "웜그레이"), "WH": ("WHITE", "화이트"),
    "WI": ("WINE", "와인"), "YE": ("YELLOW", "옐로우"), "YB": ("YELLOW BEIGE", "옐로우베이지"),
    "ZB": ("Z BLACK", "Z블랙"),
}


class IdfError(Exception):
    """사용자에게 그대로 보여 줄 수 있는 오류."""


def find(code):
    """품번이 같은 상품의 정보. 없으면 None."""
    code = code.strip().upper()
    if not code:
        raise IdfError("품번을 입력해 주세요.")
    # 사이트맵의 상품 주소는 /product/이름+품번(소문자)/상품번호/ 형태다.
    products = re.findall(r"/product/([^/<]+)/(\d+)/</loc>", _get("/sitemap.xml").decode("utf-8", "replace"))
    if not products:
        raise IdfError(CHANGED)
    numbers = [no for name, no in products if name.lower().endswith(code.lower())]
    for no in numbers[:3]:  # 품번의 뒷부분만 같은 상품이 섞일 수 있어 페이지의 품번을 비교한다.
        page = _get(f"/product/detail.html?product_no={no}").decode("utf-8", "replace")
        if _first(r'data-code="([^"]*)"', page).upper() == code:
            try:
                photos = json.loads(_get(f"/web/product/index/{code}_index.json"))["images"]
            except _NotFound:
                photos = {}
            except (ValueError, KeyError):
                raise IdfError(CHANGED) from None
            return parse(page, photos)
    return None


def parse(page, photos):
    """상세 페이지와 사진 목록에서, 상품등록 화면에 직접 입력하던 정보만 꺼낸다."""
    code = _first(r'data-code="([^"]*)"', page).upper()
    tag = _first(r'(<div class="infoArea"[^>]*>)', page, unescape=False)
    name = _first(r'data-name="([^"]*)"', tag)
    prices = [int(price) for price in re.findall(r'data-(?:price|custom)="(\d+)"', tag)]
    options = _options(page)
    if not (code and name and prices and options):
        raise IdfError(CHANGED)
    pick = lambda kind: list(dict.fromkeys(o[kind] for o in options if kind in o))
    folders = photos.get("colors") or {}
    main = _first(r'<meta property="og:image" content="[^"]*?(/web/product/[^"]+)"', page)
    extra = dict.fromkeys(re.findall(r'/web/product/extra/small/[^"?]+', page))
    return {
        "code": code,
        "title": re.sub(rf"[_\s]*{re.escape(code)}$", "", name, flags=re.I),
        "price": max(prices),  # 정가. 할인하지 않는 상품은 두 가격이 같다.
        "colors": [_color(c, folders) for c in pick("색상")],
        "sizes": ["FREE" if s in ("0", "00") else s for s in pick("사이즈")],
        "materials": _materials(page),
        "mainImage": main,
        "extraImages": [path.replace("/small/", "/big/") for path in extra][:9],
        "sizeImage": (photos.get("size_guide") or {}).get("path") or "",
    }


def get_photo(path):
    """사진 한 장을 화면이 읽을 수 있는 형태로 받는다. IDF MALL의 상품 사진만 받는다."""
    if ".." in path or not re.fullmatch(r"/web/product/[A-Za-z0-9_./-]+\.(jpe?g|png|gif)", path, re.I):
        raise IdfError("받을 수 없는 사진 주소입니다.")
    return "data:;base64," + base64.b64encode(_get(path)).decode()


def _options(page):
    """옵션 조합마다 {"색상": ..., "사이즈": ...}."""
    text = _first(r"option_stock_data = '(.*?)';", page, unescape=False)
    try:
        # 자바스크립트 글자 안에 JSON이 들어 있어 두 번 푼다.
        items = json.loads(json.loads('"' + text.replace("\\'", "'") + '"')).values()
        return [dict(zip(i["option_name_original"], i["option_value_orginal"])) for i in items]
    except (ValueError, KeyError, AttributeError, TypeError):
        return []


def _color(name, folders):
    """'CHARCOAL' -> 'CH(차콜)'과 그 색상의 사진. 모르는 색상은 이름을 그대로 쓴다."""
    codes = [c for c, (english, _) in COLORS.items() if english == name.upper()]
    code = next((c for c in codes if c in folders), codes[0] if codes else "")
    files = (folders.get(code) or {}).get("files") or []
    number = lambda path: int((re.findall(r"\d+", path.rsplit("_", 1)[-1]) or [0])[0])
    return {"name": f"{code}({COLORS[code][1]})" if code else name, "photos": sorted(files, key=number)}


def _materials(page):
    """겉감의 소재와 비율. '겉감:모:55,안감:폴리에스터:100' 형태이고, 비율이 없거나 0이면 None."""
    text = re.sub(r"<[^>]+>", "", _first(r"제품 소재</span></th>\s*<td[^>]*>(.*?)</td>", page))
    rows = [row.split(":") for row in text.split(",") if row.count(":") == 2]
    parts = [row[0].strip() for row in rows]
    # 겉감 대신 '표면'으로 적힌 상품은 처음 적힌 부위를 쓴다.
    outer = "겉감" if "겉감" in parts else next(iter(parts), "")
    percent = lambda value: float(value) if re.fullmatch(r"\d+(\.\d+)?", value) and float(value) else None
    return [{"name": name.strip(), "percent": percent(value.strip())} for part, name, value in rows if part.strip() == outer]


def _first(pattern, page, unescape=True):
    found = re.search(pattern, page, re.S)
    return (html.unescape(found[1]) if unescape else found[1]).strip() if found else ""


class _NotFound(IdfError):
    pass


def _get(path):
    request = urllib.request.Request(BASE + path, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise _NotFound("IDF MALL에서 페이지를 찾지 못했습니다.") from None
        raise IdfError(f"IDF MALL이 요청을 받지 않았습니다. (HTTP {error.code}) 잠시 뒤에 다시 시도해 주세요.") from None
    except OSError:
        raise IdfError("IDF MALL에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.") from None
