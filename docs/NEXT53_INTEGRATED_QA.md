# ORBIT NEXT 5.3 · 검증과 재현

개발 기준은 feature/orbit-next-v5.2의 a3e526ff16a06a50c5f0060b5780f4ac97278b28이다. [Draft PR 17](https://github.com/idmonz/Global-Terminal/pull/17)에서 검토한다. Phase 6Q만 활성이다. P0 전체와 상용 출시는 보류한다.

## 독립 실행

새 폴더에 소스를 풀고 Python 3.12 격리 환경 및 Node 24에서 아래 명령을 실행한다. npm·pip 설치 및 취약점 조회는 패키지 레지스트리를 이용한다. 연구 동작에는 실제 계정, 모델, 공급자 키가 필요 없다.

```sh
python -m pip install -r requirements-api.txt
npm --prefix apps/web ci
python -m pytest -q -o addopts="" tests/test_next53_risk.py tests/test_next53_binding.py tests/test_next53_boundaries.py tests/test_next53_history.py
python -m scripts.next53_replay
python scripts/validate_agent_harness.py
python scripts/run_smoke_tests.py
python -m pytest -q
npm --prefix apps/web test
npm --prefix apps/web run lint
npm --prefix apps/web run build
npm --prefix apps/web audit --audit-level=high
```

Chrome 설치 후 다음 세 명령은 별도 PowerShell 터미널에서 실행한다. 기존 연구 DB를 연결하지 않는다. QA 서버가 종료되면 임시 데이터는 사라진다.

```powershell
python -m scripts.radar52_qa --ict
$env:GT_RADAR_QA="isolated-52"; npm.cmd --prefix apps/web run start -- --hostname 127.0.0.1 --port 3482
npm.cmd --prefix apps/web run visual:phase53
```

http://127.0.0.1:3482/orbit?mode=fixture 에서 60k를 연다. Studio에서 발행하고 활성화한다. 실행 중 취소 후 다시 실행한다. 사건을 선택하고 Markets의 비교 종목을 확인한다. Memory에서 저장한 노트를 열어 Copilot의 인용을 복원한다. Lab에서 정정 분기를 만들고 동일 버전을 실행한다. 기존 1,440봉 경로와 장기 연구의 발행물은 별도로 보존한다.

## 결과와 한계

Windows 엔진·API 통합 시점 전체 회귀 1,298건 통과, 경고 110개였다. 그 뒤 지연된 FVG 두 방향과 CHOCH 경계 등 6개 검사를 추가했고 5.3 집중 검사 15건을 재실행했다. 웹 15건과 빌드가 통과했다. 기존 WatchlistDesk lint 경고 1개가 남았다. 전체 C3 14개 시나리오, 기존 ICT와 단순 연구의 데스크톱·모바일, 장기 브라우저와 별도 CLI를 비교했다. 최초 6M·6O 지연 실패, 저장된 연구를 실행으로 중복 계수한 자동화 오류, 같은 시점 재선택 시 빈 차트, 1시간 봉 지식 시점 이전 범위를 사용하는 결함의 기록을 보존한다.

[엔진](NEXT53_ENGINE_CONTRACT.md) · [데이터](NEXT53_DATA_RUNTIME_REPORT.md) · [UX](NEXT53_UX06_REVIEW.md) · [결정](NEXT53_OWNER_DECISIONS.md). Evidence/status.json이 원본 49개와 추가 계약의 재판정표다. SOURCE.json과 commits.txt에서 최종 해시를 확인하고 logs/ci-final.log와 대조한다. 독립 브라우저 검증 기록과 테스트 범위를 넘어선 상용 준비 주장은 하지 않는다.

## 복구

원래 체크아웃은 그대로 둔다. 별도 복제본에서 다음과 같이 감사 기준을 연다.

```sh
git clone --no-checkout --branch feature/orbit-next-v5.2 https://github.com/idmonz/Global-Terminal.git orbit-audit
cd orbit-audit
git switch --detach a3e526ff16a06a50c5f0060b5780f4ac97278b28
git rev-parse HEAD
```

5.1 복구점은 4f0781888a29277071aaaf33f84deca97e10749e다. 이번 Evidence의 base.patch는 main 기준 dfb4ecd8에서 5.2.1까지, changes.patch는 거기서 최종 SHA까지다. makepatch.ps1은 별도 인덱스에서 양방향 트리를 검증한다. 시험 DB는 SQLite backup API로 복사한 호환 시점 사본에서만 복원한다. restore.py에서 기존 64개 테이블의 스키마·내용을 보존하고 65개로 초기화한 뒤 복구했다. 실제 DB를 다운그레이드하거나 수정하지 않는다.
