package com.mimo.app

import android.accessibilityservice.AccessibilityService
import android.os.SystemClock
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.util.ArrayDeque

// Keep the component name so Android preserves the enabled service on upgrade.
class NaverCopyService : AccessibilityService() {
  private var lastNotification: Long? = null
  private val main = Handler(Looper.getMainLooper())
  private val popupGate = CopyPopupGate()
  private var pendingScan: Runnable? = null
  private var pendingPackage: String? = null

  override fun onAccessibilityEvent(event: AccessibilityEvent) {
    val origin = event.packageName?.toString() ?: return
    if (origin == packageName) return
    when (event.eventType) {
      AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED -> {
        if (event.parcelableData !is android.app.Notification && event.text.any(::isLinkCopyMessage)) handleCopy()
      }
      AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED, AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED -> {
        if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED &&
          event.windowId >= 0 &&
          event.className?.toString()?.contains("Dialog", ignoreCase = true) == true && event.text.any(::isLinkCopyMessage)) {
          handleCopy("$origin:${event.windowId}")
        }
        pendingPackage = origin
        if (pendingScan != null) return
        val scan = Runnable { pendingScan = null; scanPopup() }
        pendingScan = scan
        main.postDelayed(scan, 100)
      }
    }
  }

  private fun handleCopy(popup: String? = null) {
    if (popup != null && !popupGate.shouldHandle(popup)) return
    val now = SystemClock.elapsedRealtime()
    if (lastNotification?.let { now - it < 1200 } == true) {
      if (popup != null) popupGate.markHandled(popup)
      return
    }
    if (OverlayShareWindow.show(this, null, copied = true) || CopiedLinkNotification.show(this)) {
      lastNotification = now
      if (popup != null) popupGate.markHandled(popup)
    }
  }

  private fun scanPopup() {
    val root = try { rootInActiveWindow } catch (_: SecurityException) { null } ?: return
    val origin = root.packageName?.toString()
    if (origin == null || origin == packageName || origin != pendingPackage || !root.isVisibleToUser) { release(root); return }
    val window = "$origin:${root.windowId}"
    data class Entry(val node: AccessibilityNodeInfo, val parent: Int?, val depth: Int)
    val queue = ArrayDeque<Entry>()
    val nodes = mutableListOf<CopyPopupNode>()
    var complete = true
    queue.add(Entry(root, null, 0))
    try {
      while (queue.isNotEmpty() && nodes.size < 256) {
        val entry = queue.removeFirst()
        val node = entry.node
        try {
          if (!node.isVisibleToUser) continue
          val id = nodes.size
          nodes.add(CopyPopupNode(id, entry.parent, node.text?.take(512)?.toString() ?: "",
            node.contentDescription?.take(512)?.toString() ?: "", node.className?.toString() ?: "", node.isClickable))
          if (entry.depth < 20) {
            val count = minOf(node.childCount, maxOf(0, 256 - nodes.size - queue.size))
            if (count < node.childCount) complete = false
            for (index in 0 until count) {
              node.getChild(index)?.let { queue.add(Entry(it, id, entry.depth + 1)) }
            }
          } else if (node.childCount > 0) complete = false
        } finally { release(node) }
      }
      if (queue.isNotEmpty()) complete = false
      if (isCopyPopup(nodes)) handleCopy(window)
      else if (complete) popupGate.observeAbsent(window)
    } catch (_: IllegalStateException) {
      // A window can disappear or a node become stale while being inspected.
    } catch (_: SecurityException) {
      // The user can disable accessibility while a scan is pending.
    } finally { while (queue.isNotEmpty()) release(queue.removeFirst().node) }
  }

  @Suppress("DEPRECATION")
  private fun release(node: AccessibilityNodeInfo) { node.recycle() }

  override fun onInterrupt() = Unit
  override fun onDestroy() {
    pendingScan?.let(main::removeCallbacks)
    pendingScan = null
    OverlayShareWindow.close()
    super.onDestroy()
  }
}
