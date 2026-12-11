import com.codingfeline.buildkonfig.compiler.FieldSpec.Type.STRING
import io.gitlab.arturbosch.detekt.Detekt
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.kotlin.multiplatform)
    alias(libs.plugins.android.application)
    alias(libs.plugins.compose.multiplatform)
    alias(libs.plugins.compose.compiler)
    alias(libs.plugins.apollo)
    alias(libs.plugins.buildkonfig)
    alias(libs.plugins.kover)
    alias(libs.plugins.detekt)
    alias(libs.plugins.ktlint)
}

kotlin {
    androidTarget {
        compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
    }
    // Host target for the shared tests only: Compose UI tests (runComposeUiTest) and Kover coverage run on the JVM
    // without an emulator. Nothing is shipped for it.
    jvm {
        compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
    }
    // Compose Multiplatform no longer ships iosX64; Intel-Mac simulators are not supported.
    listOf(iosArm64(), iosSimulatorArm64()).forEach { target ->
        target.binaries.framework {
            baseName = "ComposeApp"
            isStatic = true
        }
    }

    sourceSets {
        commonMain.dependencies {
            implementation(libs.compose.runtime)
            implementation(libs.compose.foundation)
            implementation(libs.compose.ui)
            implementation(libs.compose.material3)
            implementation(libs.compose.components.resources)
            implementation(libs.androidx.lifecycle.viewmodel.compose)
            implementation(libs.androidx.lifecycle.runtime.compose)
            implementation(libs.apollo.runtime)
            implementation(libs.koin.core)
            implementation(libs.koin.compose)
            implementation(libs.koin.compose.viewmodel)
            implementation(libs.kotlinx.coroutines.core)
        }
        androidMain.dependencies {
            implementation(libs.androidx.activity.compose)
        }
        commonTest.dependencies {
            implementation(libs.kotlin.test)
            implementation(libs.kotlinx.coroutines.test)
            implementation(libs.apollo.testing.support)
            implementation(libs.compose.ui.test)
        }
        jvmTest.dependencies {
            // Dispatchers.Main for ViewModels in the JVM UI tests.
            implementation(libs.kotlinx.coroutines.swing)
            // Skia runtime for the host OS (Windows locally, Linux in CI).
            implementation(compose.desktop.currentOs)
        }
    }
}

android {
    namespace = "com.example.helloworld"
    compileSdk =
        libs.versions.android.compileSdk
            .get()
            .toInt()

    defaultConfig {
        applicationId = "com.example.helloworld"
        minSdk =
            libs.versions.android.minSdk
                .get()
                .toInt()
        targetSdk =
            libs.versions.android.targetSdk
                .get()
                .toInt()
        versionName = providers.gradleProperty("APP_VERSION_NAME").get()
        versionCode =
            providers
                .gradleProperty("APP_BUILD_NUMBER")
                .orElse("1")
                .get()
                .toInt()
    }

    // Release signing comes from the environment (apps-release.yml); without it the release build is unsigned.
    val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
    signingConfigs {
        if (!keystorePath.isNullOrBlank()) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources { excludes += "/META-INF/{AL2.0,LGPL2.1}" }
    }
}

apollo {
    service("api") {
        packageName.set("com.example.helloworld.graphql")
        srcDir("src/commonMain/graphql")
    }
}

// Client-safe values only: the server address and the environment name.
buildkonfig {
    packageName = "com.example.helloworld"
    defaultConfigs {
        buildConfigField(STRING, "API_URL", System.getenv("PUBLIC_API_URL") ?: "http://10.0.2.2:8080")
        buildConfigField(STRING, "APP_ENV", System.getenv("PUBLIC_APP_ENV") ?: "staging")
    }
}

compose.resources {
    publicResClass = false
    packageOfResClass = "com.example.helloworld.resources"
}

kover {
    reports {
        filters {
            excludes {
                // Generated code: Apollo models, BuildKonfig and Compose resources.
                packages("com.example.helloworld.graphql", "com.example.helloworld.resources")
                classes("com.example.helloworld.BuildKonfig")
                // Platform entry points that only hand over to App() (started by Maestro on a device, not by unit tests).
                classes("com.example.helloworld.MainActivity", "com.example.helloworld.MainViewControllerKt")
                // Composable functions: the Compose compiler adds skip and restart branches that no test can reach.
                // Their behaviour is covered by the Compose UI tests in jvmTest; logic lives in plain functions.
                annotatedBy("androidx.compose.runtime.Composable")
            }
        }
        verify {
            rule {
                bound {
                    minValue = 100
                    coverageUnits = kotlinx.kover.gradle.plugin.dsl.CoverageUnit.LINE
                }
                bound {
                    minValue = 100
                    coverageUnits = kotlinx.kover.gradle.plugin.dsl.CoverageUnit.BRANCH
                }
            }
        }
    }
}

detekt {
    buildUponDefaultConfig = true
    config.setFrom(rootProject.file("config/detekt/detekt.yml"))
    // Every source set: common, Android, iOS, JVM and their tests.
    source.setFrom(files("src"))
}

tasks.withType<Detekt>().configureEach {
    include("**/*.kt")
    jvmTarget = "17"
}

ktlint {
    filter {
        exclude { it.file.path.contains("${File.separator}build${File.separator}") }
    }
}
