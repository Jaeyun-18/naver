# IDF MALL을 실제로 호출하지 않는다.
import io
import json
import unittest
import urllib.error
from unittest import mock

import idf
from app import Api

OPTIONS = json.dumps({str(i): {"option_name_original": ["색상", "사이즈"], "option_value_orginal": [color, size]}
                      for i, (color, size) in enumerate((c, s) for c in ("CHARCOAL", "NEW COLOR") for s in ("55", "66"))})
PAGE = """<meta property="og:image" content="https://www.idfmall.co.kr/web/product/big/202611/main.jpg" />
<a data-name="SIMPLE"></a><div data-code="AB1234" class="detailArea ">
<img src="//www.idfmall.co.kr/web/product/extra/small/20261105/a.jpg"><img src="//www.idfmall.co.kr/web/product/extra/small/20261105/a.jpg">
<div class="infoArea" data-name="울 &amp; 면 자켓_AB1234" data-desc="" data-price="159000" data-custom="498000">
<th scope="row"><span class="">제품 소재</span></th> <td><span>겉감:모:55,겉감:면:45,안감:폴리에스터:100</span></td>
<script>var option_stock_data = '%s';</script>""" % json.dumps(OPTIONS)[1:-1]
PHOTOS = {"images": {"colors": {"CH": {"files": ["/web/product/2026/AB1234/CH/AB1234_CH_10.jpg", "/web/product/2026/AB1234/CH/AB1234_CH_2.jpg"]}},
                     "size_guide": {"path": "/web/product/2026/AB1234/SIZE/AB1234_size.jpg"}}}
SITE = {
    "/sitemap.xml": "<loc>https://idfmall.co.kr/product/다른-자켓xab1234/6/</loc><loc>https://idfmall.co.kr/product/울-면-자켓ab1234/7/</loc>",
    "/product/detail.html?product_no=6": PAGE.replace("AB1234", "XAB1234"),
    "/product/detail.html?product_no=7": PAGE,
    "/web/product/index/AB1234_index.json": json.dumps(PHOTOS),
}


def site(pages):
    def urlopen(request, timeout):
        path = request.full_url.removeprefix(idf.BASE)
        if path not in pages:
            raise urllib.error.HTTPError(path, 404, "", {}, io.BytesIO())
        return io.BytesIO(pages[path].encode())
    return mock.patch("urllib.request.urlopen", urlopen)


class IdfTest(unittest.TestCase):
    def test_품번이_정확히_같은_상품에서_직접_입력하던_정보만_꺼낸다(self):
        with site(SITE):
            self.assertEqual(idf.find(" ab1234 "), {
                "code": "AB1234", "title": "울 & 면 자켓", "price": 498000,
                "colors": [{"name": "CH(차콜)", "photos": ["/web/product/2026/AB1234/CH/AB1234_CH_2.jpg", "/web/product/2026/AB1234/CH/AB1234_CH_10.jpg"]},
                           {"name": "NEW COLOR", "photos": []}],
                "sizes": ["55", "66"],
                "materials": [{"name": "모", "percent": 55}, {"name": "면", "percent": 45}],
                "mainImage": "/web/product/big/202611/main.jpg", "extraImages": ["/web/product/extra/big/20261105/a.jpg"],
                "sizeImage": "/web/product/2026/AB1234/SIZE/AB1234_size.jpg"})

    def test_없는_품번과_일부만_입력한_품번은_찾지_못한_것으로_본다(self):
        with site(SITE):
            self.assertIsNone(idf.find("ZZ9999"))
            self.assertIsNone(idf.find("1234"))

    def test_사진_목록이_없어도_나머지_정보는_가져온다(self):
        with site({k: v for k, v in SITE.items() if "index.json" not in k}):
            self.assertEqual([c["photos"] for c in idf.find("AB1234")["colors"]], [[], []])

    def test_프리사이즈와_비율이_없는_소재(self):
        page = PAGE.replace('\\"55\\"', '\\"00\\"').replace("겉감:모:55,겉감:면:45", "표면:인조가죽 (합성가죽):0")
        found = idf.parse(page, {})
        self.assertEqual(found["sizes"], ["FREE", "66"])
        self.assertEqual(found["materials"], [{"name": "인조가죽 (합성가죽)", "percent": None}])

    def test_페이지_구조가_바뀌거나_연결이_안_되면_이유를_알린다(self):
        with site({**SITE, "/product/detail.html?product_no=7": PAGE.replace("option_stock_data", "changed")}):
            self.assertEqual(Api("unused.json", mock.Mock()).idf_search("AB1234"), {"ok": False, "message": idf.CHANGED})
        with mock.patch("urllib.request.urlopen", side_effect=OSError):
            self.assertIn("연결하지 못했습니다", Api("unused.json", mock.Mock()).idf_search("AB1234")["message"])

    def test_상품_사진이_아닌_주소는_받지_않는다(self):
        with mock.patch("urllib.request.urlopen") as urlopen:
            for path in ("https://example.test/a.jpg", "/web/product/../../a.jpg", "@example.test/web/product/a.jpg", "/member/a.jpg"):
                with self.assertRaises(idf.IdfError):
                    idf.get_photo(path)
        urlopen.assert_not_called()


if __name__ == "__main__":
    unittest.main()
