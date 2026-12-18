# DATA-02 · 권리 원장

기준일 2026-12-15. 기계 판정 원장은 static/orbit-rights.json이다. 공개 접근 가능성으로 표시·저장·상업 이용 권한을 추론하지 않는다.

|공급자|근거|승인 판정|
|---|---|---|
|ORBIT generator|scripts/export_orbit.py, static/orbit-v1.json, orbit-ohlcv-1|로컬 합성 연구용 표시·캐시·저장·파생·재생 허용. 유료 사용과 외부 재배포는 승인 범위 밖|
|Binance Spot BTCUSDT|[현물 시장 문서](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints), [약관](https://www.binance.com/en/terms), [API 약관 경로](https://www.binance.com/en/terms-api)|유효한 계약 버전과 소유자 허가 없음. 약관 본문과 API 약관 접근 불완전. 인증, 지역, 계정, 상업 표시·저장·재생·파생·재배포 모두 미확정, BLOCKED_RIGHTS|
|CoinGlass 및 기타 계약|[공식 API 안내](https://docs.coinglass.com/)|OI·펀딩·청산은 별도 계약이 필요해 연결하지 않음|

소유자가 허가 범위, 계약 링크·버전과 날짜, 보존 기간, 사용 지역, 상품, API 자격, 상업적 표시와 파생·재배포 조항을 증빙해야 한다. 승인 후에만 어댑터를 별도 검토하고 원문 해시와 시각을 보존한다. 현재는 실제 요청·응답·원본 제공이 모두 NOT_RUN이다. 모의 요청 한도는 제품 내부 설계값이다.
