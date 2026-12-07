package com.mimo.app

import android.app.KeyguardManager
import android.app.AppOpsManager
import android.content.BroadcastReceiver
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.Display
import android.view.KeyEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.Future

/** Lives only while the visible, focusable user sheet exists; no background daemon. */
internal object OverlayShareWindow {
  private var current: Sheet? = null
  fun enabled(context: Context) = context.getSharedPreferences("mimo-overlay-options", Context.MODE_PRIVATE).getBoolean("enabled", false)
  fun setEnabled(context: Context, value: Boolean) {
    context.getSharedPreferences("mimo-overlay-options", Context.MODE_PRIVATE).edit().putBoolean("enabled", value).apply()
    if (!value) close()
  }
  fun show(context: Context, share: OverlaySharedLink?, copied: Boolean = false): Boolean {
    if (!enabled(context) || !Settings.canDrawOverlays(context) || context.getSystemService(KeyguardManager::class.java).isKeyguardLocked) return false
    if (current != null) return true // Never overwrite an in-progress selection.
    val app = context.applicationContext
    val windowContext = if (Build.VERSION.SDK_INT >= 30) {
      val display = app.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY) ?: return false
      app.createDisplayContext(display).createWindowContext(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null)
    } else app
    val themed = ContextThemeWrapper(windowContext, R.style.AppTheme)
    val manager = themed.getSystemService(WindowManager::class.java)
    val appOps = themed.getSystemService(AppOpsManager::class.java)
    val screen = object : BroadcastReceiver() { override fun onReceive(context: Context, intent: Intent) { close() } }
    val permission = AppOpsManager.OnOpChangedListener { _, _ ->
      if (!Settings.canDrawOverlays(app)) Handler(Looper.getMainLooper()).post { close() }
    }
    var watching = false
    val sheet = try { Sheet(themed, share, copied) {
      current = null
      if (watching) {
        try { app.unregisterReceiver(screen) } catch (_: IllegalArgumentException) { }
        appOps.stopWatchingMode(permission)
      }
    } } catch (_: Exception) { return false }
    return try {
      val params = WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT)
      params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
      params.title = "MIMO 링크 공유"
      sheet.remove = { try { manager.removeView(sheet.view) } catch (_: IllegalArgumentException) { } }
      current = sheet
      manager.addView(sheet.view, params)
      if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(screen, IntentFilter(Intent.ACTION_SCREEN_OFF), Context.RECEIVER_NOT_EXPORTED)
      else @Suppress("DEPRECATION") app.registerReceiver(screen, IntentFilter(Intent.ACTION_SCREEN_OFF))
      watching = true
      appOps.startWatchingMode(AppOpsManager.OPSTR_SYSTEM_ALERT_WINDOW, app.packageName, permission)
      sheet.view.requestFocus()
      true
    } catch (_: Exception) { current = null; sheet.destroy(); false }
  }
  fun close() { current?.destroy() }

  /** The share chooser can use the same native sheet without overlay permission. */
  fun inActivity(context: Context, share: OverlaySharedLink?, onClose: () -> Unit): Sheet = Sheet(context, share, false, onClose)

  internal class Sheet(private val context: Context, share: OverlaySharedLink?, private val copied: Boolean, private val closed: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val images = Executors.newFixedThreadPool(2)
    private val linkPreviews = Executors.newSingleThreadExecutor()
    private var previewTask: Pair<String, Future<OverlayNaverPreview?>>? = null
    private data class SendAttempt(val id: String, val title: String, val thumbnailUrl: String?)
    private val sendAttempts = mutableMapOf<List<String>, SendAttempt>()
    private var destroyed = false
    private var busy = false
    private var pageReady = false
    private var clipboardTaken = false
    private var sharedLink = share
    private var ownerId: String? = null
    private var recipientIds = emptySet<String>()
    var remove: (() -> Unit)? = null
    val view: WebView = object : WebView(context) {
      override fun onWindowFocusChanged(focused: Boolean) {
        super.onWindowFocusChanged(focused)
        if (focused && copied && pageReady && !clipboardTaken) paste()
      }
    }

    init {
      view.setBackgroundColor(Color.TRANSPARENT)
      view.settings.apply {
        javaScriptEnabled = true; domStorageEnabled = false
        allowFileAccess = true; allowContentAccess = false; blockNetworkLoads = true
        @Suppress("DEPRECATION")
        allowFileAccessFromFileURLs = false
        @Suppress("DEPRECATION")
        allowUniversalAccessFromFileURLs = false
      }
      view.webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
      }
      view.addJavascriptInterface(object {
        @JavascriptInterface fun postMessage(raw: String) {
          if (raw.length > 20000) return
          main.post {
            if (destroyed) return@post
            try { action(JSONObject(raw)) } catch (error: Exception) { failure(error) }
          }
        }
      }, "MimoOverlay")
      view.setOnKeyListener { _, code, event ->
        if (code == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP) { if (!busy) destroy(); true } else false
      }
      if (Build.VERSION.SDK_INT >= 30) view.setOnApplyWindowInsetsListener { _, insets ->
        val bars = insets.getInsets(WindowInsets.Type.systemBars())
        val ime = insets.getInsets(WindowInsets.Type.ime())
        view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
        insets
      }
      view.loadUrl("file:///android_asset/overlay/share.html")
    }

    private fun emit(type: String, payload: JSONObject = JSONObject()) {
      main.post { if (!destroyed && pageReady) view.evaluateJavascript("window.mimo.receive(${JSONObject.quote(type)},$payload)", null) }
    }
    private fun failure(error: Exception) {
      busy = false
      emit("error", JSONObject().put("message", error.message ?: "요청을 완료하지 못했어요. 다시 시도해 주세요."))
    }
    private fun currentApi(): OverlayShareApi {
      val api = OverlayShareApi(OverlaySessionStore.auth(context))
      check(ownerId == null || ownerId == api.userId) { "로그인 계정이 바뀌었어요. 공유 창을 닫고 다시 열어 주세요." }
      ownerId = api.userId
      return api
    }
    private fun action(data: JSONObject) {
      val type = data.getString("type")
      if (busy && type != "ready") return
      when (type) {
        "ready" -> {
          pageReady = true
          emit("init", JSONObject().put("url", sharedLink?.url ?: "").put("title", sharedLink?.title ?: ""))
          if (copied && view.hasWindowFocus() && !clipboardTaken) paste()
          loadFriends()
        }
        "load" -> loadFriends()
        "analyze" -> analyze(data)
        "paste" -> paste()
        "close" -> destroy()
        "hideKeyboard" -> context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(view.windowToken, 0)
        "openApp" -> {
          context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          destroy()
        }
        "kakao" -> {
          val address = OverlayLinks.normalize(data.getString("url"))
          val memo = data.optString("note").trim().take(100)
          val intent = Intent(Intent.ACTION_SEND).setType("text/plain").setPackage("com.kakao.talk")
            .putExtra(Intent.EXTRA_TEXT, listOf(memo, address).filter { it.isNotEmpty() }.joinToString("\n")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          try { context.startActivity(intent); destroy() }
          catch (_: android.content.ActivityNotFoundException) { throw IllegalStateException("카카오톡을 설치한 후 다시 시도해 주세요.") }
        }
        "send" -> {
          val draft = OverlayLinkDraft(data.optString("friendId"), data.getString("url"), data.getString("tag"),
            data.optString("note"), data.optString("title"), if (data.has("roomId")) data.getString("roomId") else null)
          check(draft.recipientKey in recipientIds) { "받는 사람 목록을 다시 불러와 주세요." }
          val sharedTitle = sharedLink?.takeIf { it.url == draft.address }?.title
          val pendingPreview = previewTask?.takeIf { it.first == draft.address }?.second
          busy = true
          worker.execute {
            try {
              val api = currentApi()
              val room = draft.roomId ?: api.room(draft.friendId)
              // An uncertain send must retry with the same title and message ID.
              val attempt = sendAttempts.getOrPut(listOf(api.userId) + draft.identityKey()) {
                val preview = if (pendingPreview == null) OverlayLinkPreview.load(draft.address)
                  else runCatching { pendingPreview.get() }.getOrNull()
                val page = java.net.URI(draft.address)
                val title = if (OverlayProductPreview.shop(page) != null || page.host == "naver.me") {
                  val received = OverlayProductPreview.sharedTitle(sharedTitle, page)
                  draft.title(preview?.title ?: received)
                } else draft.title(sharedTitle, preview?.title)
                SendAttempt(UUID.randomUUID().toString(), title, preview?.thumbnailUrl)
              }
              val receipt = api.send(room, draft, attempt.id, attempt.title, attempt.thumbnailUrl)
              OverlaySessionStore.record(context, api.userId, receipt)
              emit("sent")
              main.postDelayed({ busy = false; destroy() }, 1000)
              api.resolveMapPlace(draft.address)
            } catch (error: Exception) { main.post { failure(error) } }
          }
        }
      }
    }
    private fun analyze(data: JSONObject) {
      val url = runCatching { OverlayLinks.normalize(data.getString("url")) }.getOrNull() ?: return
      val requestId = data.getInt("requestId")
      val title = sharedLink?.takeIf { it.url == url }?.title
      fun recommend(preview: OverlayNaverPreview? = null) {
        val tag = OverlayLinkSuggestion.tag(url, title, preview)
        emit("suggestion", JSONObject().put("requestId", requestId).put("tag", tag.orEmpty()))
      }
      recommend()
      previewTask?.second?.cancel(true)
      previewTask = url to linkPreviews.submit<OverlayNaverPreview?> {
        OverlayLinkPreview.load(url)?.also(::recommend)
      }
    }
    private fun loadFriends() {
      emit("loading")
      worker.execute {
        try {
          val recipients = currentApi().recipients()
          val ids = (0 until recipients.length()).map { recipients.getJSONObject(it).getString("id") }.toSet()
          main.post { if (!destroyed) recipientIds = ids }
          emit("friends", JSONObject().put("friends", recipients))
          for (i in 0 until minOf(recipients.length(), 30)) {
            val friend = recipients.getJSONObject(i)
            val avatar = friend.optString("avatarUrl").takeIf { it.startsWith("https://") } ?: continue
            images.execute {
              val image = OverlayShareApi.avatar(avatar)
              if (image != null) emit("avatar", JSONObject().put("id", friend.getString("id")).put("data", image))
            }
          }
        } catch (error: Exception) { main.post { failure(error) } }
      }
    }
    private fun paste() {
      if (!view.hasWindowFocus()) return
      clipboardTaken = true
      val text = try {
        context.getSystemService(ClipboardManager::class.java).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.take(32768)?.toString()
      } catch (_: SecurityException) { null }
      sharedLink = OverlayLinks.sharedLink(text)
      emit("link", JSONObject().put("url", sharedLink?.url ?: "").put("title", sharedLink?.title ?: "")
        .put("missing", sharedLink == null))
    }
    fun destroy() {
      if (destroyed) return
      destroyed = true
      context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(view.windowToken, 0)
      remove?.invoke()
      view.removeJavascriptInterface("MimoOverlay")
      view.stopLoading(); view.destroy()
      worker.shutdownNow(); images.shutdownNow(); linkPreviews.shutdownNow()
      closed()
    }
  }
}
