# 검토 및 복구

기준은 2605387683a8588ec1f23288147e7a10ff871405다. Evidence의 SOURCE.json 및 Source ZIP 주석에서 제출 커밋과 트리를 확인한다. 새 디렉터리에 소스를 풀고 파일별 source-files.sha256과 대조한다. Git 단독 파일과 줄바꿈 차이는 SOURCE.json의 목록을 따른다.

기존 작업 디렉터리는 그대로 두고 별도 clone에서 기준 커밋을 checkout한다. Evidence의 changes.patch는 기준에서 제출 트리로의 binary diff다. git apply --check 후 적용하고 역방향은 새 복제본에서 git apply -R --check로 검사한다. makepatch.ps1은 별도 인덱스에서 양방향 트리를 검증한다. 공유 브랜치 복구가 필요하면 검토용 revert 커밋을 별도로 준비하며 이력을 강제 변경하지 않는다.

연구 DB는 먼저 쓰기를 중지하고 SQLite backup으로 새 경로에 복사한다. integrity_check와 테이블별 행 해시를 확인하고 복제본에서만 초기화한다. orbit_quant54가 추가된다. 복구는 원래 백업의 새 복제본을 이전 코드와 여는 방식이다. 최신 기록은 따로 유지한다. 이번 시험은 합성 표식과 구버전 스키마를 사용했고 실제 사용자 DB는 변경하지 않았다.
