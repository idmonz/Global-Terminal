# C3-A · 로컬 수동 연구 계약

2026-12-15. 운영 주문, 예약 작업, 외부 통지는 없다. 기존 WatchlistAlertManagerStore의 경로와 연결 수명, classify_alert_transition의 신규 확인 경계만 재사용한다. 가격 알림 워커가 전략 이벤트를 발송할 수 없도록 테이블과 식별자를 분리했다.

## 시점과 식별

- v1은 기존 orbit-ema, 저장 버전, 정규화된 전체 스펙 SHA-256을 유지한다. activation.semantic은 버전과 ID, 데이터 해시를 제외한 규칙과 엔진의 별도 해시다. 실제 실행은 SIM spot, ORBIT generator, r1, UTC 종가, 분기별 실행 ID와 구간, 원본 해시, 추적 해시를 고정한다.
- 레거시 4h 종가 > EMA(8)와 15m 종가의 EMA(12) 상향 교차를 예시로 쓴다. 각 N마다 최근 3N 종가의 첫 N개 평균에서 시작한다. 현재와 이전 값을 위해 연속 3N+1개가 필요하다. 34자리 Decimal이다. 종가 및 이용 가능 시각 모두 판정 이하여야 한다. 미완성 봉과 Classic 가격을 배제한다. 재생과 스캔은 같은 Python 엔진을 쓴다.
- 15분 단위 시각 순으로만 커서를 전진시킨다. v1 판정은 다음 종가에서 교체된다. 활성화 자체의 TTL, 무효화 조건, 매매 해석은 지원하지 않는다. 시간 초과 15초, 사용자당 활성 6개와 전체 24개, 한 번에 최대 1,440개 봉, 요청 16KiB, 등록은 사용자가 별도 승인한다.
- WHOLE scan은 BEGIN IMMEDIATE 안에서 불변 판정·전이·실행 요약·커서를 일괄 기록한다. 이전 상태와 같은 입력은 추가 전이를 만들지 않는다. 논리 키는 서버 소유자, 활성 ID, 버전 해시, 심벌, 종가 시각, 전이 종류로 구성한다. 재시도는 같은 until을 보낸다. 부분 배치의 절대 종료 시각을 고정하지 않으면 다음 배치 요청이 된다. 재시도도 실행 원장에 남긴다.
- 수정은 신뢰된 오프라인 reconcile 전용이다. 원본과 같은 시각의 새 rN, known_at, supersedes를 기록한다. 확인이 뒤집히면 RETRACT, 나머지는 SUPERSEDES다. 기존 판정, 현행 커서와 과거 읽음은 덮지 않는다. 수정 분기는 별도 검토 대상이며 이후 모든 봉의 소급 재계산은 하지 않는다.

## 우선순위와 전이

|우선|이전 상태|입력|다음 상태|기록과 복귀|
|---|---|---|---|---|
|1|모두|명시적 중지 또는 교체|INACTIVE|disable 원장, 이력 유지. 새 버전은 새 활성 ID로 시작|
|2|활성|필수 항목 UNKNOWN, 지연, 결손|BLOCKED_DATA|첫 진입만 전이, 마지막 유효 판정 유지. 연속 창 회복 후 재판정|
|3|활성|bias FALSE, trigger 유효|WATCHING|변화만 기록. 등록 직후에는 미평가로 표시|
|4|활성|bias TRUE, trigger FALSE|DEVELOPING|재무장. 이전 확인은 과거 관측으로 유지|
|5|활성|두 조건 TRUE|CONFIRMED|최초 진입만 확인 이벤트. 연속 TRUE는 중복 없음|
|6|재진입|이전 확인 이후 설정 봉 수 미만|CONFIRMED|진리값은 유지하고 확인 이벤트 대신 COOLDOWN 감사 전이|
|독립|모두|ack|동일|테넌트와 이벤트당 한 번. 커서와 판정 불변|

matched / eligible / required / unknown은 조건 개수다. 확률과 투자 성과가 아니다. 차트의 원형 표시는 확인 판정이며 체결을 뜻하지 않는다. 활성화 교체가 기존 버전의 데이터나 권리를 바꾸지 않는다.

## API

Next POST /api/radar → loopback POST /api/account/radar. JSON만 허용한다. 동일 출처, X-Radar=manual, open 뒤 게스트 nonce 또는 로컬 테스트 계정의 CSRF 증명이 필요하다. 계정에는 서버가 확인한 게시 이력만 허용한다. 게스트 이력은 브라우저에 저장하며 서버가 스펙과 해시를 다시 검사한다. 로그인 세션과 섞지 않는다. 게스트 쿠키를 잃으면 원장 접근도 잃는다. 기본 서비스는 로컬 게스트 전용이다. QA 계정은 격리된 테스트 프로세스 전용이다.

```json
{"action":"open"}
{"action":"list","before":0}
{"action":"scan","bars":1440,"until":null}
{"action":"export","table":"radar_event","after":0}
```

activate는 version {spec,hash}, cooldown 및 replace(null 또는 기존 ID)를 요구한다. disable은 id, trace는 id·t(UTC 초)·revision, ack는 event, erase는 confirm=ERASE_LOCAL_RADAR를 요구한다. erase는 현재 소유자의 Radar 연구 데이터만 삭제한다. list는 이벤트 25개와 next, 활성화, 읽지 않은 수, 최근 10회 실행을 반환한다. export는 50행마다 next를 넘긴다. trace 응답은 최근 최대 240개 봉의 유효한 지표 구간과 해당 시점의 전체 정밀도 값을 제공한다. 샘플은 Evidence의 replay.json과 tests/test_c3_radar.py에 있다.

오류 예시는 HTTP 422 `{"code":"invalid_batch"}`다. 401 세션 없음, 403 소유권 또는 출처 거부, 404 범위 밖, 408 시간 초과, 409 충돌·취소·한도, 413 본문 크기, 429 과부하, 503 저장소 연결 실패를 구분한다. 연결 중단 시 서버는 취소를 확인해 롤백한다. 이미 커밋된 요청은 다시 조회한다. 실패한 화면은 이전 값을 stale로 명시한다.
