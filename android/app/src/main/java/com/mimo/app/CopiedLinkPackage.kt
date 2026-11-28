package com.mimo.app

import android.accessibilityservice.AccessibilityServiceInfo
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Intent
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.ViewManager

class CopiedLinkPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(CopiedLinkModule(context), KakaoShareModule(context), OverlayShareModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

internal class CopiedLinkModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "MimoCopiedLink"

  @ReactMethod
  fun isEnabled(promise: Promise) {
    val service = ComponentName(context, NaverCopyService::class.java)
    val manager = context.getSystemService(AccessibilityManager::class.java)
    promise.resolve(manager.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
      .any { ComponentName(it.resolveInfo.serviceInfo.packageName, it.resolveInfo.serviceInfo.name) == service })
  }

  @ReactMethod
  fun openSettings(promise: Promise) {
    try {
      context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("ACCESSIBILITY_SETTINGS", error)
    }
  }

  @ReactMethod
  fun takeCopiedText(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      if (context.currentActivity?.hasWindowFocus() != true || !CopiedLinkNotification.takeTap()) {
        promise.resolve(null)
        return@runOnUiThread
      }
      val text = try {
        context.getSystemService(ClipboardManager::class.java)
          .primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.take(32_768)?.toString()
      } catch (_: SecurityException) {
        null
      }
      promise.resolve(text.orEmpty())
    }
  }
}
