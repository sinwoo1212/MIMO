package com.mimo.app

import android.accessibilityservice.AccessibilityService
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent

// Keep the component name so Android preserves the enabled service on upgrade.
class NaverCopyService : AccessibilityService() {
  private var lastNotification: Long? = null

  override fun onAccessibilityEvent(event: AccessibilityEvent) {
    if (event.packageName?.toString() == packageName) return
    if (event.eventType != AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED) return
    if (event.parcelableData is android.app.Notification) return
    if (event.text.none(::isLinkCopyMessage)) return

    val now = SystemClock.elapsedRealtime()
    if (lastNotification?.let { now - it < 1200 } == true) return
    if (OverlayShareWindow.show(this, null, copied = true) || CopiedLinkNotification.show(this)) lastNotification = now
  }

  override fun onInterrupt() = Unit
  override fun onDestroy() { OverlayShareWindow.close(); super.onDestroy() }
}
