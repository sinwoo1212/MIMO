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

internal class OverlayShareModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "MimoOverlayShare"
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
