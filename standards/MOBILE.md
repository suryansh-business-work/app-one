# Mobile

## Kotlin Multiplatform and Mobile Standards

Build every Android and iOS app with Kotlin Multiplatform and Compose Multiplatform: one Kotlin codebase in `ui/`, with the UI and logic shared by both platforms. Do not use React Native, Expo, Flutter or separate native codebases. Handle permission denial, safe areas (`WindowInsets`), background and resume events (lifecycle-aware collection), deep links, back navigation and low-memory conditions.

## Project setup

- Use the Kotlin Multiplatform layout: `composeApp/` with `commonMain`, `androidMain` and `iosMain` source sets, and `iosApp/` as the Xcode project (`iosApp/iosApp.xcodeproj`, scheme `iosApp`) that embeds the shared framework. Target Android and iOS (`iosArm64`, `iosSimulatorArm64`).
- Build with Gradle Kotlin DSL. Declare every library and plugin version once in `gradle/libs.versions.toml`, and commit the Gradle wrapper (`gradlew` with the executable bit, `gradlew.bat` and `gradle/wrapper/`).
- Use the current stable Kotlin, Compose Multiplatform and Android Gradle Plugin versions, and target the Android API level and iOS SDK that the stores currently require, per [App Store Compliance](APP_STORE_COMPLIANCE.md).
- Generate build configuration with BuildKonfig. Only client-safe values may reach the app, per [Integrations and Environments](INTEGRATIONS.md).

## Platform parity

Keep features, UI, validations, navigation and outcomes consistent across mWeb and native. Share business logic and validation rules in `commonMain` for Android and iOS, mirror them in the React web app, and verify the same journeys on all platforms. Follow platform conventions where users expect them (system back on Android, swipe back on iOS, platform share sheets and pickers).

## App versioning

Keep `APP_VERSION_NAME` in `ui/gradle.properties` as the one release version for Android (`versionName`) and iOS (`MARKETING_VERSION`), synchronized with the web app's version using the existing version-bump workflow. Build numbers come from the stores at release time, per [Mobile builds, CI and releases](Build.md).
