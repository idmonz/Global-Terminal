# UX-03 · ORBIT 연구 흐름

가격 위에 전략 현황과 미확인 변경, 개인 관심 항목을 배치했다. 사용자는 첫 화면에서 어떤 버전의 어떤 종목을 어느 UTC 시점에 살펴볼지 선택할 수 있다. 미등록 시 수치 대신 첫 설정과 관심 목록 링크를 제공한다. 날짜가 선택되면 현재 수신함을 과거 브리핑에 노출하지 않는다. Radar는 현재 원장과 선택한 과거 증거를 구분한다. Pro는 실제 캔들, 워치리스트, 기간, 조절 가능한 근거 폭을 유지한다. Classic은 독립 기준시점으로 이동한다고 표시한다.

전략을 게시해도 활성화는 별도다. 확정 행에서 Market chart를 누르면 동일한 종목, SIM, 15m, 봉 종가, 버전, 수정 번호가 유지된다. 새로고침해도 동일한 판정 추적을 다시 불러온다. 개인 식별 문맥은 공개 링크에서 제거한다. 이력은 숫자·텍스트와 색으로 구분한다. 연속으로 참인 구간은 화면에 보이는 첫 봉에만 점을 그린다. 판정은 Python에서만 수행한다. 표시 구간의 시작이 실제 최초 확인과 다를 수 있으므로 원장이 기준이다.

## 참조 검토와 채택 범위

|참고|검토 후 결정|
|---|---|
|[TrendSpider](https://help.trendspider.com/kb/scripts/scripts-scripts-everywhere-scan-backtest-create-alerts)|하나의 조건을 재생과 탐색에서 재사용한다. 검증된 버전 해시로 묶고 자동 통지는 제외했다.|
|[Composer](https://help.composer.trade/article/253-how-do-any-all-conditions-work-in-the-symphony-editor)|ALL·ANY와 잎 부정으로 논리를 드러낸다. 필수 데이터 결손은 별도로 막는다.|
|[OpenBB](https://docs.openbb.co/workspace/analysts/widgets/interacting-with-data)|연결된 매개변수를 URL과 소유권 확인으로 전달한다.|
|[TradingView](https://www.tradingview.com/pine-script-docs/concepts/strategies/)|조건 시각과 다음 시점의 가상 체결을 구분한다. 차트는 기존 Lightweight Charts와 저작자 표기를 유지했다.|
|[Koyfin](https://www.koyfin.com/help/model-portfolio-exposure/)|범위와 분모를 함께 보여준다. 보유 자산을 추정하지 않는다.|
|[CoinGlass](https://docs.coinglass.com/)|상품과 데이터 유형을 분리한다. 계약 없는 파생 수치는 비운다.|
|[World Monitor](https://www.worldmonitor.io/blog/)|장소와 사건 목록을 연결하되 가설과 관측을 구분한다. 14개 합성 사건, 12개 좌표와 기존 2D·3D 폴백을 유지했다.|
|[QuantConnect](https://www.quantconnect.com/docs/v2) 및 [Freqtrade](https://www.freqtrade.io/en/latest/lookahead-analysis/)|재현 가능한 버전·시각·데이터 식별과 미래 입력 교란을 사용한다.|

참고 이미지는 워크플로 분석에만 사용했다. Three.js 정리 매뉴얼은 이번 접근에서 열리지 않아 기존 리소스 해제 코드와 브라우저 반복 실험을 근거로 삼았다. 데이터 없는 추가 3D 효과는 도입하지 않았다. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)를 참고했고 자동 검사는 인증을 대체하지 않는다.

## 관측과 변경

첫 재현에서 날짜 전환 중 빈 캔들 영역이 사라져 CLS 0.110을 기록했다. 차트, 시계, 데이터 품질 자리를 유지해 같은 시나리오에서 0.011로 줄였다. 모바일 스캔 중 버튼 줄이 바뀌고 하단 안내가 떠오르던 현상은 명령부 폭 확보와 최소 높이로 해결했다. 좁은 화면에서는 근거를 바텀 시트로 열고 Escape와 초점 복귀를 지원한다. 한/EN 전환은 브리핑과 Radar 핵심 레이블 범위다. 전면 한글화와 실기기 평가는 남아 있다.

데스크톱·터치 에뮬레이션, 2배 확대, 키보드, 밝은 테마, 감소된 모션, 로딩·저장 실패·차단 상태와 공간 렌더러 실험은 Evidence의 gallery.html, performance.json 및 after/summary.json에서 확인한다. 현장 지표나 경쟁 제품 대비 성능을 주장하지 않는다.

## 최종 측정 · 2026-12-15

Chrome 158.0.8127.108, Windows 10, GTX 1060 3GB, 로컬 production build에서 14개 시나리오와 65개 캡처를 확인했다. 빈 Home 6개 폭의 LCP 표본은 212–620ms, CLS 0이었다. Home 테마·Pro 전환에서 관측된 상호작용 최대치는 1440 환경 32ms와 390 환경 48ms다. 입력 없는 표본은 null이다. 65개 화면의 누적 CLS 최대 0.078, 상호작용 후보 최대 192ms다. Studio의 잘못된 입력에서 232ms를 관측한 후 캔들 모델을 메모화하고 동일 캔버스가 유지되는지 검사했다. 반복 분포나 실사용자 INP를 추정하지 않는다. 모바일 Radar CLS는 0.003이었다.

세부 성능은 after/summary.json에 있다. 배경 Three 청크는 Home에서 검출되지 않았다. 1440과 390에서 실제 렌더된 12개 인스턴스의 60프레임 p95는 각각 약 16.8ms였다. 300개와 1000개 합성 부하에 대해 두 폭에서 각 20회씩 마운트·해제하고 해제 후 관측된 리스너와 옵저버는 0이었다. 이는 데이터 공급 범위나 장기 메모리 무누수 보증이 아니다. axe-core에서 대상 규칙 위반 0건, 루트 가로 넘침 0건이다. 터치·크기와 200% 브라우저 확대를 검사했으며 실물 전화기는 사용하지 않았다.
