plugins { alias(libs.plugins.android.library) }

android {
    namespace = "org.unibrowser.browser.gecko"
    compileSdk = 37
    defaultConfig { minSdk = 24 }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    api(project(":browser-engine"))
    api(libs.geckoview)
    implementation(libs.kotlinx.coroutines.android)
}
