plugins { alias(libs.plugins.android.library) }

android {
    namespace = "org.unibrowser.download.ytdlp"
    compileSdk = 37
    defaultConfig { minSdk = 24 }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    api(project(":download-core"))
    implementation(libs.youtubedl.library)
    implementation(libs.youtubedl.ffmpeg)
}
