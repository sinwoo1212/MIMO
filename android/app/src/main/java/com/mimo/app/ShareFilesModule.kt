package com.mimo.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

internal object ShareFiles {
  val worker = Executors.newSingleThreadExecutor()
  private const val LIMIT = 15L * 1024 * 1024

  fun copy(context: Context, uri: Uri): String {
    require(uri.scheme == "content")
    val target = File.createTempFile("mimo-photo-", ".image", context.cacheDir)
    try {
      context.contentResolver.openInputStream(uri)?.use { input ->
        target.outputStream().use { output ->
          val chunk = ByteArray(8192)
          var total = 0L
          while (true) {
            val count = input.read(chunk)
            if (count < 0) break
            total += count
            require(total <= LIMIT)
            output.write(chunk, 0, count)
          }
          require(total > 0)
        }
      } ?: error("Missing image data")
      return Uri.fromFile(target).toString()
    } catch (error: Exception) {
      target.delete()
      throw error
    }
  }

  @Suppress("DEPRECATION")
  fun accept(context: Context, intent: Intent, ready: () -> Unit) {
    if (intent.action !in listOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)) return
    val type = intent.type.orEmpty()
    val clip = runCatching { intent.clipData }.getOrNull()
    val items = (0 until (clip?.itemCount ?: 0)).mapNotNull { clip?.getItemAt(it) }
    val uris = buildList<Uri> {
      if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
        addAll(runCatching { intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) }.getOrNull().orEmpty())
      } else runCatching { intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) }.getOrNull()?.let { add(it) }
      addAll(items.mapNotNull { it.uri })
    }.distinct().filter { it.scheme == "content" }
    val texts = (listOf(intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()) +
      items.map { it.text?.toString() }).filterNotNull().distinct()
    val subject = intent.getCharSequenceExtra(Intent.EXTRA_TITLE)?.toString()
      ?: intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString()
    worker.execute {
      val image = uris.firstOrNull { uri ->
        val mime = runCatching { context.contentResolver.getType(uri) }.getOrNull()
        mime?.startsWith("image/") == true || type.startsWith("image/")
      }
      val entry = JSONObject().put("id", UUID.randomUUID().toString())
      if (image != null || type.startsWith("image/")) {
        val copied = image?.let { runCatching { copy(context, it) }.getOrNull() }
        if (copied != null) entry.put("imageUri", copied) else entry.put("photoError", true)
      } else {
        entry.put("texts", JSONArray(texts.map { it.take(32768) }))
        if (!subject.isNullOrBlank()) entry.put("title", subject.take(120))
      }
      val prefs = storage(context)
      val queue = queue(context).put(entry)
      if (prefs.edit().putString("queue", queue.toString()).commit()) ready()
    }
  }

  private fun storage(context: Context) = context.getSharedPreferences("mimo-share-files", Context.MODE_PRIVATE)
  fun queue(context: Context) = JSONArray(storage(context).getString("queue", "[]"))
  fun acknowledge(context: Context, id: String) {
    val queue = queue(context)
    if (queue.optJSONObject(0)?.optString("id") == id) {
      queue.remove(0)
      check(storage(context).edit().putString("queue", queue.toString()).commit())
    }
  }
}

internal class ShareFilesModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "MimoShareFiles"
  private var picker: Promise? = null
  private val requestCode = 7095
  private val listener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, code: Int, result: Int, data: Intent?) {
      if (code != requestCode) return
      val pending = picker ?: return
      picker = null
      val uri = data?.data
      if (result != Activity.RESULT_OK || uri == null) { pending.resolve(null); return }
      ShareFiles.worker.execute {
        try { pending.resolve(ShareFiles.copy(context, uri)) }
        catch (error: Exception) { pending.reject("PHOTO_READ", "사진을 읽지 못했어요. 15MB 이하의 사진을 다시 선택해 주세요.", error) }
      }
    }
  }

  init { context.addActivityEventListener(listener) }
  override fun invalidate() {
    context.removeActivityEventListener(listener)
    super.invalidate()
  }

  @ReactMethod
  fun pick(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = context.currentActivity
      if (activity == null || picker != null) {
        promise.reject("PHOTO_PICK", "앨범을 열 수 없어요. 다시 시도해 주세요.")
        return@runOnUiThread
      }
      picker = promise
      try {
        if (android.os.Build.VERSION.SDK_INT >= 33) {
          try {
            activity.startActivityForResult(Intent(android.provider.MediaStore.ACTION_PICK_IMAGES).setType("image/*"), requestCode)
            return@runOnUiThread
          } catch (_: android.content.ActivityNotFoundException) {
            // Devices without the platform photo picker can still open an image.
          }
        }
        activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"), requestCode)
      } catch (error: Exception) {
        picker = null
        promise.reject("PHOTO_PICK", "앨범을 열 수 없어요. 다시 시도해 주세요.", error)
      }
    }
  }

  @ReactMethod
  fun peek(promise: Promise) = ShareFiles.worker.execute {
    try {
      val item = ShareFiles.queue(context).optJSONObject(0)
      promise.resolve(item?.let {
        Arguments.createMap().apply {
          putString("id", it.getString("id"))
          if (it.has("imageUri")) putString("imageUri", it.getString("imageUri"))
          if (it.has("title")) putString("title", it.getString("title"))
          putBoolean("photoError", it.optBoolean("photoError"))
          it.optJSONArray("texts")?.let { texts ->
            val values = Arguments.createArray()
            for (index in 0 until texts.length()) values.pushString(texts.getString(index))
            putArray("texts", values)
          }
        }
      })
    } catch (error: Exception) { promise.reject("SHARE_READ", error) }
  }

  @ReactMethod
  fun acknowledge(id: String, promise: Promise) = ShareFiles.worker.execute {
    try { ShareFiles.acknowledge(context, id); promise.resolve(null) }
    catch (error: Exception) { promise.reject("SHARE_ACK", error) }
  }
}
