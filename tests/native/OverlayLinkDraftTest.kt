package com.mimo.app

private fun rejects(work: () -> Unit) { check(runCatching(work).isFailure) }
fun main() {
  check(OverlayLinks.normalize(" https://example.com ") == "https://example.com/")
  check(OverlayLinks.normalize("HTTPS://Example.COM/a%20b?q=one%20two#part") == "https://example.com/a%20b?q=one%20two#part")
  for (bad in listOf("", "example.com", "file:///tmp/a", "javascript:alert(1)", "https://localhost", "https://a:b@example.com")) rejects { OverlayLinks.normalize(bad) }
  check(OverlayLinks.firstUrl("함께 갈 곳 (https://naver.me/one).") == "https://naver.me/one")
  check(OverlayLinks.firstUrl("https://user:pass@example.com https://example.org") == "https://example.org/")
  check(OverlayLinks.firstUrl("복사한 링크 없음") == null)
  val draft = OverlayLinkDraft("friend", "https://example.com", "가고 싶어", " 같이 가자! ")
  check(draft.body() == "같이 가자!\nhttps://example.com/")
  check(draft.title() == "example.com")
  check(draft.identityKey() == OverlayLinkDraft("friend", "https://example.com/", "가고 싶어", "같이 가자!").identityKey())
  check(draft.identityKey() != draft.copy(tag = "재미있어").identityKey())
  check(draft.copy(note = "").body() == "https://example.com/")
  rejects { draft.copy(friendId = "") }; rejects { draft.copy(tag = "") }; rejects { draft.copy(note = "가".repeat(101)) }
  rejects { draft.copy(url = "https://example.com/" + "a".repeat(4000)) }
  val naver = "주소가 복사되었습니다.\n원하는 곳에 붙여넣기 해주세요."
  for (message in listOf(naver, "주소가 복사되었습니다. 원하는 곳에 붙여넣기 해주세요.",
    "주소가 복사되었습니다.", "링크가 복사됐어요", "URL이 클립보드에 복사되었습니다.",
    "주소가 복사되었습니다. 원하는 곳에 붙여넣어 주세요.", "Link copied to clipboard.")) check(isLinkCopyMessage(message)) { message }
  for (message in listOf("주소 복사", "주소가 복사되지 않았습니다.", "주소가 복사될 예정입니다.",
    "안내: 주소가 복사되었습니다.", "주소가 복사되었습니다. 로그인해 주세요.", "할인 코드가 복사되었습니다.", "x".repeat(513))) {
    check(!isLinkCopyMessage(message)) { message }
  }
  val popup = listOf(CopyPopupNode(0, null), CopyPopupNode(1, 0), CopyPopupNode(2, 1, naver),
    CopyPopupNode(3, 1), CopyPopupNode(4, 3, "닫기", className = "android.widget.Button", clickable = true))
  check(isCopyPopup(popup))
  check(isCopyPopup(popup.map { if (it.id == 2) it.copy(text = "", description = naver) else it }))
  check(!isCopyPopup(popup.filter { it.id != 4 }))
  check(!isCopyPopup(popup.map { if (it.id == 2) it.copy(text = "주소 복사") else it }))
  val split = listOf(CopyPopupNode(0, null), CopyPopupNode(1, 0, "주소가"), CopyPopupNode(2, 0, "복사되었습니다."),
    CopyPopupNode(3, 0, "원하는 곳에 붙여넣기 해주세요."), CopyPopupNode(4, 0, "닫기", clickable = true))
  check(isCopyPopup(split))
  val article = listOf(CopyPopupNode(0, null), CopyPopupNode(1, 0), CopyPopupNode(2, 1, naver),
    CopyPopupNode(3, 0), CopyPopupNode(4, 3, "닫기", clickable = true)) + (5..40).map { CopyPopupNode(it, 0, "본문 $it") }
  check(!isCopyPopup(article))
  val gate = CopyPopupGate()
  check(gate.shouldHandle("naver:12")); gate.markHandled("naver:12")
  check(!gate.shouldHandle("naver:12")) // Repeated content events / returning from overlay.
  check(gate.shouldHandle("naver:13")) // A newly created native dialog.
  gate.observeAbsent("naver:12"); check(gate.shouldHandle("naver:12")) // New copy in the same WebView window.
  println("PASS: native URL extraction/normalization, required friend/tag, memo limits, single-message body and stable retry intent.")
  println("PASS: Naver multi-line copy dialog, split accessibility nodes, toast compatibility, negative messages, bounded popup scope and repeat-dialog suppression.")
}
