const $ = id => document.getElementById(id);
const state = { mainImage: null, extraImages: [], colors: [], sizes: [], combos: {}, measures: Object.create(null), photos: Object.create(null), percents: Object.create(null), excluded: Object.create(null), mallMaterials: null, moreMaterials: [], standard: null, naverColors: Object.create(null), attributes: [], categoryBlocked: null }; // categoryBlocked: null이면 아직 확인 전
let categories = []; // 네이버에서 받은 카테고리. 비어 있으면 연결 전이다.
const CATEGORY_ROOT = '패션의류>여성의류>'; // 화면에 고정해 보여 주는 부분. 이 아래만 고를 수 있다.
const TEXTS = ['brand', 'title', 'styleNo', 'name', 'categoryId', 'discountType', 'deliveryCompany', 'deliveryFeeType', 'material', 'sizeNote',
  'deliveryNote', 'returnNote', 'inquiryNote', 'storeNote', 'storeName', 'storeIntro', 'storeLink', 'noticeMaterial', 'noticeColor', 'noticeSize', 'noticeManufacturer', 'manufacturer', 'packDate', 'caution', 'warranty', 'director',
  'originCode', 'originText', 'asPhone', 'asGuide', 'releaseAddress', 'refundAddress'];
const NUMBERS = ['salePrice', 'discountValue', 'baseFee', 'freeOver', 'returnFee', 'exchangeFee', 'islandFee'];
const toNumber = v => v === '' ? null : Number(v);

/* 화면 전환: 주소의 #idf, #pick-main, #pick-color, #register, #fixed로 구분한다. 새로고침(새로 시작)해도 보던 화면이 유지된다.
   data-on에 적힌 화면에서만 그 부분을 보인다. 상품등록과 고정 정보 수정은 같은 폼과 미리보기를 쓴다. */
let screenName = '';
let picks = null; // IDF MALL에서 받은 사진과 고른 결과. 사진 고르기 화면에서만 쓴다.
function showScreen() {
  const next = { '#idf': 'idf', '#pick-main': 'pick-main', '#pick-color': 'pick-color', '#register': 'register', '#fixed': 'fixed' }[location.hash] ?? 'home';
  if (next.startsWith('pick') && !picks) { location.replace('#idf'); return showScreen(); } // 새로고침하면 받은 사진이 없다.
  if (next === screenName) return;
  screenName = next;
  document.querySelectorAll('[data-on]').forEach(el => { el.hidden = !el.dataset.on.split(' ').includes(next); });
  $('saveResult').textContent = '';
  $('form').scrollTop = 0;
}
window.addEventListener('hashchange', showScreen);
showScreen();

/* 저장: 기본값과 등록 기록(화면에는 보이지 않고 같은 상품명을 안내할 때 쓴다). 앱에서는 app.py가 파일로, 브라우저에서는 localStorage에 저장한다. */
const keepFields = document.querySelectorAll('[data-keep]');
let store = {};
try { store = JSON.parse(localStorage.getItem('store')) ?? {}; } catch {}
async function save(key, value) {
  store[key] = value;
  try {
    if (window.pywebview) await window.pywebview.api.save(key, value);
    else localStorage.setItem('store', JSON.stringify(store));
    return true;
  } catch { return false; }
}
function applyStore() {
  const saved = store.defaults ?? {};
  keepFields.forEach(el => { if (saved[el.id] != null) el.value = saved[el.id]; });
  update();
}
async function startApp() {
  store = await window.pywebview.api.load();
  applyStore();
  $('naverBox').hidden = false;
  if (await window.pywebview.api.connection()) loadNaver();
  else $('openConnect').hidden = false;
}
// 화면 파일을 불러오는 동안 app.py와 먼저 연결됐을 수 있다.
if (window.pywebview?.api?.load) startApp();
else window.addEventListener('pywebviewready', startApp);

// 아직 목록을 받지 못한 카테고리와 출고지·반품지는 빈 값으로 덮어쓰지 않는다.
const saveDefaults = () => save('defaults', Object.fromEntries([...keepFields].map(k =>
  [k.id, k.tagName === 'SELECT' && !k.options.length ? store.defaults?.[k.id] : k.value])));

async function saveFixed() {
  $('saveResult').textContent = await saveDefaults() ? '저장했습니다.' : '저장하지 못했습니다. 앱을 다시 열고 시도해 주세요.';
}

/* 입력 읽기 */
function readForm() {
  const p = { ...state };
  TEXTS.forEach(id => { p[id] = $(id).value.trim(); });
  NUMBERS.forEach(id => { p[id] = toNumber($(id).value); });
  p.companyName = $('deliveryCompany').selectedOptions[0].text;
  p.connected = categories.length > 0;
  p.categoryName = categories.find(c => c.id === p.categoryId)?.name ?? '';
  return p;
}

