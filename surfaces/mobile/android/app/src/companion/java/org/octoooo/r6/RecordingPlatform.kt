package org.octoooo.r6

object RecordingPlatform {
    fun create(context: android.content.Context): AudioCapture = DisplayRecorder(context)
}
