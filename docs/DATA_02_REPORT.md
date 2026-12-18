# DATA-02 · 오프라인 계약

기존 lib/binance_public_provider.py는 범용 REST와 ticker, provider_registry와 provider_snapshot_store는 라우팅과 스냅샷, coingecko_public_provider 및 openbb_provider_adapter는 별도 범위다. 과거 시점의 입수 가능성과 권리, 수정 원장을 보장하지 않으므로 네트워크를 호출하지 않고 기존 lib/orbit_data.py의 정수 틱 검증과 집계를 공유한다.

lib/orbit_provider.py의 ProviderCapability와 ProviderRightsRegistry는 출처·상품·모드를 전송 전에 검증한다. 유일한 실행 계약은 SIM BTCUSDT spot, UTC 연속 달력, 호가 단위 0.01과 합성 수량 1이다. 실제 거래소의 틱·로트로 해석할 수 없다. native 15m에 완성된 1h·4h만 집계한다. 봉 배열은 open_at, close_at, O/H/L/C, volume, observed_at, retrieved_at, available_at 순이며 UTC 초다. 원본 close를 기준으로 observed ≤ retrieved ≤ available를 검증한다. 이력 수집 시점이 과거 입수 시점을 증명하지 않는다. 실제 자료를 임의로 과거에 공개된 것으로 채우지 않는다.

시뮬레이션 입력은 최대 1,440개 봉, 페이지당 128개, 전송 계약상 시도당 3초, 429·5xx·timeout 시 최대 3회로 제한한다. 재시도 대기는 Retry-After와 지수 지연 중 큰 값이며 허용 범위를 벗어나면 중지한다. 공급자 시계 허용 오차 30초다. 부분 응답은 gap과 UNKNOWN으로 표시하고 전방 채움과 0 대체를 하지 않는다. 누락 구간이 있는 상위 봉은 만들지 않는다.

페이지별 정규 해시와 데이터셋 해시, provider·rights·quality·시간·관측을 보존한다. tenant, 상품 계약, 범위에 따라 불변 revision을 저장한다. 동일 수집 해시는 멱등적이다. 지식 시각이 역행하는 수정은 거부한다. 마지막 종가에서 900초가 지나면 stale이며 재평가에 쓰지 않는다. tests/test_c3_provider.py가 별도 묶음 산식과 검증한다. 연구 실행은 승인된 고정 합성 v1로 유지하며 ingest에서 자동으로 승격하지 않는다.
