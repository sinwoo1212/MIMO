package com.mimo.app

import android.text.Html
import java.io.IOException
import java.io.Reader
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLDecoder
import java.util.concurrent.TimeUnit

internal data class OverlayNaverPreview(
  val title: String?, val thumbnailUrl: String?, val resolvedUrl: String? = null,
  val description: String? = null, val pageType: String? = null,
)

internal object OverlayLinkPreview {
  private const val maxHeadChars = 256 * 1024
  private val endOfHead = Regex("</head\\s*>", RegexOption.IGNORE_CASE)
  private val headBoundary = Regex("</head\\s*>|<body\\b", RegexOption.IGNORE_CASE)
  private val comments = Regex("<!--.*?-->", RegexOption.DOT_MATCHES_ALL)
  private val meta = Regex("""<meta\b((?:[^"'<>]|"[^"]*"|'[^']*')*+)>""", RegexOption.IGNORE_CASE)
  private val link = Regex("""<link\b((?:[^"'<>]|"[^"]*"|'[^']*')*+)>""", RegexOption.IGNORE_CASE)
  private val script = Regex("""<script\b((?:[^"'<>]|"[^"]*"|'[^']*')*+)>(.*?)</script\s*>""", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))
  private val attributes = Regex("""([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""")
  private val title = Regex("""<title\b[^>]*>([^<]*)</title\s*>""", RegexOption.IGNORE_CASE)
  private val mapPlacePath = Regex("""/(?:p/|v5/)?(?:entry/)?place/([0-9]{1,20})(?:/.*)?""")
  private val mapHosts = setOf("map.naver.com", "m.map.naver.com", "place.map.naver.com")
  private val placeHosts = setOf("m.place.naver.com", "pcmap.place.naver.com")
  private val sharePlaceId = Regex("""(?:^|&)id=([0-9]{1,20})(?:&|$)""")
  private val proxySource = Regex("""(?:^|&)src=([^&]+)""")
  private val placePhotoHost = Regex("""(?:[a-z0-9-]+-)?phinf\.pstatic\.net""")
  private val refreshTarget = Regex("""^\s*\d+(?:\.\d+)?\s*;\s*url\s*=\s*(.+)$""", RegexOption.IGNORE_CASE)

  private fun fields(tag: MatchResult) = attributes.findAll(tag.groupValues[1]).associate { match ->
    match.groupValues[1].lowercase() to match.groupValues.drop(2).firstOrNull(String::isNotEmpty).orEmpty()
  }

  private fun readHeadMetadata(head: String): Map<String, String> {
    val html = script.replace(head.replace(comments, ""), "").split(headBoundary, limit = 2).first()
    val result = mutableMapOf<String, String>()
    for (tag in meta.findAll(html)) {
      val fields = fields(tag)
      val name = (fields["property"] ?: fields["name"] ?: fields["http-equiv"])?.lowercase()
      val value = fields["content"]
      if (name != null && !value.isNullOrBlank()) result.putIfAbsent(name, value)
    }
    link.findAll(html).map(::fields).firstOrNull { it["rel"].equals("canonical", true) }
      ?.get("href")?.let { result["canonical"] = it }
    return result.apply { title.find(html)?.let { put("document-title", it.groupValues[1]) } }
  }

  fun placePage(uri: URI): URI? {
    val host = uri.host?.lowercase()
    val id = when {
      host in placeHosts && uri.path in setOf("/share", "/share/") -> sharePlaceId.find(uri.rawQuery.orEmpty())
      host in mapHosts -> mapPlacePath.matchEntire(uri.path.orEmpty())
      else -> null
    }?.groupValues?.get(1) ?: return null
    return URI("https://m.place.naver.com/place/$id/home")
  }

  private fun absoluteUrl(page: URI, value: String): URI? = runCatching { page.resolve(value.trim()) }.getOrNull()

  private fun thumbnail(page: URI, value: String): String? {
    if (value.length > 2048) return null
    val uri = absoluteUrl(page, value) ?: return null
    val host = uri.host?.lowercase() ?: return null
    if (uri.scheme != "https" || uri.rawUserInfo != null || uri.port != -1 ||
      (host != "pstatic.net" && !host.endsWith(".pstatic.net"))) return null
    val pageHost = page.host?.lowercase()
    if (pageHost in placeHosts || pageHost in mapHosts || pageHost == "naver.me") {
      val image = if (host == "search.pstatic.net") {
        val source = proxySource.find(uri.rawQuery.orEmpty())?.groupValues?.get(1) ?: return null
        runCatching { URI(URLDecoder.decode(source, "UTF-8")) }.getOrNull() ?: return null
      } else uri
      if (image.scheme != "https" || image.rawUserInfo != null || image.port != -1 ||
        !placePhotoHost.matches(image.host.orEmpty().lowercase())) return null
    }
    return uri.toString()
  }

  internal fun parsePreview(head: String, page: URI, decode: (String) -> String): OverlayNaverPreview? {
    return parsePreview(head, page, OverlayProductPreview.product(page), readHeadMetadata(head), decode)
  }

  private fun parsePreview(head: String, page: URI, product: OverlayProductPreview.Product?, metadata: Map<String, String>,
    decode: (String) -> String): OverlayNaverPreview? {
    if (product == null) return preview(metadata, page, decode)
    val scripts = script.findAll(head.replace(comments, "")).filter {
      fields(it)["type"]?.trim().equals("application/ld+json", true)
    }.map { it.groupValues[2] }.toList()
    return OverlayProductPreview.preview(page, product, metadata, scripts, decode)
  }

  private fun preview(metadata: Map<String, String>, page: URI, decode: (String) -> String): OverlayNaverPreview? {
    val name = listOf("og:title", "twitter:title", "document-title")
      .firstNotNullOfOrNull { key -> metadata[key]?.let(decode)?.let(OverlayLinks::naverTitle) }
    val image = listOf("og:image:secure_url", "og:image", "twitter:image")
      .firstNotNullOfOrNull { key -> metadata[key]?.let(decode)?.let { thumbnail(page, it) } }
    return if (name != null || image != null) OverlayNaverPreview(name, image) else null
  }

  internal fun nextPage(head: String, page: URI, decode: (String) -> String): URI? {
    return nextPage(readHeadMetadata(head), page, decode)
  }

  private fun nextPage(metadata: Map<String, String>, page: URI, decode: (String) -> String): URI? {
    val refresh = metadata["refresh"]?.let(decode)?.let(refreshTarget::matchEntire)?.groupValues?.get(1)
      ?.trim()?.trim('"', '\'')
    val canonical = metadata["og:url"]?.let(decode)?.takeIf { page.host == "naver.me" || OverlayProductPreview.redirect(page) != null }
    return listOfNotNull(refresh, canonical).firstNotNullOfOrNull { target ->
      absoluteUrl(page, target)?.takeIf { it != page && allowedRedirect(page, it) }
    }
  }

  private fun allowedPage(uri: URI) = uri.scheme.equals("https", true) && uri.rawUserInfo == null && uri.port in setOf(-1, 443) &&
    (OverlayLinks.naverPreviewUri(uri.toString()) != null || OverlayProductPreview.shop(uri) != null)

  private fun allowedRedirect(from: URI, to: URI): Boolean {
    if (!allowedPage(to)) return false
    val shop = OverlayProductPreview.shop(from)
    val destination = OverlayProductPreview.shop(to)
    return when {
      shop != null -> shop == destination
      from.host.equals("naver.me", true) -> destination == null || destination == OverlayProductPreview.Shop.NAVER
      else -> destination == null
    }
  }

  fun load(url: String): OverlayNaverPreview? = runCatching { fetchPreview(url) }.getOrNull()

  internal fun decode(value: String): String {
    val escaped = value.replace("<", "&lt;").replace(">", "&gt;")
    return Html.fromHtml(escaped, Html.FROM_HTML_MODE_LEGACY).toString()
  }

  private fun analyzedPreview(page: URI, preview: OverlayNaverPreview?, metadata: Map<String, String>) =
    OverlayNaverPreview(preview?.title, preview?.thumbnailUrl, page.toString(),
      (metadata["og:description"] ?: metadata["description"])?.take(1024)?.let(::decode),
      metadata["og:type"]?.take(120)?.let(::decode))

  private fun fetchPreview(url: String): OverlayNaverPreview? {
    var uri = URI(url).takeIf(::allowedPage) ?: return null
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
            uri = uri.resolve(location).takeIf { allowedRedirect(uri, it) } ?: return null
          }
          200 -> {
            if (!connection.contentType.orEmpty().startsWith("text/html", ignoreCase = true)) return null
            val product = OverlayProductPreview.product(uri)
            var earlyPreview: OverlayNaverPreview? = null
            var earlyTarget: URI? = null
            val head = connection.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
              readPage(reader, deadline, product == null) { candidate ->
                if (product == null && uri.host != "naver.me") return@readPage false
                val metadata = readHeadMetadata(candidate)
                earlyTarget = nextPage(metadata, uri, ::decode)
                if (product != null && earlyTarget == null && !metadata.containsKey("refresh")) {
                  val preview = parsePreview(candidate, uri, product, metadata, ::decode)
                  earlyPreview = preview?.takeIf { it.title != null && it.thumbnailUrl != null }
                    ?.let { analyzedPreview(uri, it, metadata) }
                }
                earlyTarget != null || earlyPreview != null
              }
            }
            earlyPreview?.let { return it }
            val metadata = readHeadMetadata(head)
            val next = earlyTarget ?: nextPage(metadata, uri, ::decode)
            if (next != null) {
              uri = next
            } else {
              if (OverlayProductPreview.redirect(uri) != null || metadata.containsKey("refresh") ||
                uri.host == "naver.me" && metadata.containsKey("og:url") &&
                absoluteUrl(uri, decode(metadata.getValue("og:url"))) != uri) return null
              return analyzedPreview(uri, parsePreview(head, uri, product, metadata, ::decode), metadata)
            }
          }
          else -> return null
        }
      } finally { connection.disconnect() }
    }
    return null
  }

  internal fun readPage(reader: Reader, deadline: Long, headOnly: Boolean, complete: (String) -> Boolean): String {
    val buffer = CharArray(4096)
    val head = StringBuilder()
    var nextCheck = 512
    while (head.length < maxHeadChars && System.nanoTime() < deadline) {
      val start = (head.length - 32).coerceAtLeast(0)
      val count = try { reader.read(buffer, 0, minOf(buffer.size, maxHeadChars - head.length)) }
      catch (error: IOException) { if (head.isEmpty()) throw error else break }
      if (count == -1) break
      head.append(buffer, 0, count)
      if (headOnly) {
        val end = endOfHead.find(head, start)
        if (end != null) return head.substring(0, end.range.first)
      }
      if (head.length >= nextCheck) {
        nextCheck = head.length * 2
        if (complete(head.toString())) break
      }
    }
    return head.toString()
  }
}
