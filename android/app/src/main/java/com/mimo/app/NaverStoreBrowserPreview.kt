package com.mimo.app

import android.content.Context
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import java.io.ByteArrayInputStream
import java.net.URI

/** Reads public product tags when the HTTP preview has incomplete metadata. Runs on the UI thread. */
internal object NaverStoreBrowserPreview {
  private fun uri(address: String): URI? = runCatching { URI(address) }.getOrNull()
    ?.takeIf { it.scheme == "https" && it.rawUserInfo == null && it.port in setOf(-1, 443) }

  private fun store(address: String) = uri(address)?.takeIf(OverlayProductPreview::isNaverStoreProduct)

  fun supports(address: String) = store(address) != null || uri(address)?.let {
    it.host == "naver.me" && Regex("/[A-Za-z0-9]+/?").matches(it.rawPath.orEmpty())
  } == true

  fun load(context: Context, address: String, resolve: (OverlayNaverPreview?) -> Unit) {
    if (!supports(address)) { resolve(null); return }
    val webView = try { WebView(context) } catch (_: RuntimeException) { resolve(null); return }
    val handler = Handler(Looper.getMainLooper())
    var finished = false
    lateinit var timeout: Runnable
    fun finish(preview: OverlayNaverPreview?) {
      if (finished) return
      finished = true
      handler.removeCallbacks(timeout)
      runCatching { webView.stopLoading() }
      webView.destroy()
      resolve(preview)
    }
    timeout = Runnable { finish(null) }

    webView.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = false
      allowFileAccess = false
      allowContentAccess = false
      blockNetworkImage = true
      javaScriptCanOpenWindowsAutomatically = false
    }
    android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false)
    webView.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        if (request.isForMainFrame && request.method == "GET" && supports(request.url.toString())) return false
        if (request.isForMainFrame) handler.post { finish(null) }
        return true
      }

      override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        if (request.isForMainFrame && request.method == "GET" && supports(request.url.toString())) return null
        return WebResourceResponse("text/plain", "UTF-8", ByteArrayInputStream(byteArrayOf()))
      }

      override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
        if (!supports(url)) handler.post { finish(null) }
      }

      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (request.isForMainFrame) handler.post { finish(null) }
      }

      override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
        if (request.isForMainFrame) handler.post { finish(null) }
      }

      override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        finish(null)
        return true
      }

      override fun onPageFinished(view: WebView, url: String) {
        if (finished || store(url) == null) return
        view.evaluateJavascript("""(() => {
          const head = [...document.head.querySelectorAll('title, meta, link[rel="canonical"], script[type="application/ld+json"]')];
          const tags = head.filter(node => node.outerHTML.length <= 32768).map(node => node.outerHTML).join('').slice(0, 65536);
          return [location.href, '<head>' + tags + '</head>'];
        })()""") { raw ->
          if (finished) return@evaluateJavascript
          val preview = runCatching {
            val result = JSONArray(raw)
            val page = store(result.getString(0)) ?: return@runCatching null
            if (page != store(url)) return@runCatching null
            OverlayLinkPreview.parsePreview(result.getString(1), page, OverlayLinkPreview::decode)
          }.getOrNull()
          finish(preview)
        }
      }
    }
    handler.postDelayed(timeout, 6500)
    try { webView.loadUrl(address) } catch (_: RuntimeException) { finish(null) }
  }
}
