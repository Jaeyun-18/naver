// 실행: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { moveItem, materialText, matchMaterials, nearColor, suggestName, colorLabel, comboKey, combosOf, finalPrice, validate, naverField, buildDetail, buildPayload } = require('../web/product.js');

const urlOf = img => `https://example.test/${img.name}`;

// 레퍼런스와 같은 구성: 색상 3개, 사이즈 3개, 실측, 색상별 사진
function sample(overrides = {}) {
  const p = {
    brand: '테스트브랜드', title: '울 니트', styleNo: 'T100', name: '테스트브랜드 울 니트 T100', categoryId: '50000000',
    mainImage: { name: 'main.jpg' }, extraImages: [{ name: 'e1.jpg' }],
    salePrice: 50000, discountType: 'PERCENT', discountValue: 10,
    deliveryCompany: 'CJGLS', deliveryFeeType: 'CONDITIONAL_FREE', baseFee: 3000, freeOver: 60000, returnFee: 3000, exchangeFee: 6000, islandFee: 6000,
    colors: ['CH(차콜)', 'IV(아이보리)', 'BK(블랙)'], sizes: ['55', '66', '77'], combos: {}, measures: {},
    material: '울 50%, 나일론 50%', sizeNote: '오차 안내', photos: {},
    storeNote: '더 보기', storeName: '우리 스토어', storeIntro: '여성복', storeLink: 'https://smartstore.naver.com/test', deliveryNote: '배송글', returnNote: '환불글', inquiryNote: '문의글',
    noticeMaterial: '상품상세참조', noticeColor: '상품상세참조', noticeSize: '상품상세참조', noticeManufacturer: '상품상세참조', manufacturer: '제조사',
    caution: '상품상세참조', packDate: '상품상세참조', warranty: '상품상세참조', director: '상품상세참조', originCode: '00', originText: '', asPhone: '02-0000-0000', asGuide: '전화 문의',
    connected: false, categoryName: '', categoryBlocked: '', releaseAddress: '', refundAddress: '', attributes: [], percents: {}, excluded: {}, moreMaterials: [], standard: null, naverColors: {},
    ...overrides,
  };
  if (!overrides.combos) for (const c of combosOf(p)) p.combos[comboKey(c.color, c.size)] = { stock: 5 };
  if (!overrides.measures) for (const s of p.sizes) p.measures[s] = { shoulder: 40, chest: 50, sleeve: 58, length: 60 };
  if (!overrides.photos) for (const c of p.colors) p.photos[c] = [{ name: `${c}-1.jpg` }, { name: `${c}-2.jpg` }];
  return p;
}
const fields = p => validate(p).map(e => e.field);

test('사진을 앞, 뒤, 맨 끝으로 옮긴다', () => {
  const list = ['a', 'b', 'c', 'd'];
  assert.deepEqual(moveItem(list, 2, 0), ['c', 'a', 'b', 'd']);
  assert.deepEqual(moveItem(list, 0, 1), ['b', 'a', 'c', 'd']);
  assert.deepEqual(moveItem(list, 1, 3), ['a', 'c', 'd', 'b']);
  assert.deepEqual(list, ['a', 'b', 'c', 'd']);
});

test('올바른 상품은 오류가 없다', () => assert.deepEqual(validate(sample()), []));

test('상품명은 브랜드, 상품 이름, 품번 순서로 만든다', () => {
  assert.equal(suggestName({ brand: 'A', title: '니트', styleNo: '1' }), 'A 니트 1');
  assert.equal(suggestName({ brand: '', title: '니트', styleNo: '' }), '니트');
});

test('색상 2개와 사이즈 3개는 조합 6개가 되고 각각의 재고가 전송 내용에 들어간다', () => {
  const p = sample({ colors: ['블랙', '화이트'] });
  combosOf(p).forEach((c, i) => { p.combos[comboKey(c.color, c.size)] = { stock: i + 1 }; });
  const { originProduct } = buildPayload(p, urlOf);
  const { optionCombinations, optionCombinationGroupNames } = originProduct.detailAttribute.optionInfo;
  assert.deepEqual(optionCombinations.map(o => [o.optionName1, o.optionName2, o.stockQuantity]),
    [['블랙', '55', 1], ['블랙', '66', 2], ['블랙', '77', 3], ['화이트', '55', 4], ['화이트', '66', 5], ['화이트', '77', 6]]);
  assert.deepEqual(optionCombinationGroupNames, { optionGroupName1: '색상', optionGroupName2: '사이즈' });
  assert.equal(originProduct.stockQuantity, 21);
});

