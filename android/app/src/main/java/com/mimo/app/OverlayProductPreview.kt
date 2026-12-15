package com.mimo.app

import java.net.URI
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

internal object OverlayProductPreview {
  enum class Shop { MUSINSA, NAVER, COUPANG }
  data class Product(val shop: Shop, val path: String)

  private val musinsaHosts = setOf("www.musinsa.com", "musinsa.com", "m.musinsa.com", "store.musinsa.com")
  private val catalogHosts = setOf("search.shopping.naver.com", "msearch.shopping.naver.com", "shopping.naver.com", "m.shopping.naver.com")
  private val storeHosts = setOf("smartstore.naver.com", "m.smartstore.naver.com", "brand.naver.com", "m.brand.naver.com")
  private val coupangHosts = setOf("www.coupang.com", "coupang.com", "m.coupang.com")
  private val musinsaPath = Regex("""/(?:products|app/goods)/([0-9]{1,20})/?""")
  private val catalogPath = Regex("""/(catalog/[0-9]{1,20})/?""")
  private val storePath = Regex("""/([\w-]+/products/[0-9]{1,20})/?""")
  private val coupangPath = Regex("""/vp/products/([0-9]{1,20})/?""")
  private val coupangShort = Regex("""/a/[\w-]+/?""")
  private val coupangPageKey = Regex("""(?:^|&)pageKey=[0-9]{1,20}(?:&|$)""")
  private val catalogId = Regex("""(?:^|&)id=[0-9]{1,20}(?:&|$)""")
  private val commonTitle = Regex("""무신사(?:\s*스토어)?|musinsa|네이버\s*(?:쇼핑|플러스\s*스토어|스마트스토어|가격비교)?|스마트스토어|naver(?:\s*shopping)?|쿠팡(?:\(주\))?!?|coupang!?|로그인|상품\s*상세|홈""", RegexOption.IGNORE_CASE)
  private val unavailableTitle = Regex("""^(?:(?:access denied|forbidden|captcha|security check|just a moment|page not found|404|로그인)(?:[\s.!:|–-]|$)|접근(?:이)?\s*(?:제한|거부)|(?:해당\s*)?상품을\s*찾을\s*수\s*없|판매\s*(?:중지|종료)된\s*상품|존재하지\s*않는\s*(?:상품|페이지)|페이지를\s*찾을\s*수\s*없|서비스\s*이용에\s*불편)""", RegexOption.IGNORE_CASE)
  private val suffix = Regex("""\s+[|:–-]\s+(?:무신사(?:\s*스토어)?|musinsa|네이버\s*(?:쇼핑|플러스\s*스토어|스마트스토어|가격비교)|스마트스토어|쿠팡|coupang)$""", RegexOption.IGNORE_CASE)
  private val reviews = Regex("""\s+-\s+사이즈\s*&\s*후기$""")
  private val branding = Regex("""(?:^|[/_.-])(?:logo|favicon|no[_-]?(?:image|img|photo)|(?:default|placeholder|og)[_-]?(?:image|img|thumb)|og[_-]?(?:default|logo)|placeholder)(?=[/_.-]|$)|/(?:_brand|brand_logo)/""", RegexOption.IGNORE_CASE)
  private val coupangImages = Regex("""(?:thumbnail\d*|image)\.coupangcdn\.com""")
  private val sharePrefix = Regex("""^\s*\[(?:무신사|네이버\s*쇼핑|스마트스토어|쿠팡)]\s*""", RegexOption.IGNORE_CASE)
  private val shareBoilerplate = Regex("""https?://|쿠팡은\s*로켓배송|쿠팡을\s*추천합니다|상품을\s*(?:추천합니다|확인해\s*보세요)""", RegexOption.IGNORE_CASE)
  private val productType = Regex("""(?:https?://schema\.org/)?Product""")

  fun product(uri: URI): Product? {
    val (shop, pattern) = when (uri.host?.lowercase()) {
      in musinsaHosts -> Shop.MUSINSA to musinsaPath
      in catalogHosts -> Shop.NAVER to catalogPath
      in storeHosts -> Shop.NAVER to storePath
      in coupangHosts -> Shop.COUPANG to coupangPath
      else -> return null
    }
    return pattern.matchEntire(uri.rawPath.orEmpty())?.groupValues?.get(1)?.let { Product(shop, it) }
  }

  fun redirect(uri: URI): Shop? = when {
    uri.host.equals("link.coupang.com", true) && (coupangShort.matches(uri.rawPath.orEmpty()) ||
      uri.rawPath == "/re/AFFSDP" && coupangPageKey.containsMatchIn(uri.rawQuery.orEmpty())) -> Shop.COUPANG
    uri.host?.lowercase() in catalogHosts && uri.rawPath == "/gate.nhn" && catalogId.containsMatchIn(uri.rawQuery.orEmpty()) -> Shop.NAVER
    else -> null
  }

  fun shop(uri: URI) = product(uri)?.shop ?: redirect(uri)

  fun isNaverStoreProduct(uri: URI) = uri.host?.lowercase() in storeHosts && storePath.matches(uri.rawPath.orEmpty())