/* 옵션, 실측, 색상별 사진 */
function addOptions(kind) {
  const input = $(kind === 'colors' ? 'colorInput' : 'sizeInput');
  let values = input.value.split(',').map(v => v.trim()).filter(Boolean);
  if (kind === 'colors') values = values.map(colorLabel);
  input.value = '';
  if (!values.length) return;
  $('colorInput').removeAttribute('aria-invalid');
  state[kind] = [...new Set([...state[kind], ...values])];
  renderOptions();
}
function renderOptions() {
  for (const kind of ['colors', 'sizes']) {
    $(kind + 'Chips').innerHTML = state[kind].map((v, i) =>
      `<span class="chip">${esc(v)}<button type="button" data-remove="${kind}" data-i="${i}" aria-label="${esc(v)} 삭제">✕</button></span>`).join('');
  }
  const combos = combosOf(state);
  $('comboBox').hidden = !combos.length;
  $('comboTable').innerHTML = `<table class="grid"><tr><th>옵션</th><th>재고</th><th>추가 금액</th><th>판매</th></tr>${combos.map((c, i) => {
    const label = esc([c.color, c.size].filter(Boolean).join(' / '));
    return `<tr><td>${label}</td>
      <td><input type="number" min="0" id="combo-${i}-stock" data-combo="stock" data-i="${i}" value="${c.stock ?? ''}" aria-label="${label} 재고"></td>
      <td><input type="number" step="10" id="combo-${i}-price" data-combo="price" data-i="${i}" value="${c.price ?? ''}" aria-label="${label} 추가 금액"></td>
      <td><input type="checkbox" id="combo-${i}-usable" data-combo="usable" data-i="${i}" ${c.usable ? 'checked' : ''} aria-label="${label} 판매"></td></tr>`;
  }).join('')}</table>`;

  renderMeasures();
  renderPhotos();
  update();
}
// 실측 칸은 카테고리에 따라 다르다. (하의는 허리와 총장)
function renderMeasures() {
  const measures = measuresOf(readForm());
  $('measureBox').hidden = !state.sizes.length;
  $('measureTable').innerHTML = `<table class="grid"><tr><th>사이즈</th>${measures.map(m => `<th>${m[1]}</th>`).join('')}</tr>${measuredSizes(state).map((s, i) =>
    `<tr><td>${esc(s)}</td>${measures.map(([k, label]) =>
      `<td><input type="number" min="0" step="0.1" id="measure-${i}-${k}" data-measure="${k}" data-i="${i}" value="${state.measures[s]?.[k] ?? ''}" aria-label="${esc(s)} ${label}"></td>`).join('')}</tr>`).join('')}</table>`;
}
const thumb = (img, attrs) => `<span><img src="${img.url}" alt="${esc(img.name)}"><button type="button" ${attrs} aria-label="${esc(img.name)} 삭제">✕</button></span>`;
function renderPhotos() {
  $('mainThumb').innerHTML = state.mainImage ? thumb(state.mainImage, 'data-unimage="main"') : '';
  $('extraThumb').innerHTML = state.extraImages.map((img, i) => thumb(img, `data-unimage="extra" data-i="${i}"`)).join('');
  $('photoBox').innerHTML = state.colors.map((c, ci) => `<label class="f"><span>${esc(c)} 사진</span>
    <input type="file" accept=".jpg,.jpeg,.png,.gif,.bmp" multiple data-photo="${ci}"></label>
    <div class="thumbs" style="margin-bottom:12px">${(state.photos[c] || []).map((img, i) => thumb(img, `data-unimage="photo" data-color="${ci}" data-i="${i}"`)).join('')}</div>`).join('');
}
// 네이버는 확장자가 아니라 실제 파일 내용으로 형식을 확인한다.
async function isImage(file) {
  const b = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return ['255,216,255', '137,80,78,71', '71,73,70,56', '66,77'].some(head => b.join().startsWith(head));
}
async function readImages(input) {
  const all = [...input.files];
  const checks = await Promise.all(all.map(isImage));
  const ok = all.filter((f, i) => checks[i] && f.size < 9.9e6); // 네이버는 요청당 10MB 미만만 받는다.
  input.value = '';
  if (ok.length < all.length) showErrors([{ field: input.id, msg: '10MB보다 작은 JPG, PNG, GIF, BMP 이미지만 넣을 수 있습니다. 이름만 바뀐 파일이면 다시 저장해 주세요.' }]);
  return ok.map(f => ({ name: f.name, file: f, url: URL.createObjectURL(f) }));
}

/* 상품 페이지 미리보기: 입력값을 preview.html로 보낸다. 처음 열릴 때 놓친 값은 load에서 다시 보낸다. */
const renderPreview = p => $('preview').contentWindow.postMessage(p, '*');
$('preview').addEventListener('load', () => update());

