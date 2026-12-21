# mimo.

저장해 둔 관심사를 다시 찾고, 친구와 함께할 약속으로.

mimo.는 일상에서 발견한 장소, 상품, 콘텐츠를 링크나 스크린샷으로 저장하고 친구와 공유할 수 있는 서비스입니다.

AI를 활용해 저장한 정보를 분류하고 자연어로 검색할 수 있으며, 친구와 공유한 장소를 바탕으로 일정을 조율할 수 있습니다.

## 주요 기능

- 링크 및 스크린샷 저장
- AI 기반 정보 분석 및 자동 태그 생성
- 자연어 기반 기억 검색
- 친구 추가 및 개인·그룹 채팅
- 주변 장소 추천
- 가능 시간 조율 및 일정 확정

## 기술 스택

| 구분 | 기술 |
| --- | --- |
| Frontend | React Native, Expo, Expo Router, TypeScript |
| Backend | Supabase, Edge Functions |
| Database | PostgreSQL |
| AI | OpenAI API, Gemini API |
| Map | Kakao Local API, Naver Search API |
| Design | Figma |

## 실행 방법

### 1. 패키지 설치

Node.js 22.13 이상이 필요합니다.

```bash
npm install
```

### 2. 환경 변수 설정

프로젝트 루트에 `.env.local` 파일을 생성합니다.

```env
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
EXPO_PUBLIC_MIMO_INVITE_URL=
```

`EXPO_PUBLIC_MIMO_INVITE_URL`은 선택 사항입니다.

### 3. Supabase 설정

Supabase 프로젝트를 생성한 후 마이그레이션을 적용합니다.

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
```

회원가입 및 로그인을 위해 Supabase Authentication에서 Email Provider를 활성화하고 Confirm Email을 비활성화합니다.

### 4. Edge Function Secrets 설정

Supabase의 Edge Functions → Secrets에서 다음 환경 변수를 설정합니다.

| 변수명 | 용도 |
| --- | --- |
| `OPENAI_API_KEY` | 스크린샷 분석 |
| `SCREENSHOT_VISION_MODEL` | 이미지 분석 모델 |
| `GEMINI_API_KEY` | 자연어 검색 |
| `GEMINI_SEARCH_MODEL` | 검색 모델 |
| `KAKAO_REST_API_KEY` | 장소 검색 및 추천 |
| `NAVER_SEARCH_CLIENT_ID` | 네이버 지역 검색 |
| `NAVER_SEARCH_CLIENT_SECRET` | 네이버 지역 검색 인증 |

Edge Functions를 배포합니다.

```bash
npx supabase functions deploy
```

외부 API Key와 Secret Key는 클라이언트 환경 변수에 포함하지 않으며, Supabase Secrets에서 관리합니다.

### 5. 앱 실행

```bash
npx expo run:android
```

개발 서버만 실행하는 경우:

```bash
npx expo start
```

## 테스트

```bash
npm run typecheck
npm test
```
