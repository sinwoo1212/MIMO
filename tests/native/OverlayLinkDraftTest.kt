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
  println("PASS: native URL extraction/normalization, required friend/tag, memo limits, single-message body and stable retry intent.")
}
