// 화면과 무관한 계산: 옵션 조합, 가격, 입력 검사, 상세설명, 전송 내용.
// index.html과 preview.html이 불러 쓰고, product.test.js가 Node로 검사한다.
// 필드 이름은 커머스API 문서 2.92.0의 POST /v2/products와 대조했다.

const MEASURES = [['shoulder', '어깨'], ['chest', '가슴'], ['sleeve', '팔길이'], ['length', '총장']];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const won = n => Number(n).toLocaleString('ko-KR') + '원';
const infoTable = rows => `<table class="info">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v || '-')}</td></tr>`).join('')}</table>`;
const isInt = n => Number.isInteger(n);

const suggestName = p => [p.brand, p.title, p.styleNo].filter(Boolean).join(' ');

// 색상 코드만 입력하면 한글 이름을 붙인다. GR처럼 그레이와 그린에 모두 쓰이는 코드는 넣지 않는다.
const COLOR_NAMES = {
  BK: '블랙', WH: '화이트', IV: '아이보리', CR: '크림', GY: '그레이', CH: '차콜', BE: '베이지', BR: '브라운', CM: '카멜', KH: '카키',
  NV: '네이비', BL: '블루', SB: '스카이블루', GN: '그린', MT: '민트', YE: '옐로우', OR: '오렌지', RD: '레드', WN: '와인', PK: '핑크', PP: '퍼플',
};
const colorLabel = text => {
  const code = text.toUpperCase();
  return COLOR_NAMES[code] ? `${code}(${COLOR_NAMES[code]})` : text;
};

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

const hasMeasure = (p, size) => MEASURES.some(([k]) => p.measures[size]?.[k] != null);
// 모든 사이즈에서 비어 있는 실측 항목은 표에서 뺀다. (예: 민소매의 팔길이)
const usedMeasures = p => MEASURES.filter(([k]) => measuredSizes(p).some(s => p.measures[s]?.[k] != null));
// 실측은 55와 66만 쓴다. 둘 다 없는 상품(FREE, S·M 등)은 모든 사이즈의 실측을 쓴다.
function measuredSizes(p) {
  const main = p.sizes.filter(s => /^(55|66)(?!\d)/.test(s));
  return main.length ? main : p.sizes;
}

// 상품 속성의 주요소재에서 고른 소재와 혼용률. 주요소재가 없는 카테고리나 연결 전에는 null이고, 직접 입력한 글을 쓴다.
function materialsOf(p) {
  const attribute = p.attributes.find(a => a.name === '주요소재');
  if (!attribute) return null;
  const selected = attribute.values.filter(v => v.selected).map(v => v.name);
  return [...new Set([...selected, ...p.moreMaterials])].map(name => ({ name, percent: p.percents[name] ?? null, used: !p.excluded[name] }));
}
// IDF MALL의 소재를 주요소재의 값과 잇는다. 비율이 높은 것부터 최대 개수만큼 고르고, 나머지(more)는 상세정보에만 쓴다.
const MATERIAL_NAMES = { 폴리에스터: '폴리에스테르', '인조가죽 (합성가죽)': '인조가죽(합성피혁)' };
function matchMaterials(materials, attribute) {
  const result = { selected: [], more: [], percents: {} };
  for (const { name, percent } of [...materials].sort((a, b) => b.percent - a.percent)) {
    const value = attribute.values.find(v => v.name === MATERIAL_NAMES[name] || v.name.split('/').includes(name))?.name;
    const full = attribute.max && result.selected.length >= attribute.max;
    (value && !full ? result.selected : result.more).push(value ?? name);
    result.percents[value ?? name] = percent;
  }
  return result;
}
// 비율이 높은 소재부터 쓴다. 체크를 끈 소재와 비율을 비운 소재(기모 등)는 뺀다.
function materialText(p) {
  const list = materialsOf(p);
  if (!list) return p.material;
  const used = list.filter(m => m.used && m.percent !== null).sort((a, b) => b.percent - a.percent);
  return used.length ? `겉감 / ${used.map(m => `${m.name}${m.percent}%`).join(' ')}` : '';
}

// 네이버가 정한 옵션 추가 금액 범위. 판매가(할인 전) 기준이다.
function optionPriceRange(salePrice) {
  const max = salePrice < 10000 ? salePrice : salePrice / 2;
  return [salePrice < 2000 ? 0 : -salePrice / 2, max];
}

// 네이버가 거절할 조건을 등록 전에 모두 걸러 낸다. 새로운 거절 사유를 만나면 여기에 추가한다.
function validate(p) {
  const errors = [];
  const need = (ok, field, msg) => { if (!ok) errors.push({ field, msg }); };
  const required = (field, label) => need(p[field] !== '' && p[field] != null, field, `${label} 입력이 필요합니다.`);
  const amount = (field, label, min, max) => need(isInt(p[field]) && p[field] >= min && p[field] <= max && p[field] % 10 === 0,
    field, `${label}: ${won(min)}~${won(max)} 사이에서 10원 단위로 입력해 주세요.`);
  const plain = (value, field, label) => need(!/[\\*?"<>]/.test(value), field, `${label}: \\ * ? " < > 문자는 쓸 수 없습니다.`);
  const maxLen = (field, label, n) => need((p[field] || '').length <= n, field, `${label}: ${n}자까지 입력할 수 있습니다.`);

  need(p.mainImage, 'mainImage', '대표 이미지를 선택해 주세요.');
  need(p.extraImages.length <= 9, 'extraImages', '추가 이미지는 9장까지 넣을 수 있습니다.');
  required('title', '상품 이름');
  // 상품명은 자동으로 만들어지므로 오류는 상품 이름 칸을 가리킨다.
  need(p.name.length <= 100, 'title', '상품명(브랜드 + 상품 이름 + 품번): 100자까지 입력할 수 있습니다.');
  plain(p.name, 'title', '상품명(브랜드 + 상품 이름 + 품번)');
  if (p.connected) {
    need(p.categoryName, 'categoryId', '카테고리를 선택해 주세요.');
    if (p.categoryName) {
      need(p.categoryBlocked !== null, 'categoryId', '카테고리 정보를 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.');
      need(!p.categoryBlocked, 'categoryId', `이 카테고리는 ${p.categoryBlocked} 정보가 필요해 앱에서 등록할 수 없습니다. 다른 카테고리를 골라 주세요.`);
    }
    required('releaseAddress', '출고지');
    required('refundAddress', '반품·교환지');
  }

  const priceOk = isInt(p.salePrice) && p.salePrice >= 10 && p.salePrice <= 999999990 && p.salePrice % 10 === 0;
  need(priceOk, 'salePrice', '정상가를 10원 단위로 입력해 주세요.');
  let discountOk = true;
  if (p.discountType === 'PERCENT') {
    discountOk = isInt(p.discountValue) && p.discountValue >= 1 && p.discountValue <= 99;
    need(discountOk, 'discountValue', '할인율은 1~99 사이의 정수로 입력해 주세요.');
  } else if (p.discountType === 'WON') {
    discountOk = isInt(p.discountValue) && p.discountValue >= 1 && p.discountValue <= 10000000 && p.discountValue % 10 === 0 && !(p.discountValue >= p.salePrice);
    need(discountOk, 'discountValue', '할인 금액은 10원 단위로, 정상가보다 작게 입력해 주세요.');
  }

  if (p.deliveryFeeType !== 'FREE') {
    amount('baseFee', '배송비', 10, 100000);
  }
  if (p.deliveryFeeType === 'CONDITIONAL_FREE') {
    amount('freeOver', '무료배송 기준 금액(배송비 이상)', Math.max(p.baseFee || 0, 10), 999999990);
  }
  amount('returnFee', '반품 배송비', 0, 1000000);
  amount('exchangeFee', '교환 배송비', 0, 1000000);
  amount('islandFee', '제주·도서산간 추가 배송비', 0, 1000000);

  const combos = combosOf(p);
  need(combos.length, 'colorInput', '색상이나 사이즈를 하나 이상 추가해 주세요.');
  for (const [list, field, label] of [[p.colors, 'colorInput', '색상'], [p.sizes, 'sizeInput', '사이즈']]) {
    list.forEach(v => {
      need(v.length <= 25, field, `${label} "${v}": 25자까지 쓸 수 있습니다.`);
      plain(v, field, `${label} "${v}"`);
    });
  }
  need(!combos.length || combos.some(c => c.usable && c.price === 0 && c.stock >= 1), 'combo-0-price',
    '추가 금액이 0원이고 재고가 1개 이상인 판매 옵션이 하나는 있어야 합니다.');
  const [low, high] = priceOk ? optionPriceRange(p.salePrice) : [];
  combos.forEach((c, i) => {
    const label = [c.color, c.size].filter(Boolean).join(' / ');
    need(c.stock === null ? !c.usable : isInt(c.stock) && c.stock >= 0 && c.stock <= 99999999, `combo-${i}-stock`, `${label}: 재고를 입력해 주세요.`);
    // 판매하지 않는 옵션의 추가 금액도 네이버로 보내므로 함께 확인한다.
    const optionOk = isInt(c.price) && c.price % 10 === 0;
    need(optionOk, `combo-${i}-price`, `${label}: 추가 금액을 10원 단위로 입력해 주세요.`);
    if (priceOk && optionOk) {
      need(c.price >= low && c.price <= high, `combo-${i}-price`, `${label}: 정상가 ${won(p.salePrice)}이면 추가 금액은 ${won(low)}~${won(high)}까지 넣을 수 있습니다.`);
    }
    if (priceOk && discountOk && optionOk && c.usable) {
      need(finalPrice(p) + c.price >= 10, `combo-${i}-price`, `${label}: 할인된 가격과 추가 금액의 합이 10원 이상이어야 합니다.`);
    }
  });

  const cols = usedMeasures(p);
  if (p.sizes.length) need(cols.length, 'measure-0-shoulder', '사이즈별 실측을 하나 이상 입력해 주세요.');
  // 실측을 모두 비운 사이즈는 상세설명에서 줄을 뺀다.
  measuredSizes(p).forEach((s, i) => hasMeasure(p, s) && cols.forEach(([k, label]) =>
    need(p.measures[s]?.[k] > 0, `measure-${i}-${k}`, `${s} 사이즈: ${label} 실측을 입력해 주세요.`)));

  const materials = materialsOf(p);
  if (!materials) required('material', '소재와 혼용률');
  else if (!materials.length) need(false, `attr-${p.attributes.findIndex(a => a.name === '주요소재')}`, '상품 속성에서 주요소재를 골라 주세요.');
  else {
    materials.forEach((m, i) => need(!m.used || m.percent === null || (m.percent > 0 && m.percent <= 100), `material-${i}`, `${m.name}: 혼용률을 0보다 크고 100 이하인 숫자로 입력해 주세요.`));
    // 1%짜리 소재를 표시에서 뺀 경우처럼, 뺀 소재까지 더해 100%면 비율은 바르게 입력한 것이다.
    const totalOf = list => Math.round(list.reduce((sum, m) => sum + m.percent, 0) * 10) / 10;
    const used = materials.filter(m => m.used), total = totalOf(used);
    if (!used.some(m => m.percent)) need(false, 'material-0', '상세정보에 넣을 소재를 체크하고 비율을 입력해 주세요.');
    else need(total === 100 || totalOf(materials) === 100, 'material-0', `혼용률의 합이 100%여야 합니다. 지금은 ${total}%입니다.`);
  }
  required('sizeNote', '측정 오차와 색상 차이 안내');
  required('deliveryNote', '배송 안내');
  required('returnNote', '교환·환불 안내');
  required('inquiryNote', '문의 안내');
  need(!p.storeLink || /^https:\/\/smartstore\.naver\.com\/[\w-]+/.test(p.storeLink), 'storeLink', '스토어 주소는 https://smartstore.naver.com/ 으로 시작해야 합니다.');

  required('noticeMaterial', '고시 소재');
  required('noticeColor', '고시 색상');
  required('noticeSize', '고시 치수');
  required('noticeManufacturer', '고시 제조자(사)');
  required('manufacturer', '제조사');
  required('packDate', '제조연월');
  required('caution', '세탁·취급 주의사항');
  required('warranty', '품질보증기준');
  required('director', 'A/S 책임자와 전화번호');
  maxLen('noticeMaterial', '고시 소재', 1500);
  maxLen('noticeColor', '고시 색상', 200);
  maxLen('noticeSize', '고시 치수', 200);
  maxLen('noticeManufacturer', '고시 제조자(사)', 200);
  maxLen('manufacturer', '제조사', 200);
  maxLen('packDate', '제조연월', 300);
  maxLen('caution', '세탁·취급 주의사항', 1500);
  maxLen('warranty', '품질보증기준', 1500);
  maxLen('director', 'A/S 책임자와 전화번호', 200);

  if (['02', '04'].includes(p.originCode)) required('originText', p.originCode === '02' ? '수입사' : '원산지');
  need(/^[\d-]{8,14}$/.test(p.asPhone), 'asPhone', 'A/S 전화번호를 숫자와 -로 입력해 주세요.');
  required('asGuide', 'A/S 안내');
  return errors;
}

