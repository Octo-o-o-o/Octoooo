package org.octoooo.r6
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
/** User-added quick tile only navigates into the foreground draft. No background microphone or sending. */
class PersonalVoiceTileService:TileService(){
 override fun onStartListening(){super.onStartListening();qsTile?.let{it.label="语音草稿";it.state=Tile.STATE_INACTIVE;it.updateTile()}}
 override fun onClick(){super.onClick();if(isLocked)unlockAndRun{open()} else open()}
 @Suppress("DEPRECATION") private fun open(){val intent=Intent(this,MainActivity::class.java).setAction("org.octoooo.r6.OPEN_PERSONAL_VOICE").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP);if(Build.VERSION.SDK_INT>=34)startActivityAndCollapse(PendingIntent.getActivity(this,0,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)) else startActivityAndCollapse(intent)}
}
