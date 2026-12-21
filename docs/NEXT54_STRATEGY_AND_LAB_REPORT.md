# 전략별 연구 결과

합성 BTCUSDT 15분봉 1,440개를 기준으로 한 long/flat 결과다. 아래는 청산된 가상 거래 수와 Entry 미확정 봉 수다. 빈 화면 작성은 JSON 왕복, 공개 범위가 사용자로 한정된 발행, SIM 활성화, 실행, 신호 선택, 시장·원장 확인, 노트 저장과 동일 시점 근거 복원까지 검증했다.

|전략|작성|거래|UNKNOWN|
|---|---|---:|---:|
|EMA crossover|예시|23|26|
|MACD strength|예시|48|34|
|RSI recovery|예시|3|14|
|Band reversion|예시|27|20|
|Channel breakout|예시|18|20|
|Volume pullback|예시|34|6|
|Momentum vote|예시|37|10|
|Multi-frame|예시|38|26|
|Pulse · EMA 이후 RSI|빈 화면|44|10|
|Histogram · EMA 이후 MACD hist|빈 화면|93|18|
|Anchor · 4h EMA를 15m에 정렬|빈 화면|25|160|
|Negative control|빈 화면|0|0|

예시별로 음수 기준의 대조 조건을 적용해 0회 체결을 확인했다. 한 틱 정정, 73봉·31봉 단위 재개, 정정 전 값 불변을 검사했다. datasets 및 trace·원장은 Evidence의 browser/formula.json과 logs/match-final.log에 기록했다.

60,000봉 EMA 실행에서 BTC 1,034건, ETH 1,035건, SOL 1,054건이다. BTC의 최종 NAV는 약 2,038.71 USDT였다. 비용 차감 손실도 그대로 표시한다. BTC ICT 3.2 자연 표본 원본과 정정본은 각각 0건이다. 거래량이나 수익성을 주장하는 자료로 사용하지 않는다. 동일 엔진의 독립 실행과 수학적 독립 검산은 구분한다. 전자는 전체 해시 및 원장을 검증하고 후자는 별도 식으로 31개 출력과 일부 잔액을 검증한다.
