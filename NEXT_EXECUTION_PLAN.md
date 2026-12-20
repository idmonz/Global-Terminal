# ORBIT NEXT 5.4 · 후속 연구

운영 계획은 PHASE_6Q 단독이다. NEXT54_INTEGRATED_QA.md와 제출본의 128개 판정을 기준으로 미완료 항목을 추적한다. 우선 3.2 문서 복제 변환과 독립 원장 검산, 임의 중단·형제 분기 재현, 6M·6N 지연 분포를 검증한다. 다음은 시장 화면 통합, 모바일 접근성과 호스팅 권한 철회다. 선행 검증 전 고급 체결과 외부 연동은 보류한다.

---

# ORBIT NEXT 5.3 연구 후속 검증

[통합 검증](docs/NEXT53_INTEGRATED_QA.md) 기준으로 Phase 6Q만 유지한다.

1. P0에서 버전별 이벤트 계보와 중첩 Exit, 장기 수정 분기의 전체 시점 대조, 포트폴리오 통화·벤치마크 및 요청 한도 행렬을 닫는다.
2. 비정상 종료와 계정 철회 시점, 사용자별 보존·내보내기·삭제, 임시 실행 재개, 화면별 키보드·모바일 검증을 보강한다.
3. 선행 무결성 검증 후에만 별도의 실행 버전으로 봉 내부 모호성, 부분 청산, BE, 추적 손절, 제한적 숏, 비용 민감도와 시간순 OOS를 순서대로 검증한다.
4. P2 실데이터, 모델, 지도 권리, 실기기와 참가자, 호스팅은 [소유자 결정](docs/NEXT53_OWNER_DECISIONS.md) 전 차단한다.

## ORBIT NEXT 5.2.1 후속 검증 기록

Phase 6Q 단독 활성. 이 문서는 운영 전환 지시가 아니다. [통합 결과](docs/NEXT52_INTEGRATED_QA.md)와 [복구](docs/NEXT52_RECOVERY.md) 참조.

1. 3.1 장기 이력의 구간 재개와 수정 분기를 우선 검증한다. 첫 불일치 봉과 재귀 지표, 근거 해시, 사용 메모리, 취소 지연을 기록한다. 역순·지연·결손·만료 ICT 시나리오를 각각 독립된 원장으로 대조한다.
2. 두 브라우저 탭에서 초안을 동시에 수정하고 연결 종료, 재시작, 동의 철회 전후의 복구와 거절을 확인한다. 사용자별 내보내기와 삭제의 범위를 확정한다.
3. 차트 영역 선택과 다중 종목 복원, 한국어 및 키보드 동선을 보완한다. 실기기와 동의된 참가자 평가 후 소유자 디자인 결정을 받는다.
4. 독립 부하 환경에서 기존 6O 5종목 지연 변동을 원인별로 분리한다. P0 통과 후 비용 민감도와 시간 분할, 이후 장중 모형을 별도로 검토한다. 실데이터·모델·호스팅은 각각 권리와 권한 확인 전 차단한다.

## 이전 ORBIT NEXT 이후 로컬 검증 기록

Phase 6Q 단일 활성 상태를 유지한다. 아래 내용은 로컬 제안이며 단계 승격 권한을 부여하지 않는다.

1. 소유자 검토 전 390폭 전략 편집의 선택 노드 이동과 미저장 초안 복구를 개선한다. 왕복 시 미저장·발행·활성 버전을 혼동하지 않는지 실기기에서 검증한다.
2. 실제로 동의한 참가자의 첫 전략 작성 시간과 근거 접근을 측정한다. 실제 개인 정보나 가격을 외부로 보내지 않는다. 모델·데이터 접근과 공개 배포는 별도 결정이다.
3. 다중 분기 보관과 세션 철회, 100건 초과 Attention 정렬·필터·내보내기, 지연 시세와 장시간 GPU 회귀를 먼저 검증한다. Linux 및 호스팅 검증 결과를 증빙한다.
4. 승인된 단일 현물 공급자가 결정되면 수집·표시·파생·재배포 권리, 시계 오차와 결손을 사전 검증한다. 승인 전 BLOCKED_RIGHTS를 유지한다.

## C3 당시 제안 · 과거 기록

# 다음 검증 단위

활성 계획은 docs/exec-plans/active/PHASE_6Q.md 하나다. 아래는 로컬 연구 제안이며 승격·배포 승인과 분리한다.

1. 동일 v2 전략에서 정정된 15분 관측 하나가 이후 4h 집계와 재귀 지표에 미치는 범위를 별도 분기로 재실행한다. 원본·정정본을 같은 시점에 비교하고 원장·커서·읽음 불변과 분기 해시 재현을 검증한다. 현재는 단일 시점 정정만 구현했다.
2. Linux 클린 설치와 모바일 실기기, 인증·철회·재시작, 보안 및 데이터 권리 결정을 C3_OPEN_DECISIONS.md와 대조한다. 허가 후에만 하나의 현물 소스에서 원문 해시와 입수 시각을 검증한다. Classic 스냅샷 6개는 별도 검토한다.
3. C2-D는 설계 단계다. 단일 long/flat 연구 모형에서 종가 판정 뒤 최초 이용 가능한 다음 봉의 시가만 가상 체결 후보로 둔다. 초기 현금과 고정 비중, 수수료·슬리피지 가정, 잔액 한도와 틱 반올림을 명시한다. 누락된 다음 봉은 보류하고 봉 내부 순서가 불명확하면 미해결로 기록한다. 체결 원장과 현금, 손익, 최대 낙폭, 표본 수, 시계열 IS/OOS를 별도 산식으로 대조한다. 현재 조건 재생과 섞지 않는다. 최적화·외부 주문·성과 보장은 제외한다.

운영 스케줄러, 결제, 실거래, C3-B/C4, 6R 전환은 승인되지 않았다.


## ORBIT NEXT 5.5 follow-up · research only

See docs/NEXT55_INTEGRATED_QA.md for measured coverage. Keep PHASE_6Q as the sole active operating plan.
First close registry boundary, legacy migration, revision cursor and risk oracle gaps. Repeat load tests without relaxing thresholds.
Then consolidate chart scope and link groups across Radar, Markets and Formula, add per-account layout and consent tests, and verify device accessibility.
Keep advanced execution gated until the related P0 evidence is complete. Provider and hosted permissions remain blocked.
