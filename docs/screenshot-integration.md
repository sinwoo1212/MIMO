# 스크린샷 기능 이식 보고서

작업 대상은 `D:\MIMO\MIMO-merge`, 브랜치는 `feature/screenshot`이다. 시작 시 대상은 깨끗한 작업 트리였으며 HEAD와 로컬 `origin/dev`는 `3bdac7a`였다. 원격 갱신·fetch·pull·merge·commit·push는 하지 않았다. `D:\MIMO\MIMO`는 읽기 전용으로 비교했으며 원본을 수정하지 않았다.

## 비교 결과와 통합 방식

| 영역 | 이전 구현 | 현재 프로젝트에 적용한 방식 |
| --- | --- | --- |
| 갤러리 | `expo-image-picker` | 대상의 `pickPhoto()`와 Android `MimoShareFiles` / iOS `MimoPhotoPicker` 재사용. 새 네이티브 의존성 추가 없음 |
| Android 공유 | `OverlayShareActivity` + 별도 `ScreenshotInbox` | 대상의 `MainActivity` → `ShareFilesModule` → 기존 공유 inbox 유지. 원본의 오래된 수신기·Manifest·plugin을 복사하지 않음 |
| 사진 공유 UI | 이전 링크 중심 저장 화면 | 최신 사진·스크린샷 탭과 친구/그룹 선택 UI 유지. 선택 사진에 ‘AI로 분석하고 기억에 저장’ 진입점만 추가 |
| 분석·저장 | 스크린샷 편집 화면과 서비스 | 기존 `ScreenshotDraft`, 검증 모델, 업로드·분석 서비스, 기억 저장·검색 코드를 이식. 사진 선택기와 direct/group 채팅 타입에 맞게 조정 |
| 채팅 | 이전 1:1 채팅 타입 | 대상의 그룹 채팅 타입, `start`, `sendPhoto`, 목록 fallback, 나가기·읽음·Realtime 로직 유지. `sendScreenshot`만 추가 |
| 서버 | 스크린샷 SQL과 Edge Function | Function 이식. SQL은 기존 그룹 채팅·다인 일정 다음 번호인 `202612010003_screenshots.sql`로 추가. 기존 마이그레이션은 변경하지 않음 |

원본과 공통 기준이 완전히 같은 파일에만 기존 변경 파일 전체를 이식했다. 대상에서 이미 바뀐 저장 화면·상세·채팅 서비스·AppProvider에는 필요한 코드만 추가했다. `src/chat/NewChatModal.tsx`, 채팅 목록/대화 화면, 사진 전송 서비스, 그룹 일정 화면, 모든 Android/iOS 네이티브 파일과 plugin은 그대로 유지했다.

원본 검사 대상 264개 파일의 SHA-256이 작업 전후 동일하다. 대상의 보호 대상 89개 파일도 작업 전후 동일하다. 비교 기록은 Git 제외 경로인 `verification/screenshot-import-baseline.json`, `verification/screenshot-import-integrity.json`에 있다. 원본의 의존성·빌드 캐시·별도 샘플 `MIMO-App/`은 검사 대상에서 제외했다.

## 사용자 흐름