test('한 종류의 옵션만 써도 된다', () => {
  const info = buildPayload(sample({ colors: [] }), urlOf).originProduct.detailAttribute.optionInfo;
  assert.deepEqual(info.optionCombinationGroupNames, { optionGroupName1: '사이즈' });
  assert.equal(info.optionCombinations[0].optionName1, '55');
  assert.ok(!('optionName2' in info.optionCombinations[0]));
  assert.deepEqual(fields(sample({ colors: [], sizes: [] })), ['colorInput']);
});

test('색상을 추가해도 입력한 값은 유지된다', () => {
  const p = sample();
  p.combos[comboKey('CH(차콜)', '66')] = { stock: 77, price: 1000 };
  p.colors.push('NV(네이비)');
  const found = combosOf(p).find(c => c.color === 'CH(차콜)' && c.size === '66');
  assert.equal(found.stock, 77);
  assert.equal(found.price, 1000);
});

test('판매하지 않는 조합은 재고 검사와 합계에서 뺀다', () => {
  const p = sample();
  p.combos[comboKey('CH(차콜)', '55')] = { stock: null, usable: false };
  assert.deepEqual(validate(p), []);
  assert.equal(buildPayload(p, urlOf).originProduct.stockQuantity, 40);
});

test('할인된 가격', () => {
  assert.equal(finalPrice(sample()), 45000);
  assert.equal(finalPrice(sample({ discountType: 'WON', discountValue: 7000 })), 43000);
  assert.equal(finalPrice(sample({ discountType: 'NONE', discountValue: null })), 50000);
  assert.ok(!('customerBenefit' in buildPayload(sample({ discountType: 'NONE' }), urlOf).originProduct));
});

test('할인된 가격과 추가 금액의 합이 10원 미만이면 막는다', () => {
  const p = sample({ salePrice: 20000, discountType: 'WON', discountValue: 12000 });
  p.combos[comboKey('CH(차콜)', '55')] = { stock: 1, price: -8000 };
  assert.deepEqual(fields(p), ['combo-0-price']);
  p.combos[comboKey('CH(차콜)', '55')].price = -7990;
  assert.deepEqual(fields(p), []);
});

test('빠지거나 잘못된 항목을 알려 준다', () => {
  assert.deepEqual(fields(sample({ mainImage: null, salePrice: 1005, title: '' })), ['mainImage', 'title', 'salePrice']);
  assert.deepEqual(fields(sample({ discountType: 'WON', discountValue: 50000 })), ['discountValue']);
  assert.deepEqual(fields(sample({ originCode: '02' })), ['originText']);
  assert.deepEqual(fields(sample({ originCode: '04' })), ['originText']);
  assert.deepEqual(fields(sample({ originCode: '03' })), []);
  assert.deepEqual(fields(sample({ packDate: '' })), ['packDate']);
  const p = sample();
  p.measures['66'].chest = null;
  assert.deepEqual(fields(p), ['measure-1-chest']);
});

test('색상 코드에 한글 이름을 붙인다', () => {
  assert.deepEqual(['CH', 'bk', 'CH(차콜)', '블랙', 'GR', 'ZZ'].map(colorLabel), ['CH(차콜)', 'BK(블랙)', 'CH(차콜)', '블랙', 'GR', 'ZZ']);
});

test('고시에 상품상세참조를 넣고, 제조연월은 글자와 연월을 다른 항목으로 보낸다', () => {
  const attribute = p => buildPayload(p, urlOf).originProduct.detailAttribute;
  const { returnCostReason, noRefundReason, qualityAssuranceStandard, compensationProcedure, troubleShootingContents, ...wear } =
    attribute(sample()).productInfoProvidedNotice.wear;
  assert.deepEqual(wear, Object.fromEntries(['material', 'color', 'size', 'manufacturer', 'caution', 'packDateText', 'warrantyPolicy', 'afterServiceDirector']
    .map(key => [key, '상품상세참조'])));
  assert.equal(attribute(sample()).naverShoppingSearchInfo.manufacturerName, '제조사');
  const dated = attribute(sample({ packDate: '2026-11' })).productInfoProvidedNotice.wear;
  assert.equal(dated.packDate, '2026-11');
  assert.ok(!('packDateText' in dated));
  assert.equal(naverField('originProduct.detailAttribute.productInfoProvidedNotice.wear.manufacturer'), 'noticeManufacturer');
});

