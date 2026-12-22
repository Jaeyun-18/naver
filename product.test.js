// 실행: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { suggestName, comboKey, combosOf, finalPrice, validate, buildDetail, buildPayload } = require('./product.js');

const urlOf = img => `https://example.test/${img.name}`;

// 레퍼런스와 같은 구성: 색상 3개, 사이즈 3개, 실측, 색상별 사진
function sample(overrides = {}) {
  const p = {
    brand: '테스트브랜드', title: '울 니트', styleNo: 'T100', name: '테스트브랜드 울 니트 T100', categoryId: '50000000',
    mainImage: { name: 'main.jpg' }, extraImages: [{ name: 'e1.jpg' }],
    salePrice: 50000, discountType: 'PERCENT', discountValue: 10,
    deliveryCompany: 'CJGLS', deliveryFeeType: 'CONDITIONAL_FREE', baseFee: 3000, freeOver: 60000, returnFee: 3000, exchangeFee: 6000,
    colors: ['CH(차콜)', 'IV(아이보리)', 'BK(블랙)'], sizes: ['55', '66', '77'], combos: {}, measures: {},
    material: '울 50%, 나일론 50%', sizeNote: '오차 안내', photos: {},
    deliveryNote: '배송글', returnNote: '환불글', inquiryNote: '문의글',
    noticeColor: '차콜, 아이보리, 블랙', noticeSize: '55, 66, 77', manufacturer: '제조사', caution: '드라이클리닝', packDate: '2026-11',
    warranty: '관계법령에 따름', director: '담당자 02-0000-0000', originCode: '00', originText: '', asPhone: '02-0000-0000', asGuide: '전화 문의',
    ...overrides,
  };
  if (!overrides.combos) for (const c of combosOf(p)) p.combos[comboKey(c.color, c.size)] = { stock: 5 };
  if (!overrides.measures) for (const s of p.sizes) p.measures[s] = { shoulder: 40, chest: 50, sleeve: 58, length: 60 };
  if (!overrides.photos) for (const c of p.colors) p.photos[c] = [{ name: `${c}-1.jpg` }, { name: `${c}-2.jpg` }];
  return p;
}
const fields = p => validate(p).map(e => e.field);

test('올바른 상품은 오류가 없다', () => assert.deepEqual(validate(sample()), []));

test('상품명은 브랜드, 설명, 품번 순서로 제안한다', () => {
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
  const p = sample();
  p.combos[comboKey('CH(차콜)', '55')] = { stock: 1, price: -44991 };
  assert.deepEqual(fields(p), ['combo-0-price']);
  p.combos[comboKey('CH(차콜)', '55')].price = -44990;
  assert.deepEqual(fields(p), []);
});

test('빠지거나 잘못된 항목을 알려 준다', () => {
  assert.deepEqual(fields(sample({ mainImage: null, salePrice: 1005, categoryId: '니트' })), ['mainImage', 'categoryId', 'salePrice']);
  assert.deepEqual(fields(sample({ discountType: 'WON', discountValue: 50000 })), ['discountValue']);
  assert.deepEqual(fields(sample({ originCode: '02' })), ['originText']);
  assert.deepEqual(fields(sample({ packDate: '' })), ['packDate']);
  const p = sample();
  p.measures['66'].chest = null;
  assert.deepEqual(fields(p), ['measure-1-chest']);
});

test('상세설명은 레퍼런스 순서를 따른다', () => {
  const html = buildDetail(sample(), urlOf);
  const order = ['울 니트 T100', '품번 T100', 'SIZE', '55 / 66 / 77', '어깨', '가슴', '팔길이', '총장', 'COLOR', 'CH(차콜) / IV(아이보리) / BK(블랙)',
    'FABRIC', '울 50%', '오차 안내', '<strong>CH(차콜)', 'CH(차콜)-1.jpg', 'CH(차콜)-2.jpg', '<strong>IV(아이보리)', 'IV(아이보리)-1.jpg',
    '<strong>BK(블랙)', 'BK(블랙)-1.jpg', '배송글', '환불글', '문의글'];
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

test('입력한 글은 이스케이프한다', () => {
  const html = buildDetail(sample({ name: '<script>x</script>', material: '울<b>\n면' }), urlOf);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('울&lt;b&gt;<br>면'));
});

test('기본 전시 상태는 전시 중지다', () => {
  assert.equal(buildPayload(sample(), urlOf).smartstoreChannelProduct.channelProductDisplayStatusType, 'SUSPENSION');
});

module.exports = { sample, urlOf };
