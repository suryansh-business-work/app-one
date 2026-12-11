# UI/UX

## Platform UI

Use platform UI dialogs for alerts, confirmations and prompts.

| Surface | UI library |
| --- | --- |
| Android and iOS apps | Compose Multiplatform with Material 3 |
| mWeb (web app) | MUI |
| Portals: admin panels, dashboards, back-office and internal tools, including the [Standards Portal](../tools/portal/README.md) | MUI with `@mui/icons-material` |
| Public website | Astro |

Build portals with React and MUI components only. Do not add another component library (Ant Design, Chakra, Bootstrap, Tailwind UI kits) to a portal. Use MUI X for advanced components such as date pickers and data grids, and apply the shared tokens and themes from [Themes](THEME.md) through the MUI theme.

Build the Android and iOS app with Compose Multiplatform Material 3 components and the common UI module's components, themed through `MaterialTheme` per [Themes](THEME.md). Do not add another Compose component library or wrap web views for app screens.

## Dates and times

- On mWeb and portals, use MUI X pickers for every date and time input: `DatePicker`, `TimePicker` and `DateTimePicker` (and their range versions where the license allows). Do not use native `<input type="date">`, `type="time"` or free-text date fields.
- Wrap the app once in `LocalizationProvider` with `AdapterDateFns` and the viewer's date-fns locale, so pickers and displayed dates share one locale, per [Localization](LOCALIZATION_STANDARDS.md).
- Format displayed dates and times with date-fns `format` and the same locale (for example, `PP` for dates, `PPp` for date and time, and `formatDistanceToNow` for relative times) instead of `toLocaleString`.
- Set limits on the picker (`disableFuture`, `minDate`, `maxDate`), allow clearing optional dates, and validate the same rules on the server. Store dates as ISO 8601 (`YYYY-MM-DD` for dates, UTC timestamps for instants).
- On Android and iOS, use the Material 3 `DatePicker`, `DateRangePicker` and `TimePicker` dialogs from Compose Multiplatform, with the same limits and clearing rules. Hold values as kotlinx-datetime types (`LocalDate`, `LocalTime`, `Instant`) and format them with the viewer's locale per [Localization](LOCALIZATION_STANDARDS.md).

## Themes and design tokens

Follow [Themes](THEME.md) for design tokens, the ten built-in themes, occasion themes and custom themes.

## Shape and corner radius

- Keep every corner radius at **4px or less** on all platforms: cards, panels, dialogs, menus, popovers, tooltips, buttons, inputs, chips, tags, avatars, images, table containers, chart bars and navigation items. Do not use pill or fully rounded shapes.
- Define the radius once as tokens (`radius.none = 0`, `radius.sm = 2px`, `radius.md = 4px`) and set the MUI theme `shape.borderRadius`, the Material 3 `Shapes` in Compose (every size at 4.dp or less) and Astro CSS variables from them. In MUI `sx`, `borderRadius: 1` equals one theme radius (4px); never use values above 1.
- Exceptions, because the shape carries meaning: radio buttons, switch thumbs, status dots, progress spinners and notification badges may stay circular.
- Check radius in code review and in visual regression tests for every theme.

## Navigation and sidebar

- Give portals and web apps a left sidebar with three modes, switched from a toggle button in the header and with `Ctrl+B` (`Cmd+B` on macOS):
  - **Full**: icons with labels, search, section labels and help links.
  - **Icon**: icons only, with each label shown in a tooltip and as the accessible name.
  - **Closed**: sidebar hidden and content at full width.
- Put a search field at the top of the sidebar. In icon mode, show a search icon that expands the sidebar and focuses the field.
- Also provide an expand/collapse control inside the sidebar to switch between full and icon modes.
- Remember the chosen mode per user (local storage, or the user's account where settings sync), and restore it on the next visit.
- On screens narrower than 900px, open the sidebar as an overlay drawer that closes after navigation, on outside click and on `Escape`, and start in the closed mode.
- Mark the current page with `aria-current="page"` and a visible active style. Keep every mode fully usable by keyboard and screen reader, and respect reduced motion for the open and close animation.

## Density

Use compact density on portals and other data-heavy screens, so more content fits without scrolling:

| Element | Compact size |
| --- | --- |
| Header | 56px high, sticky |
| Sidebar | 220px full, 60px icon mode; 36px navigation items |
| Page padding | 16–20px; 16px between cards and sections |
| Card padding | 16px |
| Controls | MUI `size="small"` for buttons, inputs, selects and icon buttons; `size="large"` only for a page's single main call to action |
| Tables and menus | `size="small"` tables and dense menu items |
| Headings | Page title about 22px; card titles about 16px |

Keep touch targets at least 24×24 CSS px (WCAG 2.2 Target Size) on web and 44×44 pt on native, and do not reduce text below 12px.

## Header

- Show the breadcrumb or page title, the sidebar toggle, a primary **Create** dropdown with the most common creation actions, notifications, and the account menu.
- Put **Profile**, settings and **Sign out** in the account menu, which opens from the user's photo or initials, name and email.

## Profile

Every product with accounts provides a profile page where users can:

- Change their name and, where the product needs it, optional details such as date of birth. Mark optional fields as optional and explain why the data is collected, per [Privacy Compliance](PRIVACY_COMPLIANCE.md).
- Change their email address after reauthenticating, per [Authentication and Authorization](AUTH.md). Where email delivery is available, confirm the new address with a link before switching and notify the old address.
- Upload, change and remove a profile photo. Accept PNG, JPEG and WebP; crop and resize on the client (for example, to 256 px) to strip metadata such as location; and validate type, size and file signature on the server per [Security](SECURITY.md).
- See a brief login history (date and time, result, device and approximate IP) and active session count, and sign out other sessions. Keep login history only as long as the retention policy allows.

## Tables, tabs and icons

Reuse table and URL-based tab components from the common UI module on mWeb and portals. Use `@mui/icons-material` on mWeb and portals and Material Symbols on native, imported as vector drawables into Compose Multiplatform resources (`composeResources/drawable/`) so the app bundles only the icons it uses. Keep local fallback assets and manifests synchronized. Avoid Unicode icons.

## UI/UX

Provide loading, empty, error, success, disabled, populated, and offline states for each applicable flow. Use layout-matched skeletons for full-page loads and local spinners for actions or section updates. Announce loading status and keep unaffected controls usable. Wrap every web screen in the Error Boundary from the common UI module. Compose has no error boundaries, so in the mobile app catch failures in the ViewModel and render them as an error state of the screen's UI state. Isolate render failures, log redacted diagnostics, and offer accessible Retry and Report an Issue actions.