function update() {
  $('name').value = suggestName({ brand: $('brand').value.trim(), title: $('title').value.trim(), styleNo: $('styleNo').value.trim() });
  const p = readForm();
  $('discountBox').hidden = p.discountType === 'NONE';
  $('baseFeeBox').hidden = p.deliveryFeeType === 'FREE';
  $('freeOverBox').hidden = p.deliveryFeeType !== 'CONDITIONAL_FREE';
  $('originBox').hidden = !['02', '04'].includes(p.originCode);
  $('originLabel').textContent = p.originCode === '02' ? '수입사 (필수)' : '원산지 내용 (필수)';
  $('materialResult').textContent = materialsOf(p) ? materialText(p) : '';
  const price = finalPrice(p);
  $('priceResult').textContent = p.discountType !== 'NONE' && p.salePrice && p.discountValue > 0 && price > 0 ? `할인된 가격: ${won(price)}` : '';
  const standard = standardOptions(p);
  $('optionStyle').textContent = standard.reason ? `상품 페이지에 선택 상자로 나옵니다. ${standard.reason}` : '상품 페이지에 색상 동그라미와 사이즈 버튼으로 나옵니다. 색상마다 보일 동그라미를 확인해 주세요. 이름은 위에 쓴 대로 나옵니다.';
  renderNaverColors(standard);
  renderPreview(p);
}
// 입력할 때마다 불리므로, 달라졌을 때만 다시 그려 고르던 칸을 잃지 않게 한다.
let naverColorsHtml = '';
function renderNaverColors({ palette, colors }) {
  const html = !palette ? '' : `<table class="grid"><tr><th>색상</th><th>동그라미</th><th>네이버 색상</th></tr>${colors.map((v, i) =>
    `<tr><td>${esc(state.colors[i])}</td><td><span class="dot" style="background:${esc(dotColor(v))}"></span></td><td><select id="naverColor-${i}" data-naver-color="${i}" aria-label="${esc(state.colors[i])}의 네이버 색상">
      <option value="">선택해 주세요</option>${palette.map(o => `<option value="${o.id}" ${o === v ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></td></tr>`).join('')}</table>`;
  if (html !== naverColorsHtml) $('naverColors').innerHTML = naverColorsHtml = html;
}

/* 네이버에서 받은 목록: 카테고리, 출고지·반품지, 상품 속성 */
async function loadNaver() {
  const api = window.pywebview.api;
  $('naverStatus').textContent = '네이버 정보를 불러오는 중…';
  const [cats, books] = await Promise.all([api.categories(), api.addresses()]);
  const failed = [cats, books].find(r => !r.ok);
  $('naverStatus').textContent = failed ? failed.message : '네이버 연결됨';
  // 등록되어 있으면 삭제 버튼을 보인다. 연결에 실패했으면 저장된 값으로 다시 시도할 수 있게 한다.
  $('deleteConnect').hidden = false;
  $('openConnect').hidden = !failed;
  $('openConnect').textContent = '다시 연결';
  if (failed) return;
  categories = cats.data;
  const women = categories.filter(c => c.name.startsWith(CATEGORY_ROOT));
  $('categoryId').innerHTML = '<option value="">선택해 주세요</option>' + women.map(c =>
    `<option value="${esc(c.id)}">${esc(c.name.slice(CATEGORY_ROOT.length).replaceAll('>', ' > '))}</option>`).join('');
  if (women.some(c => c.id === store.defaults?.categoryId)) $('categoryId').value = store.defaults.categoryId;
  for (const [id, list] of [['releaseAddress', books.data.release], ['refundAddress', books.data.refund]]) {
    $(id).innerHTML = list.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
    if (list.some(a => String(a.id) === store.defaults?.[id])) $(id).value = store.defaults[id];
  }
  $('addressBox').hidden = false;
  $('categoryHint').hidden = true;
  $('mode').hidden = true;
  $('register').textContent = '네이버에 등록 (전시 중지)';
  update();
  loadAttributes();
}
async function loadAttributes() {
  const { categoryId, categoryName } = readForm();
  renderMeasures();
  const chosen = new Set(state.attributes.flatMap(a => a.values.filter(v => v.selected).map(v => v.id)));
  state.attributes = [];
  state.standard = null;
  state.categoryBlocked = null;
  let hint = '카테고리를 고르면 속성이 나옵니다.';
  if (categoryName) {
    renderAttributes('속성을 불러오는 중…');
    const result = await window.pywebview.api.category(categoryId);
    if ($('categoryId').value.trim() !== categoryId) return; // 그사이 다른 카테고리를 골랐다.
    if (result.ok) {
      state.attributes = result.data.attributes;
      state.standard = result.data.standard;
      state.categoryBlocked = result.data.blocked;
      state.attributes.forEach(a => a.values.forEach(v => { v.selected = chosen.has(v.id); }));
      applyMallMaterials();
      hint = state.attributes.length ? '구매자가 검색할 때 쓰입니다. 해당하는 것만 고르세요.' : '이 카테고리에는 고를 속성이 없습니다.';
    } else hint = result.message;
  }
  renderAttributes(hint);
  update();
}
function renderAttributes(hint) {
  $('attributeHint').textContent = hint;
  $('attributeBox').innerHTML = state.attributes.map((a, i) => a.multi
    ? `<strong id="attr-${i}">${esc(a.name)}${a.max ? ` (최대 ${a.max}개)` : ''}</strong><div class="checks" role="group" aria-labelledby="attr-${i}">${a.values.map((v, n) =>
      `<label><input type="checkbox" data-attr="${i}" data-value="${n}" ${v.selected ? 'checked' : ''}>${esc(v.name)}</label>`).join('')}</div>`
    : `<label class="f"><span>${esc(a.name)}</span><select data-attr="${i}"><option value="">선택 안 함</option>${a.values.map((v, n) =>
      `<option value="${n}" ${v.selected ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>`).join('');
  state.attributes.forEach((a, i) => limitChecks(i));
  renderMaterials();
}
// 주요소재에서 고른 소재마다 비율 칸을 만든다. 고를 수 없으면 직접 입력칸을 보인다.
function renderMaterials() {
  const materials = materialsOf(state);
  $('materialBox').hidden = !materials;
  $('materialInput').hidden = !!materials;
  $('materialTable').innerHTML = materials?.length ? `<table class="grid"><tr><th>표시</th><th>소재</th><th>비율 (%)</th></tr>${materials.map((m, i) =>
    `<tr><td><input type="checkbox" data-use="${i}" ${m.used ? 'checked' : ''} aria-label="${esc(m.name)} 상세정보에 표시"></td><td>${esc(m.name)}</td><td><input type="number" min="0" max="100" step="0.1" id="material-${i}" data-material="${i}" value="${m.percent ?? ''}" aria-label="${esc(m.name)} 비율"></td></tr>`).join('')}</table>` : '';
}
// 최대 개수를 고르면 나머지를 고를 수 없게 한다.
function limitChecks(i) {
  const a = state.attributes[i];
  const full = a.multi && a.max && a.values.filter(v => v.selected).length >= a.max;
  document.querySelectorAll(`input[data-attr="${i}"]`).forEach(el => { el.disabled = full && !el.checked; });
}

/* IDF MALL: 품번으로 찾은 정보를 상품등록에서 직접 입력하는 칸에 그대로 넣는다. 통신은 idf.py가 한다. */
let mall = null; // 검색해서 찾은 상품
// 주요소재는 카테고리를 골라야 나오므로, 속성을 새로 받을 때마다 가져온 소재를 다시 고른다.
function applyMallMaterials() {
  const attribute = state.attributes.find(a => a.name === '주요소재');
  if (!state.mallMaterials || !attribute) return;
  const { selected, more, percents } = matchMaterials(state.mallMaterials, attribute);
  attribute.values.forEach(v => { v.selected = selected.includes(v.name); });
  state.moreMaterials = more;
  Object.assign(state.percents, percents);
}
async function searchMall() {
  if ($('idfSearch').disabled) return;
  $('idfSearch').disabled = true;
  $('idfResult').hidden = true;
  $('idfStatus').textContent = '검색하는 중…';
  try {
    const result = await window.pywebview.api.idf_search($('idfCode').value);
    mall = result.data;
    $('idfStatus').textContent = !result.ok ? result.message : mall ? '상품을 찾았습니다. 맞는 상품인지 확인해 주세요.' : 'IDF MALL에 이 품번의 상품이 없습니다. 품번을 확인해 주세요.';
    if (mall) {
      $('idfInfo').innerHTML = infoTable([['상품 이름', mall.title], ['품번', mall.code], ['정상가', won(mall.price)], ['색상', mall.colors.map(c => c.name).join(', ')],
        ['사이즈', mall.sizes.join(', ')], ['소재 (겉감)', mall.materials.map(m => `${m.name} ${m.percent ? `${m.percent}%` : ''}`).join(', ')]]);
      $('idfResult').hidden = false;
    }
  } catch { $('idfStatus').textContent = '검색하지 못했습니다. 앱을 다시 열고 시도해 주세요.'; }
  $('idfSearch').disabled = false;
}
async function mallImage(path) {
  const result = await window.pywebview.api.idf_photo(path);
  if (!result.ok) return null;
  const bytes = Uint8Array.from(atob(result.data.split(',')[1]), c => c.charCodeAt(0));
  const file = new File([bytes], path.split('/').pop());
  return await isImage(file) && file.size < 9.9e6 ? { name: file.name, file, url: URL.createObjectURL(file) } : null;
}
async function loadMallPhotos() {
  const m = mall, form = $('form');
  const paths = [...new Set([m.mainImage, ...m.extraImages, ...m.colors.flatMap(c => c.photos), m.sizeImage].filter(Boolean))];
  const images = {};
  form.inert = true; // 사진을 받는 동안 다른 상품을 검색하지 않게 한다.
  try {
    for (const [i, path] of paths.entries()) {
      $('idfStatus').textContent = `사진 가져오는 중 (${i + 1}/${paths.length})`;
      images[path] = await mallImage(path);
    }
  } catch {
    $('idfStatus').textContent = '사진을 가져오지 못했습니다. 앱을 다시 열고 시도해 주세요.';
    return;
  } finally { form.inert = false; }
  picks = { mall: m, images, missing: paths.filter(path => !images[path]).length, main: null, lists: { extra: [], ...m.colors.map(() => []) } };
  $('idfStatus').textContent = '사진을 가져왔습니다.';
  renderPicks(paths.filter(path => images[path] && path !== m.sizeImage));
  location.hash = 'pick-main';
}

/* 사진 고르기: 추가 이미지는 picks.lists.extra, 색상별 사진은 picks.lists[색상 순번]에 고른 순서대로 주소를 담는다. */
function renderPicks(paths) {
  const { mall: m, images, missing } = picks;
  const picture = path => `<img src="${images[path].url}" alt="${esc(images[path].name)}">`;
  $('allPhotos').innerHTML = paths.map(path => `<div class="photo">${picture(path)}<div class="photo-buttons">
    <button class="btn" type="button" data-pick="main" data-path="${esc(path)}">대표</button>
    <button class="btn" type="button" data-pick="toggle" data-list="extra" data-path="${esc(path)}">추가 <b></b></button></div></div>`).join('');
  $('colorPhotos').innerHTML = m.colors.map((c, i) => {
    const photos = c.photos.filter(path => images[path]);
    return `<details class="section" open><summary>${esc(c.name)} (<span data-count="${i}">0</span>/${photos.length}장)</summary>
      ${photos.length ? `<div class="picked"><div class="strip" data-strip="${i}"></div></div>
      <div class="photos">${photos.map(path => `<button class="photo" type="button" data-pick="toggle" data-list="${i}" data-path="${esc(path)}">${picture(path)}<b></b></button>`).join('')}</div>`
        : '<p class="hint">IDF MALL에서 가져온 사진이 없습니다. 상품등록 화면에서 직접 넣을 수 있습니다.</p>'}</details>`;
  }).join('');
  $('pickStatus').textContent = missing ? `가져오지 못한 사진이 ${missing}장 있습니다.` : '';
  updatePicks();
}
// 사진 목록은 그대로 두고 고른 표시만 바꾼다. 다시 그리면 스크롤과 초점이 사라진다.
function updatePicks() {
  const { images, main, lists } = picks;
  $('pickedMain').innerHTML = main ? `<span class="picked-item"><img src="${images[main].url}" alt="${esc(images[main].name)}"></span>` : '<p class="hint">아래에서 대표를 눌러 주세요.</p>';
  document.querySelectorAll('[data-strip]').forEach(strip => {
    const key = strip.dataset.strip, list = lists[key];
    strip.innerHTML = list.map((path, i) => {
      const button = (step, text, label, off) => `<button type="button" data-pick="${step ? 'move' : 'toggle'}" data-list="${key}" data-path="${esc(path)}" data-step="${step}" ${off ? 'disabled' : ''} aria-label="${i + 1}번째 사진 ${label}">${text}</button>`;
      return `<span class="picked-item" draggable="true" data-i="${i}"><img src="${images[path].url}" alt="${esc(images[path].name)}" draggable="false"><b>${i + 1}</b>
        <span>${button(-1, '◀', '앞으로', !i)}${button(0, '✕', '빼기')}${button(1, '▶', '뒤로', i === list.length - 1)}</span></span>`;
    }).join('') || '<p class="hint">고른 사진이 없습니다.</p>';
  });
  document.querySelectorAll('[data-count]').forEach(el => { el.textContent = lists[el.dataset.count].length; });
  document.querySelectorAll('.photo[data-pick], .photo [data-pick]').forEach(el => {
    const { pick, list, path } = el.dataset;
    const order = pick === 'main' ? Number(path === main) : lists[list].indexOf(path) + 1;
    el.setAttribute('aria-pressed', order > 0);
    if (pick === 'toggle') el.querySelector('b').textContent = order || '';
    el.disabled = list === 'extra' && !order && (path === main || lists.extra.length >= 9); // 네이버는 추가 이미지를 9장까지 받는다.
  });
}
function pickPhoto({ pick, list, path, step }) {
  const { lists } = picks, i = lists[list]?.indexOf(path);
  if (pick === 'main') {
    picks.main = picks.main === path ? null : path;
    lists.extra = lists.extra.filter(x => x !== path); // 같은 사진이 대표와 추가에 함께 들어가지 않게 한다.
    $('pickStatus').textContent = '';
  }
  if (pick === 'toggle') lists[list] = i < 0 ? [...lists[list], path] : lists[list].filter(x => x !== path);
  if (pick === 'move') lists[list] = moveItem(lists[list], i, i + Number(step));
  updatePicks();
  // 키보드로 계속 옮길 수 있게, 다시 그린 버튼에 초점을 돌려준다.
  if (pick === 'move') {
    const buttons = [...document.querySelectorAll(`[data-strip="${list}"] [data-pick="move"]`)].filter(el => el.dataset.path === path && !el.disabled);
    (buttons.find(el => el.dataset.step === step) ?? buttons[0])?.focus();
  }
}
function finishMain() {
  if (!picks.main && $('allPhotos').children.length) { $('pickStatus').textContent = '대표 이미지를 골라 주세요.'; return; }
  location.hash = 'pick-color';
}
function fillFromMall() {
  if ((state.mainImage || state.colors.length || $('title').value.trim()) && !confirm('입력하던 상품 정보를 지우고 이 상품으로 채울까요?')) return;
  const { mall: m, images, missing, main, lists } = picks;
  const take = list => list.map(path => images[path]);
  Object.assign(state, {
    mainImage: images[main] ?? null, extraImages: take(lists.extra), colors: m.colors.map(c => c.name), sizes: m.sizes, combos: {}, naverColors: Object.create(null),
    measures: Object.create(null), photos: Object.assign(Object.create(null), Object.fromEntries(m.colors.map((c, i) => [c.name, take(lists[i])]))),
    percents: Object.create(null), excluded: Object.create(null), mallMaterials: m.materials, moreMaterials: [],
  });
  $('title').value = m.title;
  $('styleNo').value = m.code;
  $('salePrice').value = m.price;
  $('colorInput').value = $('sizeInput').value = $('bulkStock').value = '';
  $('material').value = m.materials.length ? `겉감 / ${m.materials.map(x => `${x.name}${x.percent ? `${x.percent}%` : ''}`).join(' ')}` : '';
  $('sizeGuide').innerHTML = images[m.sizeImage] ? `<img class="size-guide" src="${images[m.sizeImage].url}" alt="IDF MALL의 실측표. 아래 칸에 옮겨 적어 주세요.">` : '';
  state.attributes.forEach(a => a.values.forEach(v => { v.selected = false; })); // 앞 상품에서 고른 속성을 남기지 않는다.
  applyMallMaterials();
  renderAttributes($('attributeHint').textContent);
  renderOptions();
  showErrors([]);
  $('done').hidden = true;
  const noPhoto = m.colors.filter(c => !state.photos[c.name].length).map(c => c.name);
  $('mallNote').textContent = ['IDF MALL의 정보로 채웠습니다. 카테고리와 상품 속성, 재고, 실측은 직접 입력해 주세요.',
    missing && `가져오지 못한 사진이 ${missing}장 있습니다.`, noPhoto.length && `사진을 넣지 않은 색상: ${noPhoto.join(', ')}`].filter(Boolean).join(' ');
  $('mallNote').hidden = false;
  location.hash = 'register';
}

/* 오류 표시 */
const isFixed = id => $(id)?.closest('[data-on]')?.dataset.on === 'fixed';
// 접어 둔 구역 안의 칸은 보이지 않으므로 펼친다.
function openSection(id) {
  const section = $(id)?.closest('.section');
  if (section) section.open = true;
}
function showErrors(errors) {
  document.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
  errors.forEach(e => {
    $(e.field)?.setAttribute('aria-invalid', 'true');
    openSection(e.field);
  });
  $('errors').hidden = !errors.length;
  $('errors').innerHTML = errors.length ? `<strong>고칠 항목 ${errors.length}개</strong><ul>${errors.map(e =>
    `<li><button type="button" data-goto="${e.field}">${esc(e.msg)}${isFixed(e.field) ? ' (고정 정보 수정)' : ''}</button></li>`).join('')}</ul>` : '';
}

/* 이벤트 */
$('form').addEventListener('input', e => {
  const el = e.target, d = el.dataset;
  if (el.type === 'file' || ['colorInput', 'sizeInput', 'bulkStock', 'idfCode'].includes(el.id)) return;
  if (d.combo) {
    const c = combosOf(state)[d.i], key = comboKey(c.color, c.size);
    state.combos[key] = { ...state.combos[key], [d.combo]: d.combo === 'usable' ? el.checked : toNumber(el.value) };
  }
  if (d.attr) {
    const a = state.attributes[d.attr];
    if (a.multi) a.values[d.value].selected = el.checked;
    else a.values.forEach((v, n) => { v.selected = String(n) === el.value; });
    limitChecks(d.attr);
    renderMaterials();
  }
  if (d.use) state.excluded[materialsOf(state)[d.use].name] = !el.checked;
  if (d.material) state.percents[materialsOf(state)[d.material].name] = toNumber(el.value);
  if (d.naverColor) state.naverColors[state.colors[d.naverColor]] = Number(el.value);
  if (d.measure) {
    const size = measuredSizes(state)[d.i];
    state.measures[size] = { ...state.measures[size], [d.measure]: toNumber(el.value) };
  }
  el.removeAttribute('aria-invalid');
  update();
});
$('form').addEventListener('change', async e => {
  const el = e.target;
  // 할인율 50이 할인 금액 50원으로 넘어가지 않게, 종류를 바꾸면 값을 새로 채운다.
  if (el.id === 'discountType') { $('discountValue').value = el.value === 'PERCENT' ? 50 : ''; update(); }
  if (el.id === 'categoryId' && categories.length) loadAttributes();
  if ('keep' in el.dataset) saveFixed();
  if (el.type !== 'file' || !el.files.length) return;
  const color = state.colors[el.dataset.photo];
  const images = await readImages(el);
  if (!images.length) return;
  if (el.id === 'mainImage') state.mainImage = images[0];
  else if (el.id === 'extraImages') state.extraImages = [...state.extraImages, ...images];
  else { state.photos[color] = [...(state.photos[color] || []), ...images]; }
  renderPhotos();
  update();
});
$('form').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  if (e.isComposing) return;
  e.preventDefault(); // 입력 중 Enter로 등록 창이 열리지 않게 한다.
  if (e.target.id === 'idfCode') searchMall();
  if (e.target.id === 'colorInput') addOptions('colors');
  if (e.target.id === 'sizeInput') addOptions('sizes');
  if (e.target.id === 'bulkStock') $('fillStock').click();
});
$('form').addEventListener('click', e => {
  const el = e.target.closest('button');
  if (!el) return;
  const d = el.dataset;
  if (d.add) { addOptions(d.add); $(d.add === 'colors' ? 'colorInput' : 'sizeInput').focus(); }
  if (d.remove) { state[d.remove] = state[d.remove].filter((_, i) => i !== Number(d.i)); renderOptions(); }
  if (d.unimage) {
    const i = Number(d.i);
    if (d.unimage === 'main') state.mainImage = null;
    if (d.unimage === 'extra') state.extraImages = state.extraImages.filter((_, n) => n !== i);
    if (d.unimage === 'photo') { const c = state.colors[d.color]; state.photos[c] = state.photos[c].filter((_, n) => n !== i); }
    renderPhotos();
    update();
  }
  if (isFixed(d.goto)) { location.hash = 'fixed'; showScreen(); }
  if (d.goto) { openSection(d.goto); $(d.goto)?.focus(); $(d.goto)?.scrollIntoView({ block: 'center' }); }
  if (el.id === 'idfSearch') searchMall();
  if (el.id === 'idfPick') loadMallPhotos();
  if (d.pick) pickPhoto(d);
  if (el.id === 'pickNext') finishMain();
  if (el.id === 'pickDone') fillFromMall();
  if (el.id === 'saveFixed') saveFixed();
  if (el.id === 'newProduct') location.reload();
});
// 고른 사진을 끌어서 순서를 바꾼다. 같은 목록 안에서만 옮길 수 있다.
let dragged = null;
const clearDrop = () => document.querySelectorAll('.drop').forEach(el => el.classList.remove('drop'));
$('form').addEventListener('dragstart', e => {
  const item = e.target.closest?.('.picked-item[draggable]');
  if (!item) return;
  dragged = { list: item.parentElement.dataset.strip, i: Number(item.dataset.i) };
  e.dataTransfer.effectAllowed = 'move';
});
$('form').addEventListener('dragover', e => {
  clearDrop();
  if (!dragged || e.target.closest('[data-strip]')?.dataset.strip !== dragged.list) return;
  e.preventDefault();
  e.target.closest('.picked-item')?.classList.add('drop');
});
$('form').addEventListener('drop', e => {
  if (!dragged || e.target.closest('[data-strip]')?.dataset.strip !== dragged.list) return;
  e.preventDefault();
  const list = picks.lists[dragged.list], item = e.target.closest('.picked-item');
  picks.lists[dragged.list] = moveItem(list, dragged.i, item ? Number(item.dataset.i) : list.length - 1);
  updatePicks();
});
$('form').addEventListener('dragend', () => { dragged = null; clearDrop(); });
$('restart').addEventListener('click', () => {
  if (confirm('입력한 내용을 지우고 처음부터 다시 시작할까요?\n고정 정보는 그대로 남습니다.')) location.reload();
});
$('fillStock').addEventListener('click', () => {
  const stock = toNumber($('bulkStock').value);
  if (stock === null) return;
  combosOf(state).forEach(c => { const key = comboKey(c.color, c.size); state.combos[key] = { ...state.combos[key], stock }; });
  renderOptions();
});
let pending = null;
$('form').addEventListener('submit', e => {
  e.preventDefault();
  addOptions('colors'); // 추가 버튼을 누르지 않고 남겨 둔 글자도 반영한다.
  addOptions('sizes');
  update();
  $('done').hidden = true;
  const p = readForm(), errors = validate(p);
  showErrors(errors);
  if (errors.length) {
    $('errors').focus();
    if (p.connected && p.categoryName && p.categoryBlocked === null) loadAttributes(); // 불러오지 못했으면 다시 시도한다.
    return;
  }
  pending = p;
  const same = (store.history ?? []).some(h => h.name === p.name);
  const combos = combosOf(p).filter(c => c.usable);
  const photos = p.colors.reduce((n, c) => n + (p.photos[c] || []).length, 0);
  $('summary').innerHTML = `${same ? '<p class="warn">같은 상품명으로 등록한 기록이 있습니다. 중복이 아닌지 확인해 주세요.</p>' : ''}
    ${infoTable([['상품명', p.name], ['카테고리', p.categoryName || '선택 안 함 (네이버 연결 전)'], ['판매 가격', `${won(finalPrice(p))}${p.discountType === 'NONE' ? '' : ` (정상가 ${won(p.salePrice)})`}`],
      ['옵션', `${combos.length}개, 재고 합계 ${combos.reduce((n, c) => n + c.stock, 0).toLocaleString('ko-KR')}개`],
      ['이미지', `대표 1장, 추가 ${p.extraImages.length}장, 상세설명 ${photos}장`], ['전시 상태', '전시 중지 (구매자에게 보이지 않음)']])}<br>`;
  $('registerResult').textContent = '';
  $('register').disabled = false;
  $('payload').textContent = JSON.stringify(buildPayload(p, img => `[업로드 후 받을 주소] ${img.name}`), null, 2);
  $('confirm').showModal();
});
$('cancel').addEventListener('click', () => $('confirm').close());
// 기록을 남기고, 나중에 결과를 고칠 수 있게 그 기록을 돌려준다.
async function record(result) {
  const entry = { date: new Date().toLocaleString('ko-KR'), name: pending.name, result };
  await save('history', [entry, ...(store.history ?? [])].slice(0, 100));
  return entry;
}
function finish(html) {
  $('confirm').close();
  $('done').innerHTML = `<p style="margin:0 0 8px">${html}</p><button class="btn" type="button" id="newProduct">새 상품 입력</button>`;
  $('done').hidden = false;
  $('done').scrollIntoView({ block: 'center' });
}
const readFile = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
// 등록하지 못한 이유도 등록 전 검사와 같은 상자에 보여 준다.
function reject(errors) {
  $('confirm').close();
  showErrors(errors);
  $('errors').scrollIntoView({ block: 'center' });
  $('errors').focus();
}
// 실패하면 이유를 담은 오류를 던진다. 이미 올린 사진은 다시 올리지 않는다.
async function uploadImages(p, say) {
  const images = [p.mainImage, ...p.extraImages, ...p.colors.flatMap(c => p.photos[c] || [])];
  for (const [i, img] of images.entries()) {
    if (img.uploaded) continue;
    say(`사진 올리는 중 (${i + 1}/${images.length})`);
    const result = await window.pywebview.api.upload(await readFile(img.file));
    if (!result.ok) throw Object.assign(new Error(`사진 ${img.name}: ${result.message}`), { field: img === p.mainImage ? 'mainImage' : '' });
    img.uploaded = result.data;
  }
}
let busy = false;
$('confirm').addEventListener('cancel', e => { if (busy) e.preventDefault(); }); // 등록 중에는 Esc로 닫지 않는다.
$('register').addEventListener('click', async () => {
  if (busy) return;
  if (!pending.connected) {
    await record('모의 등록');
    finish('<strong>모의 등록을 마쳤습니다.</strong> 네이버에는 아무것도 보내지 않았습니다.');
    return;
  }
  const say = text => { $('registerResult').textContent = text; };
  busy = $('register').disabled = $('cancel').disabled = true;
  let entry = null, retry = true;
  try {
    await uploadImages(pending, say);
    say('상품 등록 중…');
    // 도중에 앱이 꺼져도 확인할 수 있게 먼저 기록한다.
    entry = await record('요청함 · 스마트스토어센터에서 등록 여부 확인 필요');
    const result = await window.pywebview.api.register(buildPayload(pending, img => img.uploaded));
    if (result.ok) {
      const no = result.data.smartstoreChannelProductNo ?? result.data.originProductNo;
      entry.result = `등록됨 (전시 중지) · 상품번호 ${no}`;
      finish(`<strong>네이버에 등록했습니다. 상품번호 ${esc(no)}</strong><br>전시 중지 상태라 구매자에게 보이지 않습니다. 스마트스토어센터의 상품 목록에서 확인해 주세요.`);
    } else if (result.unknown) {
      retry = false;
      say(`${result.message}\n등록됐을 수도 있습니다. 다시 누르지 말고 스마트스토어센터의 상품 목록을 먼저 확인해 주세요.`);
    } else {
      entry.result = `실패 · ${result.message}`;
      reject(result.errors.length ? result.errors.map(e => ({ field: naverField(e.name), msg: e.message })) : [{ field: '', msg: result.message }]);
    }
  } catch (error) {
    retry = !entry; // 등록 요청을 보낸 뒤의 오류라면 결과를 알 수 없다.
    if (entry) say('결과를 확인하지 못했습니다. 스마트스토어센터의 상품 목록에서 등록 여부를 먼저 확인해 주세요.');
    else reject([{ field: error.field ?? '', msg: error.message }]);
  }
  if (entry) await save('history', store.history);
  busy = $('cancel').disabled = false;
  $('register').disabled = !retry;
});

