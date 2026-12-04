# ARTCHIVE

**개인 미술 취향 기반 작품 탐색 및 컬렉션 공유 서비스**

> 작품을 통해 나의 취향을 발견하고, 타인의 취향을 통해 새로운 작품을 발견하다.

2026학년도 데이터베이스설계 교과목 프로젝트입니다. 미술 입문자가 전문 지식 없이도 작품을 탐색하고 자신의 취향을 발견할 수 있도록, 실제 미술관 데이터와 감정 응답 데이터, 이미지 색상 분석 결과를 관계형 데이터베이스로 통합했습니다.

## 1. 문제 정의 및 프로젝트 목표

기존 미술 작품 검색은 작품명, 작가, 사조 등 사전 지식을 요구하는 경우가 많습니다. ARTCHIVE는 이미지 선택에서 시작하여 이용자별 취향을 분석하고, SQL 기반 추천과 컬렉션 공유를 통해 새로운 작품을 발견하도록 설계했습니다.

- **발견:** 색감·감정·사조 기반 작품 탐색
- **분석:** 선택한 작품을 기반으로 개인 취향 프로필 생성
- **추천:** 취향 프로필과 작품 특성을 비교하여 맞춤 추천
- **수집:** 관심 작품을 개인 컬렉션에 저장
- **공유:** 공개 컬렉션 탐색 및 취향이 비슷한 이용자의 컬렉션 발견

## 2. 주요 기능

| 기능 | 설명 |
| --- | --- |
| 작품 탐색 | 작품명·작가명 검색, 색감·감정·사조·소장 미술관 필터 |
| 이미지 감상 | 이미지 이용 조건을 기준으로 조회, 전체 작품 보기 전환 |
| 미술 취향 테스트 | 5단계, 단계별 최대 4개 작품, 최소 3개 선택 |
| 나의 취향 | 색상 계열별 점유율, 감정 응답 비율, 미술 사조 선호도 분석 |
| 맞춤 추천 | 색감·감정·사조의 가중합을 이용한 SQL 추천 |
| 나의 아카이브 | 좋아요, 컬렉션 생성·수정·삭제, 작품 저장·제거 |
| 컬렉션 탐색 | 공개 컬렉션 열람, 좋아요, 공유 링크, 유사 취향순 탐색 |
| 계정 및 세션 | 비회원별 독립 세션 및 회원별 DB 저장 로직 |

회원 데이터와 비회원 임시 데이터를 분리하며, 신규 컬렉션은 기본적으로 비공개입니다.

## 3. 데이터 수집 및 구축

2026년 12월 과제 DB 구축 및 확인 시점의 작품 데이터 규모입니다. 이용자 활동에 따라 관련 테이블의 행 수는 변동될 수 있습니다.

| 데이터 | 수량 |
| --- | ---: |
| 미술 작품 | 256 |
| 작가 | 124 |
| 미술관 | 4 |
| 미술 사조 | 24 |
| 감정 유형 | 9 |
| 색감 분석 작품 | 146 |
| 주요 색상 레코드 | 730 |
| 기본 테이블 | 13 |
| VIEW | 2 |

| 소장 미술관 | 작품 수 |
| --- | ---: |
| Metropolitan Museum of Art | 69 |
| Art Institute of Chicago | 27 |
| Cleveland Museum of Art | 16 |
| Museum of Modern Art (MoMA) | 144 |
| 합계 | 256 |

### 데이터 가공

1. ArtEmis 작품 및 감정 응답 데이터와 미술관 소장품 메타데이터를 작품명·작가·제작연도 기준으로 매칭했습니다.
2. 작가·미술관·사조·감정 데이터를 분리하고 식별자를 부여하여 중복 저장을 줄였습니다.
3. 이용 가능한 이미지 중 146개 작품의 대표 색상 5개, 색상 점유율, HSL 및 평균 채도·명도를 분석했습니다.
4. 감정 응답 횟수와 색상 분석 결과를 작품 ID를 기준으로 연결했습니다.

감정 데이터는 ArtEmis 감상자들의 응답이며, 이용자의 실제 감정이나 심리 상태를 진단하는 데이터가 아닙니다.

## 4. 데이터베이스 설계

TiDB Cloud(MySQL 호환 SQL)를 사용하며, 작품 데이터와 이용자 활동 데이터를 관계형 모델로 관리합니다.

| 영역 | 테이블 |
| --- | --- |
| 작품 기본 정보 | `museum`, `artist`, `art_style`, `artwork` |
| 감정 분석 | `emotion`, `artwork_emotion` |
| 색감 분석 | `artwork_color`, `artwork_color_stats` |
| 이용자 및 취향 | `users`, `user_feedback` |
| 컬렉션 및 커뮤니티 | `collection`, `collection_artwork`, `collection_like` |

### 전체 ERD

![ARTCHIVE 전체 ERD (한국어 사조 컬럼 추가 전)](docs/ARTCHIVE_ERD.png)

위 PNG는 `style_name_kr` 추가 전의 이미지입니다. 최신 속성은 아래 DBML 원본에 반영되어 있으며 PNG는 재내보내기가 필요합니다.

