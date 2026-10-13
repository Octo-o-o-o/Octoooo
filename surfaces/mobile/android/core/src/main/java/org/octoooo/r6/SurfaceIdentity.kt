package org.octoooo.r6

data class SurfaceIdentity(
    val formFactor: String,
    val occasion: String = "mixed",
    val mobility: String,
    val presentationCap: String,
    val authClass: String,
    val label: String,
    val devicePrefix: String,
    val allowLanHttp: Boolean,
    val enablePush: Boolean,
    val demoOnStart: Boolean,
) {
    companion object {
        fun companion(formFactor: String) = SurfaceIdentity(
            formFactor = formFactor,
            mobility = "mobile",
            presentationCap = "full",
            authClass = "strong",
            label = "Octoooo Android",
            devicePrefix = "android",
            allowLanHttp = false,
            enablePush = true,
            demoOnStart = true,
        )

        fun display() = SurfaceIdentity(
            formFactor = "ambient",
            mobility = "fixed",
            presentationCap = "full",
            authClass = "weak",
            label = "Anyvia 智慧屏",
            devicePrefix = "display",
            allowLanHttp = true,
            enablePush = false,
            demoOnStart = false,
        )

        fun wear() = SurfaceIdentity(
            formFactor = "wearable",
            mobility = "mobile",
            presentationCap = "summary",
            authClass = "weak",
            label = "Octoooo Wear",
            devicePrefix = "android",
            allowLanHttp = false,
            enablePush = false,
            demoOnStart = true,
        )
    }
}
