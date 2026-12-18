# C2-E · StrategySpec 3.0.0 연구 계약

2026-12-15 · 로컬 SIM · 엔진 `orbit/ast-v3.0`

|검증 범위|판정|근거|
|---|---|---|
|명시적 AST, 검증, 불변 버전, 조건별 이력|PASS|서로 다른 3개 전략과 BTCUSDT·ETHUSDT·SOLUSDT, 각 2개 버전의 Radar·Replay·Lab 전체 판정 해시 일치|
|시점·세션·교차·논리·결손|PASS|4h 교차 8개, v2 유지 표본 128개, v3 EDGE 8개. 지연된 4h 봉의 첫 이용 가능 15m 시점에서 1회|
|확정 피벗과 제한된 구조 진단|PASS|대칭 피벗과 스윕 조합은 AST로 평가. BOS·CHOCH·FVG·스윕 상세 분류는 별도 Python 연구 함수에서 검증|
|외부 스크립트·상용 데이터·모델|BLOCKED|허가 없는 실시간 소스와 모델 접근은 닫혀 있다. 임의 코드, Pine 호환, 구조 진단 전체의 시각 편집은 미지원|

## 작성 및 검증

- `lib/orbit_ast.py`의 `checked`가 최종 검증자다. `static/strategy-v3.schema.json`은 편집기에서 구조를 검증할 때 사용하는 JSON Schema다. `python scripts/export_strategy_v3_schema.py`로 예제와 함께 다시 만든다. API의 research 응답은 같은 원천의 `CAPABILITIES`를 반환한다.
- `strategy_id`는 사용자별 rule- 접두사의 1~26자 영소문자·숫자·하이픈이다. 사용자 식별자는 요청 본문에서 받지 않는다. `version`은 같은 전략의 1~32 순차 정수이며 발행본은 덮어쓰지 않는다. 이름과 버전을 포함한 전체 정규 JSON의 SHA-256을 발행 해시로 삼는다. 같은 계산을 비교할 때는 Radar의 `identity`가 표시 이름·전략 ID·버전·고정 데이터셋을 제외하고 규칙·엔진을 결합한다. 안정적인 노드 ID와 자식 순서도 규칙 정체성의 일부다.
- `requires`에는 합성 SIM 현물, 15m 원본, 종가 확정, 틱 0.01이 들어간다. 데이터셋 SHA와 정정 지식 시점은 실행 문맥에 별도로 기록한다. 모의 시장에는 실제 거래소, 수익 보장, 연속 실시간 감시가 없다.
- 총 64개 노드, 깊이 8, 창 1~96개 평가 봉, 지표 기간 2~20, 데이터 최대 1,440개 원본 봉이다. 중복·순환 참조, 알 수 없는 속성, 암묵적 코딩 언어, 잘못된 단위, 소수·부울 정수, 비유한 수치, 미지원 심볼과 시계열을 거부한다. 노드 오류 위치는 `root.children[...]` 경로를 따른다. 행위 권한과 발행 순서는 서버 저장 경계가 확인한다.
- Visual, JSON 및 향후 승인된 모델 초안은 같은 검증기를 거쳐야 한다. 검증과 발행·활성화는 각각 별개 작업이다. `migrate(spec, slug)`는 v1/v2 입력을 **새 전략 초안**으로만 변환한다. v3 단순 비교는 직전 지표가 없어도 현재 지표가 있으면 평가하므로 legacy와 워밍업이 다를 수 있다. v1/v2 원본은 `orbit_strategy.py`와 `orbit_rules.py`에 그대로 남아 있다.

## 판정 의미론

`cadence`와 입력 프레임은 15m·1h·4h·1d다. 평가보다 짧은 입력 프레임을 거부한다. 모든 결정은 UTC 경계에서 실행한다. 15m 원본이 하나라도 비면 해당 상위 봉이 만들어지지 않는다. 최근 확정 상위 봉을 평가 시점까지 유지하며, 누락된 기대 봉을 더 오래된 봉으로 대체하지 않는다. 지연 관측은 `close ≤ observed ≤ retrieved ≤ available`를 만족해야 한다. 시간 순서가 뒤집힌 조회는 일시 버퍼를 지우고 해당 지점까지 다시 전개한다.