- 검색/저장 목록에서 스크린샷 편집 화면을 열고 기존 시스템 사진 선택기로 이미지를 선택할 수 있다.
- 외부 공유 이미지는 기존 네이티브 수신기와 로그인 대기 inbox를 거쳐 기존 사진 모달에 표시된다. 일반 사진 전송을 계속 사용할 수 있고 ‘AI로 분석하고 기억에 저장’을 선택하면 해당 사진을 분석 편집기로 전달한다.
- 편집기로 전환할 때 임시 파일 소유권을 넘겨 모달 정리 과정에서 파일이 먼저 삭제되지 않게 했다. 연속 탭도 차단한다. 편집기 종료 시 자신이 소유한 임시 파일을 정리한다.
- 원본 업로드 후 인증된 Edge Function이 제목·설명·키워드·OCR 텍스트를 추천한다. 저장 전 직접 수정할 수 있고 분석 실패 시 직접 작성하거나 다시 분석할 수 있다.
- 기억은 기존 로컬 `AppData.links` 구조에 저장한다. 공유는 `send_mimo_screenshot` → 기존 `send_mimo_link` → `mimo_chat_messages` / `mimo_shared_memories`를 재사용한다. 개인 기억용 서버 테이블은 새로 만들지 않는다.
- 저장·수신한 스크린샷은 기존 검색, 기억 상세, 친구 공유·재공유, 채팅 카드·공유 모아보기를 통해 접근한다. 원본은 앱 안에서 표시한다.
- 검색은 제목·설명·OCR·키워드/동의어와 흔한 한국어 요청어·조사를 처리한다. 별도 임베딩 검색을 추가하지 않았다.
- 기존 일반 사진의 포맷/15MB 제한은 유지한다. AI 스크린샷 경로는 이전 구현대로 PNG/JPEG/WebP, 최대 10MB를 지원한다. HEIC 등은 일반 사진 전송이 가능하지만 AI 분석에서는 지원 포맷 안내를 표시한다.
- AI 키는 서버에서만 읽는다. 장소명·좌표를 구조화해서 추출하지 않는다. 분석 실패·업로드 실패·공유 실패는 입력과 재시도 식별자를 유지한다.

기존 `mimo-chat-photos` 버킷과 그 정책은 수정하지 않았다. 스크린샷은 이전 구현의 비공개 `mimo-screenshots` 버킷을 유지해 기억 원본과 수신자 재공유 권한을 관리한다. 서명 URL은 기억 데이터에 저장하지 않고 표시 시 발급한다. 분석 뒤 저장하지 않은 서버 이미지 정리 정책은 이전 구현과 동일하며, 이번 이식에 서버 원본 삭제 기능을 추가하지 않았다.

## 수정·추가 파일

| 구분 | 파일 |
| --- | --- |
| 화면 | `app/screenshot.tsx`(추가), `app/save.tsx`, `app/saved.tsx`, `app/(tabs)/search.tsx`, `app/memory.tsx`, `app/_layout.tsx` |
| 스크린샷 구현 | `src/memory/ScreenshotDraft.tsx`(추가), `src/data/screenshot.ts`(추가), `src/data/screenshotService.ts`(추가) |
| 기존 구조 연결 | `src/data/AppProvider.tsx`, `src/data/model.ts`, `src/data/memorySearch.ts`, `src/data/IncomingLink.native.tsx`, `src/chat/service.ts`, `src/chat/types.ts`, `src/memory/components.tsx`, `src/components/LinkList.tsx`, `src/components/LinkPreview.tsx` |
| 서버 추가 | `supabase/config.toml`, `supabase/functions/analyze-screenshot/index.ts`, `supabase/functions/analyze-screenshot/handler.ts`, `supabase/migrations/202612010003_screenshots.sql` |
| 검증 추가 | `tests/screenshot.test.mjs`, `tests/run-screenshot-postgres.mjs`, `supabase/tests/screenshots.sql`, `supabase/tests/screenshots_group.sql`, `supabase/functions/analyze-screenshot/index_test.ts` |
| 의존성·문서 | `package.json`, `package-lock.json`, `docs/screenshot-integration.md` |

원본의 오래된 `IncomingLink.android.tsx`, `ScreenshotInbox.kt`, `OverlayShareActivity.kt`, `OverlayShareModule.kt`, AndroidManifest, plugin, `app.json`을 덮어쓰지 않았다. 기존 테스트 파일과 기존 SQL도 덮어쓰지 않았다. 개발 테스트용 `@electric-sql/pglite`만 추가했고 앱의 런타임 의존성은 유지했다.

## 수동 설정

원격 Supabase DB·Storage·Secrets·Function 배포는 실행하지 않았다. 기존 원본에서 같은 Supabase 프로젝트에 이미 설정했다면 해당 상태를 먼저 확인해 중복 작업을 피한다.

