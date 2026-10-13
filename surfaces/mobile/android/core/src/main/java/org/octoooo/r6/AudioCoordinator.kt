package org.octoooo.r6

/** 记录用户想听的音乐，以及当前真正占着音频的原因。不把朗读当成录音。 */
object AudioCoordinator {
    enum class Occupant { NONE, MUSIC, SPEECH, RECORDING, INTERRUPTION }

    @Volatile var musicWanted: Boolean = false
        private set
    @Volatile var occupant: Occupant = Occupant.NONE
        private set

    @Synchronized fun wantMusic(want: Boolean) {
        musicWanted = want
    }

    @Synchronized fun claim(next: Occupant): Boolean {
        if (next == Occupant.RECORDING || next == Occupant.INTERRUPTION) {
            occupant = next
            return true
        }
        if (occupant == Occupant.RECORDING || occupant == Occupant.INTERRUPTION) return false
        occupant = next
        return true
    }

    @Synchronized fun release(kind: Occupant) {
        if (occupant == kind) occupant = Occupant.NONE
    }

    @Synchronized fun shouldResumeMusic(): Boolean = musicWanted && occupant == Occupant.NONE
}
