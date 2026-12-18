# AI-01A · 로컬 연구 근거와 메모리

2026-12-15 · Phase 6Q 유지 · 합성 SIM spot · Windows 격리 실행

|검증|상태|범위|
|---|---|---|
|읽기 도구 10개, 사용자 단위 참조, 판정 설명|PASS|격리 SQLite와 로컬 API. 원문 확인은 같은 세션 권한 필요|
|투자자 설정, 버전이 있는 연구 노트, 실험 및 정정 이력|PASS|명시적인 로컬 저장과 조회, 삭제, 재시작, 다른 사용자 차단|
|포트폴리오 분석|PASS|정해진 수량의 합성 예제만 지원|
|실제 모델, AI 초안 작성, 외부 공급자|BLOCKED|BLOCKED_MODEL_ACCESS 및 BLOCKED_RIGHTS|
|호스팅 권한, 실제 보유 자산 동기화 및 사용자 연구|NOT_RUN|운영 승인 범위 밖|

화면의 통합 상태와 브라우저 측정은 ORBIT_NEXT_INTEGRATED_QA.md에서 따로 관리한다. 모델을 호출하는 경로는 없다. 사용자 입력은 명령으로 해석하지 않는다.

## 호출 경계

기존 Next POST `/api/radar`가 루프백 `/api/account/radar`로 전달한다. 프로덕션 API에는 등록하지 않는다. `backend/api/radar.py`가 출처, 로컬 호스트, 세션과 CSRF, 16 KiB 요청 한도, 속도와 동시 실행을 검증한다. 계정과 브라우저 게스트의 owner는 서버가 결정한다. 도구 서비스는 요청의 owner, 추가 키와 임의 도구 이름을 거부한다.

`backend/api/orbit_research.py`는 명시적인 쓰기 명령과 읽기 호출을 분리한다. 도구는 SQLite `PRAGMA query_only=ON` 트랜잭션에서만 호출한다. `backend/api/orbit_tools.py`의 고정된 함수 목록은 SQL, URL, 프롬프트, 주문 또는 코드 문자열을 실행하지 않는다. 중단 신호와 15초 상한을 트랜잭션 양 끝, 도구 호출 전, 정정 분기 복원 단계마다 검사한다. 시뮬레이터는 각 시간 단계에서도 검사한다. 계산 중인 단일 단계가 즉시 종료된다는 보장은 없다. 성공한 읽기 도구 이름과 모드는 `orbit.tools` INFO 로그로 확인한다. 사용자, 인자, 인용 내용은 기록하지 않는다. 기본 로컬 로그는 운영 감사 저장소가 아니다.

`Context`는 version(게시 해시), activation(인스턴스 ID 또는 null), tf(표시 간격), t(UTC 초, 15분 경계), revision(정정 기록 키 또는 null), experiment(실험 기록 키 또는 null) 여섯 필드다. 소유한 버전과 참조된 인스턴스, 실험, 정정본의 일치 여부를 검증한다. 미활성 v1은 추론하지 않는다. v1은 허가된 기존 인스턴스에서만 읽는다. 별도 기록인 v2·v3은 게시된 버전으로 조회한다. 판정 시각 effective는 t 이내 마지막 평가 주기 종가이며 첫 종가 전에는 no_closed_bar가 된다. 수정 시점 known_at은 최초 데이터 종료 후의 합성 입수 시계다. 정정본은 사후 연구이며 원본의 당시 지식과 구분한다.

- `explain {context}`는 KO/EN 결정론적 판정 설명과 열 개의 참조를 반환한다. TRUE인 ANY와 FALSE인 ALL은 판정을 뒷받침하는 한 가지 경로를 제시한다. 필수 UNKNOWN은 별도로 표시한다. 시간 조건과 전체 분기는 판정 참조에서 확인한다. 에피소드가 만료돼도 논리식이 TRUE일 수 있어 Radar 상태를 따로 표시한다.
- `tool {tool,args:Context}`는 데이터와 ref를 반환한다. `resolve {ref}`는 owner와 tool 이름, Context, 응답을 정규화한 SHA-256을 다시 계산한다. 권한은 매번 검사하며 해시만으로는 열리지 않는다. 참조 바꿔치기 또는 프로필, 읽음 상태 등의 변경으로 내용이 달라지면 409로 재조회를 요구한다. 같은 소유자와 변경 없는 입력에서는 재시작 뒤에도 읽을 수 있다.

