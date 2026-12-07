package com.mimo.app

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI

internal class OverlayShareApi(private val auth: JSONObject) {
  val userId: String = auth.getString("userId")
  fun resolveMapPlace(address: String) {
    if (URI(address).host !in mapHosts) return
    runCatching {
      val connection = post("/functions/v1/resolve-map-places", JSONObject().put("url", address).put("userId", userId))
      try { connection.responseCode } finally { connection.disconnect() }
    }
  }

  private fun post(path: String, body: JSONObject): HttpURLConnection {
    val connection = URI(auth.getString("url").trimEnd('/') + path).toURL().openConnection() as HttpURLConnection
    try {
      connection.requestMethod = "POST"
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 8000; connection.readTimeout = 12000; connection.doOutput = true
      connection.setRequestProperty("Content-Type", "application/json")
      connection.setRequestProperty("apikey", auth.getString("key"))
      connection.setRequestProperty("Authorization", "Bearer " + auth.getString("token"))
      connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
      return connection
    } catch (error: Exception) {
      connection.disconnect()
      throw error
    }
  }

  fun rpc(name: String, body: JSONObject = JSONObject(), missingResult: Any? = null): Any {
    check(auth.getLong("expiresAt") > System.currentTimeMillis() + 5000) { "로그인 갱신이 필요해요. MIMO를 한 번 열어 주세요." }
    val connection = try { post("/rest/v1/rpc/" + name, body) }
      catch (error: java.io.IOException) { throw IllegalStateException("네트워크가 연결되지 않았어요. 다시 시도해 주세요.", error) }
    try {
      val status = connection.responseCode
      val stream = if (status in 200..299) connection.inputStream else connection.errorStream
      val text = stream?.use { String(readLimited(it, 2 * 1024 * 1024), Charsets.UTF_8) } ?: ""
      if (status !in 200..299) {
        val code = try { JSONObject(text).optString("code") } catch (_: Exception) { "" }
        if (code == "PGRST202" && missingResult != null) return missingResult
        throw IllegalStateException(when {
          status == 401 -> "로그인 갱신이 필요해요. MIMO를 한 번 열어 주세요."
          code == "PGRST202" || code == "42703" -> "링크 공유 DB 업데이트가 필요해요."
          status == 403 -> "이 채팅방에 전송할 권한을 확인할 수 없어요."
          else -> "전송을 완료하지 못했어요. 연결을 확인하고 다시 시도해 주세요."
        })
      }
      return if (text.trimStart().startsWith("[")) JSONArray(text) else JSONObject(text)
    } catch (error: java.io.IOException) { throw IllegalStateException("네트워크에 연결하지 못했어요. 다시 시도해 주세요.", error) }
    finally { connection.disconnect() }
  }

  fun friends(): JSONArray = (rpc("get_mimo_social_state") as JSONObject).getJSONArray("friends")
  fun recipients(): JSONArray {
    val recipients = friends()
    val rooms = rpc("get_mimo_chat_list", missingResult = JSONArray()) as JSONArray
    for (i in 0 until rooms.length()) {
      val room = rooms.getJSONObject(i)
      if (room.optString("kind") != "group") continue
      val id = room.getString("id")
      val participants = room.getJSONArray("participants")
      val names = (0 until participants.length()).map { participants.getJSONObject(it).getString("name") }
      recipients.put(JSONObject().put("id", "group:$id").put("roomId", id)
        .put("name", names.joinToString(", ").ifBlank { "그룹 채팅" })
        .put("memberCount", participants.length() + 1))
    }
    return recipients
  }
  fun room(friendId: String): String {
    val rooms = rpc("get_mimo_chats") as JSONArray
    for (i in 0 until rooms.length()) {
      val room = rooms.getJSONObject(i)
      if (room.getJSONObject("peer").getString("id") == friendId) return room.getString("id")
    }
    throw IllegalStateException("친구의 채팅방을 찾을 수 없어요. 친구 목록을 다시 불러와 주세요.")
  }
  fun send(room: String, draft: OverlayLinkDraft, id: String, title: String, thumbnailUrl: String?): JSONObject {
    val link = JSONObject().put("url", draft.address).put("title", title).put("note", draft.note.trim()).put("tags", JSONArray().put(draft.tag))
    if (thumbnailUrl != null) link.put("thumbnailUrl", thumbnailUrl)
    rpc("send_mimo_link", JSONObject().put("chat_id", room).put("message_body", draft.body()).put("dedupe_id", id).put("link_data", link))
    return JSONObject().put("id", id).put("url", draft.address).put("title", title).put("note", draft.note.trim())
      .put("tag", draft.tag).put("thumbnailUrl", thumbnailUrl)
      .apply { if (draft.roomId != null) put("roomId", draft.roomId) else put("friendId", draft.friendId) }
  }

  companion object {
    private val mapHosts = setOf("naver.me", "map.naver.com", "m.map.naver.com", "place.map.naver.com", "m.place.naver.com",
      "pcmap.place.naver.com", "kko.to", "kko.kakao.com", "place.map.kakao.com", "map.kakao.com", "m.map.kakao.com")
    private fun readLimited(input: java.io.InputStream, limit: Int): ByteArray {
      val output = java.io.ByteArrayOutputStream()
      val buffer = ByteArray(8192)
      while (output.size() <= limit) {
        val count = input.read(buffer, 0, minOf(buffer.size, limit + 1 - output.size()))
        if (count < 0) return output.toByteArray()
        output.write(buffer, 0, count)
      }
      throw java.io.IOException("Response too large")
    }
    fun avatar(address: String): String? {
      val uri = try { URI(address) } catch (_: Exception) { return null }
      if (uri.scheme != "https" || uri.host == null || uri.userInfo != null) return null
      val connection = uri.toURL().openConnection() as HttpURLConnection
      return try {
        connection.instanceFollowRedirects = false; connection.connectTimeout = 3000; connection.readTimeout = 3000
        val type = connection.contentType?.substringBefore(';') ?: ""
        if (connection.responseCode != 200 || type !in listOf("image/png", "image/jpeg", "image/webp", "image/gif")) null
        else connection.inputStream.use {
          val bytes = readLimited(it, 128 * 1024)
          if (bytes.size > 128 * 1024) null else "data:$type;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
        }
      } catch (_: Exception) { null } finally { connection.disconnect() }
    }
  }
}
