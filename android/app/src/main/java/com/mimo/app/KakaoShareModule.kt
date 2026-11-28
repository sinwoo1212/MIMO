package com.mimo.app

import android.content.ActivityNotFoundException
import android.content.Intent
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

internal class KakaoShareModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "MimoKakaoShare"

  @ReactMethod
  fun open(text: String, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = context.currentActivity
      if (activity == null) {
        promise.reject("KAKAO_SHARE", "공유하려면 MIMO를 다시 열어 주세요.")
        return@runOnUiThread
      }
      val share = Intent(Intent.ACTION_SEND)
        .setType("text/plain")
        .setPackage("com.kakao.talk")
        .putExtra(Intent.EXTRA_TEXT, text)
      try {
        activity.startActivity(share)
        promise.resolve(true)
      } catch (_: ActivityNotFoundException) {
        promise.resolve(false)
      } catch (error: SecurityException) {
        promise.reject("KAKAO_SHARE", "카카오톡의 공유 화면을 열지 못했어요.", error)
      }
    }
  }
}
