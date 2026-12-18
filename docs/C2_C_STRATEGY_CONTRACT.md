# C2-C · 제한된 로컬 다중 전략

## 저장과 평가

규칙 v2.0.0은 서버 검증 그래프다. 기존 v1 orbit-ema와 별도 네임스페이스 rule-로 시작하는 ASCII 식별자를 사용한다. 같은 소유자와 ID에서 정수 버전은 1부터 연속 증가한다. 제목을 포함한 정규 JSON SHA-256은 버전의 내용 증명이다. 별도 semantic 해시는 제목, ID, 버전과 실제 데이터 해시를 제외한 계산 규칙과 엔진을 식별한다. 태그는 아직 받지 않는다. float, bool 길이, 임의 URL, 순환·추가 입력을 거부한다. 계산은 선택한 데이터셋의 상품·통화 틱·원산지·재생권·해시를 대조한 뒤 시작한다.

버전 32개씩 최대 12개 전략이다. 문서를 자동 삭제하지 않는다. history는 strategy, before=0부터 역순 8개씩, export는 radar_version 50행씩이다. 리스트는 제한된 카탈로그 전체를 함께 돌려준다. 동일 게시 재시도는 기존 버전을 반환한다. 동일 순번 경쟁에서 서로 다른 문서는 하나만 승인된다. v1 저장 이력의 기존 제한은 유지한다. lib.orbit_rules.draft는 명시적 v1 복사 API이며 새 게시·활성화는 별도다. 서버의 validate, publish, replay, activate는 동일 체크섬과 사용자 범위를 검증한다. v2 연구 데이터 초기화는 현재 서버 소유자의 v2 게시 이력도 지운다. 기존 v1 게시 이력은 별개다.

## 실제 지원 그래프

두 개의 정해진 입력(4h bias, 15m trigger)에 대해 종가와 이동 평균의 above, below, crosses-above, crosses-below를 선택한다. 이전 값의 동률은 교차의 출발점으로 인정한다. 각 잎에 NOT 한 번, 루트에 ALL 또는 ANY 하나를 허용한다. 깊이와 수량을 정적으로 제한하므로 임의 참조와 시퀀스, 피벗, SMC, 사용자 코드는 실행되지 않는다. ALL은 FALSE, ANY는 TRUE 우선이다. NOT UNKNOWN은 UNKNOWN이다. 별도 데이터 게이트가 하나의 필수 UNKNOWN이라도 전체 확인을 차단한다. 유효한 루트 TRUE면 CONFIRMED, 이외에 선행이 참이면 DEVELOPING, 아니면 WATCHING이다.

|계약|시작과 정밀도|결손 처리|
|---|---|---|
|EMA_WINDOWED_V1|3N+1. 3N의 첫 N SMA 시드, Decimal 34자리|연속 창을 다시 확보|
|SMA_V1|N+1. 각 N개 종가 산술 평균, Decimal 34자리|연속 창을 다시 확보|
|EMA_RECURSIVE_SMA_SEED_V1|첫 데이터셋 봉에서 N개 평균으로 시작. α=2/(N+1), 이전 값 포함 N+1, Decimal 34자리|이력 중 누락 이후는 새로 검증한 이력까지 UNKNOWN. 지연은 전체 시드 이력 중 가장 늦은 이용 시각까지 차단|

지표 단위는 ticks, 출력은 스칼라다. INDICATORS는 구현 모듈 LF 정규 SHA를 포함한다. 독립 65자리 재귀 산식과 1e-25 미만 차이를 검사했다. tests/test_c3_rules.py는 변환 1,440개 상태, 부정·진리표, 지연·갭·미래 변경, 두 ID, 게시 경쟁, 13개 버전, 페이징과 전체 trace 일치를 검사한다. 브라우저에서는 ANY, NOT bias, trigger 9, crosses-below로 바꿔 v1과 함께 실행했다. 두 ID 합계 2,880건을 판정했다. 실제 해시는 Evidence의 multi.json에 있다.

조건 재생에는 체결·수익·실계좌 개념이 없다. 범용 스크립트 언어 호환은 주장하지 않는다. C2-D의 한정 시뮬레이터 계약은 NEXT_EXECUTION_PLAN.md에만 있다.
