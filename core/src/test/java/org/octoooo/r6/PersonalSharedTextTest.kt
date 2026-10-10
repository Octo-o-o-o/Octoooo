package org.octoooo.r6
import org.junit.Assert.*
import org.junit.Test
/** Pure parser tests only: no Context, settings, KeyStore, credential or network calls. */
class PersonalSharedTextTest {
 @Test fun T10370_onlyExplicitBoundedPlainText(){
  assertEquals("public text",PersonalSharedText.parse("android.intent.action.SEND","text/plain","public text",false))
  assertNull(PersonalSharedText.parse("android.intent.action.VIEW","text/plain","public",false))
  assertNull(PersonalSharedText.parse("android.intent.action.SEND","text/html","public",false))
  assertNull(PersonalSharedText.parse("android.intent.action.SEND","text/plain","public",true))
  assertNull(PersonalSharedText.parse("android.intent.action.SEND","text/plain"," ",false))
  assertNull(PersonalSharedText.parse("android.intent.action.SEND","text/plain","汉".repeat(6000),false))
  assertNull(PersonalSharedText.parse("android.intent.action.SEND","text/plain","x".repeat(16385),false))
 }
 @Test fun T10371_routesRemainUntrustedLiteralText(){
  val text="https://public.invalid/?token=public-synthetic&device=other"
  assertEquals(text,PersonalSharedText.parse("android.intent.action.SEND","text/plain",text,false))
 }
}
