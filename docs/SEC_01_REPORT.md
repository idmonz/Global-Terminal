# SEC-01 · Windows 로컬 검증

2026-12-14. 기존 C1 트리를 보존한 뒤 feature/sec01-integrity에서 보안 변경을 분리했다. 커밋 없이 변경을 이어서 feature/orbit-strategy로 옮겼다. 두 브랜치의 포인터는 같은 HEAD다. 독립 복구에는 Evidence의 security/sec.patch와 C1 기준 패치를 사용한다.

|npm audit|critical|high|moderate|
|---|---:|---:|---:|
|기존 전체|2|11|7|
|기존 운영|1|3|1|
|설치 직후 전체 및 운영 각각|0|0|0|
|최종 전체 및 운영 각각|0|0|0|

- Windows에서 npm ci --no-audit 후 별도 audit 및 npm ls --all 성공. Node 24.16.0, npm 11.13.0. Linux 실행 환경은 없었다. CI의 고정 액션과 Node 버전, audit 실패 처리를 유지했다. npm test가 기존 31개 계약 및 런타임 검증 뒤 C1 6개와 C2 3개도 실행한다.
- [Next Windows 보안 권고](https://github.com/vercel/next.js/security/advisories/GHSA-p293-qw3h-jr36)의 특정 수정 버전 16.3.3과 [권고 목록](https://github.com/vercel/next.js/security/advisories)을 검토했다. Next와 eslint-config-next는 16.5.1, React 쌍은 19.2.9로 맞췄다. [cross-spawn 첫 권고](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)와 [추가 권고](https://github.com/moxystudio/node-cross-spawn/security/advisories/GHSA-w3gc-668g-rf8f)를 함께 고려해 7.1.2를 잠갔다. 빌드와 설치 도구도 감사에 포함했다.
- Next PostCSS override 8.5.35, sharp의 별도 override 제거 후 0.35.6 및 Windows 네이티브 설치 확인. brace-expansion 5.1.4, minimatch 3.1.5 패치 적용 성공. 강제 일괄 업그레이드 없음. 개별 advisory·영향 범위·경로·설치 해소 버전은 Evidence security/exposure.json, before-explain.json 및 양쪽 ls 참조. npm 결과는 조회 시점에 한정된다.
- 프로필 누락 허용을 먼저 재현했다. 서버에서 키별 정확한 필드, 타입, enum, 길이, 자산 고유성과 허용 목록, 버전과 요청 외피를 검증한다. 기존 손상 값은 보존하고 명시적으로 초기화해야 한다. 별도 일반 키의 호환성은 유지한다. 신규 두 키는 로컬 테스트 인증 및 기존 CSRF 검사를 통과해야 한다. 호스팅 저장소는 금지한다.
- SQLite는 version 조건과 충돌 시 삽입 거부를 적용한다. 브라우저는 잠금, 이전 값 비교, 요청 중복 방지, 세션 전환 시 취소 및 잠금을 쓴다. 이전 Web Locks 미지원 환경에서는 프로필 비교만 가능하다. Studio는 그 경우 발행을 거절한다. 브라우저 저장은 같은 브라우저 프로필 사용자에게 공개되며 변조 방지 저장소가 아니다.
- 테스트 계정 A/B, 직접 잘못된 요청, 세션 교체·만료·취소, 동시 생성·수정, 내보내기·삭제, 브라우저 전환·로그아웃, 손상·접근 거부·두 탭 충돌을 검사했다. 계정 브라우저 검증은 별도의 임시 SQLite와 허용된 네 경로 및 로그아웃에만 접근했다. 원격 저장·결제·주문·알림 호출은 없다.
