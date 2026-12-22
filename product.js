// 화면과 무관한 계산: 옵션 조합, 가격, 입력 검사, 상세설명, 전송 내용.
// index.html이 불러 쓰고, product.test.js가 Node로 검사한다.
// 필드 이름은 커머스API 문서 2.92.0의 POST /v2/products와 대조했다.

const MEASURES = [['shoulder', '어깨'], ['chest', '가슴'], ['sleeve', '팔길이'], ['length', '총장']];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const escLines = s => esc(s).replace(/\r?\n/g, '<br>');
const won = n => Number(n).toLocaleString('ko-KR') + '원';
const isInt = n => Number.isInteger(n);

const suggestName = p => [p.brand, p.title, p.styleNo].filter(Boolean).join(' ');

const comboKey = (color, size) => JSON.stringify([color, size]);

// 색상이나 사이즈 중 하나만 있어도 조합을 만든다. 없는 쪽은 null이다.
function combosOf(p) {
  if (!p.colors.length && !p.sizes.length) return [];
  const colors = p.colors.length ? p.colors : [null];
  const sizes = p.sizes.length ? p.sizes : [null];
  return colors.flatMap(color => sizes.map(size => ({
    color, size, stock: null, price: 0, usable: true, ...p.combos[comboKey(color, size)],
  })));
}

function finalPrice(p) {
  if (p.discountType === 'WON') return p.salePrice - p.discountValue;
  if (p.discountType === 'PERCENT') return p.salePrice - Math.floor(p.salePrice * p.discountValue / 100);
  return p.salePrice;
}

// 모든 사이즈에서 비어 있는 실측 항목은 표에서 뺀다. (예: 민소매의 팔길이)
const usedMeasures = p => MEASURES.filter(([k]) => p.sizes.some(s => p.measures[s]?.[k] != null));

