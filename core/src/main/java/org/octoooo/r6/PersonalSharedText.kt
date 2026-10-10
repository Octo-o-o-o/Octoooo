package org.octoooo.r6
/** Only explicit plain text can enter a local draft. Never parses routes, credentials, URLs or permissions. */
object PersonalSharedText {
 fun parse(action:String?,mimeType:String?,text:CharSequence?,weakSurface:Boolean):String? {
  if(weakSurface||action!="android.intent.action.SEND"||mimeType!="text/plain"||text==null||text.length>16384)return null
  val value=text.toString();return value.takeIf{it.isNotBlank()&&it.toByteArray(Charsets.UTF_8).size<=16384}
 }
}
