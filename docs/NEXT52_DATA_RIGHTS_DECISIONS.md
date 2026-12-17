# 원천 데이터 및 공개 경계 · 2026-12-17

승인 범위는 소유 프로젝트 소스의 개발 브랜치, 커밋, 푸시와 초안 PR이다. 실제 데이터 수집은 실행하지 않았다. SIM 산출물은 소프트웨어 재현을 위한 합성 입력이며 시장 데이터 서비스의 배포·판매 권한은 없다. 공개 후보의 신규 지도 경로는 [Natural Earth의 공개 도메인 벡터](https://www.naturalearthdata.com/about/)를 자체 변환했다. Three.js 라이선스 고지를 유지한다. 참고 화면과 위성 텍스처는 포함하지 않는다.

|후보|시간·결손 검토|상업 이용 판정|
|---|---|---|
|Coinbase Exchange 단일 현물|[캔들 문서](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles)에서 무거래 구간이 누락될 수 있다. 구간 시작과 종가 확정, 실제 수신을 별도로 기록해야 한다.|[2026-08-07 약관](https://www.coinbase.com/legal/market_data)은 외부 표시와 파생 저작물 전달에 제한을 둔다. 저장, 캐시, 재생, 표시, 파생, 재배포, 과금 모두 미승인. BLOCKED_RIGHTS|
|Kraken 현물|[OHLC](https://docs.kraken.com/api/docs/rest-api/get-ohlc-data/) 기준 종가 확정 여부를 검증하고 누락 또는 미확정 구간을 제외해야 한다.|[지역별 약관](https://www.kraken.com/legal)에서 이 서비스의 표시, 저장, 재생, 파생, 배포 및 과금 허가를 확인하지 못했다. 각 목적 UNKNOWN, BLOCKED_RIGHTS|

두 후보 모두 계약 당사자·지역·현물 페어·기간·보관일·인증·요율·요청 한도·상업 특약·철회 조건은 확정되지 않았다. 선정 전 호출 예산은 0이다. 승인 후에도 UTC 봉 종료, 관측·수신·가용 시각, 원문 해시, 지연과 재발행을 분리해야 한다. 서명된 운영 권한은 미구현이다. 로컬 FixtureGrant는 서버 정적 레지스트리의 일부 용도만 허용하며 만료, 철회와 상업적 용도 거절을 테스트한다. 경로는 lib/orbit_provider.py, lib/orbit_derivatives.py 및 tests/test_next52_rights.py다.

OI와 변화량은 계약 수, 승수는 BTC 단위다. 예상·실현 펀딩은 구간당 비율 및 지급 시각을 구분한다. 지연, 장애 및 미래 값은 이용 가능 시점까지 차단한다. 실제 파생 관측과 AST 필터는 비활성이다. OHLC로 청산량과 주문 흐름을 대체하지 않는다.

공개 저장소 최상위에서 명시적 배포 라이선스를 확인하지 못했다. [GitHub 안내](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)에 따라 공개 열람과 소스 재사용 권한을 분리해 검토한다. 공개 설정, 라이선스 및 기존 커밋은 그대로 두었다. 기존 제3자 의존성·고지·배포 방식과 독점 상품화의 양립 여부는 법무 검토 대상이다.
