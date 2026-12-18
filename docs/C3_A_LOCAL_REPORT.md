# Global Terminal · C3 독립 검토용 보고서

기준일 2026-12-15. 결론은 로컬 합성 연구 흐름 검증 통과, 상용 운영 NO-GO다. 단일 활성 계획 PHASE_6Q의 운영 차단을 유지한다.

|게이트|상태|증거와 범위|
|---|---|---|
|R01|PASS|HEAD dfb4ecd8과 이전 C2 트리 540427ed 보존. before와 patch-check.txt 참조|
|R02|PASS local|Windows 설치, npm full·prod 및 새 Python 감사. 상용 라이선스와 호스팅 보안 검증은 미완료|
|R03|PASS|1,440개 전 시점의 독립 산식과 v1 골든 해시 일치|
|R04|PASS|Studio 게시 → 연구 활성화 → 수동 스캔 → 확인 → 증거 → 동일 종가 차트 → 수정 → 교체 → 중지|
|R05|PASS|실제 서버 재시작, 자식 프로세스 강제 종료 전후, 같은 구간 동시 재시도 및 읽음 보존|
|R06|PASS local|지연된 상위 봉, 미래 교란, 누락, 과거 시점 단일 정정과 철회. 장기간 연쇄 정정은 후속|
|R07|PASS local|게스트와 두 테스트 계정, CAS, 소유자 외 조회·변경·내보내기 거부와 삭제 격리|
|R08|PASS offline|합성 BTCUSDT spot 어댑터와 원장. 실제 공급자는 BLOCKED_RIGHTS|
|R09|PASS lab|14개 브라우저 시나리오, 변경 후 PNG 65개, 6개 동일 폭 이전 화면, 키보드·터치 에뮬레이션·200% 확대·다크·라이트·한글 주요 레이블|
|R10|PASS lab|로컬 3종목 × 1,440개 봉, 5회 중앙값 0.921초, 최근접 순위 p95 1.149초, 프로세스 최고 29,976 KiB. 취소 64–76ms. 현장 성능은 미측정|
|R11|PASS bounded|v1과 v2의 별도 게시·활성화, 편집 가능한 두 조건 규칙, 2,880건 동시 스캔, Studio/step/scan 해시 일치|
|R12|로컬 검증|전체 Git 트리 1,184건, 집중 50건, 웹 기본 검사 및 빌드. 최종 ZIP 검증은 동봉 status.json과 logs 참조. 원격 배포 차단|

## 재현된 상태 경로

합성 시간 UTC로 2026-06-01 00:15부터 06-16 00:00까지의 BTCUSDT를 사용한다. v1 8/12에서 399개 UNKNOWN은 모두 BLOCKED_DATA다. 이후 WATCHING 224개, DEVELOPING 742개, CONFIRMED 75개다. 전체 FALSE는 966개다. 봉 수와 받은 이벤트 수를 구분한다.

- 등록 직후 WATCHING 미평가 상태에서 첫 16개 봉을 읽어 BLOCKED_DATA 전이 하나를 저장했다. 이후 1,424개를 읽어 164개 전이를 더 저장했다.
- 06-05 04:00에 충분한 4h 창이 확보돼 DEVELOPING, 09:30에 CONFIRMED, 09:45에 DEVELOPING으로 돌아갔다. 같은 시계에서 재확인만 억제하며 매도 의미는 없다.
- 06-15 22:15 확인의 bias 근거는 20:00에 이용 가능했던 4h 봉이다. trigger는 22:15 종가 7,747,794틱, EMA 약 7,738,070.497틱이다. Inspector와 차트 표의 마지막 종가 시각, 재생 결과 TRUE가 일치했다.
- 읽음 뒤 미확인 수 165 → 164. 실제 테스트 서버 종료·재기동 후 전체 조회가 같았고 재시도는 평가 0, 추가 이벤트 0, 중복 억제 1이었다. v2라는 이름의 규칙 스키마와 별개로 기존 EMA 게시 이력에서 길이 8을 10으로 바꾼 두 번째 버전으로 명시적 교체했다. 첫 이력은 INACTIVE로 남았다.
- 별도 강제 종료 실험은 커밋 전 커서 없음·전이 0, 커밋 후 04:00 커서·전이 1이었다. 실제 물리 디스크 장애와 분산 장애는 재현하지 않았다.

골든 SHA-256은 209077ac4c9f22d786f87439d19209b81ac20824429d2789f052e65cfec0b8dc다. 각 봉의 해시 배열을 다시 해시한 값은 2eadda83215a35d8e553e9526945c260c5f7633fec6635d6bb96cefc623efff8이다. 모드·실행 시각·랜덤 ID를 포함한 원장 전체는 실행별로 달라진다.

## 구현 파일과 한계

- lib/setup_radar.py, backend/api/radar.py, radar_local.py, apps/web/src/app/api/radar/route.ts가 거래 없는 로컬 경계다. 계정용 테스트는 격리 서버에서만 켠다. 기존 운영 API는 기본 비활성이다.
- PersonalWorkspace, Studio, RuleStudio, Radar, useRadar, MarketPanel, FinanceChart와 radar.css가 개인화 상태, 차트와 근거를 연결한다. 프로필, Classic과 World 기존 경로를 유지한다. 별도 앱 전체 번역과 화면 외 알림은 제공하지 않는다.
- lib/orbit_provider.py와 static/orbit-rights.json은 오프라인 데이터 계약이다. lib/orbit_rules.py와 orbit_strategy.py가 판정을 담당한다. scripts/radar_workspace.py는 복제본 이전, scripts/benchmark_radar.py와 tests/test_c3_* 및 웹 스크립트는 재검증에 사용한다.
- C2-D는 설계만 있다. 승인된 실데이터·실기기·Linux·호스팅 검증이 없는 상태에서 투자 성과나 운영 준비를 주장하지 않는다. 변경 파일 전체와 복원용 차이는 Evidence의 changes.txt와 changes.patch에 있다.
