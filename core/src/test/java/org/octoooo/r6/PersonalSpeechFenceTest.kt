package org.octoooo.r6
import org.junit.Test
import org.junit.Assert.*
class PersonalSpeechFenceTest {
 @Test fun T10373_cancelAndNewCaptureRejectLateText(){val f=PersonalSpeechFence();val first=f.begin();f.cancel();assertNull(f.text(first,"late",true));val second=f.begin();assertNull(f.text(first,"old",true));assertEquals("new",f.text(second,"new",true));assertNull(f.text(second,"duplicate",true))}
 @Test fun T10374_partialIsNotFinalAndUtf8LimitIsEnforced(){val f=PersonalSpeechFence();val t=f.begin();assertEquals("临时",f.text(t,"临时",false));assertTrue(f.accepts(t));assertNull(f.text(t,"汉".repeat(6000),true));assertFalse(f.accepts(t))}
 @Test fun T10375_emptyFinalDoesNotRemainActive(){val f=PersonalSpeechFence();val t=f.begin();assertNull(f.text(t,"  ",true));assertFalse(f.accepts(t));assertNull(f.text(t,"late",false))}
}
