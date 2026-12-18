# C2-A/B 로컬 검증

연구 전용 EMA 한 가지를 실행했다. 브라우저에서 음수 창을 거절하고 8·12 조건을 저장했다. 새로고침 후 1,440개 시점에서 TRUE 75개와 UNKNOWN 399개를 확인했다. TRUE 시점으로 돌아가 두 규칙의 이전 값, 종가와 EMA 및 데이터 ID를 확인했다. 내보낸 JSON에 임의 필드를 넣은 입력은 거부됐다. 정상본을 다시 연 뒤 4시간 창을 10으로 변경해 v2를 저장하고 v1 대비 차이를 확인했다. 두 번째 저장 후 재조회와 모바일 차트도 확인했다.

검증 기능과 저장은 명시적으로 나뉜다. Python이 중지되거나 계정·저장소·데이터 무결성에 문제가 있으면 발행을 차단한다. 운영 DB가 없는 로컬 실행과 계정별 임시 SQLite 검증만 수행했다. 일반 그래프 작성, 필터 조합, 실시간 수집, 모델 호출, 수익률 분석이나 주문 기능은 없다.

## 로컬 재현

저장소 루트에서 requirements.txt와 requirements-api.txt의 Python 환경을 준비하고 npm.cmd --prefix apps/web ci 후 npm.cmd --prefix apps/web run build를 실행한다. 서로 다른 터미널에서 다음 명령을 실행한다.

```powershell
python -m uvicorn backend.api.orbit:app --host 127.0.0.1 --port 8372 --no-access-log
npm.cmd --prefix apps/web run start -- --hostname 127.0.0.1 --port 3475
```

브라우저에서 http://127.0.0.1:3475/?workspace=personal&mode=fixture&view=studio 를 연다. 인증 없는 새 브라우저 프로필로 재현할 수 있다. Validate draft, Publish locally, 새로고침, Run replay, Inspect closed bar 순서다. 완전한 QA에는 Evidence의 재현 지침을 사용한다. 필드별 오류는 Python의 검증 응답을 우측에 보여준다.
