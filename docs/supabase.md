# Supabase 아이디 로그인 (MVP)

## 현재 구성

- Supabase Auth를 사용하며 별도의 비밀번호 테이블은 만들지 않습니다.
- 가입 입력: 닉네임, 아이디, 비밀번호, 비밀번호 확인.
- 아이디: 영문·숫자·밑줄 1~32자. 앞뒤 공백을 제거하고 대소문자를 구분하지 않습니다.
- 비밀번호: 문자 조합 제한 없이 6자 이상. 비밀번호 값은 trim하지 않습니다.
- 아이디 `mimo_1`은 내부 인증 식별자 `mimo_1@login.mimo.invalid`로 매핑합니다.
- `.invalid`는 실제 메일함이 아닌 내부 식별자입니다. 실제 이메일 수신·인증·비밀번호 복구에는 사용하지 않습니다.
- Supabase Auth가 비밀번호 해시를 관리합니다. 앱 저장소나 공개 테이블에 비밀번호를 쓰지 않습니다.
- Supabase의 사용자 UUID로 로그인 상태를 구성하며 서버의 getUser로 복원 세션을 검증합니다.
- 네이티브 로그인 세션은 Expo SecureStore에 암호화해 보관하며, 큰 값은 작은 조각으로 나눠 저장합니다.
- 웹 미리보기는 브라우저 sessionStorage를 사용합니다.
- 닉네임과 아이디는 Auth 사용자 메타데이터에 저장합니다. 메타데이터를 권한 판정에 사용하지 않습니다.
- 로그인 성공 후 홈으로 이동합니다. MY에서 아이디 확인·닉네임 변경·로그아웃이 가능합니다.
- 카카오 로그인 버튼은 Supabase의 Kakao Provider를 사용합니다. 아이디 찾기와 비밀번호 재설정은 준비 중입니다.

## 카카오 로그인 설정

1. Supabase의 **Authentication → Sign In / Providers → Kakao**에서 Callback URL을 복사합니다.
2. Kakao Developers에서 카카오 로그인을 활성화하고, 앱의 **REST API 키 → 카카오 로그인 Redirect URI**에 복사한 URL을 등록합니다.
3. Supabase Kakao Provider에 REST API 키와 카카오 로그인 Client Secret을 입력하고 활성화합니다. 카카오 계정 이메일 없이 가입을 허용할 경우 **Allow users without an email**을 켭니다. [Supabase 카카오 설정 문서](https://supabase.com/docs/guides/auth/social-sign-in/auth-kakao)
4. Supabase **Authentication → URL Configuration → Redirect URLs**에 모바일용 `mimo://auth/callback`을 추가합니다. 웹으로 테스트할 때는 실제 웹 주소의 `/auth/callback`도 추가합니다. 예를 들어 Metro를 `http://localhost:8081`에서 열었다면 `http://localhost:8081/auth/callback`을 추가합니다.

모바일 앱은 기본 브라우저에서 카카오 로그인을 열고, 돌아온 인증 코드를 PKCE로 Supabase 세션과 교환합니다. 새 Expo Crypto 네이티브 모듈을 사용하므로 기존 개발 APK는 다시 빌드해야 합니다. 기존 아이디 계정과 별도로 카카오 사용자는 로그인할 수 있습니다. 카카오 계정에 MIMO 친구 검색용 아이디를 부여하는 기능은 별도입니다.

## 대시보드 설정

1. Supabase 프로젝트에서 Authentication → Sign In / Providers를 엽니다.
2. Email 로그인을 활성화하고 회원가입을 허용합니다.
3. **Confirm email을 끕니다.** 실제 메일함을 쓰지 않는 아이디 방식에 필요한 설정입니다.
4. 비밀번호 최소 길이는 6, 문자 조합 제한은 없음으로 설정합니다.

앱은 가입 전에 공개 Auth 설정을 조회하고, 이메일 확인이 켜져 있으면 가입 요청을 보내지 않습니다.
인증할 수 없는 내부 이메일 계정을 미리 생성하는 것을 방지하기 위한 처리입니다.
Table Editor나 SQL Editor에서 회원 비밀번호 테이블을 만들 필요는 없습니다.
가입된 회원은 Authentication → Users에서 확인할 수 있습니다.

## 환경 변수 및 실행

Next.js용 `NEXT_PUBLIC_` 이름 대신 Expo의 `EXPO_PUBLIC_` 이름을 사용합니다.
실제 Project URL과 Publishable key는 Git에서 제외되는 `.env.local`에 설정되어 있습니다.
새 체크아웃은 `.env.example`을 참고해 설정합니다. secret/service_role 키는 앱에 넣지 않습니다.

```powershell
cd C:\Workspace\MIMO
npm install
npx expo run:android
```

SecureStore 네이티브 모듈이 추가되어 기존 앱은 새로 빌드/설치해야 합니다.
환경 변수를 바꾼 경우 Metro도 종료 후 다시 시작합니다. 앱 삭제나 기존 데이터 초기화는 필요하지 않습니다.

## 확인 범위

- Supabase 프로젝트 공개 Auth 설정 API 연결 확인.
- Email 로그인 활성화, 회원가입 허용, Confirm email 비활성화 상태를 서버에서 확인했습니다.
- 타입 검사 및 24개 데이터/인증 어댑터/세션 저장 테스트 통과.
- iOS·Android·웹 번들 생성 통과. 전체 네이티브 빌드/설치 후 실제 사용자 회원가입 검증은 별도입니다.
- 서버의 이메일 확인을 끈 뒤 실제 아이디로 회원가입 → 로그아웃 → 로그인 → 재실행을 확인해야 합니다.
- 테스트용 가짜 회원을 서버에 생성하지 않습니다.
- 기존 친구·채팅·링크 데이터는 아직 서버와 동기화하지 않습니다. 링크와 설정은 기존 로컬 저장 방식입니다.
