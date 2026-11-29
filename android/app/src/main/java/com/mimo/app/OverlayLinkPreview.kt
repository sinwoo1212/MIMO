package com.mimo.app

import android.text.Html
import java.io.Reader
import java.net.HttpURLConnection
import java.net.URI
import java.util.concurrent.TimeUnit

internal data class OverlayNaverPreview(val title: String, val thumbnailUrl: String?)

internal object OverlayLinkPreview {
  private const val maxHeadChars = 256 * 1024
  private val endOfHead = Regex("</head\\s*>", RegexOption.IGNORE_CASE)
  private val comments = Regex("<!--.*?-->", RegexOption.DOT_MATCHES_ALL)
  private val meta = Regex("""<meta\b((?:[^"'<>]|"[^"]*"|'[^']*')*+)>""", RegexOption.IGNORE_CASE)
  private val attributes = Regex("""([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""")
  private val title = Regex("""<title\b[^>]*>([^<]*)</title\s*>""", RegexOption.IGNORE_CASE)
  private val mapPlacePath = Regex("""/(?:p/)?(?:entry/)?place/([0-9]+)(?:/.*)?""")
  private val mapHosts = setOf("map.naver.com", "m.map.naver.com", "place.map.naver.com")
  private val refreshTarget = Regex("""^\s*\d+(?:\.\d+)?\s*;\s*url\s*=\s*(.+)$""", RegexOption.IGNORE_CASE)

  private fun readHeadMetadata(head: String): Map<String, String> {
    val html = head.replace(comments, "").split(endOfHead, limit = 2).first()
    val result = mutableMapOf<String, String>()
    for (tag in meta.findAll(html)) {
      val fields = attributes.findAll(tag.groupValues[1]).associate { match ->
        match.groupValues[1].lowercase() to match.groupValues.drop(2).firstOrNull(String::isNotEmpty).orEmpty()
      }
      val name = (fields["property"] ?: fields["name"] ?: fields["http-equiv"])?.lowercase()
      val value = fields["content"]
      if (name != null && !value.isNullOrBlank()) result.putIfAbsent(name, value)
    }
    return result.apply { title.find(html)?.let { put("document-title", it.groupValues[1]) } }
  }

  fun placePage(uri: URI): URI? {
    if (uri.host?.lowercase() !in mapHosts) return null
    val id = mapPlacePath.matchEntire(uri.path ?: return null)?.groupValues?.get(1) ?: return null
    return URI("https://m.place.naver.com/place/$id/home")
  }

  private fun absoluteUrl(page: URI, value: String): URI? = runCatching { page.resolve(value.trim()) }.getOrNull()

  private fun thumbnail(page: URI, value: String): String? {
    if (value.length > 2048) return null
    val uri = absoluteUrl(page, value) ?: return null
    val host = uri.host?.lowercase() ?: return null
    return uri.toString().takeIf { uri.scheme == "https" && uri.rawUserInfo == null && uri.port == -1 &&
      (host == "pstatic.net" || host.endsWith(".pstatic.net")) }
  }

  internal fun parsePreview(head: String, page: URI, decode: (String) -> String): OverlayNaverPreview? {
    return preview(readHeadMetadata(head), page, decode)
  }

  private fun preview(metadata: Map<String, String>, page: URI, decode: (String) -> String): OverlayNaverPreview? {
    val name = listOf("og:title", "twitter:title", "document-title")
      .firstNotNullOfOrNull { key -> metadata[key]?.let(decode)?.let(OverlayLinks::naverTitle) } ?: return null
    val image = listOf("og:image:secure_url", "og:image", "twitter:image")
      .firstNotNullOfOrNull { key -> metadata[key]?.let(decode)?.let { thumbnail(page, it) } }
    return OverlayNaverPreview(name, image)
  }

  internal fun nextPage(head: String, page: URI, decode: (String) -> String): URI? {
    return nextPage(readHeadMetadata(head), page, decode)
  }

  private fun nextPage(metadata: Map<String, String>, page: URI, decode: (String) -> String): URI? {
    val refresh = metadata["refresh"]?.let(decode)?.let(refreshTarget::matchEntire)?.groupValues?.get(1)
      ?.trim()?.trim('"', '\'')
    val canonical = metadata["og:url"]?.let(decode)?.takeIf { page.host == "naver.me" }
    return listOfNotNull(refresh, canonical).firstNotNullOfOrNull { target ->
      absoluteUrl(page, target)?.toString()?.let(OverlayLinks::naverPreviewUri)?.takeUnless { it == page }
    }
  }

  fun naver(url: String): OverlayNaverPreview? = runCatching { fetchNaver(url) }.getOrNull()

  private fun decode(value: String): String {
    val escaped = value.replace("<", "&lt;").replace(">", "&gt;")
    return Html.fromHtml(escaped, Html.FROM_HTML_MODE_LEGACY).toString()
  }

  private fun fetchNaver(url: String): OverlayNaverPreview? {
    var uri = OverlayLinks.naverPreviewUri(url) ?: return null
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(4000)
    val visited = mutableSetOf<URI>()
    repeat(6) {
      uri = placePage(uri) ?: uri
      if (!visited.add(uri)) return null
      val remaining = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()).toInt()
      if (remaining <= 0) return null
      val connection = uri.toURL().openConnection() as HttpURLConnection
      try {
        connection.instanceFollowRedirects = false
        connection.connectTimeout = remaining
        connection.readTimeout = remaining
        connection.setRequestProperty("Accept", "text/html")
        when (connection.responseCode) {
          301, 302, 303, 307, 308 -> {
            val location = connection.getHeaderField("Location") ?: return null
            uri = OverlayLinks.naverPreviewUri(uri.resolve(location).toString()) ?: return null
          }
          200 -> {
            if (!connection.contentType.orEmpty().startsWith("text/html", ignoreCase = true)) return null
            val head = connection.inputStream.bufferedReader(Charsets.UTF_8).use { readHead(it, deadline) }
            val metadata = readHeadMetadata(head)
            uri = nextPage(metadata, uri, ::decode) ?: return preview(metadata, uri, ::decode)
          }
          else -> return null
        }
      } finally { connection.disconnect() }
    }
    return null
  }

  private fun readHead(reader: Reader, deadline: Long): String {
    val buffer = CharArray(4096)
    val head = StringBuilder()
    while (head.length < maxHeadChars && System.nanoTime() < deadline) {
      val start = (head.length - 32).coerceAtLeast(0)
      val count = reader.read(buffer, 0, minOf(buffer.size, maxHeadChars - head.length))
      if (count == -1) break
      head.append(buffer, 0, count)
      val end = endOfHead.find(head, start) ?: continue
      return head.substring(0, end.range.first)
    }
    return head.toString()
  }
}
