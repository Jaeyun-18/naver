# 스마트스토어 상품 등록 앱

폼에 상품 정보를 입력하고 버튼을 누르면 네이버 스마트스토어에 상품을 등록하는 Windows 앱. 판매 상품은 의류이고, 재윤이 VS Code에서 개발한다.

## 작업을 시작하고 끝낼 때

1. 시작할 때 `docs/PRD.md`(무엇을 만드는지)와 `docs/progress.md`(어디까지 했는지)를 읽는다.
2. `docs/PRD.md`에 없는 기능은 만들지 않는다. 필요해 보이면 먼저 제안한다.
3. 끝날 때 `docs/progress.md`에 완료한 일, 다음 할 일, 새로 결정한 내용을 적는다.

사용자와는 한국어로 대화하고, 화면 문구도 한국어로 쓴다.

## 사용할 스킬

| 스킬 | 언제 쓰나 |
|---|---|
| `karpathy-guidelines` | 코드를 쓰거나 고치거나 검토하는 모든 작업 |
| `ponytail` (기본 `full` 단계) | 구현 방법을 고를 때. 가장 작은 변경으로 끝낸다 |
| `ui-ux-pro-max` | 화면을 새로 만들거나 바꿀 때만. 네이버 연결 작업에는 쓰지 않는다 |

스킬이 설치되어 있지 않으면 사용자에게 알리고, 아래 규칙만으로 진행한다.

### Karpathy 지침의 네 가지 규칙

1. **먼저 생각하기:** 가정을 밝힌다. 해석이 여러 개이거나 불분명하면 고르기 전에 묻는다.
2. **단순하게 짜기:** 요청한 것만 해결하는 최소한의 코드를 쓴다. 나중을 위한 옵션이나 추상화를 넣지 않는다.
3. **요청한 것만 고치기:** 관련 없는 코드, 주석, 서식은 건드리지 않는다. 문제를 발견하면 고치지 말고 알린다.
4. **검증하기:** 성공 기준을 먼저 정하고, 테스트나 실행으로 확인한 뒤 완료라고 말한다.

### 규칙이 부딪힐 때

사용자의 요청 > 이 파일의 안전 규칙 > `docs/PRD.md` > Karpathy 지침 > Ponytail > UI UX Pro Max.

- 코드를 줄이려고 입력 검사, 오류 처리, 시크릿 보호, 테스트를 빼지 않는다.
- UI UX Pro Max가 새 라이브러리나 장식을 제안해도, 지금의 HTML과 CSS로 되면 추가하지 않는다.

## 레퍼런스

입력 폼, 미리보기, 네이버에 등록된 상품 페이지는 모두 `docs/PRD.md`의 "레퍼런스 상품" 구성을 따른다. 화면이나 상세설명을 바꿀 때 순서와 항목을 그 표와 대조한다. 레퍼런스 스토어의 사진과 브랜드 정보는 쓰지 않는다. 상세설명의 안내 글과 매장 정보는 재윤이 요청한 기본값이므로 예외다.

## 안전 규칙

- **실제 등록은 사용자가 승인한 뒤에만 한다.** 일반 판매자용 연습 환경을 찾지 못했으므로, API를 호출하면 진짜 스토어에 올라간다고 본다.
- 네이버에 연결되지 않았으면 모의 등록만 한다. 연결되면 확인 창에서 승인했을 때 실제로 등록하고, 항상 전시 중지(`SUSPENSION`)로만 올린다. `app.py`의 `register`가 이 상태를 고정한다.
- 애플리케이션 시크릿과 토큰을 코드, 로그, HTML, Git, 채팅에 남기지 않는다. 시크릿은 Windows 자격 증명 관리자에 저장한다.
- 네이버 API 호출은 화면(HTML)이 아니라 앱의 백엔드 코드에서만 한다.
- 네이버가 등록을 거절하면 그 조건을 `web/product.js`의 `validate`에 추가하고, 같은 조건의 테스트를 남긴다.
- 등록 요청의 응답을 받지 못했으면 자동으로 재시도하지 않는다. 중복 등록될 수 있으므로 등록 여부부터 확인한다.

## 네이버 커머스API

