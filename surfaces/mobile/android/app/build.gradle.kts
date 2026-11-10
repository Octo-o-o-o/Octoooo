plugins { id("com.android.application"); id("org.jetbrains.kotlin.plugin.compose") }
android {
    namespace = "org.octoooo.r6.app"
    compileSdk = 37
    defaultConfig { applicationId = "org.octoooo.r6.android"; minSdk = 26; targetSdk = 37; versionCode = 1; versionName = "0.1-r6"; testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner" }
    flavorDimensions += "surface"
    productFlavors {
        create("companion") {
            dimension = "surface"
            isDefault = true
            applicationId = "org.octoooo.r6.android"
            buildConfigField("boolean", "SMART_DISPLAY", "false")
        }
        create("display") {
            dimension = "surface"
            applicationId = "org.octoooo.r6.display"
            buildConfigField("boolean", "SMART_DISPLAY", "true")
        }
    }
    defaultConfig {
        listOf("FIREBASE_APP_ID" to "firebaseAppId", "FIREBASE_PROJECT_ID" to "firebaseProjectId", "FIREBASE_API_KEY" to "firebaseApiKey", "FIREBASE_SENDER_ID" to "firebaseSenderId").forEach { (field, property) ->
            val value = providers.gradleProperty("octoooo.$property").orNull ?: ""
            require(value.matches(Regex("[A-Za-z0-9:._-]*"))) { "Invalid Firebase app configuration" }
            buildConfigField("String", field, "\"$value\"")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}
dependencies {
    "companionImplementation"(platform("com.google.firebase:firebase-bom:34.19.0"))
    "companionImplementation"("com.google.firebase:firebase-messaging")
    implementation("androidx.fragment:fragment:1.8.9")
    "companionImplementation"("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.10.0")
    implementation(project(":core"))
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation(platform("androidx.compose:compose-bom:2026.08.00"))
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.10.0")
    androidTestImplementation(platform("androidx.compose:compose-bom:2026.08.00"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
