package com.mimo.app

/** A bounded, transient snapshot. No page contents are stored or sent elsewhere. */
internal data class CopyPopupNode(
  val id: Int, val parent: Int?, val text: String = "", val description: String = "",
  val className: String = "", val clickable: Boolean = false,
)

internal fun isCopyPopup(nodes: List<CopyPopupNode>): Boolean {
  val byId = nodes.associateBy { it.id }
  fun ancestors(id: Int): List<Int> {
    val result = mutableListOf<Int>()
    var current: Int? = id
    while (current != null && current !in result && result.size < 20) {
      result.add(current)
      current = byId[current]?.parent
    }
    return result
  }
  fun labels(node: CopyPopupNode) = listOf(node.text, node.description).filter { it.isNotBlank() }.distinct()
  fun dismiss(node: CopyPopupNode) = (node.clickable || node.className.endsWith("Button")) && labels(node).any {
    it.trim().lowercase() in setOf("닫기", "확인", "close", "ok")
  }
  // A completion sentence must occur in the small container around a dismiss
  // button. A matching sentence in an article or a copy menu is insufficient.
  for (button in nodes.filter(::dismiss).take(8)) {
    for (container in ancestors(button.id).drop(1).take(6)) {
      val subtree = nodes.filter { container in ancestors(it.id) }
      val texts = subtree.filterNot(::dismiss).flatMap(::labels)
      if (texts.size > 32) continue
      if (texts.any(::isLinkCopyMessage)) return true
      // WebView accessibility can split one message across several text nodes.
      for (start in texts.indices) {
        for (end in start + 1..minOf(start + 3, texts.size)) {
          val combined = texts.subList(start, end).joinToString("\n")
          if (combined.length <= 512 && isLinkCopyMessage(combined)) return true
        }
      }
    }
  }
  return false
}

/** Keeps a still-open copy dialog from reopening the MIMO sheet after dismissal. */
internal class CopyPopupGate {
  private val handled = linkedSetOf<String>()
  fun shouldHandle(window: String) = window !in handled
  fun markHandled(window: String) {
    handled.add(window)
    if (handled.size > 16) handled.remove(handled.first())
  }
  fun observeAbsent(window: String) { handled.remove(window) }
}