[ERD 설계 원본(DBML)](sql/ARTCHIVE_ERD.dbml) · [SQL 제출 자료](sql/README.md)

### ERD (관계 중심 요약)

```mermaid
erDiagram
    museum ||--o{ artwork : holds
    artist ||--o{ artwork : creates
    art_style o|--o{ artwork : classifies
    artwork ||--o{ artwork_emotion : has
    emotion ||--o{ artwork_emotion : describes
    artwork ||--o{ artwork_color : contains
    artwork ||--o| artwork_color_stats : analyzed
    users ||--o{ user_feedback : records
    artwork ||--o{ user_feedback : receives
    users ||--o{ collection : owns
    collection ||--o{ collection_artwork : contains
    artwork ||--o{ collection_artwork : saved_in
    users ||--o{ collection_like : likes
    collection ||--o{ collection_like : receives

    artwork {
        varchar artwork_id PK
        int artist_id FK
        int museum_id FK
        int style_id FK
        varchar title
    }
    user_feedback {
        int user_id PK,FK
        varchar artwork_id PK,FK
        boolean is_liked
        tinyint rating
    }
    collection {
        int collection_id PK
        int user_id FK
        varchar collection_name
        boolean is_public
    }
    collection_artwork {
        int collection_id PK,FK
        varchar artwork_id PK,FK
    }
    collection_like {
        int user_id PK,FK
        int collection_id PK,FK
    }
```

위 도식은 13개 기본 테이블의 핵심 관계를 요약한 것으로, 전체 속성 및 물리적 제약조건은 생략했습니다. 색감 분석이 없는 작품도 있으므로 `artwork_color_stats`는 작품당 0 또는 1행입니다.

작품-감정, 이용자-작품, 컬렉션-작품, 이용자-컬렉션의 M:N 관계는 중간 테이블로 해소합니다. 복합 기본키를 사용하여 동일한 관계의 중복 저장을 방지합니다.

### 미술 사조의 다국어 메타데이터

`art_style.style_name`은 원본 영문 분류 및 추천 로직의 식별값으로 유지하며, `style_name_kr`(VARCHAR(100), NULL 허용)은 한국어 화면 표시용으로 추가했습니다. [한국어 명칭 입력 SQL](sql/08_style_localization.sql)은 기존 영문명을 변경하지 않습니다. AI Studio에서 변경한 화면 코드는 GitHub 동기화 및 배포 검증이 필요합니다.

### VIEW

| VIEW | 역할 |
| --- | --- |
| `artwork_emotion_ratio` | 작품별 감정 응답 횟수를 전체 응답 횟수로 나누어 비율 계산 |
| `user_preference` | 좋아요를 누른 작품을 기준으로 색감·감정·사조별 선호 비율 집계 |

VIEW를 사용하여 원본 데이터를 중복 저장하지 않고 이용자 활동에 따른 취향 변화를 조회합니다.

## 5. 추천 알고리즘

### 작품 추천

이용자가 선택하거나 좋아요를 누른 작품의 데이터를 집계하여 취향 프로필을 생성합니다.

- 색감 유사도: 색상 계열별 작품 점유율과 이용자 선호 비율의 최솟값 합계
- 감정 유사도: 감정별 작품 응답 비율과 이용자 선호 비율의 최솟값 합계
- 사조 선호도: 해당 작품의 사조에 대한 이용자 선호 비율

```text
추천 점수 = (색감 유사도 × 0.5
           + 감정 유사도 × 0.3
           + 사조 선호도 × 0.2) × 100
```

색감 및 감정 분석 데이터가 있는 작품을 후보로 삼고, 이미 평가한 작품은 신규 추천에서 제외합니다. 이미지 이용 조건은 별도로 검사합니다.

### 공개 컬렉션 추천

두 이용자의 선호 유형과 선호 항목을 기준으로 비교합니다. 각 유형의 유사도를 `SUM(LEAST(a.preference_score, b.preference_score))`로 계산하고 동일한 50:30:20 가중치를 적용합니다.

비교할 취향 데이터가 충분하지 않은 경우 유사도 대신 인기순 또는 최신순으로 탐색할 수 있습니다. 가중치는 본 프로젝트에서 설정한 휴리스틱이며, 학습된 모델이나 통계적으로 최적화된 값은 아닙니다.

### 대표 SQL: 공개 컬렉션 조회

```sql
SELECT
    c.collection_id,
    c.collection_name,
    u.nickname,
    COUNT(ca.artwork_id) AS artwork_count
FROM artchive.collection c
JOIN artchive.users u ON c.user_id = u.user_id
LEFT JOIN artchive.collection_artwork ca
    ON c.collection_id = ca.collection_id
WHERE c.is_public = TRUE
GROUP BY c.collection_id, c.collection_name, u.nickname;
```

추천 및 데이터 조회 구현은 [server/db.ts](server/db.ts)에서 확인할 수 있습니다. JOIN, GROUP BY, HAVING, CTE, 윈도우 함수, VIEW, 서브쿼리 등을 활용하며, Gemini API가 추천 점수를 생성하는 방식이 아닙니다.

