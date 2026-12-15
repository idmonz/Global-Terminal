# C1-C · ORBIT 워크스페이스

## 설계와 연결

[Linear의 계층 설계](https://linear.app/now/behind-the-latest-design-refresh)를 참고해 기존 민트색 강조와 어두운 면, 밝은 테마를 유지하고 Focus의 첫 질문을 관심 종목과 관련된 주의 항목 수로 정했다. 작은 화면은 요약·브리프·차트·목록 순서다. [OpenBB의 연결 입력](https://docs.openbb.co/workspace/analysts/widgets/interacting-with-data)에서 착안해 종목, 자산군, SIM, 요청·유효 간격, 조회 범위, 시점, 원래 화면, 이벤트 및 선택한 버전을 URL로 연결했다. 개인 설정은 로그인 범위별로 복원한다. URL의 버전은 공개 복사에서 제외하고 선택한 공개 자료 ID만 허용한다. 사용자 설정이 바뀌지 않도록 AI는 비활성화했다.

|동선|동작과 한계|
|---|---|
|Home → Markets → News → 뒤로|같은 종목과 시점 유지. 정확한 종목 뉴스가 없을 때 시장 뉴스는 독립 자료로 분리한다.|
|World → 자산 → 뒤로|event_id로 유지하고 기존 지도에서만 marker_id로 변환한다. 출처·지역·레이어·UTC 제한과 관련 테마의 가설을 표시한다.|
|Watchlist → Attention → 근거|기존 데모 목록과 프로필 관심사를 구분한다. 공통 Inspector는 데스크톱에서 접을 수 있고 작은 화면에서는 대화상자로 연다. 숨김은 현재 보기만 유지한다.|
|Daily Brief, Memory, Portfolio|검증된 계약의 주장, 메모, 가상 보유 비중을 읽기 전용으로 제공한다. 가용 시각을 모르면 특정 시점에서 제외한다.|
|프로필 → 저장 → 재접속|명시적인 시장·방식·간격·관심 순서에 따라 다시 구성한다. 기존 잘못된 값은 오류와 초기화 선택을 제공한다.|
|Pro 및 Studio|기존 FinanceChart의 Lightweight Charts를 사용한다. UTC 캔들·거래량과 표를 제공한다. 15m과 4h가 필요한 Studio는 세 종목만 지원한다.|
|Classic 전용 뷰|시장 지도, 옵션, 랩 등 나머지 기존 뷰는 별도 스냅샷이다. 공통 근거 패널이나 asOf를 적용하지 않으며 브라우저 뒤로 돌아온다. 기존 전체 화면은 그대로 유지했다.|

[시계열 축](https://tradingview.github.io/lightweight-charts/docs/time-scale), [키보드 접근](https://vercel.com/design/guidelines), [WCAG 2.2](https://www.w3.org/TR/WCAG22/)의 원칙을 적용했다. 첫 검사에서 지도 버튼이 겹쳐 실제 표시 폭에서 48px 이내 항목을 묶었다. 선택과 순환은 목록에서도 가능하다. 기존 War Map 변환기가 생성한 시나리오 12개와 기존 중첩 사건 2개를 포함한다. 위치 미상 1개는 목록에만 남고 지구본은 고유 위치 12개를 그린다. 3D에서는 동일 위치를 통합하고, 근접 위치의 화면상 군집화는 2D에 한정했다.

## 검증

브라우저 10개 시나리오, PNG 40장과 재생성한 기준 6장, 이전 21장을 Evidence에 구분했다. 최종 PNG를 직접 비교했다. 차트·지도 비어 있지 않음, 6개 폭, 키보드·터치·포커스 복귀, 색상 모드, 장문 스트레스, 오류·부분·저장 실패, 무 WebGL·비동기 로딩 실패·컨텍스트 소실을 확인했다. 긴 한국어와 영어는 테스트에서 주입한 라벨이다. 전체 번역은 제공하지 않는다. 브라우저 확대는 임시 Chromium 확장의 tabs.setZoom 및 getZoom으로 2배를 확인했고 CSS 뷰포트는 712×477이었다. axe-core 태그 검사 위반 및 페이지 가로 넘침은 0건이다. 접근성 인증은 아니다.

[Web Vitals](https://web.dev/articles/vitals) 기준을 참고한 단일 장비 실험이다. Home은 457,306 전송 바이트, 6개 폭의 LCP 228~528ms, CLS 0을 기록했다. 로딩 중 푸터가 움직이던 390px의 0.168을 본문 공간 확보로 해결했다. Pro와 테마 전환에서 관측한 최장 상호작용 후보는 1440px 32ms, 390px 48ms다. 16ms 미만은 측정하지 않았고 실제 사용자 INP는 없다. 시점 변경을 누적한 stale 캡처의 레이아웃 이동 합계 0.112는 추가 개선 대상이다.

[Three WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer)와 [리소스 해제](https://threejs.org/manual/en/how-to-dispose-of-objects.html) 기준으로 기존 r180을 유지했다. Home 초기 로드 스크립트에 Three 렌더러가 포함되지 않음을 점검했다. GTX 1060 3GB에서 실제 페이지 첫 Spatial 진입 / 재진입은 1440px 227 / 131ms, 390px 176 / 206ms였다. 각각 60프레임 p95 16.8ms다. 300·1,000개 합성 부하와 두 뷰포트의 네 조합에서 각각 20회 생성·해제, 중앙값 59.88FPS, p95 16.8ms를 기록했다. 각 20개 컨텍스트 해제 및 추적 리스너·관찰자 잔여 0을 확인했다. 힙 표본은 summary.json에 있다. 모바일은 에뮬레이션이며 장기 GPU 누수나 실기기 검증은 남았다.
