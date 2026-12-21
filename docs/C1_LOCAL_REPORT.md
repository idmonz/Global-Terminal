# Global Terminal · 개인 워크스페이스 로컬 검증

2026-12-14 KST · feature/c1-personal-workspace · 기준 dfb4ecd818beea8a65d8e8ac0c40b60485ecbf01

**로컬 C0-A, C1-A, C1-B 여정 확인. 배포 차단 유지.** [사전 감사와 수용 기준](exec-plans/C1_PERSONAL_WORKSPACE.md)에 브랜치와 PR별 CI, 재사용 경로, 설계 근거, 라이선스 판단을 기록했다. Phase 6Q가 유일한 활성 계획이다. 이번 변경은 호스팅 증거가 아니다.

## 변경과 사용 방법

| 범위 | 파일 | 결과 |
|---|---|---|
| 진입과 계약 | apps/web/src/app/page.tsx, src/lib/personal.ts, src/lib/personal-data.ts | 기존 Market Home에서 My workspace로 진입. mode=fixture와 workspace=personal을 함께 지정할 때만 새 Home, asset, war-room-map이 열린다. 서버에서 기존 검증기를 거친 5개 픽스처를 읽고 필요한 필드만 전달한다. |
| 개인화 | apps/web/src/components/personal/PersonalWorkspace.tsx, useProfile.ts, PriceChart.tsx, personal.css | 시장, 관심 순서, 연구 주기, 분석 방식, 인앱 브리핑 포함 여부를 명시적으로 저장한다. 건너뛰기, 편집, 초기화, 저장값 내보내기, Focus/Pro, 밝고 어두운 테마, Ctrl/Cmd+K 종목 검색과 페이지 바로가기, 키보드 차트 탐색, 숨기기와 실행 취소가 동작한다. |
| World | 같은 폴더의 World.tsx, scene.ts, src/lib/land.json, scripts/prepare_c1_land.py | 기존 두 event_id와 출처를 지도·목록·상세에서 공유한다. 동일 좌표는 하나의 지점으로 묶고 누를 때마다 사건이 바뀐다. 드래그, 확대·축소, 시점 초기화, WebGL2 장애 시 같은 ID의 2D 복원, 정적 좌표와 추정 관계 구분을 확인했다. |
| 의존성과 검증 | apps/web/package.json, package-lock.json, public/three-LICENSE.txt, scripts/test-c1.mjs, scripts/capture-phasec1.mjs, scripts/spatial-c1-lab.mjs, 루트 tests/test_c1_local_profile.py | Three 및 타입 0.180.0 추가. 기존 패키지 버전을 올리지 않았다. 별도 API, DB 스키마, 워커, 운영 설정 변경 없음. |
| 감사 기록 | docs/exec-plans/C1_PERSONAL_WORKSPACE.md, docs/VISUAL_VERSION_REGISTRY.md, 이 문서, 자동 생성 docs/RELEASE_PACKAGE_REPORT.md와 release_manifest.json | 테스트 원본과 스크린샷은 로컬 review_workspace에만 둔다. |

저장 범위는 로그인하지 않은 브라우저의 global-terminal.investor-profile.v1 또는 기존 프로세스 로컬 테스트 세션의 investor-profile-v1이다. 전자는 같은 브라우저 프로필을 공유하는 사람이 볼 수 있다. 후자는 서버가 정한 tenant, CSRF 및 expected_version을 사용하며 브라우저 저장소에 복제하지 않는다. Supabase 세션은 이 실험에서 쓰기가 잠긴다. 인증 수단은 새로 만들지 않았다. 브리핑 숨김은 해당 화면에서만 유지한다. 관심 목록 편집은 원래 Watchlist를 변경하지 않는다. Show saved로 기존 Watchlist 픽스처 구성원을 볼 수 있다.

### 로컬 재현

Windows, Node 24.16.0, npm 11.13.0, Python 3.12.16, Chrome 158.0.8127.108에서 확인했다. 아래 명령은 저장소 루트 기준이다. 현재 의존성 경고가 해소될 때까지 격리된 로컬 QA에서만 사용한다.

```powershell
npm.cmd --prefix apps/web ci
npm.cmd --prefix apps/web test
npm.cmd --prefix apps/web run test:c1
npm.cmd --prefix apps/web run lint
npm.cmd --prefix apps/web run build
npm.cmd --prefix apps/web run start -- --hostname 127.0.0.1 --port 3472
```