test('상세설명은 레퍼런스 순서를 따른다', () => {
  const html = buildDetail(sample(), urlOf);
  const order = ['♥테스트브랜드 울 니트♥', 'T100', '사이즈', '55, 66, 77', '55 / 어깨40 가슴50 팔길이58 총장60', '66 / 어깨40', '컬러',
    'CH(차콜), IV(아이보리), BK(블랙)', '소재', '울 50%', '오차 안내', 'CH(차콜)-1.jpg', 'CH(차콜)-2.jpg', '<em>CH(차콜)', 'IV(아이보리)-1.jpg', '<em>IV(아이보리)',
    'BK(블랙)-1.jpg', '<em>BK(블랙)', '&lt;&lt;배송&gt;&gt;', '배송글', '《교환&amp;환불》', '환불글', '《문의》', '문의글', '더 보기', '우리 스토어', '여성복'];
  let at = -1;
  for (const text of order) {
    const next = html.indexOf(text, at + 1);
    assert.ok(next > at, `"${text}" 순서가 틀리거나 없음`);
    at = next;
  }
});

test('모두 비운 실측 항목은 표에서 뺀다', () => {
  const p = sample();
  for (const s of p.sizes) p.measures[s].sleeve = null;
  assert.deepEqual(validate(p), []);
  assert.ok(!buildDetail(p, urlOf).includes('팔길이'));
});

test('하의 카테고리는 허리와 총장을, 나머지는 상의 실측을 쓴다', () => {
  const measures = { 55: { waist: 34.9, length: 104.1, shoulder: 40, chest: 50, sleeve: 58 } };
  for (const name of ['바지', '청바지', '스커트', '레깅스']) {
    const p = sample({ categoryName: `패션의류>여성의류>${name}`, measures });
    assert.deepEqual(validate(p), []);
    assert.ok(buildDetail(p, urlOf).includes('55 / 허리34.9 총장104.1<'), name);
    p.measures = {};
    assert.deepEqual(fields(p), ['measure-0-waist']);
  }
  for (const name of ['아우터>재킷', '원피스', '점프슈트', '정장세트']) {
    assert.ok(buildDetail(sample({ categoryName: `패션의류>여성의류>${name}`, measures }), urlOf).includes('55 / 어깨40 가슴50 팔길이58 총장104.1<'), name);
  }
});

test('실측을 비운 사이즈는 줄을 뺀다', () => {
  const p = sample();
  p.measures['66'] = { shoulder: null };
  assert.deepEqual(validate(p), []);
  const html = buildDetail(p, urlOf);
  assert.ok(html.includes('55, 66, 77') && html.includes('55 / 어깨') && !html.includes('66 / 어깨'));
  p.measures = {};
  assert.deepEqual(fields(p), ['measure-0-shoulder']);
});

test('안내 글의 표시를 모양으로 바꾼다', () => {
  const html = buildDetail(sample({ returnNote: '**불가능**한 경우\n~ __사전 연락__ <b>' }), urlOf);
  assert.ok(html.includes('underline">불가능</strong>한 경우<br><span style="font-size:12px"><span style="text-decoration:underline">사전 연락</span> &lt;b&gt;</span>'));
});

test('스토어 주소가 없으면 스토어 안내를 뺀다', () => {
  assert.ok(!buildDetail(sample({ storeLink: '' }), urlOf).includes('↓'));
  assert.deepEqual(fields(sample({ storeLink: 'https://example.com' })), ['storeLink']);
});

test('입력한 글은 이스케이프한다', () => {
  const html = buildDetail(sample({ title: '<script>x</script>', material: '울<b>\n면' }), urlOf);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('울&lt;b&gt;<br>면'));
});

test('기본 전시 상태는 전시 중지다', () => {
  assert.equal(buildPayload(sample(), urlOf).smartstoreChannelProduct.channelProductDisplayStatusType, 'SUSPENSION');
});

test('네이버에 연결되어 있으면 카테고리와 출고지, 반품지를 확인한다', () => {
  assert.deepEqual(fields(sample({ connected: true })), ['categoryId', 'releaseAddress', 'refundAddress']);
  assert.deepEqual(fields(sample({ connected: true, categoryName: '니트', releaseAddress: '1', refundAddress: '2' })), []);
});

