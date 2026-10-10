package org.octoooo.r6

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// 页面配置：order 存用户排过的页面 id，hidden 存被反选的页面 id。
// 各端注册表（all 传入顺序）即默认顺序；新增页自动进入设置（默认展示、补尾）。
class PageOrderConfig<T>(
    private val all: List<T>,
    private val idOf: (T) -> String,
    private val canHideOf: (T) -> Boolean,
    var order: List<String> = emptyList(),
    var hidden: Set<String> = emptySet(),
) {
    // 生效顺序 = 已存顺序中的合法项在前 + 注册表新增页按声明序补尾。
    fun effectiveOrder(): List<T> {
        val out = mutableListOf<T>()
        for (id in order) {
            val page = all.firstOrNull { idOf(it) == id }
            if (page != null && page !in out) out.add(page)
        }
        for (page in all) if (page !in out) out.add(page)
        return out
    }

    fun isHidden(page: T): Boolean = canHideOf(page) && idOf(page) in hidden

    fun visible(): List<T> = effectiveOrder().filter { !isHidden(it) }

    fun setHidden(page: T, flag: Boolean) {
        if (!canHideOf(page)) return
        hidden = if (flag) hidden + idOf(page) else hidden - idOf(page)
    }

    fun move(page: T, delta: Int) {
        val ids = effectiveOrder().map { idOf(it) }.toMutableList()
        val from = ids.indexOf(idOf(page))
        val to = from + delta
        if (from < 0 || to < 0 || to >= ids.size) return
        ids[from] = ids.set(to, ids[from])
        order = ids
    }

    fun copy(): PageOrderConfig<T> = PageOrderConfig(all, idOf, canHideOf, order, hidden)
}

private const val PAGES_PREFS = "octoooo-pages"
private const val PAGES_KEY = "config"

fun <T> loadPageConfig(context: Context, all: List<T>, idOf: (T) -> String, canHideOf: (T) -> Boolean): PageOrderConfig<T> {
    val raw = context.getSharedPreferences(PAGES_PREFS, Context.MODE_PRIVATE).getString(PAGES_KEY, null)
    if (raw.isNullOrBlank()) return PageOrderConfig(all, idOf, canHideOf)
    return try {
        val json = JSONObject(raw)
        val order = json.optJSONArray("order")?.let { array ->
            (0 until array.length()).map { array.optString(it) }
        } ?: emptyList()
        val hidden = json.optJSONArray("hidden")?.let { array ->
            (0 until array.length()).map { array.optString(it) }
        }?.toSet() ?: emptySet()
        PageOrderConfig(all, idOf, canHideOf, order, hidden)
    } catch (_: Exception) {
        PageOrderConfig(all, idOf, canHideOf)
    }
}

fun savePageConfig(context: Context, config: PageOrderConfig<*>) {
    val json = JSONObject()
    json.put("order", JSONArray(config.order))
    json.put("hidden", JSONArray(config.hidden.toList()))
    context.getSharedPreferences(PAGES_PREFS, Context.MODE_PRIVATE).edit().putString(PAGES_KEY, json.toString()).apply()
}