## 6. 기술 스택 및 프로젝트 구조

| 구분 | 기술 |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express, TypeScript |
| Database | TiDB Cloud, mysql2 |
| 개발 환경 | Google AI Studio, GitHub |
| ERD | dbdiagram.io |

```text
artchive/
├── server.ts                  # Express API 및 서버 실행
├── server/
│   ├── db.ts                  # SQL 조회·추천·데이터 변경
│   └── sessionStore.ts        # 인증·비회원 세션 관리
├── src/
│   ├── App.tsx                # 서비스 화면 및 공통 상태
│   ├── components/
│   │   ├── ExploreView.tsx
│   │   ├── TasteTestView.tsx
│   │   ├── MyTasteView.tsx
│   │   ├── ForYouView.tsx
│   │   ├── MyArchiveView.tsx
│   │   ├── CollectionsExploreView.tsx
│   │   └── PublicCollectionDetailView.tsx
│   └── types/artchive.ts
├── .env.example
└── package.json
```

## 7. 실행 방법

프로젝트 의존성과 호환되는 Node.js 환경이 필요합니다. 사전에 ARTCHIVE 스키마와 데이터가 구축된 TiDB 인스턴스가 있어야 합니다. 저장소에는 DB 접속 비밀정보 및 전체 원본 데이터셋을 포함하지 않습니다.

```bash
git clone https://github.com/nayuyeon/artchive.git
cd artchive
npm install
cp .env.example .env
```

로컬 `.env` 파일에 자신의 TiDB 접속 정보를 설정합니다.

```dotenv
TIDB_HOST=
TIDB_PORT=4000
TIDB_USER=
TIDB_PASSWORD=
TIDB_DATABASE=artchive
SESSION_SECRET=
```

`SESSION_SECRET`에는 충분히 긴 무작위 비밀값을 사용합니다. 실제 값을 GitHub에 올리지 않습니다.

```bash
npm run dev
```

브라우저에서 `http://localhost:3000`에 접속합니다.

```bash
npm run lint
npm run build
```

위 두 명령은 타입 검사와 프런트엔드 빌드 명령입니다. DB 연동 및 실제 API 동작은 별도의 실행 환경에서 검증해야 합니다.

## 8. 데이터 출처 및 이용 조건

- ArtEmis: 작품별 감정 응답 데이터 ([프로젝트](https://artemisdataset.org/))
- [Metropolitan Museum of Art](https://www.metmuseum.org/): 소장품 메타데이터 및 이미지
- [Art Institute of Chicago](https://www.artic.edu/): 소장품 메타데이터 및 이미지
- [Cleveland Museum of Art](https://www.clevelandart.org/): 소장품 메타데이터 및 이미지
- [Museum of Modern Art](https://www.moma.org/): 소장품 메타데이터
- [Wikimedia Commons](https://commons.wikimedia.org/): 개별 작품 이미지 및 이용 조건 확인

DB에는 작품별 원본 출처 URL, 이미지 URL, 이용 조건을 기록합니다. 이용 조건 미확인 이미지는 감상 화면에서 제한하며, 저작자 표시가 필요한 이미지는 개별 파일의 출처·권리자·라이선스 조건을 확인해야 합니다. 이미지 사용 권한과 ArtEmis 데이터 이용 권한은 별개이며, 공개 저장소의 소스 코드가 데이터나 이미지의 재배포 허가를 의미하지 않습니다.

## 9. 구현 범위 및 한계

본 프로젝트는 데이터베이스설계 수업을 위한 프로토타입입니다. TiDB SQL Editor에서 공개 컬렉션 조회와 이용자 간 유사도 질의의 실행 결과를 확인했으며, 이용자가 만든 컬렉션이 DB에 저장된 사례도 확인했습니다.

- 실제 서비스의 전체 기능별 회귀 테스트와 물리 스키마 제약조건 대조는 추가 검증이 필요합니다.
- 현재 인증 정보와 비회원 세션은 서버 임시 파일에 저장되므로 재배포 시 영속성이 보장되지 않습니다. 운영 서비스 전환 전 영속적인 인증 저장소, 세션 무효화, 로그인 요청 제한, 접근 제어 및 보안 검토가 필요합니다.
- 이미지 라이선스 표기 및 URL 작동 여부는 개별 검토가 필요하며, 모든 작품에 색감 분석 데이터가 존재하지는 않습니다.
- [SQL 제출 자료](sql/README.md)에 메타데이터 기반 스키마 복원 SQL, VIEW 및 대표 질의, DBML을 포함했습니다. 실제 데이터 전체와 DB 접속 정보는 포함하지 않으며, 새 DB에서 전체 SQL을 재실행한 검증은 별도로 필요합니다.

## 10. 프로젝트 의의

ARTCHIVE는 작품 검색에서 출발하여 이용자의 선택을 취향 데이터로 변환하고, 관계형 DB의 조회와 집계를 통해 개인 맞춤 추천과 컬렉션 공유를 연결합니다. 데이터 모델링, 정규화, 관계 설계 및 SQL 활용을 실제 서비스 흐름으로 구현하는 것이 본 프로젝트의 핵심입니다.