/* 네이버 연결: 앱에서만 쓴다. 통신은 naver.py가 한다. */
$('openConnect').addEventListener('click', async () => {
  $('connectResult').textContent = '';
  const id = await window.pywebview.api.connection();
  $('connectSaved').textContent = id ? `저장된 애플리케이션 ID: ${id}. 칸을 비워 두면 저장된 값으로 확인합니다.` : '커머스API센터의 애플리케이션 정보를 입력해 주세요.';
  $('connect').showModal();
});
$('deleteConnect').addEventListener('click', async () => {
  if (!confirm('이 PC에 저장된 네이버 API 정보를 삭제할까요?\n다시 연결하려면 애플리케이션 ID와 시크릿을 새로 입력해야 합니다.\n상품등록 화면에 입력하던 내용도 지워집니다.')) return;
  try {
    await window.pywebview.api.disconnect();
    location.reload();
  } catch {
    $('naverStatus').textContent = '네이버 API 정보를 삭제하지 못했습니다. 앱을 다시 열고 시도해 주세요.';
  }
});
$('connectClose').addEventListener('click', () => $('connect').close());
$('connect').addEventListener('close', () => { $('clientId').value = $('clientSecret').value = ''; });
$('connectForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('connectSubmit').disabled = true;
  $('connectResult').textContent = '확인하는 중입니다…';
  try {
    const result = await window.pywebview.api.connect($('clientId').value, $('clientSecret').value);
    $('connectResult').textContent = result.message;
    if (result.ok) { $('clientId').value = $('clientSecret').value = ''; loadNaver(); }
  } catch {
    $('connectResult').textContent = '연결을 확인하지 못했습니다. 앱을 다시 열고 시도해 주세요.';
  }
  $('connectSubmit').disabled = false;
});

renderOptions();
renderAttributes('네이버에 연결하면 카테고리에 맞는 속성을 고를 수 있습니다.');
applyStore();
