package org.octoooo.r6

import android.content.Context
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

data class DisplayPalette(
    val bg: Color,
    val card: Color,
    val line: Color,
    val ink: Color,
    val secondary: Color,
    val meta: Color,
    val quiet: Color,
    val accent: Color,
    val onAccent: Color,
    val buttonFill: Color,
    val buttonText: Color,
    val amber: Color,
    val danger: Color,
    val track: Color,
    val staleBar: Color,
    val staleText: Color,
    val wave: Color,
    val radius: Int,
)

private fun hex(value: Long) = Color(value or 0xFF000000)

fun displayPalette(skin: DisplaySkin): DisplayPalette = when (skin) {

    DisplaySkin.Light -> DisplayPalette(
        bg = hex(AnyviaUiColors.Light.Canvas),
        card = hex(AnyviaUiColors.Light.Surface),
        line = hex(AnyviaUiColors.Light.Border),
        ink = hex(AnyviaUiColors.Light.Text),
        secondary = hex(AnyviaUiColors.Light.Text),
        meta = hex(AnyviaUiColors.Light.Muted),
        quiet = hex(AnyviaUiColors.Light.Faint),
        accent = hex(AnyviaUiColors.Light.Action),
        onAccent = hex(AnyviaUiColors.Light.OnAction),
        buttonFill = hex(AnyviaUiColors.Light.Selection),
        buttonText = hex(AnyviaUiColors.Light.OnSelection),
        amber = hex(AnyviaUiColors.Light.Warning),
        danger = hex(AnyviaUiColors.Light.Error),
        track = hex(AnyviaUiColors.Light.Inset),
        staleBar = hex(AnyviaUiColors.Light.Muted),
        staleText = hex(AnyviaUiColors.Light.Muted),
        wave = hex(AnyviaUiColors.Light.Action),
        radius = 20,
    )
    DisplaySkin.Dark -> DisplayPalette(
        bg = hex(AnyviaUiColors.Dark.Canvas),
        card = hex(AnyviaUiColors.Dark.Surface),
        line = hex(AnyviaUiColors.Dark.Border),
        ink = hex(AnyviaUiColors.Dark.Text),
        secondary = hex(AnyviaUiColors.Dark.Text),
        meta = hex(AnyviaUiColors.Dark.Muted),
        quiet = hex(AnyviaUiColors.Dark.Faint),
        accent = hex(AnyviaUiColors.Dark.Action),
        onAccent = hex(AnyviaUiColors.Dark.OnAction),
        buttonFill = hex(AnyviaUiColors.Dark.Selection),
        buttonText = hex(AnyviaUiColors.Dark.OnSelection),
        amber = hex(AnyviaUiColors.Dark.Warning),
        danger = hex(AnyviaUiColors.Dark.Error),
        track = hex(AnyviaUiColors.Dark.Inset),
        staleBar = hex(AnyviaUiColors.Dark.Muted),
        staleText = hex(AnyviaUiColors.Dark.Muted),
        wave = hex(AnyviaUiColors.Dark.Action),
        radius = 18,
    )
    DisplaySkin.Night -> DisplayPalette(
        bg = hex(0x070B12),
        card = hex(0x0D1520),
        line = hex(0x1A2430),
        ink = hex(0xEAF7FF),
        secondary = hex(0xC5D5E0),
        meta = hex(0x6A7F8C),
        quiet = hex(0x3D4A55),
        accent = hex(0x52E5EA),
        onAccent = hex(0x041014),
        buttonFill = hex(0x0A2A2E),
        buttonText = hex(0x52E5EA),
        amber = hex(0xFFCB70),
        danger = hex(0xFF84B5),
        track = hex(0x0A1018),
        staleBar = hex(0x6A7F8C),
        staleText = hex(0x6A7F8C),
        wave = hex(0xA4DBD4),
        radius = 18,
    )
    DisplaySkin.Mist -> DisplayPalette(
        bg = hex(0xF4F1EA),
        card = hex(0xFFFCF7),
        line = hex(0xE4DFD3),
        ink = hex(0x1B1E24),
        secondary = hex(0x3A3F48),
        meta = hex(0x6B7078),
        quiet = hex(0x9A9488),
        accent = hex(0x3AA99F),
        onAccent = hex(0xF4F1EA),
        buttonFill = hex(0xD5EDE9),
        buttonText = hex(0x1A5C56),
        amber = hex(0xD9A441),
        danger = hex(0xE2708F),
        track = hex(0xEDE9E0),
        staleBar = hex(0x9A9488),
        staleText = hex(0x6B7078),
        wave = hex(0x257C73),
        radius = 20,
    )
    DisplaySkin.Matrix -> DisplayPalette(
        bg = hex(0x000000),
        card = hex(0x0A0A0A),
        line = hex(0x2A2A2A),
        ink = hex(0xF2F2F2),
        secondary = hex(0xC8C8C8),
        meta = hex(0x6E6E6E),
        quiet = hex(0x3A3A3A),
        accent = hex(0xE0332B),
        onAccent = hex(0xF2F2F2),
        buttonFill = hex(0x2A0A0A),
        buttonText = hex(0xE0332B),
        amber = hex(0xE0332B),
        danger = hex(0xE0332B),
        track = hex(0x141414),
        staleBar = hex(0x6E6E6E),
        staleText = hex(0x6E6E6E),
        wave = hex(0xE0332B),
        radius = 4,
    )
}

