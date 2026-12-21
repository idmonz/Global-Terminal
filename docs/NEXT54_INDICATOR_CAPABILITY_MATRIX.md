# StrategySpec 4.0 · 지표 및 연산자 검증 범위

등록 함수 49개. 소스 필드와 산술 기호는 별도다. PASS는 열 단위 표본 결과이며 함수 전체 인증은 아니다. 벡터 검증은 독립 계산 31개 출력 × 54개 시점 × 원본과 정정본이다. 다른 함수의 정정 검증과 전 포트 브라우저 검증은 NOT_RUN이다.

- 스키마·실행·재개는 tests/test_next54_formula.py의 각 예시 401개 슬롯과 체크포인트 복원 비교다.
- 참조·정정은 tests/test_next54_vector.py에 포함된 수식만 집계한다.
- 마지막 열은 해당 함수를 포함한 템플릿의 Studio → Radar → Lab 통합 실행 범위다. 차트에 직접 표시하는 것은 이름이 있는 숫자 출력이다. 조건 내부 계산은 trace에서 확인한다. 캔버스의 수치 픽셀별 대조는 NOT_RUN이다.

|함수|예시|스키마|실행|재개|독립 벡터·정정|차트 전체 포트|저작·Radar·Lab 표본|
|---|---|---|---|---|---|---|---|
|sma|`sma(close, 20)`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|ema|`ema(close, 20)`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · EMA crossover, Momentum vote, Multi-frame|
|wma|`wma(close, 20)`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|rma|`rma(close, 20)`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|rsi|`rsi(close, 14)`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · RSI recovery, Multi-frame|
|macd|`macd(close, 12, 26, 9).hist`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · MACD strength|
|tr|`tr()`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|atr|`atr(14)`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · Momentum vote|
|bb|`bb(close, 20, 2).upper`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · Band reversion, Multi-frame|
|dmi|`dmi(14).adx`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · MACD strength|
|stoch|`stoch(14, 3).k`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|channel|`channel(20).upper`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · Channel breakout|
|vwap|`vwap()`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · Volume pullback|
|anchored|`anchored(1780272000)`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|obv|`obv()`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|rvol|`rvol(20)`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · Volume pullback|
|roc|`roc(close, 12)`|PASS|PASS|PASS|PASS|NOT_RUN|PASS · Momentum vote|
|volatility|`volatility(close, 20)`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|lag|`lag(close, 1)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|delta|`delta(close, 1)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|slope|`slope(close, 1)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|zscore|`zscore(volume, 20)`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|std|`std(close, 20)`|PASS|PASS|PASS|PASS|NOT_RUN|NOT_RUN|
|lowest|`lowest(close, 20)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|highest|`highest(close, 20)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|total|`total(close, 20)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|abs|`abs(roc(close, 5))`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|min|`min(open, close)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|max|`max(open, close)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|clamp|`clamp(rsi(close, 14), 20, 80)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|pct|`pct(atr(14) / close)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|PASS · Momentum vote|
|bps|`bps(atr(14) / close)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|ratio|`ratio(rsi(close, 14))`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|between|`between(rsi(close, 14), 30, 70)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|cross_up|`cross_up(close, ema(close, 20))`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|PASS · EMA crossover, MACD strength, Band reversion, Volume pullback, Multi-frame|
|cross_down|`cross_down(close, ema(close, 20))`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|PASS · EMA crossover|
|rising|`rising(close, 3)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|PASS · Momentum vote|
|falling|`falling(close, 3)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|edge|`edge(close > open)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|within|`within(close > open, 3)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|consecutive|`consecutive(close > open, 3)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|cooldown|`cooldown(close > open, 3)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|sequence|`sequence(close < open, close > open, 5)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|PASS · RSI recovery|
|latch|`latch(close > open, close < open, 8)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|count|`count(close > open, 5)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|vote|`vote(2, close > open, rsi(close, 14) > 50, volume > 0)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|PASS · Momentum vote|
|score|`score(close > open, 0.6, volume > 0, 0.4)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
|align|`align(h4(ema(close, 21)))`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|PASS · Multi-frame|
|session|`session(8, 16)`|PASS|PASS|PASS|NOT_RUN|NOT_RUN|NOT_RUN|