[개인 Home](http://127.0.0.1:3472/?mode=fixture&workspace=personal)에서 Personalize → equity → 1h → Save profile을 선택하면 AAPL이 먼저 보인다. ETHUSDT → Evidence → Esc → Open market에서 요청 주기를 바꿔 본다. World → Red Sea → Spatial에서 같은 사건을 찾는다. [기존 Home](http://127.0.0.1:3472/?mode=fixture&view=home)으로 언제든 복귀할 수 있다. 롤백은 workspace 매개변수를 빼면 된다. GT_SPATIAL=off로 서버를 시작하면 3D 버튼이 사라진다. 설정 초기화는 현재 범위의 프로필만 지운다.

```powershell
# 별도 셸에서 같은 로컬 빌드를 검증한다. CHROME_PATH로 Chrome 경로 지정 가능
npm.cmd --prefix apps/web run visual:phasec1
npm.cmd --prefix apps/web audit --audit-level=high
$env:PYTEST_DISABLE_PLUGIN_AUTOLOAD='1'
python -m compileall -q app.py lib pages scripts tests backend
python scripts/validate_agent_harness.py
python scripts/validate_github_workflows.py
python scripts/run_smoke_tests.py
python -m py_compile backend/api/app.py
python -m pytest -q -o addopts="" --durations=10
python scripts/export_api_fixtures.py --output-dir review_workspace/c1/recheck
python scripts/audit_git_publish.py
python scripts/build_release_zip.py
python scripts/inspect_release_security.py (Get-Content release_manifest.json -Raw | ConvertFrom-Json).zip_path
```

Python은 requirements-api.txt를 설치한 가상 환경을 사용한다. 접근성 재검사는 GT_AXE에 axe-core 4.10.3의 axe.min.js 로컬 경로를 지정하면 실행된다. 차트는 기존 1일 단위 48개 합성 바의 종가와 거래량이다. 15m, 1h, 4h는 연구 주기와 기존 차트 링크에서 유지한다. 픽스처의 최종 바 날짜가 조회 시각보다 뒤인 경우가 있어 실제 시점 재생이나 성과로 해석할 수 없다. World의 Available by는 available_at만 검사한다. 현재 두 사건은 그 시각이 없어 필터를 적용하면 제외된다. USO와 BTCUSDT 연결은 가설을 조사하는 대용 상품이다. 실시간 뉴스·AIS·실제 시세·거래·유료 권리 주장은 없다.

## 검증 증거

| 게이트 | 결과와 한계 |
|---|---|
| 기존 기준선 | Python 1,143개 수집, -q -x 성공. 웹 31개 픽스처 검증, 런타임 검사, 린트, 빌드 통과. 최초 ZIP 1,842개 항목 검사 통과. |
| 변경 후 | 1,145 passed, 109 warnings, 502.02초. 기존 수치 연산과 라이브러리 사용 중단 경고 포함. 컴파일, 하네스, smoke, 워크플로 검증, 계정/릴리스 집중 검사 통과. 웹 기본 테스트, C1 단위 5개, 린트, 프로덕션 빌드 통과. 로컬 Git 공개 후보 검사에서 대형 파일 정규식 스캔 제외 3개, 설정된 비밀값 0개. |
| 계정과 URL | 임시 SQLite와 FastAPI TestClient로 A/B 읽기·수정·삭제·내보내기 차단, CSRF 및 버전 충돌 검사. 별도의 임시 계정 전용 localhost API와 Next 프록시를 거쳐 두 브라우저 세션에서 SOLUSDT와 MSFT를 각각 복원했다. 브라우저 전용 저장에는 계정 값이 없었다. hosted RLS 재실행 없음. |
| 화면 | review_workspace/phasec1_visual/summary.json 및 PNG 21개. 1440×960, 390×844, 1920, 1024, 768 및 720 CSS px/DPR 2의 200% 상당 폭을 검사했다. 실제 브라우저 배율이나 실물 휴대폰 측정은 아니다. 가로 초과·이름 없는 컨트롤·페이지 예외·외부 요청·개인화 화면 API 호출 0건. 별도 계정 테스트는 인증 API를 사용했다. 기존 13개 fixture 화면도 HTTP 200과 제품 루트 렌더링 확인. |
| 접근성과 장애 | 5개 대표 상태의 axe WCAG 2.0/2.1 A·AA 자동 위반 0개. WCAG 전체 인증은 아니다. 검색 Esc, 근거 포커스 복원, 키보드 선택, reduced motion, 유효하지 않은 저장값, 없는 자산, 가용 시각 미상, WebGL 부재와 실제 컨텍스트 손실을 검사했다. stale·결손·오류 분리는 단위 검사이며 실서비스 장애 검증은 없다. |
| 성능 | 최초 Home JS 전송 본문 기준 기존 305,940 B, 개인 화면 274,807 B, 3D 클릭 후 추가 123,690 B. 동일 PC GTX 1060 3GB에서 독립된 동일 렌더러 모듈에 합성 300개를 넣고 카메라 위치를 바꾸며 90프레임씩 표본 측정. 두 폭 모두 중앙 59.88fps, p95 16.8ms, 33.4ms 초과 0프레임. 390px DPR 3에서 렌더 DPR 1.50 이하. 폭마다 20회 해제 후 20개 컨텍스트 소실, 남은 캔버스·계측한 이벤트 리스너·관찰자 0개. 장기 GPU 메모리나 현장 Core Web Vitals 보장은 없다. |
| 재현성 | 35개 재생성 파일은 두 실행 사이에 동일했다. 저장소 원본과 비교하면 attention-desk, layers, map-news-event-fusion, portfolio-risk, war-room-map, war-room 6개에 시간·순서 등 차이가 있다. 저장소 원본 유지. Natural Earth 원본 해시와 변환법은 scripts/prepare_c1_land.py에 고정했다. |
| 차단 | npm audit --audit-level=high 전후 동일하게 20건(critical 2, high 11, moderate 7)으로 종료 코드 1. 버전 일괄 변경 금지에 따라 기존 취약점은 별도 수정 대상이다. 원격 게이트, 비용·권리·개인정보 검토, 호스팅 파일럿은 미승인이다. |

최종 소스 ZIP은 1,859개 항목이 매니페스트와 일치했다. CRC, 필수 경로, 금지 경로 검사를 통과했다. 패키지 위생 검사 결과는 npm 보안 경고와 별개다. 실행 종료 시 QA 서버를 중지했다.

기존 캡처는 review_workspace/c1/before-{home,war-room-map}-{1440,390}.png에 있다. 신규 캡처는 home-1440, home-390, mobile-full, profile, evidence, light-pro, world-2d-*, world-3d-*, keyboard-event, context-loss-*, no-webgl, unknown-availability, storage-error, missing-asset 등을 직접 검토했다. 첫 시도에서 검색 버튼의 이름, 비어 있지 않은 검색창의 Esc, 포커스 복귀, 모바일 순번 줄바꿈, 밝은 테마의 등락률 대비를 수정했다. 원본 로그는 review_workspace/c1 아래 before-*, after-*, account.log, routes.log, visual.log 및 git-audit.log에 있다.

## 다음 작업

1. SEC-01 별도 브랜치에서 Next, cross-spawn 등 런타임·개발 의존성별 권고 사항을 검토한다. 잠금 파일과 기존 패치를 대조하고 깨끗한 설치, 전체 회귀, npm audit 통과 전 배포를 금지한다.
2. DATA-01 기존 내보내기의 기준 시계와 정렬을 고정하고 위 6개 차이를 재검증한다. 시점별로 승인된 이력과 재배포 권리, 출처별 비용이 확인되기 전까지 유료 데이터는 비활성 상태를 유지한다.
3. C1-C는 현재 선택 문맥을 기존 작업 공간의 복귀 링크와 읽기 전용 도구에 연결한다. C2-A는 lib/strategy_registry.py와 기존 백테스트 의미론을 대조한 뒤 StrategySpec, 단위·연산자·시간대 검증 및 버전 해시 테스트를 만든다.
4. C2-B는 단일 평가기로 미래 데이터 차단과 결손 unknown을 검증한다. C3-A는 lib/watchlist_alert_manager.py 및 기존 상태 기계를 재사용하고 저장된 fixture 재생으로 중복·만료·순서 역전·재시작을 검증한다. Studio와 Radar를 이번 구현 기능으로 표시하지 않는다.
5. C0-B와 Phase 6Q는 별도 승인 후 보호된 환경, 실제 관측과 격리·실패·회복·정리 증거가 필요하다. 이번 작업에서 스케줄러나 안전 게이트를 변경하지 않았다.
