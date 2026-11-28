package com.mimo.app

private val whitespace = Regex("[\\s\\p{Z}]+")
private const val LINK_KO = "(?:url주소|url|링크주소|링크|웹주소|주소)(?:이|가|를|을)?"
private val koreanCopy = Regex(
  "(?:$LINK_KO(?:클립보드에)?|클립보드에$LINK_KO)" +
    "복사(?:되었습니다|됐습니다|되었어요|됐어요|했습니다|했어요|됨|완료(?:되었습니다|됐어요)?|완료했어요)[.!。！]*" +
    "(?:(?:원하는|원하시는)곳에(?:붙여넣기해주세요|붙여넣어주세요)[.!。！]*)?",
  RegexOption.IGNORE_CASE,
)
private const val LINK_EN = "(?:link(?: address)?|url|web address)"
private val englishCopy = Regex(
  "(?:(?:(?:the|this) )?$LINK_EN (?:was |has been )?copied(?: to (?:the )?clipboard)?|" +
    "copied (?:(?:the|this) )?$LINK_EN(?: to (?:the )?clipboard)?)[.!]*",
  RegexOption.IGNORE_CASE,
)

internal fun isLinkCopyMessage(value: CharSequence?): Boolean {
  if (value == null || value.length > 512) return false
  val message = whitespace.replace(value, " ").trim()
  return englishCopy.matches(message) || koreanCopy.matches(message.replace(" ", ""))
}
