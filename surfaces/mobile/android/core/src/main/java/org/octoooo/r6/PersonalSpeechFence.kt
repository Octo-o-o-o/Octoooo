package org.octoooo.r6

/** Pure capture identity gate. A recognizer callback is never a task authorization. */
class PersonalSpeechFence {
 private var generation=0L
 private var active:Long?=null
 fun begin():Long {check(generation<Long.MAX_VALUE);generation++;active=generation;return generation}
 fun cancel(){active=null}
 fun accepts(ticket:Long)=active==ticket
 fun text(ticket:Long,value:String?,final:Boolean):String? {
  if(!accepts(ticket))return null
  if(value==null||value.isBlank()||value.length>16384||value.toByteArray(Charsets.UTF_8).size>16384){if(final)active=null;return null}
  if(final)active=null
  return value
 }
}
