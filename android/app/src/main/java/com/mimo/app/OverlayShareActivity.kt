package com.mimo.app

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.WindowManager

/** Dedicated share receiver; never launches the Expo/MainActivity app UI. */
class OverlayShareActivity : Activity() {
  private var sheet: OverlayShareWindow.Sheet? = null
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (intent.action != Intent.ACTION_SEND || intent.type != "text/plain") { finish(); return }
    val clip = intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
    val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
    val title = intent.getCharSequenceExtra(Intent.EXTRA_TITLE)?.toString()
    val share = OverlayLinks.sharedLink(text, subject, title)
      ?: OverlayLinks.sharedLink(clip?.text?.toString() ?: clip?.uri?.toString(), subject, title)
    if (OverlayShareWindow.show(this, share)) { finish(); return }
    // User-initiated shares can still finish above the caller without the
    // special overlay permission. Only automatic copy detection needs it.
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    sheet = OverlayShareWindow.inActivity(this, share) { finish() }
    setContentView(sheet!!.view)
  }
  @Deprecated("Activity back compatibility")
  override fun onBackPressed() { sheet?.view?.evaluateJavascript("window.mimo.back()", null) ?: finish() }
  override fun onDestroy() { sheet?.destroy(); sheet = null; super.onDestroy() }
}
