# Hello World app (Android and iOS)

Kotlin Multiplatform with Compose Multiplatform: one shared codebase in `composeApp/` (`commonMain`), with platform entry points in `androidMain` (`MainActivity`) and `iosMain` (`MainViewController`), and the Xcode project in `iosApp/`.

## Run

| What | Command |
| --- | --- |
| Android (emulator or device) | `./gradlew :composeApp:installDebug` |
| iOS (macOS) | open `iosApp/iosApp.xcodeproj` in Xcode and run the `iosApp` scheme |
| Checks (as CI) | `./gradlew ktlintCheck detekt allTests koverVerify` (JDK 21) |
| End-to-end | `maestro test .maestro/greet.yaml` with the server running |

The app reads two client-safe values at build time through BuildKonfig:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PUBLIC_API_URL` | `http://10.0.2.2:8080` (the host machine from the Android emulator) | Server address; the app calls `<PUBLIC_API_URL>/api/graphql` |
| `PUBLIC_APP_ENV` | `staging` | `staging` or `production` |

## Structure

- `greeting/`: name rules (mirroring the server), repository over Apollo Kotlin, ViewModel with `StateFlow`, and the screen.
- `di/AppModule.kt`: Koin wiring. `theme/`: Material 3 colours from the dashapp.cloud brand, light and dark.
- `src/commonMain/graphql/`: `schema.graphqls` (the server's schema) and one file per operation.

## Tests and coverage

- `commonTest`: name rules, ViewModel, Apollo repository (Apollo test transport) and the Koin module. Runs on the JVM and as Android host tests.
- `jvmTest`: Compose UI tests with `runComposeUiTest`. The `jvm()` target exists only to run these and Kover without an emulator; nothing ships for it.
- Kover enforces 100% lines and branches. Excluded: generated code (Apollo models, BuildKonfig, Compose resources), the platform entry points `MainActivity` and `MainViewController`, and `@Composable` functions, whose compiler-generated skip branches cannot be reached. The composables are exercised by the Compose UI tests.

## Build notes

- AGP 9 keeps the Android app inside the Kotlin Multiplatform module only with `android.builtInKotlin=false` and `android.newDsl=false` (`gradle.properties`). Remove them when the Android app moves to its own module.
- Compose Multiplatform 1.13 has no `iosX64` target, so Intel-Mac simulators are not supported.
