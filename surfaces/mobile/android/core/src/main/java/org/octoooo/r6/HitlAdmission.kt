package org.octoooo.r6

/** HITL 冷启动队列。baseline 失败时保持未就绪，不断开历史与期间新事件。 */
class HitlAdmission(limit: Int = 64) {
    private val limit = limit.coerceAtLeast(1)
    private val seen = HashSet<String>()
    private val pending = ArrayList<String>()
    var ready: Boolean = false
        private set

    fun reset() {
        seen.clear()
        pending.clear()
        ready = false
    }

    fun offer(id: String): Boolean {
        if (id.isEmpty()) return false
        if (!ready) {
            if (id !in pending) {
                if (pending.size >= limit) pending.removeAt(0)
                pending.add(id)
            }
            return false
        }
        return seen.add(id)
    }

    fun baseline(ids: List<String>): List<String> {
        val live = pending.toSet()
        for (id in ids) if (id.isNotEmpty() && id !in live) seen.add(id)
        ready = true
        val queued = pending.toList()
        pending.clear()
        return queued.filter { seen.add(it) }
    }

    fun pendingIds(): List<String> = pending.toList()
}
