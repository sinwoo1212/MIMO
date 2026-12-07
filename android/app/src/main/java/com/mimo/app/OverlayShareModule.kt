package com.mimo.app

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import org.json.JSONObject
import java.util.concurrent.Executors

internal class OverlayShareModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val linkPreviews = Executors.newSingleThreadExecutor()
  override fun getName() = "MimoOverlayShare"
  override fun invalidate() {
    linkPreviews.shutdownNow()
    super.invalidate()
  }
  @ReactMethod fun naverLinkPreview(url: String, promise: Promise) { linkPreview(url, promise) }
  @ReactMethod fun linkPreview(url: String, promise: Promise) {
    linkPreviews.execute {
      val preview = OverlayLinkPreview.load(url)
      fun resolve(browser: OverlayNaverPreview?) {
        val title = browser?.title ?: preview?.title
        val image = browser?.thumbnailUrl ?: preview?.thumbnailUrl
        promise.resolve(if (title == null && image == null && preview == null) null else Arguments.createMap().apply {
          if (title != null) putString("title", title)
          if (image != null) putString("thumbnailUrl", image)
          preview?.resolvedUrl?.let { putString("resolvedUrl", it) }
          preview?.description?.let { putString("description", it) }
          preview?.pageType?.let { putString("pageType", it) }
        })
      }
      if ((preview?.title == null || preview.thumbnailUrl == null) && NaverStoreBrowserPreview.supports(url)) {
        UiThreadUtil.runOnUiThread {
          NaverStoreBrowserPreview.load(context.currentActivity ?: context, url, ::resolve)
        }
      } else resolve(null)
    }
  }
  @ReactMethod fun status(promise: Promise) {
    promise.resolve(Arguments.createMap().apply {
      putBoolean("enabled", OverlayShareWindow.enabled(context))
      putBoolean("granted", Settings.canDrawOverlays(context))
    })
  }
  @ReactMethod fun openSettings(promise: Promise) {
    try {
      OverlayShareWindow.setEnabled(context, true)
      context.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      promise.resolve(null)
    } catch (error: Exception) { promise.reject("OVERLAY_SETTINGS", "다른 앱 위에 표시 설정을 열지 못했어요.", error) }
  }
  @ReactMethod fun setEnabled(enabled: Boolean, promise: Promise) {
    UiThreadUtil.runOnUiThread { OverlayShareWindow.setEnabled(context, enabled); promise.resolve(null) }
  }
  @ReactMethod fun configure(raw: String?, promise: Promise) {
    try {
      OverlaySessionStore.configure(context, raw?.let(::JSONObject))
      if (raw == null) UiThreadUtil.runOnUiThread { OverlayShareWindow.close() }
      promise.resolve(null)
    } catch (error: Exception) { promise.reject("OVERLAY_SESSION", "오버레이 로그인 연결을 준비하지 못했어요.", error) }
  }
  @ReactMethod fun receipts(userId: String, promise: Promise) {
    try { promise.resolve(OverlaySessionStore.receipts(context, userId)) }
    catch (error: Exception) { promise.reject("OVERLAY_RECEIPTS", "공유한 링크를 불러오지 못했어요.", error) }
  }
  @ReactMethod fun acknowledge(userId: String, id: String, promise: Promise) {
    try { OverlaySessionStore.acknowledge(context, userId, id); promise.resolve(null) }
    catch (error: Exception) { promise.reject("OVERLAY_RECEIPTS", "공유한 링크를 저장하지 못했어요.", error) }
  }
  @ReactMethod fun preview(promise: Promise) {
    UiThreadUtil.runOnUiThread { promise.resolve(OverlayShareWindow.show(context, null)) }
  }
}