test('선택한 속성과 주소만 전송 내용에 들어간다', () => {
  const attributes = [{ id: 1, name: '핏', values: [{ id: 11 }, { id: 12, selected: true }] },
    { id: 2, name: '주요소재', values: [{ id: 21, selected: true }, { id: 22, selected: true }] }];
  const { detailAttribute, deliveryInfo } = buildPayload(sample({ attributes, releaseAddress: '100', refundAddress: '200' }), urlOf).originProduct;
  assert.deepEqual(detailAttribute.productAttributes,
    [{ attributeSeq: 1, attributeValueSeq: 12 }, { attributeSeq: 2, attributeValueSeq: 21 }, { attributeSeq: 2, attributeValueSeq: 22 }]);
  assert.equal(deliveryInfo.claimDeliveryInfo.shippingAddressId, 100);
  assert.equal(deliveryInfo.claimDeliveryInfo.returnAddressId, 200);
});

// 2026-12-22 실제 등록에서 네이버가 거절한 내용이다. 등록 전에 같은 칸을 알려 줘야 한다.
test('네이버가 거절했던 조건을 등록 전에 막는다', () => {
  assert.deepEqual(fields(sample({ freeOver: 60005, returnFee: 222, exchangeFee: 222 })), ['freeOver', 'returnFee', 'exchangeFee']);
  assert.deepEqual(fields(sample({ baseFee: 6510, freeOver: 6500 })), ['freeOver']);
  assert.deepEqual(fields(sample({ baseFee: 6510, freeOver: 6510 })), []);

  const p = sample({ colors: ['CH'], sizes: ['55', '66'], salePrice: 60, discountType: 'NONE' });
  const set = (size, value) => { p.combos[comboKey('CH', size)] = value; };
  set('55', { stock: 2, price: 0 }); set('66', { stock: 2, price: 70 });
  assert.deepEqual(fields(p), ['combo-1-price']);
  set('66', { stock: 2, price: 60 }); // 실제로 등록된 값
  assert.deepEqual(fields(p), []);
  set('55', { stock: 2, price: 10 });
  assert.deepEqual(fields(p), ['combo-0-price']);
  set('55', { stock: 0, price: 0 });
  assert.deepEqual(fields(p), ['combo-0-price']);

  assert.deepEqual(fields(sample({ connected: true, categoryName: '가전', categoryBlocked: 'KC 인증', releaseAddress: '1', refundAddress: '2' })), ['categoryId']);
});

test('정상가에 따라 옵션 추가 금액의 범위가 달라진다', () => {
  const at = (salePrice, price) => {
    const p = sample({ salePrice, discountType: 'NONE' });
    p.combos[comboKey('BK(블랙)', '77')] = { stock: 1, price, usable: false }; // 판매하지 않아도 확인한다.
    return fields(p).length === 0;
  };
  assert.deepEqual([at(1990, 1990), at(1990, 2000), at(1990, -10)], [true, false, false]);
  assert.deepEqual([at(2000, -1000), at(2000, -1010), at(9990, 9990), at(9990, 10000)], [true, false, true, false]);
  assert.deepEqual([at(10000, 5000), at(10000, 5010), at(10000, -5000), at(10000, -5010)], [true, false, true, false]);
});

test('쓸 수 없는 문자와 긴 이름을 막는다', () => {
  assert.deepEqual(fields(sample({ name: '니트*' })), ['title']);
  assert.deepEqual(fields(sample({ name: '가'.repeat(101) })), ['title']);
  assert.deepEqual(fields(sample({ colors: ['블랙?'] })), ['colorInput']);
  assert.deepEqual(fields(sample({ sizes: ['a'.repeat(26)] })), ['sizeInput']);
});

test('네이버가 알려 준 항목을 입력칸과 연결한다', () => {
  const o = 'originProduct.';
  assert.deepEqual([o + 'deliveryInfo.deliveryFee.freeConditionalAmount', o + 'deliveryInfo.claimDeliveryInfo.returnDeliveryFee',
    o + 'detailAttribute.productCertificationInfos', o + 'detailAttribute.optionInfo.optionCombinations[1].price',
    o + 'detailAttribute.optionInfo.optionCombinations', o + 'name', o + 'salePrice', 'unknown'].map(naverField),
  ['freeOver', 'returnFee', 'categoryId', 'combo-1-price', 'combo-0-price', 'title', 'salePrice', '']);
});

module.exports = { sample, urlOf };

