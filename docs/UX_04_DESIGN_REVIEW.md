# ORBIT NEXT · UX-04 design decision record

2026-12-15. The two authoritative v5.1 documents and selected originals govern this local implementation. All four offline originals and 71 C3 PNGs decoded in Chromium. Reviewed at consistent scale. The rejected v4 wireframe contributes no assets or CSS. References remain owner-side. File names and the side-by-side review import control in the gallery allow comparison without redistributing them.

|Area|Selected 1440×900 study|Alternative, tradeoff and implementation|
|---|---|---|
|B Home|Home1. Left decision and queue, central market list, assistant at right occupying about 28%. ElifTech image separates an emerald assistant and restrained numeric assets from neutral graphite.|Home2 gives a brief the full width, moving tasks down. Prefer the first queue on mobile. Use original parametric contour drawing and sparse emerald, no fake chat.|
|B+A Markets|Markets1. 1112px analytical field with compact linked right rail like the high chart-to-chrome ratio in selected A. True candle and volume, prices on right.|Markets2 stacks 3 panes under one clock. Useful comparison option, weaker single-symbol precision. Keep optional split and sparse toolbar.|
|B+D Studio|Studio1. 300px library, indented connections, 300px inspector. Distinct logic and timing hues echo the legibility of nested Composer groups.|Studio2 fans out horizontally. Clear siblings but deep trees overflow, especially on touch. Prefer vertical typed editing with stepwise mobile.|
|B+C World|World1. Broad geographic focus with small layer switch and timeline, light and edge depth based on selected C.|World2 reserves 410px for event chronology. Easier long text, weaker geography. Use a collapsible event list. Natural Earth outlines and procedural material only. No inference of measured geography.|

All eight PNGs are concepts using the same local fixture at its last UTC close. Candidate UI such as extra panes and controls is exploratory. C3 before shots used the old personal route and empty local DB. Compare them to empty NEXT at identical dimensions separately from populated journeys. Study and implementation are distinct. Owner aesthetic approval is pending.

## Sources and reuse

[Composer](https://help.composer.trade/article/54-create-tutorial) informs inline conditional groups and sibling operations. [World Monitor](https://www.worldmonitor.app/reference/coverage/) suggests matching layer switches to available records. [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) permits the existing map geometry. [Koyfin](https://www.koyfin.com/help/my-portfolios/) informs holdings grouped around a portfolio. Only workflows inform the design. No competitor assets, external map tiles, reference market numbers or pricing claims. Read-only access does not grant market data rights.

## 구현 후 별도 검토 · 2026-12-15

공통 구현은 apps/web/src/components/next/Workspace.tsx 및 next.css에 있다. 외피 높이 57px와 조건 바 39px, 바탕 #0d0e10, 표면 #191a1e, 상단 #222428, 본문 #f3f5f5, 민트 #85eaca, 논리 #c4aeff, 시간 #ffd18a를 사용한다. 숫자는 고정폭 숫자 기능으로 정렬한다. 한글은 Malgun Gothic 등 시스템 글꼴에 의존한다. Home 외곽 18px와 분석 도구 5px를 구분한다. State의 양·음과 사용자 선택은 각각 텍스트와 상태 속성으로 구별한다.

|항목|내부 점수 / 5|근거와 한계|
|---|---|---|
|B 일관성|4|Home.tsx Orb 원본 타원 그래픽과 검색, 시간, 언어, 프로필을 공유한다. 첫 방문과 21개 관측이 생긴 화면의 우선순위가 달라진다.|
|A 수치 작업|4|Markets.tsx는 기존 Lightweight Charts 엔진을 사용한다. 기존 FinanceChart 외부로 연결된 교차선과 시각화 인스턴스가 공개되지 않아 별도 어댑터를 썼다. 칸별 UI에는 합성 봉·거래량·SMA20 및 출처를 둔다. 1440×900에서 기본 1078×580은 헤더 제외 가시 영역의 54.0%다. 분할 시 교차선은 직전 확정 봉으로 연결된다. Radar의 빈 상태가 여전히 넓고 실제 파생상품 깊이가 없다.|
|C 공간 탐색|3|World.tsx와 personal/scene.ts의 Natural Earth와 절차적 2048×1024 바탕, 광원과 대기, 1440×804 WebGL 면. 레이어·사건·시점·USO 이동과 돌아오기를 확인했다. 위성 영상이나 실제 지형 고도, 독립 그래프 편집은 없다.|
|D 편집|4|Studio.tsx는 중첩 AST의 삽입, 감싸기, 이동, 삭제, 복제, 실행 취소, 버전 분리를 지원한다. 모바일에서 긴 트리와 하단 인스펙터 사이 이동은 개선이 필요하다.|
|계층과 타이포그래피|4|상태를 먼저 보여주고 세부 해시와 원시 자료는 접어 둔다. 390px에서는 도구가 여러 줄로 나뉜다.|
|효율|4|Attention에서 근거와 차트까지 각각 1회. 자동 입력 시간은 실제 사용자 시간과 구분한다.|
|문맥 연속성|3|선택한 전략·시점과 새로고침, 이벤트 왕복 검증. 미저장 편집 초안을 다른 화면에서 자동 복원하지 않는다.|
|데이터 정직성|4|시뮬레이션, 실제 데이터 권리 차단, 모델 부재, 데모 자산과 관측 계보 표시. 정정 시 Home에서 원본 차트 미리보기를 숨긴다.|
|모바일·키보드|3|390px 여정과 Ctrl+K 검색, 200% 확대, 6개 화면 2개 폭 axe를 검증했다. 전체 스크린리더 검증과 실기기 사용자 시험은 남았다.|

기술 검수 과정에서 공통 표의 열 너비 제한이 차트를 축소하던 문제, 차트 표의 키보드 접근, 브라우저 새로고침 뒤 시간만 복구되던 문제를 수정했다. 비교 자료는 Visual ZIP의 before, concepts, after와 Evidence의 browser JSON을 기준으로 삼았다. 정량 검사와 별도로 개발자가 렌더링을 다시 검토했다. 외부 디자이너·소유자 평가는 NOT_RUN이고 OWNER_REVIEW_PENDING이다. C 공간 시각성과 모바일 문맥은 목표 4점에 미달한다. 상용 디자인 승인 게이트는 BLOCKED다.
