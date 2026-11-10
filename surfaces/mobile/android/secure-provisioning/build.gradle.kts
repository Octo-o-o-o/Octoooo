import com.google.protobuf.gradle.id

plugins {
    id("com.android.library")
    id("com.google.protobuf")
}

android {
    namespace = "org.octoooo.r6.provisioning"
    compileSdk = 37
    defaultConfig { minSdk = 26 }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    testOptions { unitTests.isReturnDefaultValues = true }
}

protobuf {
    protoc { artifact = "com.google.protobuf:protoc:3.21.9" }
    generateProtoTasks { all().configureEach { builtins { id("java") { option("lite") } } } }
}

dependencies {
    implementation("androidx.annotation:annotation:1.9.1")
    implementation("org.greenrobot:eventbus:3.3.1")
    implementation("com.google.protobuf:protobuf-javalite:3.21.9")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
}