test('제주와 도서산간에 같은 추가 배송비를 보낸다', () => {
  const fee = p => buildPayload(p, urlOf).originProduct.deliveryInfo.deliveryFee;
  assert.deepEqual(fee(sample()).deliveryFeeByArea, { deliveryAreaType: 'AREA_2', area2extraFee: 6000 });
  assert.ok(!('deliveryFeeByArea' in fee(sample({ islandFee: 0 }))));
  assert.deepEqual(fields(sample({ islandFee: null })), ['islandFee']);
  assert.deepEqual(fields(sample({ islandFee: 6005 })), ['islandFee']);
  assert.equal(naverField('originProduct.deliveryInfo.deliveryFee.deliveryFeeByArea.area2extraFee'), 'islandFee');
});

test('실측은 55와 66만 나오고, 둘 다 없으면 모든 사이즈가 나온다', () => {
  const p = sample();
  p.measures['77'] = { shoulder: 41 }; // 나오지 않는 사이즈는 검사하지도 않는다.
  assert.deepEqual(validate(p), []);
  const html = buildDetail(p, urlOf);
  assert.ok(html.includes('55, 66, 77') && html.includes('55 / 어깨') && html.includes('66 / 어깨') && !html.includes('77 / 어깨'));
  assert.ok(buildDetail(sample({ sizes: ['FREE'] }), urlOf).includes('FREE / 어깨'));
});

test('소재와 혼용률은 고른 주요소재와 비율로 만든다', () => {
  const attributes = [{ id: 1, name: '핏', values: [] },
    { id: 2, name: '주요소재', values: ['폴리에스테르', '울/모', '기모', '면'].map((name, id) => ({ id, name, selected: name !== '면' })) }];
  const p = percents => sample({ attributes, percents, material: '직접 쓴 글' });
  assert.equal(materialText(p({ 폴리에스테르: 32, '울/모': 68, 면: 5 })), '겉감 / 울/모68% 폴리에스테르32%');
  assert.deepEqual(validate(p({ 폴리에스테르: 32, '울/모': 68 })), []);
  assert.deepEqual(validate(p({ 폴리에스테르: 32.3, '울/모': 67.6, 기모: 0.1 })), []);
  assert.deepEqual(fields(p({ 폴리에스테르: 32 })), ['material-0']);
  assert.deepEqual(fields(p({ 폴리에스테르: -10, '울/모': 110 })), ['material-0', 'material-1']);
  assert.deepEqual(fields(sample({ attributes: [{ id: 2, name: '주요소재', values: [] }] })), ['attr-0']);
  assert.equal(materialText(sample()), '울 50%, 나일론 50%'); // 주요소재를 고를 수 없으면 직접 쓴 글
  assert.deepEqual(fields(sample({ material: '' })), ['material']);
});

test('체크를 끈 소재는 상세정보에서만 빠진다', () => {
  const attributes = [{ id: 2, name: '주요소재', values: ['울/모', '폴리에스테르', '아크릴'].map((name, id) => ({ id, name, selected: true })) }];
  const p = (percents, ...off) => sample({ attributes, percents, excluded: Object.fromEntries(off.map(name => [name, true])) });
  const percents = { '울/모': 60, 폴리에스테르: 39, 아크릴: 1 };
  assert.equal(materialText(p(percents, '아크릴')), '겉감 / 울/모60% 폴리에스테르39%');
  assert.deepEqual(validate(p(percents, '아크릴')), []);
  assert.deepEqual(validate(p({ '울/모': 60, 폴리에스테르: 40, 아크릴: 1 }, '아크릴')), []); // 남은 소재로 100%를 맞춘 경우
  assert.deepEqual(fields(p({ '울/모': 60, 폴리에스테르: 30, 아크릴: 1 }, '아크릴')), ['material-0']);
  assert.deepEqual(fields(p(percents, '울/모', '폴리에스테르', '아크릴')), ['material-0']);
  assert.equal(buildPayload(p(percents, '아크릴'), urlOf).originProduct.detailAttribute.productAttributes.length, 3);
});