  private fun name(value: String?, uri: URI): String? {
    val title = value?.replace(Regex("""[\s\u001c-\u001f\p{Z}]+"""), " ")?.trim()
      ?.replace(suffix, "")?.replace(reviews, "")?.trim() ?: return null
    return title.takeIf { it.isNotEmpty() && it != uri.host && it != uri.toString() &&
      !commonTitle.matches(it) && !unavailableTitle.containsMatchIn(it) }?.take(120)
  }

  fun sharedTitle(value: String?, page: URI): String? {
    val cleaned = value?.replace(sharePrefix, "")?.trim() ?: return null
    return name(cleaned.takeUnless { shareBoilerplate.containsMatchIn(it) }, page)
  }

  private fun resolve(page: URI, value: String): URI? = runCatching { page.resolve(value.trim()) }.getOrNull()
    ?.takeIf { it.scheme.equals("https", true) && it.host != null && it.rawUserInfo == null && it.port in setOf(-1, 443) }

  private fun thumbnail(page: URI, shop: Shop, value: String): String? {
    if (value.length > 2048 || value.isBlank()) return null
    val image = resolve(page, value) ?: return null
    val path = image.rawPath.orEmpty()
    val host = image.host.lowercase()
    if (branding.containsMatchIn(path)) return null
    val valid = when (shop) {
      Shop.MUSINSA -> host == "image.msscdn.net" && (path.startsWith("/images/goods_img/") || path.startsWith("/images/prd_img/"))
      Shop.NAVER -> host in setOf("shopping-phinf.pstatic.net", "shop-phinf.pstatic.net")
      Shop.COUPANG -> coupangImages.matches(host)
    }
    return image.toString().takeIf { valid }
  }

  private fun query(uri: URI, key: String) = uri.rawQuery?.split('&')?.firstOrNull { it.startsWith("$key=") }?.substringAfter('=')

  private fun sameProduct(value: String, page: URI, product: Product): Boolean {
    val other = resolve(page, value) ?: return false
    return product(other) == product && listOf("itemId", "vendorItemId").all { key ->
      val current = query(page, key)
      val candidate = query(other, key)
      current == null || candidate == null || current == candidate
    }
  }

  private fun values(value: Any?): List<Any?> = if (value is JSONArray) (0 until value.length()).map(value::opt) else listOf(value)

  private fun products(value: Any?, depth: Int = 0): List<JSONObject> {
    if (depth > 8) return emptyList()
    if (value is JSONArray) return values(value).flatMap { products(it, depth + 1) }
    val node = value as? JSONObject ?: return emptyList()
    if (values(node.opt("@type")).any { it is String && productType.matches(it) }) return listOf(node)
    return listOf(node.opt("@graph"), node.opt("mainEntity")).flatMap { products(it, depth + 1) }
  }

  private fun structuredProduct(scripts: List<String>, page: URI, product: Product): JSONObject? {
    val candidates = scripts.flatMap { script ->
      runCatching { products(JSONTokener(script).nextValue()) }.getOrDefault(emptyList())
    }.map { node ->
      val entity = node.opt("mainEntityOfPage")
      val references = listOf(node.opt("url"), node.opt("@id"), (entity as? JSONObject)?.opt("@id") ?: entity)
        .filterIsInstance<String>().filter { it.isNotEmpty() && !it.startsWith('#') }
      node to references
    }
    return (candidates.firstOrNull { (_, refs) -> refs.isNotEmpty() && refs.all { sameProduct(it, page, product) } }
      ?: candidates.singleOrNull()?.takeIf { it.second.isEmpty() })?.first
  }

  fun preview(page: URI, product: Product, metadata: Map<String, String>, scripts: List<String>, decode: (String) -> String): OverlayNaverPreview? {
    val documentTitle = metadata["document-title"]?.let(decode)
    val declared = (metadata["canonical"] ?: metadata["og:url"])?.let(decode)
    if (declared != null && !sameProduct(declared, page, product) || unavailableTitle.containsMatchIn(documentTitle.orEmpty().trim())) return null
    var title = name(metadata["og:title"]?.let(decode), page)
    var image = listOf("og:image:secure_url", "og:image").firstNotNullOfOrNull { key ->
      metadata[key]?.let(decode)?.let { thumbnail(page, product.shop, it) }
    }
    if ((title == null || image == null) && scripts.isNotEmpty()) {
      val node = structuredProduct(scripts, page, product)
      title = title ?: name(node?.opt("name") as? String, page)
      image = image ?: values(node?.opt("image")).firstNotNullOfOrNull { value ->
        val address = if (value is JSONObject) (value.opt("contentUrl") as? String) ?: value.opt("url") else value
        (address as? String)?.let { thumbnail(page, product.shop, it) }
      }
    }
    image = image ?: metadata["twitter:image"]?.let(decode)?.let { thumbnail(page, product.shop, it) }
    title = title ?: name(metadata["twitter:title"]?.let(decode), page) ?: image?.let { name(documentTitle, page) }
    return if (title != null || image != null) OverlayNaverPreview(title, image) else null
  }
}