1. 대상 최신 dev의 사진·그룹 채팅·다인 일정 마이그레이션 적용 여부를 확인한다. 특히 `202612010001_group_chat.sql`, `202612010002_group_schedule.sql` 이후 스크린샷 SQL을 적용한다.
2. `supabase/migrations/202612010003_screenshots.sql`을 검토해 SQL Editor 등으로 수동 적용한다. 비공개 버킷, 소유자 업로드/소유자·수신자 읽기 정책, 공유 검증 트리거, 기존 공유 RPC를 재사용하는 `send_mimo_screenshot`을 추가한다. 기존 일반 사진 정책과 채팅 스키마는 교체하지 않는다. `supabase/tests/*`는 운영 DB에 실행하지 않는다.
3. 같은 이름의 버킷이 이미 있으면 `mimo-screenshots`가 비공개인지와 10MB/MIME 제한을 확인한다. SQL은 버킷이 있으면 그 설정을 덮어쓰지 않는다.
4. Edge Function Secrets에 `OPENAI_API_KEY`, `SCREENSHOT_VISION_MODEL`이 설정됐는지 확인한다. 모델은 사용 계정의 이미지 입력·JSON 출력 지원 모델 ID다. 클라이언트 `.env`나 `EXPO_PUBLIC_*`에는 추가하지 않는다. 이식한 Function은 Supabase 제공 URL/anon 키와 사용자의 JWT로 Storage를 읽고 service-role 키를 사용하지 않는다.
5. 대상 폴더에서 프로젝트를 명시해 `supabase functions deploy analyze-screenshot --project-ref <project-ref>`를 실행한다. `supabase/config.toml`의 `verify_jwt = true`를 유지한다. 기존 배포가 있다면 대상의 이식 코드와 버전을 비교한다.

## Android 재빌드

이번 이식은 기존 dev의 네이티브 공유 수신기·사진 선택기를 재사용하며 네이티브 코드·Manifest·plugin·런타임 의존성을 변경하지 않았다. **최신 dev 네이티브 모듈이 이미 포함된 앱이면 이번 변경만으로 추가 네이티브 재빌드는 필요하지 않다.**

현재 설치 앱에 `MimoShareFiles`/`MimoPhotoPicker` 또는 dev의 공유 필터가 아직 없다면 기존 dev 변경 반영을 위해 재빌드해야 한다. 이 경우 대상 폴더의 기존 Android 빌드 절차를 사용한다. Expo Go는 대상의 커스텀 네이티브 모듈을 대신하지 못한다.

## 검증 결과

- `npm.cmd run typecheck`: 통과.
- `npm.cmd test`: 전체 109개 통과. 기존 채팅 생성/그룹 타입/사진 공유/링크/검색 테스트와 이식한 스크린샷 6개 포함.
- `npm.cmd run test:screenshot:postgres`: 임시 PGlite PostgreSQL 두 환경에서 통과. 이전 공유 스키마 및 최신 dev 스키마 양쪽을 검증했다. SQL 재적용, OCR 보존, 전송 재시도, 수신자 재공유, 비멤버 차단, Storage RLS, 기존 링크/사진/약속/그룹 채팅/다인 일정 회귀 테스트를 포함한다. 그룹 스크린샷 멤버 읽기·재공유·나가기 후 접근 차단도 별도 검증했다.
- `npx.cmd --yes --package deno deno test --allow-env --no-lock supabase/functions/analyze-screenshot/index_test.ts`: 1개 통과. 인증·Storage 거부·AI 실패·잘못된 출력·재시도·불필요한 위치 필드 제거를 모의 응답으로 검증했다. 실제 AI API는 호출하지 않았다.
- `npm.cmd run export:web`: 성공.
- `npx.cmd expo export --platform android --output-dir verification/android-export`: Android JavaScript/Hermes 번들 생성 성공.
- `git diff --check`: 통과.
- `npm.cmd run test:overlay:native`: 필요한 Android SDK 37/RN/Kotlin 캐시 부족으로 실행 불가. APK 컴파일·실기기 테스트 완료를 주장하지 않는다.

SQL 테스트는 원격 DB와 연결하지 않는 단일 연결 임시 PostgreSQL이다. 실제 Storage HTTP·AI 품질·Realtime·동시 다중 연결·기기 생명주기는 추가 통합 확인이 필요하다. 기기에서는 새 채팅 모달, 기존 사진/링크 공유, 공유 메뉴→사진 모달→AI 편집, 제목 수정→저장→검색→친구 재공유, 네트워크 중단 후 재시도를 확인하면 된다.