function validate(p) {
  const errors = [];
  const need = (ok, field, msg) => { if (!ok) errors.push({ field, msg }); };
  const required = (field, label) => need(p[field] !== '' && p[field] != null, field, `${label} 입력이 필요합니다.`);
  const amount = (field, label) => need(isInt(p[field]) && p[field] >= 0, field, `${label}: 0원 이상의 숫자를 입력해 주세요.`);
  const maxLen = (field, label, n) => need((p[field] || '').length <= n, field, `${label}: ${n}자까지 입력할 수 있습니다.`);

  need(p.mainImage, 'mainImage', '대표 이미지를 선택해 주세요.');
  need(p.extraImages.length <= 9, 'extraImages', '추가 이미지는 9장까지 넣을 수 있습니다.');
  required('title', '상품 설명');
  required('name', '상품명');
  need(/^\d+$/.test(p.categoryId), 'categoryId', '카테고리 번호를 숫자로 입력해 주세요.');

  const priceOk = isInt(p.salePrice) && p.salePrice >= 10 && p.salePrice <= 999999990 && p.salePrice % 10 === 0;
  need(priceOk, 'salePrice', '정상가를 10원 단위로 입력해 주세요.');
  let discountOk = true;
  if (p.discountType === 'PERCENT') {
    discountOk = isInt(p.discountValue) && p.discountValue >= 1 && p.discountValue <= 99;
    need(discountOk, 'discountValue', '할인율은 1~99 사이의 정수로 입력해 주세요.');
  } else if (p.discountType === 'WON') {
    discountOk = isInt(p.discountValue) && p.discountValue >= 1 && p.discountValue <= 10000000 && !(p.discountValue >= p.salePrice);
    need(discountOk, 'discountValue', '할인 금액은 1원 이상, 정상가보다 작게 입력해 주세요.');
  }

  if (p.deliveryFeeType !== 'FREE') {
    need(isInt(p.baseFee) && p.baseFee > 0 && p.baseFee <= 100000, 'baseFee', '배송비를 1~100,000원으로 입력해 주세요.');
  }
  if (p.deliveryFeeType === 'CONDITIONAL_FREE') {
    need(isInt(p.freeOver) && p.freeOver > 0, 'freeOver', '무료배송 기준 금액을 입력해 주세요.');
  }
  amount('returnFee', '반품 배송비');
  amount('exchangeFee', '교환 배송비');

  const combos = combosOf(p);
  need(combos.length, 'colorInput', '색상이나 사이즈를 하나 이상 추가해 주세요.');
  need(!combos.length || combos.some(c => c.usable), 'combo-0-usable', '판매할 옵션을 하나 이상 선택해 주세요.');
  combos.forEach((c, i) => {
    if (!c.usable) return;
    const label = [c.color, c.size].filter(Boolean).join(' / ');
    need(isInt(c.stock) && c.stock >= 0 && c.stock <= 99999999, `combo-${i}-stock`, `${label}: 재고를 입력해 주세요.`);
    need(isInt(c.price), `combo-${i}-price`, `${label}: 추가 금액을 숫자로 입력해 주세요.`);
    if (priceOk && discountOk && isInt(c.price)) {
      need(finalPrice(p) + c.price >= 10, `combo-${i}-price`, `${label}: 할인된 가격과 추가 금액의 합이 10원 이상이어야 합니다.`);
    }
  });

  const cols = usedMeasures(p);
  if (p.sizes.length) need(cols.length, 'measure-0-shoulder', '사이즈별 실측을 입력해 주세요.');
  p.sizes.forEach((s, i) => cols.forEach(([k, label]) =>
    need(p.measures[s]?.[k] > 0, `measure-${i}-${k}`, `${s} 사이즈: ${label} 실측을 입력해 주세요.`)));

  required('material', '소재와 혼용률');
  required('sizeNote', '측정 오차와 색상 차이 안내');
  required('deliveryNote', '배송 안내');
  required('returnNote', '교환·환불 안내');
  required('inquiryNote', '문의 안내');

  required('noticeColor', '고시 색상');
  required('noticeSize', '고시 치수');
  required('manufacturer', '제조사');
  need(/^\d{4}-(0[1-9]|1[0-2])$/.test(p.packDate), 'packDate', '제조연월을 선택해 주세요.');
  required('caution', '세탁·취급 주의사항');
  required('warranty', '품질보증기준');
  required('director', 'A/S 책임자와 전화번호');
  maxLen('material', '소재와 혼용률', 1500);
  maxLen('noticeColor', '고시 색상', 200);
  maxLen('noticeSize', '고시 치수', 200);
  maxLen('manufacturer', '제조사', 200);
  maxLen('caution', '세탁·취급 주의사항', 1500);
  maxLen('warranty', '품질보증기준', 1500);
  maxLen('director', 'A/S 책임자와 전화번호', 200);

  if (p.originCode !== '00') required('originText', p.originCode === '02' ? '수입사' : '원산지');
  need(/^[\d-]{8,14}$/.test(p.asPhone), 'asPhone', 'A/S 전화번호를 숫자와 -로 입력해 주세요.');
  required('asGuide', 'A/S 안내');
  return errors;
}

// 순서는 PRD.md "레퍼런스 상품"의 상세설명 순서 1~7과 같다.
// urlOf: 이미지 → 주소. 미리보기는 화면용 주소, 전송 내용은 업로드 후 받은 주소를 준다.
function buildDetail(p, urlOf) {
  const section = (title, body) => `<p><strong>${title}</strong></p>\n${body}\n<br>\n`;
  const cell = 'style="border:1px solid #cccccc;padding:8px 14px"';
  const cols = usedMeasures(p);
  let html = `<p><strong>${esc(p.name)}</strong></p>\n${p.styleNo ? `<p>품번 ${esc(p.styleNo)}</p>\n` : ''}<br>\n`;

  if (p.sizes.length) {
    let body = `<p>${p.sizes.map(esc).join(' / ')}</p>`;
    if (cols.length) {
      const head = ['사이즈', ...cols.map(c => c[1])].map(t => `<th ${cell}>${t}</th>`).join('');
      const rows = p.sizes.map(s =>
        `<tr><th ${cell}>${esc(s)}</th>${cols.map(([k]) => `<td ${cell}>${esc(p.measures[s]?.[k] ?? '-')}</td>`).join('')}</tr>`).join('\n');
      body += `\n<table style="border-collapse:collapse;margin:0 auto">\n<tr>${head}</tr>\n${rows}\n</table>\n<p>단위: cm</p>`;
    }
    html += section('SIZE', body);
  }
  if (p.colors.length) html += section('COLOR', `<p>${p.colors.map(esc).join(' / ')}</p>`);
  if (p.material) html += section('FABRIC', `<p>${escLines(p.material)}</p>`);
  if (p.sizeNote) html += `<p>${escLines(p.sizeNote)}</p>\n<br>\n`;

  for (const color of p.colors) {
    const photos = p.photos[color] || [];
    if (photos.length) {
      html += section(esc(color), photos.map(img =>
        `<p><img src="${esc(urlOf(img))}" alt="${esc(color)}" style="max-width:100%"></p>`).join('\n'));
    }
  }
  for (const [title, text] of [['배송 안내', p.deliveryNote], ['교환·환불 안내', p.returnNote], ['문의 안내', p.inquiryNote]]) {
    if (text) html += section(title, `<p>${escLines(text)}</p>`);
  }
  return `<div style="text-align:center">\n${html}</div>`;
}

