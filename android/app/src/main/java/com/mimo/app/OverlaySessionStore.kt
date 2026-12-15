package com.mimo.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Access tokens never enter the WebView. No refresh token is copied or rotated. */
internal object OverlaySessionStore {
  private const val ALIAS = "mimo-overlay-session-v1"
  private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, "mimo-overlay-v1"))
  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    }.generateKey()
  }
  private fun read(context: Context): JSONObject {
    if (!file(context).baseFile.exists()) return JSONObject()
    val bytes = file(context).readFully()
    require(bytes.size > 12)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
    return JSONObject(String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8))
  }
  private fun write(context: Context, state: JSONObject) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
    val bytes = cipher.iv + cipher.doFinal(state.toString().toByteArray(Charsets.UTF_8))
    val target = file(context)
    val output = target.startWrite()
    try { output.write(bytes); target.finishWrite(output) } catch (error: Exception) { target.failWrite(output); throw error }
  }
  @Synchronized fun configure(context: Context, auth: JSONObject?) {
    if (auth == null) { file(context).delete(); return }
    val endpoint = java.net.URI(auth.getString("url"))
    require(endpoint.scheme == "https" && endpoint.host != null && endpoint.userInfo == null && endpoint.rawQuery == null && endpoint.rawFragment == null)
    require(auth.getString("token").isNotBlank() && auth.getString("userId").isNotBlank() && auth.getString("key").isNotBlank())
    val state = try { read(context) } catch (_: Exception) { JSONObject() }
    if (state.optJSONObject("auth")?.optString("userId") != auth.getString("userId")) state.remove("receipts")
    write(context, state.put("auth", auth))
  }
  @Synchronized fun auth(context: Context): JSONObject {
    val auth = read(context).optJSONObject("auth") ?: throw IllegalStateException("MIMO에서 먼저 로그인해 주세요.")
    check(auth.getLong("expiresAt") > System.currentTimeMillis() + 5000) { "로그인 갱신이 필요해요. MIMO를 한 번 열어 주세요." }
    return auth
  }
  @Synchronized fun record(context: Context, userId: String, receipt: JSONObject) {
    val state = read(context)
    if (state.optJSONObject("auth")?.optString("userId") != userId) return
    val rows = state.optJSONArray("receipts") ?: JSONArray()
    val id = receipt.getString("id")
    if ((0 until rows.length()).none { rows.getJSONObject(it).optString("id") == id }) rows.put(receipt)
    write(context, state.put("receipts", rows))
  }
  @Synchronized fun receipts(context: Context, userId: String): String {
    val state = read(context)
    return if (state.optJSONObject("auth")?.optString("userId") == userId) (state.optJSONArray("receipts") ?: JSONArray()).toString() else "[]"
  }
  @Synchronized fun acknowledge(context: Context, userId: String, id: String) {
    val state = read(context)
    if (state.optJSONObject("auth")?.optString("userId") != userId) return
    val rows = state.optJSONArray("receipts") ?: return
    val kept = JSONArray()
    for (i in 0 until rows.length()) if (rows.getJSONObject(i).optString("id") != id) kept.put(rows.getJSONObject(i))
    write(context, state.put("receipts", kept))
  }
}