- 요청 필드는 추측하지 말고 공식 문서(https://apicenter.commerce.naver.com/docs)와 대조한다. 확인하지 못한 필드는 `docs/progress.md`에 적는다.
- 기본 주소: `https://api.commerce.naver.com/external`
- 상세설명에 넣는 사진도 먼저 업로드해 받은 주소를 쓴다. 상세설명 HTML은 단순한 태그만 쓰고, 입력한 글은 이스케이프한다.
- 등록 순서: 토큰 발급 → 이미지 업로드(`POST /v1/product-images/upload`) → 상품 등록(`POST /v2/products`)
- 토큰 요청은 본문을 `x-www-form-urlencoded`로 보내고 `type=SELF`를 쓴다. `account_id`는 넣지 않는다.
- 토큰은 3시간 뒤 만료되고, 등록한 IP에서만 호출된다.
- 호출은 API별 초당 2회 이하로 한다. 429 응답을 받으면 간격을 두고 다시 시도한다.
- 변경 공지와 문의: https://github.com/commerce-api-naver/commerce-api/discussions

## 현재 구조

- `web/index.html`: 제목 줄, 메인화면, 네이버 연결 창의 구성. 시작할 때 `pages` 폴더의 화면 5개(`idf`, `pick-main`, `pick-color`, `register`, `fixed`)의 내용을 `data-page` 자리에 넣고 `index.js`를 실행한다. 화면에서 직접 나가는 외부 요청은 막혀 있고, 통신은 `app.py`를 거친다.
- `web/pages/idf.html`: IDF MALL 검색 화면. 찾은 상품의 사진을 받으면 사진 고르기 화면으로 넘어간다.
- `web/pages/pick-main.html`: 사진 고르기 1. 전체 사진에서 대표 1장과 추가 이미지를 고르고 순서를 정한다.
- `web/pages/pick-color.html`: 사진 고르기 2. 색상별로 상세설명 사진을 고르고 순서를 정한다. 마치면 상품등록 화면을 채운다.
- `web/pages/register.html`: 상품등록 화면의 입력 폼과 등록 확인 창
- `web/pages/fixed.html`: 고정 정보 수정 화면의 입력 폼
- `web/index.css`: 위 화면들의 모양
- `web/index.js`: 위 화면들의 동작. 화면 전환(`#idf`, `#pick-main`, `#pick-color`, `#register`, `#fixed`. `data-on`에 적힌 화면에서만 보인다), 입력 읽기, 저장, 옵션과 사진, 오류 표시, 등록, 네이버 연결, IDF MALL에서 받은 사진 고르기와 찾은 상품으로 채우기
- `web/preview.html`: 상품 페이지 미리보기. `index.html` 안에 iframe으로 표시되고, 입력값을 메시지(`postMessage`)로 받아 그린다.
- `web/product.js`: 옵션 조합, 사진 순서 옮기기(`moveItem`), 입력 검사(`validate`), 상세설명(`buildDetail`), 전송 내용 생성(`buildPayload`)
- `tests/product.test.js`: 위 계산의 테스트. `node --test`로 실행한다.
- `app.py`: `index.html`을 Windows 창으로 띄우고, 기본값과 기록을 `%APPDATA%\naver-register\data.json`에 저장한다.
- `naver.py`: 서명, 토큰 발급, 카테고리·주소록·속성 조회, 사진 업로드, 상품 등록, 오류 설명. 애플리케이션 ID와 시크릿은 `app.py`가 자격 증명 관리자(`naver-register`)에 저장한다.
- `idf.py`: IDF MALL에서 품번으로 상품을 찾아 정보와 사진을 읽는다. 읽는 방법은 `docs/progress.md`의 "IDF MALL 조사 결과"에 있다.
- `tests/test_app.py`, `tests/test_naver.py`, `tests/test_idf.py`: 저장, 네이버 연결, IDF MALL 읽기 테스트. `.venv\Scripts\python -m unittest discover tests`로 실행한다.
- 앱 실행: `.venv\Scripts\python app.py`
- exe 만들기 (결과는 `dist\naver-register`, 화면이나 코드를 바꾸면 다시 만든다):
  `.venv\Scripts\pyinstaller --noconfirm --clean --windowed --onedir --name naver-register --specpath build --add-data "%CD%\web;web" app.py` (명령 프롬프트 기준. PowerShell에서는 `%CD%` 대신 `$PWD`)

## 기술과 코드 규칙

- Python + pywebview(기존 HTML 화면 표시) + PyInstaller(폴더 형태 exe). 데이터베이스와 서버는 쓰지 않는다.
- 화면은 HTML, CSS, JavaScript로만 만든다. 프레임워크를 추가하지 않는다.
- 새 라이브러리가 필요하면 이유를 말하고 먼저 묻는다. 쓰는 버전은 `requirements.txt`에 고정한다.
- 가상환경 `.venv`를 쓰고, `.venv`, `build`, `dist`, 시크릿이 든 파일은 Git에 올리지 않는다.
- 옵션 조합, 입력 검사, 전송 내용 생성에는 테스트를 남긴다. 테스트에서 네이버 API를 실제로 호출하지 않는다.
