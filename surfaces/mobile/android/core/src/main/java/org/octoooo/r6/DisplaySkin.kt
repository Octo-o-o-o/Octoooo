package org.octoooo.r6

enum class DisplaySkin(val id: String, val title: String) {
    Light("light", "Light · 浅色"),
    Dark("dark", "Dark · 深色"),
    Night("night", "夜海星轨"),
    Mist("mist", "晨雾纸感"),
    Matrix("matrix", "点阵独白");

    companion object {
        fun fromId(value: String?): DisplaySkin = entries.firstOrNull { it.id == value } ?: Light
    }
}