// 네이버가 알려 준 항목 이름을 화면의 입력칸과 연결한다.
const NAVER_FIELDS = [
  [/optionCombinations\[(\d+)\]\.stockQuantity/, m => `combo-${m[1]}-stock`],
  [/optionCombinations\[(\d+)\]\.optionName/, () => 'colorInput'],
  [/optionCombinations\[(\d+)\]/, m => `combo-${m[1]}-price`],
  [/optionInfo/, () => 'combo-0-price'],
  ...Object.entries({
    freeConditionalAmount: 'freeOver', baseFee: 'baseFee', returnDeliveryFee: 'returnFee', exchangeDeliveryFee: 'exchangeFee', deliveryFeeByArea: 'islandFee',
    shippingAddressId: 'releaseAddress', returnAddressId: 'refundAddress', deliveryCompany: 'deliveryCompany',
    leafCategoryId: 'categoryId', ertification: 'categoryId', discountMethod: 'discountValue', salePrice: 'salePrice',
    'wear.material': 'noticeMaterial', 'wear.manufacturer': 'noticeManufacturer', 'wear.color': 'noticeColor', 'wear.size': 'noticeSize', 'wear.caution': 'caution',
    'wear.packDate': 'packDate', 'wear.warrantyPolicy': 'warranty', 'wear.afterServiceDirector': 'director', anufacturer: 'manufacturer',
    afterServiceTelephoneNumber: 'asPhone', afterServiceGuideContent: 'asGuide', importer: 'originText', originAreaInfo: 'originCode',
    manufactureDefineNo: 'styleNo', brandName: 'brand', images: 'mainImage', 'originProduct.name': 'title',
  }).map(([key, field]) => [new RegExp(key.replace('.', '\\.')), () => field]),
];
function naverField(name) {
  for (const [pattern, field] of NAVER_FIELDS) {
    const match = pattern.exec(name);
    if (match) return field(match);
  }
  return '';
}

