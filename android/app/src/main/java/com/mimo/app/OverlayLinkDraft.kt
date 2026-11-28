package com.mimo.app

import java.net.URI

/** Shared by the native sheet and JVM tests; no clipboard or Android dependency. */
internal object OverlayLinks {
  val tags = listOf("사고 싶어", "가고 싶어", "재미있어")

  fun normalize(value: String): String {
    require(value.length <= 8192) { "링크 주소가 너무 길어요." }
    val uri = try { URI(value.trim()) } catch (_: Exception) { throw IllegalArgumentException("올바른 웹 링크를 입력해 주세요.") }
    val host = uri.host ?: throw IllegalArgumentException("올바른 웹 링크를 입력해 주세요.")
    require(uri.scheme?.lowercase() in listOf("https", "http") && host.contains('.') && uri.userInfo == null) { "http 또는 https 웹 링크를 입력해 주세요." }
    val path = uri.rawPath?.ifEmpty { "/" } ?: "/"
    return "${uri.scheme.lowercase()}://${host.lowercase()}${if (uri.port == -1) "" else ":${uri.port}"}$path${uri.rawQuery?.let { "?$it" } ?: ""}${uri.rawFragment?.let { "#$it" } ?: ""}"
  }

  fun firstUrl(text: String): String? {
    for (match in Regex("https?://[^\\s<>\"“”‘’]+", RegexOption.IGNORE_CASE).findAll(text.take(32768))) {
      val address = if (text.trim() == match.value) match.value else match.value.trimEnd(')', ',', '.', ']', '}', ';', '!', '?', '。', '，', '！', '？', '）')
      try { return normalize(address) } catch (_: IllegalArgumentException) { }
    }
    return null
  }
}

internal data class OverlayLinkDraft(val friendId: String, val url: String, val tag: String, val note: String) {
  val address = OverlayLinks.normalize(url)
  init {
    require(friendId.isNotBlank()) { "받을 친구를 선택해 주세요." }
    require(tag in OverlayLinks.tags) { "태그를 하나 선택해 주세요." }
    require(note.length <= 100) { "메모는 100자 이내로 적어 주세요." }
    require(body().length <= 4000) { "링크와 메모를 4000자 이내로 줄여 주세요." }
  }
  fun body() = listOf(note.trim(), address).filter { it.isNotEmpty() }.joinToString("\n")
  fun title() = URI(address).host.take(120)
  fun identityKey() = listOf(friendId, address, tag, note.trim())
}