val LocalDisplayPalette = staticCompositionLocalOf { displayPalette(DisplaySkin.Light) }

object DisplaySkinStore {
    private const val PREFS = "octoooo-display"
    private const val KEY = "ui_skin"

    fun load(context: Context): DisplaySkin =
        DisplaySkin.fromId(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, DisplaySkin.Light.id))

    fun save(context: Context, skin: DisplaySkin) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, skin.id).apply()
    }
}

data class DisplayAmbientPrefs(
    val idleSec: Int = DisplayAmbient.idleDefault,
    val photos: Boolean = true,
    val wakeChime: Boolean = true,
    val folder: String = DisplayAmbient.filterAll,
    val volume: Int = DisplayAmbient.volumeDefault,
    val shuffle: Boolean = false,
    val wantPlay: Boolean = true,
    val hideBattery: Boolean = false,
)

object DisplayAmbientStore {
    private const val PREFS = "octoooo-display"

    fun load(context: Context): DisplayAmbientPrefs {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val idle = prefs.getInt("ui_idle", DisplayAmbient.idleDefault)
        return DisplayAmbientPrefs(
            idleSec = if (idle in DisplayAmbient.idleOptions) idle else DisplayAmbient.idleDefault,
            photos = prefs.getBoolean("ui_photos", true),
            wakeChime = prefs.getBoolean("ui_wake", true),
            folder = prefs.getString("bgm_folder", DisplayAmbient.filterAll) ?: DisplayAmbient.filterAll,
            volume = DisplayAmbient.clampVolume(prefs.getInt("bgm_vol", DisplayAmbient.volumeDefault)),
            shuffle = prefs.getBoolean("bgm_shuffle", false),
            wantPlay = prefs.getBoolean("bgm_play", true),
            hideBattery = prefs.getBoolean("ui_hide_battery", false),
        )
    }

    fun save(context: Context, value: DisplayAmbientPrefs) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putInt("ui_idle", value.idleSec)
            .putBoolean("ui_photos", value.photos)
            .putBoolean("ui_wake", value.wakeChime)
            .putString("bgm_folder", value.folder)
            .putInt("bgm_vol", DisplayAmbient.clampVolume(value.volume))
            .putBoolean("bgm_shuffle", value.shuffle)
            .putBoolean("bgm_play", value.wantPlay)
            .putBoolean("ui_hide_battery", value.hideBattery)
            .apply()
    }
}