// 안내 글에 쓰는 간단한 표시: **빨간 강조**, __밑줄__, 줄 맨 앞의 "~ "는 작은 글씨
function richText(text) {
  return esc(text).split(/\r?\n/).map(line => {
    const html = line.replace(/^~ /, '')
      .replace(/\*\*(.+?)\*\*/g, '<strong style="color:#c0392b;text-decoration:underline">$1</strong>')
      .replace(/__(.+?)__/g, '<span style="text-decoration:underline">$1</span>');
    return line.startsWith('~ ') ? `<span style="font-size:12px">${html}</span>` : html;
  }).join('<br>');
}

// 순서와 모양은 docs/PRD.md "상세설명의 기본 모양"과 같다.
// urlOf: 이미지 → 주소. 미리보기는 화면용 주소, 전송 내용은 업로드 후 받은 주소를 준다.
function buildDetail(p, urlOf) {
  const line = (size, html) => `<p style="margin:0;font-size:${size}px;line-height:1.8">${html}</p>\n`;
  const gap = '<p style="margin:0"><br></p>\n';
  const section = (title, html) => line(18, `<strong><em>${title}</em></strong>`) + line(14, html) + gap + gap;
  const cols = usedMeasures(p);
  let html = line(26, `<strong>♥${esc([p.brand, p.title].filter(Boolean).join(' '))}♥</strong>`)
    + (p.styleNo ? line(17, esc(p.styleNo)) : '') + gap + gap;

  if (p.sizes.length) {
    const rows = measuredSizes(p).filter(s => hasMeasure(p, s)).map(s =>
      `${esc(s)} / ${cols.map(([k, label]) => `${label}${esc(p.measures[s][k] ?? '-')}`).join(' ')}`);
    html += section('사이즈', [p.sizes.map(esc).join(', '), ...rows].join('<br>'));
  }
  if (p.colors.length) html += section('컬러', p.colors.map(esc).join(', '));
  const material = materialText(p);
  if (material) html += section('소재', richText(material));
  if (p.sizeNote) html += line(12, richText(p.sizeNote)) + gap + gap;

  for (const color of p.colors) {
    const photos = p.photos[color] || [];
    if (photos.length) {
      html += line(14, photos.map(img =>
        `<img src="${esc(urlOf(img))}" alt="${esc(color)}" style="max-width:100%">`).join('<br>'))
        + line(18, `<strong><em>${esc(color)}</em></strong>`) + gap + gap;
    }
  }
  html += '<div style="color:#555555">\n';
  for (const [title, text] of [['&lt;&lt;배송&gt;&gt;', p.deliveryNote], ['《교환&amp;환불》', p.returnNote], ['《문의》', p.inquiryNote]]) {
    if (text) html += line(18, `<em>${title}</em>`) + line(14, richText(text)) + gap + gap;
  }
  if (p.storeLink) {
    html += line(22, `<strong>${esc(p.storeNote)}</strong>`) + line(22, '<span style="color:#4a6fa5">↓↓↓↓↓</span>') + gap
      + `<div style="border:1px solid #dddddd;max-width:400px;margin:0 auto;padding:14px 22px;text-align:left">\n`
      + line(14, `<a href="${esc(p.storeLink)}" target="_blank" style="color:#222222;text-decoration:none"><strong>${esc(p.storeName || p.storeLink)}</strong></a>`)
      + (p.storeIntro ? line(12, esc(p.storeIntro)) : '')
      + line(12, `<a href="${esc(p.storeLink)}" target="_blank" style="color:#3c9a3c;text-decoration:none">smartstore.naver.com</a>`)
      + '</div>\n';
  }
  return `<div style="text-align:center">\n${html}</div>\n</div>`;
}

