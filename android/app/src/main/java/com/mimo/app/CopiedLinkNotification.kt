package com.mimo.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import java.util.UUID

// All calls run on the main thread. Only a genuine notification tap arms a clipboard read.
internal object CopiedLinkNotification {
  private const val ROUTE = "mimo://copied-link"
  private const val CHANNEL = "mimo_naver_copy"
  private const val NOTIFICATION_ID = 421
  private const val TOKEN = "com.mimo.app.COPIED_LINK_TOKEN"
  private const val MAX_AGE = 120_000L
  private var tappedAt: Long? = null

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
    preferences(context).edit().putString(TOKEN, token).putLong("created", System.currentTimeMillis()).apply()
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(ROUTE), context, MainActivity::class.java)
      .putExtra(TOKEN, token)
    val tap = PendingIntent.getActivity(context, NOTIFICATION_ID, intent, PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE)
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
    val age = System.currentTimeMillis() - pending.getLong("created", 0)
    pending.edit().clear().apply()
    if (age in 0..MAX_AGE) tappedAt = SystemClock.elapsedRealtime()
  }

  fun takeTap(): Boolean {
    val time = tappedAt ?: return false
    tappedAt = null
    return SystemClock.elapsedRealtime() - time <= MAX_AGE
  }
}
