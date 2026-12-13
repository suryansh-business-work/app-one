# DashApp Client (Android and iOS)

The client portal as a phone app: dashboard, projects, payments, support chat and sales & marketing results for
the client's organizations. Kotlin Multiplatform with Compose Multiplatform; the server is the client portal
(`core/platform/portals/client/server`, Rust).

The app has almost no screens of its own. Every page is an SDUI screen the server sends
(`GET /api/o/<org>/client/screens/<route>`), drawn by the shared renderer in
`core/platform/sdui/kotlin/sdui-compose`. The web portal renders the same JSON with React and MUI, so a change
to a screen in `screens.rs` reaches the web and both phones without a release.

## Layout

| Path | What it is |
| --- | --- |
| `composeApp/src/commonMain` | The app: sign-in (`SignIn.kt`), API client (`Api.kt`), state (`AppModel.kt`), logo and splash (`PixelCloud.kt`, `Brand.kt`), sign-in form and shell with org switcher and bottom bar (`App.kt`) |
| `composeApp/src/androidMain` | `MainActivity`, the Keystore-encrypted store, the browser and the `dashappclient://` intent filter |
| `composeApp/src/iosMain` | `MainViewController`, the Keychain store, `handleDeepLink` for SwiftUI's `onOpenURL` |
| `iosApp/` | The Xcode project (SwiftUI host, `Info.plist` with the URL scheme) |
| `../../../sdui/kotlin/sdui-core` | SDUI schema, signals, actions, conditions, the signal feed (no UI) |
| `../../../sdui/kotlin/sdui-compose` | The Compose renderer, the website theme (light and dark) and `ScreenHost` |

## Splash and logo

The DashApp pixel cloud (the website's animated logo) is drawn in Compose from plain geometry and keyframe maths in
`PixelCloud.kt` (`DashAppLogo` in `Brand.kt`). Its pixels fade in a wave and the red trails slide, as on the website.
When the device turns animations off, the cloud stands still (`Platform.reducedMotion`; on Android, the animator
duration scale).

On launch, Android 12+ (and the compat library on older versions) shows the system splash: the theme's page and the
still cloud (`res/drawable/ic_pixel_cloud.xml`, also the launcher icon). Then the app's own splash takes over on the
same background: the animated cloud and the "dashapp.cloud" wordmark. It stays at least 1.2 s (`SPLASH_MS`) and
until the saved session is restored, then fades to the next screen. Light and dark follow the website theme.

## Sign-in

**Email and password.** These are the account DashApp creates when it adds you to an organization; the login details
arrive by email. The app checks the form, then sends `POST https://app.dashapp.cloud/api/auth/token` with
`{ "email", "password" }`. The super-admin, which owns accounts and limits attempts, answers with
`{ token, expiresAt, user }`. Wrong details (401), form problems (400 with `fields`) and too many attempts (429)
appear under the form as the server words them. The token is then stored and used like the browser sign-in's.

**Sign in with the browser** (single sign-on), the secondary option:

1. **Sign in with the browser** makes a one-time state of 32 random letters and digits (from the platform's secure
   random source), keeps it in the secure store, and opens
   `https://client.dashapp.cloud/api/client/app/handoff?state=<state>` in the system browser.
2. The portal sends a signed-out person through DashApp sign-in and back to the handoff.
3. The handoff redirects to `dashappclient://signed-in?token=<session>&state=<state>`.
4. Android (intent filter on `MainActivity`) or iOS (`CFBundleURLTypes` and `onOpenURL`) hands the link to
   `DeepLinks`. The app accepts it only when the state matches the pending one, then forgets the state.
5. The token is stored (Android: AES-GCM with a key in the Android Keystore; iOS: Keychain, this device only) and
   sent as `Authorization: Bearer <token>`. Writes add `x-portal-request: 1`, as the portal's write guard requires.

A 401 from any call signs out with "Your sign-in has ended". **Sign out** in the account menu clears the token and
the chosen organization.

## Organizations, navigation and live updates

- `GET /api/session` lists the person's organizations. The header shows the current one; tap it to switch. The
  choice is remembered.
- `GET /api/o/<org>/client/nav` gives the bottom bar. Its badges count unpaid invoices and tickets waiting for the
  client.
- `GET /api/o/<org>/client/signals?after=<cursor>&wait=25` is a long poll. Each server signal (`ticket.message`,
  `invoice.updated`, …) goes onto the screen's signal bus: lists, chats and screen `on` handlers refresh, and the
  badges reload.
- A route from a nav item replaces the stack; other routes are pushed. Back (system back on Android, the arrow in
  the header) pops it.

## Run

Requirements: JDK 17 or 21, the Android SDK, and Xcode on a Mac for iOS.

```sh
cd core/platform/portals/client/app
./gradlew :composeApp:installDebug          # Android device or emulator
open iosApp/iosApp.xcodeproj                 # iOS: run the iosApp scheme (builds the Kotlin framework itself)
```

The app talks to `https://client.dashapp.cloud` (`Config.BASE_URL`). To use a local portal from the emulator,
change it to `http://10.0.2.2:9117`; cleartext is allowed for that address only.

## Tests

```sh
./gradlew :sdui-core:jvmTest :sdui-compose:jvmTest :composeApp:jvmTest :composeApp:testDebugUnitTest
./gradlew :sdui-core:koverVerifyJvm :sdui-compose:koverVerifyJvm :composeApp:koverVerifyJvm
./gradlew :composeApp:detekt                 # detekt 1.23 needs JDK 17 or 21 to run Gradle
./gradlew :composeApp:assembleDebug
```

- `sdui-core`: schema, signals, conditions, the action runner and the signal feed.
- `sdui-compose`: list paging, chat, screen loading and handlers (plain classes), plus Compose UI tests on the
  desktop JVM that render a full screen (KPIs, tabs, conditions, forms with field errors, confirm, lists with
  search, filters and paging, and chat).
- `composeApp`: sign-in state checks and deep-link parsing, the API client against Ktor's `MockEngine`, the app
  model, and UI tests for sign-in, navigation, organization switching and sign-out.

Kover counts lines outside composable functions; the composables are covered by the UI tests. Each module's gate
is 95%. iOS sources compile only on macOS (`./gradlew :composeApp:linkDebugFrameworkIosSimulatorArm64`).
