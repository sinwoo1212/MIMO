package com.mimo.app

import java.net.URI

private fun rejects(work: () -> Unit) { check(runCatching(work).isFailure) }
fun main() {
  check(OverlayLinks.normalize(" https://example.com ") == "https://example.com/")
  check(OverlayLinks.normalize("HTTPS://Example.COM/a%20b?q=one%20two#part") == "https://example.com/a%20b?q=one%20two#part")
  for (bad in listOf("", "example.com", "file:///tmp/a", "javascript:alert(1)", "https://localhost", "https://a:b@example.com")) rejects { OverlayLinks.normalize(bad) }
  check(OverlayLinks.sharedLink("함께 갈 곳 (https://naver.me/one).")?.url == "https://naver.me/one")
  check(OverlayLinks.sharedLink("https://user:pass@example.com https://example.org")?.url == "https://example.org/")
  val naverShort = "https://naver.me/one"
  check(OverlayLinks.sharedLink("[네이버 지도]\n오후의 온도\n서울시 종로구\n$naverShort") ==
    OverlaySharedLink(naverShort, "오후의 온도"))
  check(OverlayLinks.sharedLink("[네이버 지도] 오후의 온도 $naverShort")?.title == "오후의 온도")
  check(OverlayLinks.sharedLink(naverShort, subject = "오후의 온도")?.title == "오후의 온도")
  check(OverlayLinks.sharedLink(naverShort, subject = "네이버 지도", title = "오후의 온도")?.title == "오후의 온도")
  check(OverlayLinks.sharedLink(naverShort)?.title == null)
  check(OverlayLinks.sharedLink("리네아 손뜨개 한옥공방 국채보상로 492-30\uFEFF https://naver.me/5l2JYJFU") ==
    OverlaySharedLink("https://naver.me/5l2JYJFU", "리네아 손뜨개 한옥공방"))
  check(OverlayLinks.sharedLink("카페 492-30 $naverShort")?.title == "카페 492-30")
  check(OverlayLinks.sharedLink("Memo https://example.org", subject = "Subject")?.title == null)
  check(OverlayLinks.naverPreviewUri("https://m.place.naver.com/restaurant/123/home") != null)
  for (url in listOf("http://naver.me/one", "https://naver.me:8443/one", "https://naver.me.example.org/one", "https://user@naver.me/one")) {
    check(OverlayLinks.naverPreviewUri(url) == null)
  }
  val head = """<head><title>네이버 지도</title><meta name="twitter:title" content="다른 제목">
    <!-- <meta property="og:title" content="주석"> -->
    <META content='오후의 온도 &amp; 커피' property="og:title"></head>
    <meta property="og:title" content="본문">"""
  check(OverlayLinkPreview.parsePreview(head, URI(naverShort)) { it.replace("&amp;", "&") } ==
    OverlayNaverPreview("오후의 온도 & 커피", null))
  val mapPage = URI("https://map.naver.com/p/entry/place/2070631791?placePath=%2Fbooking")
  val detailPage = URI("https://m.place.naver.com/restaurant/2070631791/home")
  check(OverlayLinkPreview.placePage(mapPage) == URI("https://m.place.naver.com/place/2070631791/home"))
  val placeShare = URI("https://m.place.naver.com/share?id=791723321&appMode=summary")
  check(OverlayLinkPreview.placePage(placeShare) == URI("https://m.place.naver.com/place/791723321/home"))
  check(OverlayLinkPreview.placePage(URI("https://m.place.naver.com/share?other=1&badid=791723321")) == null)
  check(OverlayLinkPreview.placePage(detailPage) == null)
  check(OverlayLinkPreview.nextPage("""<meta property="og:url" content="$mapPage">""", URI(naverShort)) { it } == mapPage)
  check(OverlayLinkPreview.nextPage("""<meta http-equiv="refresh" content="0; url=https://example.com">""", URI(naverShort)) { it } == null)
  val photo = "https://search.pstatic.net/common/?type=f640_380&src=https%3A%2F%2Fldb-phinf.pstatic.net%2Fphoto.jpg"
  val photoValue = photo.replace("&", "&amp;")
  val placeHead = "<meta property='og:title' content='유진옥 : 네이버\u001c'>" +
    """<meta property="og:image" content="$photoValue">"""
  check(OverlayLinkPreview.parsePreview(placeHead, detailPage) { it.replace("&amp;", "&") } ==
    OverlayNaverPreview("유진옥", photo))
  check(OverlayLinkPreview.parsePreview(placeHead.replace("유진옥 : 네이버", "네이버"), detailPage) { it.replace("&amp;", "&") } ==
    OverlayNaverPreview(null, photo))
  check(OverlayLinkPreview.parsePreview(placeHead.replace(photoValue, "https://ssl.pstatic.net/static/naver_logo.png"), detailPage) { it }
    ?.thumbnailUrl == null)
  check(OverlayLinkPreview.parsePreview(placeHead.replace("search.pstatic.net", "pstatic.net.example.com"), detailPage) { it }
    ?.thumbnailUrl == null)
  check(OverlayLinks.sharedLink("복사한 링크 없음") == null)
  val draft = OverlayLinkDraft("friend", "https://example.com", "가고 싶어", " 같이 가자! ")
  check(draft.body() == "같이 가자!\nhttps://example.com/")
  check(draft.title() == "example.com")
  check(draft.title("복사한 이름", "페이지 제목") == "복사한 이름")
  check(draft.copy(customTitle = " 내 제목 ").title("복사한 이름", "페이지 제목") == "내 제목")
  check(draft.identityKey() != draft.copy(customTitle = "내 제목").identityKey())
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