function buildPayload(p, urlOf) {
  const combos = combosOf(p);
  const groups = [p.colors.length && '색상', p.sizes.length && '사이즈'].filter(Boolean);
  const deliveryFee = { deliveryFeeType: p.deliveryFeeType };
  if (p.deliveryFeeType !== 'FREE') Object.assign(deliveryFee, { baseFee: p.baseFee, deliveryFeePayType: 'PREPAID' });
  if (p.deliveryFeeType === 'CONDITIONAL_FREE') deliveryFee.freeConditionalAmount = p.freeOver;

  const originAreaInfo = { originAreaCode: p.originCode };
  if (p.originCode === '02') originAreaInfo.importer = p.originText;
  if (p.originCode === '04') originAreaInfo.content = p.originText;

  const originProduct = {
    statusType: 'SALE',
    saleType: 'NEW',
    leafCategoryId: p.categoryId,
    name: p.name,
    detailContent: buildDetail(p, urlOf),
    images: {
      representativeImage: { url: urlOf(p.mainImage) },
      optionalImages: p.extraImages.map(img => ({ url: urlOf(img) })),
    },
    salePrice: p.salePrice,
    stockQuantity: combos.reduce((sum, c) => sum + (c.usable ? c.stock : 0), 0),
    deliveryInfo: {
      deliveryType: 'DELIVERY',
      deliveryAttributeType: 'NORMAL',
      deliveryCompany: p.deliveryCompany,
      deliveryFee,
      claimDeliveryInfo: { returnDeliveryFee: p.returnFee, exchangeDeliveryFee: p.exchangeFee },
    },
    detailAttribute: {
      naverShoppingSearchInfo: { brandName: p.brand, manufacturerName: p.manufacturer },
      manufactureDefineNo: p.styleNo,
      afterServiceInfo: { afterServiceTelephoneNumber: p.asPhone, afterServiceGuideContent: p.asGuide },
      originAreaInfo,
      optionInfo: {
        optionCombinationSortType: 'CREATE',
        optionCombinationGroupNames: Object.fromEntries(groups.map((g, i) => [`optionGroupName${i + 1}`, g])),
        optionCombinations: combos.map(c => ({
          ...Object.fromEntries([c.color, c.size].filter(v => v !== null).map((v, i) => [`optionName${i + 1}`, v])),
          stockQuantity: c.stock ?? 0,
          price: c.price ?? 0,
          usable: c.usable,
        })),
        useStockManagement: true,
      },
      taxType: 'TAX',
      minorPurchasable: true,
      productInfoProvidedNotice: {
        productInfoProvidedNoticeType: 'WEAR',
        wear: {
          // '0'은 네이버가 정한 법정 문구다.
          returnCostReason: '0',
          noRefundReason: '0',
          qualityAssuranceStandard: '0',
          compensationProcedure: '0',
          troubleShootingContents: '0',
          material: p.material,
          color: p.noticeColor,
          size: p.noticeSize,
          manufacturer: p.manufacturer,
          caution: p.caution,
          packDate: p.packDate,
          warrantyPolicy: p.warranty,
          afterServiceDirector: p.director,
        },
      },
    },
  };
  if (p.discountType !== 'NONE') {
    originProduct.customerBenefit = {
      immediateDiscountPolicy: { discountMethod: { value: p.discountValue, unitType: p.discountType } },
    };
  }
  return {
    originProduct,
    smartstoreChannelProduct: { naverShoppingRegistration: false, channelProductDisplayStatusType: 'SUSPENSION' },
  };
}

if (typeof module !== 'undefined') {
  module.exports = { suggestName, comboKey, combosOf, finalPrice, validate, buildDetail, buildPayload };
}
