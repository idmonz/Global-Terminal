# UX-05 디자인 검토

소유자 선정 원본 4점, v5.1 PNG 107장과 비교판을 내부에서 검토했다. 공개 소스에 제3자 화면은 넣지 않는다. Visual Review의 원본 불러오기는 소유자 로컬 파일만 읽는다.

|화면|비교 및 결정|잔여 격차|
|---|---|---|
|Home · B|ElifTech의 금속성 윤곽, 차콜 면과 독립적인 보조 영역을 참고했다. Home1 우측 세로형이 Home2 가로 배너보다 첫 관측과 연구 목록을 덜 밀어낸다. 사용자 보유 목록과 전략 조사를 연결하고 그라데이션 곡면을 자체 생성했다.|원본의 조형 정밀도, 보유 자산 기여도 요약, 어시스턴트 상호작용은 부족하다. 실제 모델 없음|
|Markets, Radar, Portfolio · B+A|Robinhood Legend의 수치 밀도와 [TradingView](https://www.tradingview.com/support/solutions/43000694474-parallel-chart-connections/), [TrendSpider](https://help.trendspider.com/kb/charting/interface-overview)의 복수 차트 및 시간축 탐색을 비교했다. 마커, SMA/EMA와 ATR, 거래·상태 이력, 동기화와 독립 보기, 사용자 보유 수량을 구분한다.|드로잉, 독립 종목 다중창, 영역 전체의 FVG 음영, 고밀도 마커 직접 선택은 남았다. 상세 시점은 Evidence timeline에서 선택한다.|
|Studio · B+D|Composer의 계층과 삽입 위치를 기준으로 Studio1의 트리와 인스펙터를 기본으로 택했다. Studio2는 보조 그래프로 발전시켜 동일 AST를 가로 연결한다. 노드 선택 시 설정을 편집한다.|깊은 트리에는 가로 스크롤이 필요하다. 드래그 연결, 미니맵 및 전 노드 축소는 미지원이다.|
|Lab · B+D+A|[QuantConnect의 체결 모형](https://www.quantconnect.com/docs/v2/writing-algorithms/reality-modeling/trade-fills/supported-models)과 비교해 실행 가정, 원장, 비용 및 실험 비교를 나눴다. 좁은 화면에서 설정·결과·체결·비교를 분리했다.|고급 장중 체결과 검증된 워크포워드가 없다.|
|World · B+C|선정 원본과 [World Monitor](https://www.worldmonitor.app/dashboard)의 지리 레이어를 비교했다. World1 유지로 좌측 필터와 우측 설명을 분리한다. World2 확대 구도는 지구와 패널이 더 많이 겹친다. 가설과 합성 사건을 구분한다.|관측 기반 인과관계·공급망·밀집 군집화는 미검증이다. 그래프는 제한된 연결 탐색만 제공한다.|
|Memory, Copilot · B|노트와 시각·분기·실험 근거를 연결한다. [OpenBB](https://docs.openbb.co/)와 [Koyfin](https://www.koyfin.com/help/data-overview/)의 워크스페이스와 원천 폭, [CoinGlass](https://www.coinglass.com/open-interest)의 실제 파생 데이터 대비 범위가 좁다.|완전한 다국어 용어 정리, 모델 연결, 사용자별 다중 창 복원은 미완료다.|

1440×900에서는 전역 셸 96px를 제외한 1440×804가 기준이다. 차트 1078×580은 약 54.0%, 지구본 캔버스는 오버레이 아래까지 100%다. 실제 가시 지구 면적과 동일하지 않다. 390×844에서 스튜디오 선택 직후 하단 편집, Lab 개별 탭 및 터치 경로를 확인했다. 같은 SIM 화면과 양성 전용 ICT GOLD는 다른 조건이므로 비교 갤러리에서 구분한다. 초기 분할 복원 검사 실패, 데스크톱 탭 열 배치, 그래프 줄바꿈 문제를 수정했다.

개발자 평가 5점 척도에서 정직성 4, 위계·재질·밀도·연결 작업·일관성·모바일·접근성 각 3이다. 제안 기준 미달이며 독립 디자인 승인 BLOCKED다. 실제 참가자 테스트는 NOT_RUN이다.
