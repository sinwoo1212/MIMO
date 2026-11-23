# 온보딩 및 인증 화면

## 실행

```sh
npm install
npx expo install --check
npm start -- --clear
```

Android 에뮬레이터를 켠 후 `npm run android`를 실행합니다.
iOS 시뮬레이터는 macOS에서 `npm run ios`로 실행합니다.
Expo SDK 57과 호환되는 Expo Go 또는 개발 빌드를 사용해야 합니다.
기존 개발 빌드에 Reanimated/Worklets가 없거나 버전이 다르면 새 네이티브 빌드가 필요합니다.
Reanimated 4.5.1 / Worklets 0.10.1은 현재 Expo SDK의 호환 버전입니다.

## 화면과 상태

- 앱 실행 시 검은 스플래시에서 로고 reveal을 한 번 재생합니다.
- 첫 설치: 스플래시 → `/` → `/welcome` → 시작하기 → `/introduction`.
- 소개의 로그인/카카오 선택 시에만 `mimo-entry-v1`의 완료 플래그를 저장합니다.
- 완료 전 재실행은 welcome, 완료 후 미인증 재실행은 login으로 이동합니다.
- 유효한 서버 인증 세션이 있는 경우에만 `/home` 및 저장/친구/알림 경로가 열립니다.
- 기존 홈은 `(tabs)/index.tsx`에서 `(tabs)/home.tsx`로 이동했습니다.
- 기존 `mimo-v1` 링크/프로필/설정 데이터와 앱 아이콘은 보존합니다.
- 회원가입 → 로그인 → 소개 순서로 뒤로가며, 소개 재진입 시 카드 애니메이션은 완성 상태를 유지합니다.
- 온보딩 카드 사진은 설명용 에셋이며 실제 친구·발견·공유 기록을 생성하지 않습니다.

## 애니메이션

스플래시는 Figma `46:354`의 검은 배경과 중앙 로고만 표시합니다.
원본 흰색 SVG를 고정한 채 clipping mask 너비를 Reanimated로 증가시킵니다.
150ms 대기 → 1300ms reveal → 200ms 유지 후 시작 상태에 맞는 화면으로 이동합니다.
첫 온보딩 로고는 정적이며 문구와 시작하기 버튼의 fade-in만 유지합니다.
스플래시는 뒤로가기에 포함되지 않고 일반 앱 복귀/화면 이동 때 재생하지 않습니다.
폰트·에셋·로컬 데이터·인증 확인과 애니메이션이 모두 완료되기 전에는 다음 화면을 표시하지 않습니다.

네이티브 시작 화면은 `expo-splash-screen` 플러그인으로 검은색을 적용했습니다.
OS 시작 화면 자체는 정적이고, React 화면이 배치된 뒤 네이티브 화면을 숨겨
동일한 검은 배경 위에서 로고 reveal을 재생합니다. 준비 중 회색 로딩 화면은 표시하지 않습니다.
네이티브 시작 화면 변경은 새 빌드/설치가 필요합니다. Expo Go의 OS 시작 화면은
앱 자체 빌드와 다를 수 있어 실제 배포 형태의 검증에는 릴리스 빌드를 사용해야 합니다.

소개는 4개 카드가 150/280/410/540ms에 시작해 각각 500ms 동안 올라오며 나타납니다.
마지막 카드 완료 콜백에서 문구는 120ms 후, 액션은 300ms 후 fade-in합니다.
화면 이탈/백그라운드 시 완성 상태로 정리하고, Reduce Motion에서는 즉시 표시합니다.
레이아웃·폰트·에셋 준비 전에는 애니메이션을 시작하지 않습니다.
숨겨진 액션/카드는 접근성 탐색에서 제외하며 버튼은 fade 완료 후 활성화됩니다.

## 인증 어댑터

`src/auth/service.ts`의 AuthService가 연결 지점입니다.
아이디·비밀번호 로그인과 회원가입은 Supabase Auth에 연결했습니다. 설정은 `docs/supabase.md`를 확인합니다.
카카오·계정 찾기·비밀번호 재설정은 미연동 상태입니다.
입력 검증만으로 홈을 열거나 가짜 세션을 생성하지 않습니다.
비밀번호는 화면 메모리에서만 다루며 저장소/로그에 기록하지 않습니다.

서버 연결 시 다음을 구현해야 합니다.

- restoreSession에서 서버 검증/갱신, signIn과 startKakao에서 실제 인증 완료 세션 반환.
- 세션 토큰은 네이티브 보안 저장소에 저장하고 웹은 서버 보안 쿠키 등 적절한 방식 사용.
- signUp 응답은 authenticated 또는 verification-required로 구분.
- 카카오 앱 키, OAuth 리다이렉트/딥링크, 취소와 실패 처리.
- 실제 약관/개인정보 문서 및 서버의 동의 수집 절차. 현재 동의 완료를 기록하지 않음.
- 계정 찾기/재설정의 실제 서버 흐름.

## 검증

타입 검사 및 16개 데이터/인증/시작 분기 테스트를 통과했습니다.
iOS·Android·웹 번들 생성도 확인했습니다.
에뮬레이터 실행은 ADB 서버 시작 실패로 진행하지 못했습니다.
실기기/에뮬레이터에서 최종 화면 비교, 애니메이션 재생, 뒤로가기, 키보드와 큰 글꼴,
Reduce Motion 전환을 직접 검증한 결과는 아직 없습니다.
expo-splash-screen 설치와 패키지 잠금 파일을 갱신했습니다.
새 환경에서는 위 npm install 절차로 의존성을 설치해주세요.

## Android 에뮬레이터 SQLite 초기화 오류

`expo-sqlite@57.0.5`의 사전 빌드 AAR에는 `jni/arm64-v8a/libexpo-sqlite.so`만
포함되어 있어 x86_64 에뮬레이터에서 라이브러리를 찾지 못할 수 있습니다.
실제 오류는 `dlopen failed: library libexpo-sqlite.so not found` 및
`NoClassDefFoundError: expo.modules.sqlite.NativeDatabaseBinding`입니다.
저장 데이터 삭제나 온보딩 플래그 초기화로 해결할 문제가 아닙니다.

`package.json`의 `expo.autolinking.android.buildFromSource`에 `expo-sqlite`를
등록하여 해당 모듈만 현재 기기 ABI용으로 소스 빌드합니다.
설정 후에는 `npx expo run:android`로 다시 빌드/설치해야 하며 Metro 새로고침만으로는
네이티브 라이브러리가 추가되지 않습니다. 앱 삭제나 데이터 초기화는 필요하지 않습니다.
Autolinking 설정 인식과 타입 검사/테스트는 확인했으나, 이 수정 후의 전체 네이티브
빌드는 실행 환경의 사용자 Gradle 캐시 쓰기 제한으로 직접 완료하지 못했습니다.
