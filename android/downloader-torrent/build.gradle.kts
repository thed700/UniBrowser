plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "org.unibrowser.downloader.torrent"
    compileSdk = 35

    defaultConfig {
        minSdk = 24
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(project(":download-core"))
    implementation(project(":core-model"))

    implementation(libs.coroutines)
    implementation(libs.jlibtorrent.arm)
    implementation(libs.jlibtorrent.arm64)
}