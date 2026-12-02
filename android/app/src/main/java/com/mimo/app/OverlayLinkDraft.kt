package com.mimo.app

import java.net.URI

internal data class OverlaySharedLink(val url: String, val title: String?)

/** Shared by the native sheet and JVM tests; no clipboard or Android dependency. */
internal object OverlayLinks {
  private val webLink = Regex("https?://[^\\s\\uFEFF\\p{Z}<>\"“”‘’]+", RegexOption.IGNORE_CASE)
  private val naverHosts = setOf(
    "naver.me", "map.naver.com", "m.map.naver.com", "place.map.naver.com", "m.place.naver.com", "pcmap.place.naver.com",
    "blog.naver.com", "m.blog.naver.com", "news.naver.com", "n.news.naver.com"
  )
  private val naverLabel = Regex("""\[?네이버(?:\s*(?:지도|맵|플레이스|블로그|뉴스))?\]?|naver(?:\s+maps?)?""", RegexOption.IGNORE_CASE)
  private val naverSharePrefix = Regex("""^\[네이버\s*(?:지도|맵|플레이스|블로그|뉴스)?]\s*""")
  private val naverSuffix = Regex("""\s*[:|–—-]\s*네이버(?:\s*(?:지도|플레이스))?$""")
  private val whitespace = Regex("""[\s\u001c-\u001f\uFEFF\p{Z}]+""")
  private val addressSuffix = Regex("""(?:^|\s)(?:[가-힣]+(?:특별자치시|특별자치도|특별시|광역시|도|시|군|구|읍|면|동|리)\s+)*[가-힣0-9·.]+(?:대로|로|길)\s+\d+(?:-\d+)?(?:\s.*)?$""")
  val tags = listOf("사고 싶어", "가고 싶어", "재미있어")

  fun normalize(value: String): String {
    require(value.length <= 8192) { "링크 주소가 너무 길어요." }
    val uri = try { URI(value.trim()) } catch (_: Exception) { throw IllegalArgumentException("올바른 웹 링크를 입력해 주세요.") }
    val host = uri.host ?: throw IllegalArgumentException("올바른 웹 링크를 입력해 주세요.")
    require(uri.scheme?.lowercase() in listOf("https", "http") && host.contains('.') && uri.userInfo == null) { "http 또는 https 웹 링크를 입력해 주세요." }
    val path = uri.rawPath?.ifEmpty { "/" } ?: "/"
    return "${uri.scheme.lowercase()}://${host.lowercase()}${if (uri.port == -1) "" else ":${uri.port}"}$path${uri.rawQuery?.let { "?$it" } ?: ""}${uri.rawFragment?.let { "#$it" } ?: ""}"
  }

  private fun firstLink(text: String): Pair<String, Int>? {
    for (match in webLink.findAll(text.take(32768))) {
      val address = if (text.trim() == match.value) match.value else match.value.trimEnd(')', ',', '.', ']', '}', ';', '!', '?', '。', '，', '！', '？', '）')
      try { return normalize(address) to match.range.first } catch (_: IllegalArgumentException) { }
    }
    return null
  }

  fun naverPreviewUri(address: String): URI? = runCatching { URI(address) }.getOrNull()
    ?.takeIf { it.scheme.equals("https", ignoreCase = true) && it.rawUserInfo == null && it.port == -1 &&
      it.host?.lowercase() in naverHosts }

  fun naverTitle(value: String?): String? {
    val title = value?.take(1024)?.replace(whitespace, " ")?.trim()
      ?.replace(naverSharePrefix, "")?.replace(naverSuffix, "")?.trim()
    return title?.takeIf { it.isNotEmpty() && !naverLabel.matches(it) && !webLink.containsMatchIn(it) }
      ?.take(120)?.trimEnd()
  }

  fun sharedLink(text: String?, subject: String? = null, title: String? = null): OverlaySharedLink? {
    val body = text?.take(32768) ?: return null
    val (url, start) = firstLink(body) ?: return null
    val page = URI(url)
    if (OverlayProductPreview.shop(page) != null) {
      val bodyTitle = body.take(start).lineSequence().firstNotNullOfOrNull {
        OverlayProductPreview.sharedTitle(it.trim().trimEnd('(', '（'), page)
      }
      return OverlaySharedLink(url, OverlayProductPreview.sharedTitle(subject, page) ?: bodyTitle ?: OverlayProductPreview.sharedTitle(title, page))
    }
    if (naverPreviewUri(url) == null) return OverlaySharedLink(url, null)
    val bodyTitle = body.take(start).lineSequence()
      .map { it.replace(whitespace, " ").trim().trimEnd('(', '（').trimEnd().replace(addressSuffix, "") }
      .firstNotNullOfOrNull(::naverTitle)
    return OverlaySharedLink(url, naverTitle(subject) ?: bodyTitle ?: naverTitle(title))
  }
}

internal data class OverlayLinkDraft(val friendId: String, val url: String, val tag: String, val note: String, val customTitle: String = "", val roomId: String? = null) {
  val address = OverlayLinks.normalize(url)
  val recipientKey = roomId?.let { "group:$it" } ?: friendId
  init {
    require(if (roomId == null) friendId.isNotBlank() else roomId.isNotBlank() && friendId.isEmpty()) { "받는 사람을 선택해 주세요." }
    require(tag in OverlayLinks.tags) { "태그를 하나 선택해 주세요." }
    require(note.length <= 100) { "메모는 100자 이내로 적어 주세요." }
    require(customTitle.length <= 120) { "링크 제목은 120자 이내로 적어 주세요." }
    require(body().length <= 4000) { "링크와 메모를 4000자 이내로 줄여 주세요." }
  }
  fun body() = listOf(note.trim(), address).filter { it.isNotEmpty() }.joinToString("\n")
  fun title(sharedTitle: String? = null, previewTitle: String? = null) =
    customTitle.trim().takeIf { it.isNotEmpty() } ?: sharedTitle ?: previewTitle ?: URI(address).host.take(120)
  fun identityKey() = listOf(recipientKey, address, tag, note.trim(), customTitle.trim())
}
