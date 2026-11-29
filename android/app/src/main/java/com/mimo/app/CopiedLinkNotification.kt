package com.mimo.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import org.json.JSONObject
import java.util.UUID

// All calls run on the main thread. Only a genuine notification tap arms a clipboard read.
internal object CopiedLinkNotification {
  private const val ROUTE = "mimo://copied-link"
  private const val CHANNEL = "mimo_naver_copy"
  private const val NOTIFICATION_ID = 421
  private const val TOKEN = "com.mimo.app.COPIED_LINK_TOKEN"
  private const val CREATED = "created"
  private const val TAPPED = "tapped"
  private const val TAPPED_AT = "tappedAt"
  private const val CAPTURED = "captured:"
  private const val MAX_AGE = 120_000L

  private fun preferences(context: Context) =
    context.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE)

  fun show(context: Context): Boolean {
    val manager = context.getSystemService(NotificationManager::class.java)
    if (!manager.areNotificationsEnabled()) return false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, context.getString(R.string.naver_copy_service), NotificationManager.IMPORTANCE_DEFAULT),
      )
      if (manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE) return false
    }

    val token = UUID.randomUUID().toString()
    if (!preferences(context).edit().putString(TOKEN, token).putLong(CREATED, System.currentTimeMillis()).commit()) return false
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(ROUTE), context, MainActivity::class.java)
      .putExtra(TOKEN, token)
    val tap = PendingIntent.getActivity(context, NOTIFICATION_ID, intent,
      PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(context, CHANNEL)
      else Notification.Builder(context)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setTimeoutAfter(MAX_AGE)
    manager.notify(
      NOTIFICATION_ID,
      builder.setSmallIcon(android.R.drawable.ic_menu_share)
        .setContentTitle(context.getString(R.string.naver_copy_notification_title))
        .setContentText(context.getString(R.string.naver_copy_notification_body))
        .setContentIntent(tap)
        .setAutoCancel(true)
        .build(),
    )
    return true
  }

  fun acceptTap(context: Context, intent: Intent?) {
    if (intent?.dataString != ROUTE) return
    val token = intent.getStringExtra(TOKEN) ?: return
    intent.removeExtra(TOKEN)
    val pending = preferences(context)
    if (token != pending.getString(TOKEN, null)) return
    val age = System.currentTimeMillis() - pending.getLong(CREATED, 0)
    val update = pending.edit().remove(TOKEN).remove(CREATED)
    if (age in 0..MAX_AGE) update.putString(TAPPED, token).putLong(TAPPED_AT, System.currentTimeMillis())
    update.commit()
  }

  // MainActivity calls this only once its window has focus, before React handles focus.
  fun capture(context: Context): Boolean {
    val pending = preferences(context)
    val id = pending.getString(TAPPED, null) ?: return false
    val now = System.currentTimeMillis()
    val update = pending.edit().remove(TAPPED).remove(TAPPED_AT)
    if (now - pending.getLong(TAPPED_AT, 0) !in 0..MAX_AGE) {
      update.commit()
      return false
    }
    val text = try {
      context.getSystemService(ClipboardManager::class.java)
        .primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.take(32_768)?.toString()
    } catch (_: SecurityException) { null }
    val link = OverlayLinks.sharedLink(text)
    val result = JSONObject().put("id", id).put("capturedAt", now)
      .put("url", link?.url).put("title", link?.title)
    return update.putString(CAPTURED + id, result.toString()).commit()
  }

  fun peek(context: Context): JSONObject? = preferences(context).all.asSequence()
    .filter { (key, _) -> key.startsWith(CAPTURED) }
    .mapNotNull { (_, value) -> (value as? String)?.let { runCatching { JSONObject(it) }.getOrNull() } }
    .minByOrNull { it.optLong("capturedAt") }

  fun acknowledge(context: Context, id: String): Boolean =
    preferences(context).edit().remove(CAPTURED + id).commit()
}
