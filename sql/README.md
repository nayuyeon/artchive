# ARTCHIVE SQL 제출 자료

2026-12-04 TiDB metadata CSV 4종(컬럼, 외래키, 인덱스, VIEW)을 기준으로 정리했습니다.

- 01_schema.sql: 13개 테이블, 62개 속성, 14개 FK, 25개 인덱스 복원. 새 빈 DB용입니다. 기존 운영 DB에서 실행하지 마세요. 테이블 옵션, CHECK 제약조건 등 CSV에 없는 정보는 복원 범위 밖입니다.
- 02_data_example.sql: DML 파라미터 예시(주석 처리). 원본 데이터 및 실제 이용자 정보는 공개하지 않습니다.
- 03_views.sql: 두 VIEW의 내보낸 정의를 읽기 좋게 정리했습니다. 새 DB에서 스키마 생성 후 사용합니다.
- 04_search.sql ~ 07_validation.sql: 읽기 전용 대표 질의 및 검증. 앱의 전체 SQL 구현은 ../server/db.ts를 참고하세요.
- ARTCHIVE_ERD.dbml: 실제 컬럼, PK, FK, 인덱스 정보를 반영한 dbdiagram.io용 설계 원본.

DDL은 TiDB를 대상으로 복원했습니다. 실제 전체 SHOW CREATE TABLE 문과 테이블 옵션은 확보하지 않았으며, 이 파일 세트 전체를 새 DB에서 재실행한 검증은 아직 하지 않았습니다. 원본 데이터셋은 이용 조건을 확인한 환경에서 별도로 준비해야 합니다. 예시 SQL은 시연용 user_id=1 및 일부 작품 ID를 전제로 합니다. 실제 서비스는 인증 및 접근 제어를 적용해야 합니다.
