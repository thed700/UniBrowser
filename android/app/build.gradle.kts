plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

val versionNameProp = (findProperty("versionName") as String?) ?: "1.5.0"
val versionCodeProp = (findProperty("versionCode") as String?)?.toIntOrNull() ?: 15
val hasReleaseKeystore = System.getenv("KEYSTORE_PATH") != null

android {
    namespace = "org.unibrowser.app"
    compileSdk = 37

    defaultConfig {
        applicationId = "org.unibrowser.app"
        minSdk = 24
        targetSdk = 36
        versionCode = versionCodeProp
        versionName = versionNameProp
    }

    // One APK per ABI plus a universal one. (If AGP rejects `splits` under its new DSL, move this block
    // to an `androidComponents { }` configuration or ship `ndk.abiFilters` flavors instead.)
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "armeabi-v7a")
            isUniversalApk = true
        }
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = file(System.getenv("KEYSTORE_PATH"))
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")
                keyPassword = System.getenv("KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // R8 is off until the engines' keep rules are verified (GeckoView ships its own consumer rules,
            // jlibtorrent needs -keep class com.frostwire.jlibtorrent.swig.** { *; }). Native libs dominate size anyway.
            isMinifyEnabled = false
            signingConfig = if (hasReleaseKeystore) signingConfigs.getByName("release") else null
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { compose = true }

    lint {
        checkReleaseBuilds = false   // lintVital would run on assembleRelease; run `./gradlew lint` separately
        abortOnError = false
    }

    packaging {
        jniLibs {
            // youtubedl-android executes Python/ffmpeg shipped as .so files, so they must be extracted to disk.
            useLegacyPackaging = true
        }
    }
}

dependencies {
    implementation(project(":core-model"))
    implementation(project(":core-ui"))
    implementation(project(":browser-engine"))
    implementation(project(":browser-gecko"))
    implementation(project(":download-core"))
    implementation(project(":downloader-http"))
    implementation(project(":downloader-torrent"))
    implementation(project(":downloader-ytdlp"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.okhttp)
}
