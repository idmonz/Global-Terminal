# ORBIT NEXT 연구용 복구

독립 복제본을 사용한다. 현재 사용자 작업 트리에서 reset, clean, checkout으로 되돌리지 않는다.

```sh
git clone --no-checkout --branch feature/orbit-next-v5.2 https://github.com/idmonz/Global-Terminal.git orbit-review
cd orbit-review
git log --oneline dfb4ecd8..HEAD
git switch --detach 4f0781888a29277071aaaf33f84deca97e10749e
git rev-parse HEAD
```

위 시점이 공개 v5.1 기준선이다. 최초 안정 시점은 dfb4ecd818beea8a65d8e8ac0c40b60485ecbf01이다. 최종 버전은 Evidence의 commits.txt 마지막 줄 첫 번째 SHA로 같은 방식으로 선택한다. base.patch와 changes.patch는 각각 안정 시점에서 기준선, 기준선에서 검증 버전으로 이동한다. 임시 인덱스에서 적용 후 역순으로 취소하고 각 트리 해시를 대조한다. PR을 병합하지 않아 main 복구 작업은 필요하지 않다.

서버를 중단하고 별도 경로에 SQLite backup API로 복제한 동시점 백업과 버전을 짝지어 보관한다. WAL이 활성인 파일을 직접 복사하지 않는다. 복제본에서만 integrity_check, 소유자별 행과 버전·커서·읽음·노트·실험 해시를 비교한다. 이전 버전은 해당 버전의 백업을 새 경로로 복원해 열고, 신규 스키마에 구버전 코드를 직접 연결하지 않는다. 호환 백업이 없다면 빈 로컬 합성 환경에서만 재현한다. 원본 교체 및 운영 DB 변경은 포함하지 않는다.