function buildPayload(p, urlOf) {
  const combos = combosOf(p);
  const groups = [p.colors.length && '색상', p.sizes.length && '사이즈'].filter(Boolean);
  const deliveryFee = { deliveryFeeType: p.deliveryFeeType };
  if (p.deliveryFeeType !== 'FREE') Object.assign(deliveryFee, { baseFee: p.baseFee, deliveryFeePayType: 'PREPAID' });
  if (p.deliveryFeeType === 'CONDITIONAL_FREE') deliveryFee.freeConditionalAmount = p.freeOver;
  // AREA_2(2권역)는 제주와 도서산간을 한 금액으로 묶는다. AREA_3으로 보내면 상품 페이지에 두 지역이 따로 적힌다.
  if (p.islandFee) deliveryFee.deliveryFeeByArea = { deliveryAreaType: 'AREA_2', area2extraFee: p.islandFee };

  const originAreaInfo = { originAreaCode: p.originCode };
  if (p.originCode === '02') originAreaInfo.importer = p.originText;
  if (p.originCode === '04') originAreaInfo.content = p.originText;

  const claimDeliveryInfo = { returnDeliveryFee: p.returnFee, exchangeDeliveryFee: p.exchangeFee };
  if (p.releaseAddress) claimDeliveryInfo.shippingAddressId = Number(p.releaseAddress);
  if (p.refundAddress) claimDeliveryInfo.returnAddressId = Number(p.refundAddress);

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
      claimDeliveryInfo,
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
      productAttributes: p.attributes.flatMap(a => a.values.filter(v => v.selected).map(v => ({ attributeSeq: a.id, attributeValueSeq: v.id }))),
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
          material: p.noticeMaterial,
          color: p.noticeColor,
          size: p.noticeSize,
          manufacturer: p.noticeManufacturer,
          caution: p.caution,
          // 네이버는 연월과 글자를 다른 항목으로 받는다.
          [/^\d{4}-(0[1-9]|1[0-2])$/.test(p.packDate) ? 'packDate' : 'packDateText']: p.packDate,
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
  module.exports = { materialText, matchMaterials, suggestName, colorLabel, comboKey, combosOf, finalPrice, validate, naverField, buildDetail, buildPayload };
}