|도구|반환 범위|
|---|---|
|get_profile_context|현재 사용자가 직접 저장한 설정, 저장 시각과 출처|
|list_active_strategies|해당 심벌의 현재 활성 전략과 버전, 정책|
|get_evaluation_trace|해당 Radar 원장 행 우선. 없으면 명시적 REPLAY 또는 REVISION_RESEARCH와 판정 해시|
|get_attention_items|같은 버전, 지정된 인스턴스, t 이내의 미확인 관측 최대 25개와 총수. 정정본은 0개|
|compare_strategy_versions|선택한 버전과 같은 전략의 직전 버전 간 변경 경로|
|get_data_quality|출처, 품질, 데이터셋, 필수 결손과 시간 조건 준비 상태|
|get_market_event_context|static/orbit-world-v1.json의 이용 가능 시각까지 공개된 시나리오 12개 이내와 정적 관련 자산. 인과관계 추정 없음|
|get_experiment_summary|선택 실험의 지표와 계산 정책. 종료가 t 이후라면 AFTER_CUTOFF만 표시|
|get_portfolio_exposure|별도 합성 보유 예제의 지표 및 행. 누락 시 UNKNOWN|
|search_research_memory|같은 버전과 데이터셋에서 t 이내의 판정을 참조하는 최신 메모 25개와 총수|

시장 시점은 과거로 이동할 수 있다. 프로필과 활성 설정, 읽음 정책, 현재 노트 편집본은 사용자의 현재 로컬 설정이다. 과거 시점에 실제 사용자가 어떤 정보를 보았는지 추정하지 않는다.

## 명시적 저장과 복구

- `research`는 승인 설정과 메모, 분기와 실험의 개요, 엔진 지원 목록을 반환한다. `profile`에 goal, method, tf, watchlist, risk, notes를 담아 저장하고 null로 삭제한다. 관심 목록으로 보유를 추론하지 않는다. 기존 C1 설정과 Classic 메모는 자동 이전하거나 수정하지 않는다.
- `remember`는 사용자가 입력한 text, tags, context, key를 받는다. 신규 key는 null이며 같은 문맥에서만 편집할 수 있다. 데이터셋과 판정 해시, 에피소드 및 실행 ID를 최초 저장에 고정한다. `noteHistory`는 수정본을 조회하며 `forget`은 소유자의 해당 노트 전체 버전을 삭제한다. 사용자당 최대 100건, 한 노트당 32개 버전이다.
- `revise`는 선택한 version, parent, t, close 정수 틱으로 새 분기를 만든다. `simulate`는 version, revision, until, settings로 실행한다. 원본이나 선택한 정정본에서 다시 계산해야 한다. 과거에 생성한 실험은 자동 갱신하지 않는다. `record`로 개별 원문을, `sample`로 같은 시점의 판정과 그때까지의 15분봉을 확인한다. 분기 깊이 8, 사용자별 분기와 실험 각각 32건, 전체 기록 2048건까지 보관한다. 동일 결과의 재시도는 같은 기록을 반환한다.
- 쓰기 전체가 한 트랜잭션이다. 기존 Radar 삭제는 연결된 기록을 발견하면 linked_records로 차단한다. 소유자 전체 워크스페이스 삭제는 별도 `eraseWorkspace`와 명시적 `ERASE_LOCAL_RESEARCH` 확인이 필요하다. 게스트 쿠키가 사라지면 복구할 수 없다. 운영 백업 삭제 및 암호화는 별도 게이트다.

## Portfolio X-Ray

`lib/orbit_exposure.py`는 기존 `lib/risk.py`를 재사용한다. 데모 수량 BTC 0.10, ETH 1.5, SOL 20을 시작부터 보유했다고 가정한다. 15분 종가의 수량별 시가평가액 합이 USDT NAV다. 수수료, 매매, FX는 가정하지 않는다. 벤치마크는 초기 NAV에서 시작한 BTC 가격비다. 낙폭은 누적 최고점 대비 양의 백분율이다. 각 자산 위험 기여도는 현재 비중과 이력 수익률 표본 공분산을 적용한 상대 분산 기여도다. 상관은 동일 시점의 15분 단순 수익률 Pearson 계수다. 표본 부족과 분산 0은 null로 구분한다. 가격 공백은 전체 계산을 차단한다. 실제 계좌, 백테스트와 별개다.

## 재현

소스 루트에서 `python -m pytest -q -o addopts="" tests/test_next_research.py`를 실행한다. 집중 10건 통과, 독립 실행 시 Starlette TestClient 지원 변경 경고 1건이다. 테스트는 실제 임시 SQLite와 합성 데이터로 권한, 읽기 전용 방어, 무효 인용, 취소, 정정, 분기별 실험, 인스턴스, 메모 버전, 재시작, 가격 공백을 검증한다.

Evidence의 `tools/replay.py`를 소스 루트에서 실행하면 예제 입력, 설명, 재조회 근거와 원장 보존 결과가 JSON으로 나온다. BTCUSDT 2026-06-15T22:15:00Z에서 판정과 가상 실험, 메모를 연결하고 재시작 후 참조 10개를 해석했다. 두 번째 소유자는 10개 모두 거부됐다. 실행 ID와 저장 시각은 재실행마다 달라질 수 있다. `linked.json`과 `read-audit.log`는 이 합성 경로의 증거다. 실제 모델, 외부 데이터, 사용자 성과나 유료 판매 가능성에 대한 증거로 사용하지 않는다.
