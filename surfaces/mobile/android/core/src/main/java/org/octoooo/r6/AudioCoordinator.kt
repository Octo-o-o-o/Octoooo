package org.octoooo.r6

/** 记录用户想听的音乐，以及当前真正占着音频的原因。不把朗读当成录音。 */
object AudioCoordinator {
    enum class Occupant { NONE, MUSIC, SPEECH, RECORDING, INTERRUPTION }

    var musicWanted: Boolean = false
        private set
    var occupant: Occupant = Occupant.NONE
        private set

    fun wantMusic(want: Boolean) {
        musicWanted = want
    }

    fun claim(next: Occupant): Boolean {
        if (next == Occupant.RECORDING || next == Occupant.INTERRUPTION) {
            occupant = next
            return true
        }
        if (occupant == Occupant.RECORDING || occupant == Occupant.INTERRUPTION) return false
        occupant = next
        return true
    }

    fun release(kind: Occupant) {
        if (occupant == kind) occupant = Occupant.NONE
    }

    fun shouldResumeMusic(): Boolean = musicWanted && occupant == Occupant.NONE
}