|노드|규칙|
|---|---|
|field_ref / indicator_ref / literal|OHLC 필드, 가격 지표 또는 0 이상 2⁵³ 미만 정수 틱이다. 비교 한 쌍은 동일 프레임이며 최소 하나는 시계열이다.|
|compare / cross|above와 below는 엄격한 부등식이다. cross는 직전 동일 프레임의 반대편 또는 같은 값에서 현재 반대편으로 넘어가야 한다.|
|all / any / not|3값 논리를 적용한다. ALL은 FALSE, ANY는 TRUE가 우선이며 NOT은 UNKNOWN을 보존한다. 논리값 logic과 별도로 필수 하위 조건·시간창에 UNKNOWN이 있으면 최종 state는 항상 UNKNOWN이다.|
|state|자식 상태를 유지한다. 상위 프레임의 교차도 한 봉 동안 유지될 수 있다.|
|edge|일반 상태는 직전 FALSE에서 TRUE로 전환될 때만 발생한다. 직접 감싼 cross는 새 원본 봉마다 첫 이용 가능한 평가에서 한 번 발생한다. 이미 단일 사건인 edge와 sequence는 그 시점에 통과한다. UNKNOWN 회복만으로 일반 상태 사건을 만들지 않는다.|
|within N|현재 포함 최근 N개 평가 시점 중 참이 있으면 참이다. 전체 N개가 준비되지 않거나 창에 UNKNOWN이 있으면 UNKNOWN이다. 단일 사건을 유지하려면 EDGE를 자식으로 둔다.|
|sequence N|A 사건 후 1~N개 평가 봉 이내 B 사건이 와야 한다. 동일 시점은 불가하며 최근 A가 우선이다. B가 소비하면 재무장할 새 A가 필요하다. 결손은 대기열을 비운다. 일반 상태 자식도 상승 전이를 사용한다.|

SMA_V1은 연속 N개 종가 평균, EMA_WINDOWED_V1은 연속 3N개 맨 앞 N개 평균에서 시작한다. EMA_RECURSIVE_SMA_SEED_V1은 첫 N개 평균부터 계속 이으며 첫 결손 뒤에는 원본을 복구할 때까지 유효해지지 않는다. EMA는 Decimal 유효숫자 34자리, α=2/(N+1)이다. cross는 직전 값도 필요하다.

판정에는 시점, 실제·기준값과 단위, 봉 시작·종료 및 관측·입수·이용 가능 시각, 자료 식별자, 하위 노드, 사유, 사건의 출처 및 선행 시점이 남는다. 사건 ID는 버전과 노드, 발생 근거와 이용 가능 시점을 해시한다. 저장소가 활성화 및 에피소드 문맥을 더한다. 일치한 조건 수는 확률이나 거래 수가 아니다.

## 제한된 구조 연구

`lib/orbit_structure.py`의 CONFIRMED_PIVOT_HIGH_V1 / LOW_V1은 중심 고가·저가가 좌우 N개 각각보다 엄격하게 높거나 낮을 때만 확정한다. 동률은 제외한다. 오른쪽 N번째 봉이 닫혀 이용 가능해질 때 처음 나타나며, 결손이 있으면 초기화한다. AST는 마지막 확정 가격을 사용할 수 있다. 예를 들어 고가가 마지막 확정 고점보다 높고 종가가 그보다 낮은 경우를 ALL로 결합할 수 있다.

독립적인 `structure_events`는 좌우 길이와 최소 중심 간격을 명시해야 한다. 직전 종가에서 최신 미소비 피벗을 종가로 넘으면 최초 또는 같은 방향은 BOS, 직전 유효 돌파의 반대 방향은 CHOCH다. 최소 간격 전 돌파도 해당 피벗을 소비하되 방향 신호로 채택하지 않는다. 꼬리만 넘고 종가가 내부로 복귀한 봉은 SWEEP이다. 첫 봉 고가보다 세 번째 봉 저가가 높을 때의 공백과 하방 대칭을 FVG로 기록한다. 이후 봉의 범위가 반대쪽 끝까지 닿으면 무효화한다. 동일 봉 사건 사이의 순서는 추정하지 않는다. 이 정의는 해당 합성 연구에만 적용한다.

## 재현

```powershell
python -c "from lib.orbit_ast import *; from lib.orbit_data import read_dataset; e=evaluator(example(),read_dataset()); print(e.step(e.limit))"
python -m pytest -q tests/test_next_engine_ast.py tests/test_next_engine_structure.py -o addopts=""
python scripts/prove_orbit_engines.py
```

Windows Python 3.12.16에서 4개 판정 조건을 갖는 3개 심볼의 4,320개 평가를 5회 실행했다. 작성·전개·해시 계산 중앙값은 0.876초, 최근접 순위 p95는 0.963초였다. 모두 같은 해시였다. 이 측정에는 SQLite, HTTP, 렌더링이 제외되므로 C3 저장 경로와의 속도 개선으로 해석할 수 없다. 원본 측정은 Evidence의 `engine/numeric.json`에 있다.
