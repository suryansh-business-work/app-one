# Themes

Every app supports multiple built-in themes, occasion themes and user-created custom themes on web, Android and iOS.

## Design tokens

- Define design values in version-controlled token files in the common UI module. Source every visual value from tokens: colors, spacing, sizes, typography, borders, radii, box shadows, native elevation and motion.
- Components reference semantic tokens such as `color.text.primary`, `color.surface.card` and `shadow.card`, never literal values or theme names. Keep literal values only in token files.
- Map the same token names to MUI themes, Compose Material 3 themes and Astro CSS variables. Generate a Kotlin tokens object from the same token files, never a hand-copied one. In Compose, build each theme's `ColorScheme`, `Typography` and `Shapes` from the tokens and pass it to `MaterialTheme`, and provide tokens that Material 3 has no slot for (shadows, extra semantic colors, motion) through a `CompositionLocal`. Switching theme must update all mounted UI, including dialogs, form states, charts, loading indicators, the status bar and navigation bar.
- Themes share spacing, sizes and typography scale by default and override colors, shadows, illustrations and optional accent assets.

## Built-in themes

Ship at least these 10 themes, plus a **System** option that follows the device light/dark setting:

| Theme | Character |
| --- | --- |
| Light | Default light surfaces with the brand primary color |
| Dark | Default dark surfaces with the brand primary color |
| High Contrast Light | WCAG AAA (7:1) text contrast, strong borders and focus rings |
| High Contrast Dark | WCAG AAA (7:1) text contrast on dark surfaces |
| Midnight | True black (AMOLED) surfaces to save battery on OLED screens |
| Sepia | Warm, low-blue-light surfaces for long reading |
| Ocean | Blue primary and cool surfaces |
| Forest | Green primary and natural tones |
| Sunset | Orange and coral primary with warm surfaces |
| Lavender | Purple primary with soft surfaces |

- Classify every theme as light or dark so the system UI (status bar, keyboard, scrollbars, `color-scheme`) matches it.
- Keep the brand logo and critical status colors (error, warning, success) recognizable in every theme.
- Projects may add more themes, but must not ship fewer than ten.

## Occasion themes

Occasion themes celebrate festivals and events (for example, Diwali, Holi, Eid, Christmas, New Year, Independence Day, Republic Day or the product's anniversary).

- Implement an occasion theme as an **overlay** on the active built-in theme: it overrides accent colors, illustrations, the splash or header artwork and optional animations, and keeps the user's light or dark choice. Provide light and dark variants of each overlay.
- Configure occasions on the server, not in app code: name, start and end date and time, time zone, target countries or regions, locales and asset version. Activate and deactivate them without an app release.
- Enter festival dates that follow lunar or regional calendars each year, and review them before publishing. Target regions where the occasion is relevant, and do not run overlapping occasions for the same region.
- Download occasion assets in advance, verify their checksums, cache them for offline use and fall back to the base theme if they are missing. Keep each occasion's asset bundle small (target under 500 KB on mobile).
- Let users turn off occasion themes in settings, and respect the operating system's reduced-motion setting for occasion animations.
- Change the app icon for an occasion only through platform alternate-icon APIs and only within store policy. iOS shows a system alert when the icon changes, so make it opt-in.
- Review every occasion theme for cultural and religious sensitivity, correct spelling of greetings in each locale per [Localization](LOCALIZATION_STANDARDS.md), and accessibility before publishing.

## Custom themes

Users can create, edit, save and delete their own themes.

- Let users choose a name, a light or dark base, a primary color, an accent color and optionally the surface color, corner radius (0–4px, per the radius limit in [UI/UX](UI_UX.md)) and font size. Generate the full token set (tonal palettes, surfaces, borders, states) from these inputs instead of asking for every token.
- Show a live preview of common screens and components (buttons, forms, cards, dialogs, errors) while the user edits.
- Validate contrast for every generated token pair against [Accessibility](ACCESSIBILITY.md). Adjust failing colors automatically or block saving, and explain why.
- Save custom themes to the user's account so they sync across devices, and locally so they work offline. Allow up to 10 custom themes per user unless the project sets another limit.
- Store a custom theme as versioned JSON (`schemaVersion`, name, base, inputs, generated tokens). Validate it with serde and `validator` on the server, and migrate older schema versions when token names change.
- Let users export a theme as JSON or a share code and import one, validating imported themes as untrusted input.
- In multi-tenant products, let organization admins define a brand theme for their members. A brand theme may lock colors (for example, the primary color) while users still choose light or dark.

## Selection and resolution

- Resolve the active theme in this order: organization-locked brand values → the user's selected theme (built-in or custom) → occasion overlay (only on built-in themes, and only if occasion themes are enabled) → System default.
- Store the selection in the user's account and locally. Apply it before first paint: on web, set the theme class or variables from a cookie or inline script to avoid a flash of the wrong theme; on native, keep the splash screen until the theme is loaded (the Android SplashScreen API's keep-on-screen condition, and the iOS launch screen until the first Compose frame), and set the status and navigation bar styles from the theme's light or dark classification.
- Put the theme picker in settings with previews of each theme. Make it reachable without signing in.

## Verify

- Check automatically that every theme, occasion overlay and generated custom theme resolves every required token and meets the contrast and focus requirements in [Accessibility](ACCESSIBILITY.md).
- Run visual regression tests of shared components in all built-in themes and in light and dark occasion variants per [Testing](TESTING.md).
- Test occasion start and end at time-zone boundaries, region targeting, offline fallback, the user opt-out and reduced motion.
- Test custom theme creation, contrast rejection, sync across devices, offline use, import of invalid JSON and migration of an older schema version.
