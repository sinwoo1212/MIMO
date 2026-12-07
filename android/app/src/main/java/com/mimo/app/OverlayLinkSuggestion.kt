package com.mimo.app

import java.net.URI
import java.util.Locale

/** Uses the same recommendation priorities as shareSuggestions.ts for the standalone sheet. */
internal object OverlayLinkSuggestion {
  private val placeHosts = setOf("map.naver.com", "m.map.naver.com", "place.map.naver.com", "m.place.naver.com",
    "pcmap.place.naver.com", "map.kakao.com", "place.kakao.com", "kko.to", "maps.app.goo.gl", "maps.google.com")
  private val contentHosts = setOf("youtu.be", "youtube.com", "instagram.com", "tiktok.com", "blog.naver.com",
    "m.blog.naver.com", "news.naver.com", "n.news.naver.com", "vimeo.com", "tistory.com", "brunch.co.kr")
  private val keywords = listOf(
    Regex("""상품|제품|쇼핑|장바구니|구매|판매|₩|\d[\d,]*\s*원|\b(?:product|shopping|buy now)\b"""),
    Regex("""카페|맛집|식당|베이커리|음식점|레스토랑|호텔|펜션|전시장|박물관|여행지|공원|\b(?:restaurant|cafe|hotel)\b"""),
    Regex("""영상|블로그|기사|뉴스|웹툰|방송|팟캐스트|\b(?:video|article|podcast)\b"""),
  )
  private val placePhotoHost = Regex("""(?:[a-z0-9-]+-)?phinf\.pstatic\.net""")

  fun tag(url: String, sharedTitle: String?, preview: OverlayNaverPreview? = null): String? {
    val page = URI(preview?.resolvedUrl ?: url)
    val host = page.host.orEmpty().lowercase(Locale.ROOT)
    val type = preview?.pageType?.lowercase(Locale.ROOT)
    val path = page.path.orEmpty()
    val imageHost = preview?.thumbnailUrl?.let { runCatching { URI(it).host }.getOrNull() }.orEmpty()
    val index = when {
      OverlayProductPreview.shop(page) != null -> 0
      host in placeHosts || (host in setOf("google.com", "www.google.com") && (path == "/maps" || path.startsWith("/maps/"))) -> 1
      contentHosts.any { host == it || host.endsWith(".$it") } -> 2
      type == "product" -> 0
      type == "place" || type == "restaurant" -> 1
      type == "article" || type?.startsWith("video") == true -> 2
      host == "naver.me" && imageHost in setOf("shop-phinf.pstatic.net", "shopping-phinf.pstatic.net") -> 0
      host == "naver.me" && placePhotoHost.matches(imageHost) -> 1
      else -> subjectFromText(preview?.title ?: sharedTitle, preview?.description)
    }
    return index?.let(OverlayLinks.tags::get)
  }

  private fun subjectFromText(title: String?, description: String?): Int? {
    fun score(text: String?, pattern: Regex) = pattern.findAll(text.orEmpty().lowercase(Locale.ROOT)).map { it.value }.toSet().size
    val scores = keywords.map { 2 * score(title, it) + score(description, it) }
    val best = scores.max()
    return scores.indices.singleOrNull { scores[it] == best && best > 0 }
  }
}