test('IDF MALL의 소재는 비율이 높은 것부터 최대 개수만 고르고, 나머지도 상세정보에 나온다', () => {
  const values = ['폴리에스테르', '울/모', '레이온/인견', '면'].map((name, id) => ({ id, name }));
  const attribute = { name: '주요소재', max: 2, values };
  const mall = [['레이온', 3], ['모', 55], ['금속섬유', 1], ['폴리에스터', 41]].map(([name, percent]) => ({ name, percent }));
  const { selected, more, percents } = matchMaterials(mall, attribute);
  assert.deepEqual(selected, ['울/모', '폴리에스테르']);
  assert.deepEqual(more, ['레이온/인견', '금속섬유']);
  const p = sample({ percents, moreMaterials: more, attributes: [{ ...attribute, values: values.map(v => ({ ...v, selected: selected.includes(v.name) })) }] });
  assert.equal(materialText(p), '겉감 / 울/모55% 폴리에스테르41% 레이온/인견3% 금속섬유1%');
  assert.deepEqual(validate(p), []);
});

// 네이버의 카테고리별 표준형 옵션 조회에서 받는 값과 같은 형태
const palette = ['레드', '버건디', '블루', '스카이블루', '핑크', '핫핑크', '베이지', '카멜', '브라운', '아이보리', '그레이', '차콜', '블랙'].map((name, i) => ({ attributeId: 1, id: 100 + i, name, color: '#000000' }));
const standard = [{ name: '사이즈', values: ['Free', '44', '55', '66', '77'].map((name, i) => ({ attributeId: 2, id: 200 + i, name })) },
  { name: '사이즈', values: ['26', '27'].map((name, i) => ({ attributeId: 3, id: 300 + i, name })) }, { name: '색상', values: palette }];

test('색상과 사이즈를 표준형 옵션으로 보내고, 색상 이름은 입력한 대로 쓴다', () => {
  const p = sample({ standard, colors: ['CH(차콜)', 'IV(아이보리)'], sizes: ['55', '66'], naverColors: { 'IV(아이보리)': 106 } });
  p.combos[comboKey('IV(아이보리)', '66')] = { stock: 0, usable: false };
  assert.deepEqual(validate(p), []);
  assert.deepEqual(buildPayload(p, urlOf).originProduct.detailAttribute.optionInfo, {
    standardOptionGroups: [
      { groupName: '색상', standardOptionAttributes: [{ attributeId: 1, attributeValueId: 111, attributeValueName: 'CH(차콜)' }, { attributeId: 1, attributeValueId: 106, attributeValueName: 'IV(아이보리)' }] },
      { groupName: '사이즈', standardOptionAttributes: [{ attributeId: 2, attributeValueId: 202, attributeValueName: '55' }, { attributeId: 2, attributeValueId: 203, attributeValueName: '66' }] },
    ],
    optionStandards: [
      { optionName1: 'CH(차콜)', optionName2: '55', stockQuantity: 5, usable: true }, { optionName1: 'CH(차콜)', optionName2: '66', stockQuantity: 5, usable: true },
      { optionName1: 'IV(아이보리)', optionName2: '55', stockQuantity: 5, usable: true }, { optionName1: 'IV(아이보리)', optionName2: '66', stockQuantity: 0, usable: false },
    ],
    useStockManagement: true,
  });
});

test('표준형으로 보낼 수 없는 옵션은 조합형으로 보낸다', () => {
  const info = p => buildPayload(p, urlOf).originProduct.detailAttribute.optionInfo;
  const priced = sample({ standard });
  priced.combos[comboKey('BK(블랙)', '77')] = { stock: 5, price: 1000 };
  for (const p of [priced, sample(), sample({ standard, sizes: ['55', '특대'] }), sample({ standard, sizes: [] }), sample({ standard, colors: [] })]) {
    assert.ok(info(p).optionCombinations && !info(p).optionStandards);
  }
  assert.equal(info(sample({ standard, sizes: ['26', '27'] })).standardOptionGroups[1].standardOptionAttributes[0].attributeId, 3);
  assert.equal(info(sample({ standard, sizes: ['FREE'] })).optionStandards[0].optionName2, 'Free');
});

test('색상 이름에서 네이버 색상을 고르고, 모르면 직접 고르게 한다', () => {
  const near = label => nearColor(label, palette)?.name;
  assert.deepEqual(['BK(블랙)', 'DB(다크베이지)', 'CG(카멜베이지)', 'LL(라이트블루)', 'HP(핫핑크)', 'WI(와인)', 'CR(크림)', '블랙', 'MU(멀티)'].map(near),
    ['블랙', '베이지', '베이지', '스카이블루', '핫핑크', '버건디', '아이보리', '블랙', undefined]);
  assert.deepEqual(fields(sample({ standard, colors: ['MU(멀티)', 'BK(블랙)'] })), ['naverColor-0']);
});
