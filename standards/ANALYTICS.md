# Analytics and Dashboards

Applies to in-app dashboards, charts, data tables, reports and product event tracking.

## Libraries

| Surface | Charts | Dashboard layout | Tables |
| --- | --- | --- | --- |
| Web app (mWeb) | Chart.js with `react-chartjs-2` | `react-grid-layout` | Common UI module table (built on MUI) |
| Website (Astro) | Chart.js in a client island | Not applicable | Static HTML tables |
| Android and iOS | Vico (Compose Multiplatform) rendered from the shared chart spec (see below) | Reorderable Compose grid from the common UI module (`LazyVerticalGrid` with drag and drop) | Card lists or the common Compose table |

- Chart.js renders to an HTML canvas, so it does not run in the Compose mobile app. Keep a framework-free **chart spec** (type, series, axes, formatting, colors as tokens) as a versioned JSON schema shared by the server and clients, with a TypeScript type for web and a `@Serializable` Kotlin model for mobile. Map it to Chart.js on web and to Vico on mobile, so both platforms show the same chart from the same data.
- Register only the Chart.js components a chart uses (tree-shaking) and lazy-load chart code per [Performance](PERFORMANCE.md).

## Data and APIs

- Compute aggregates on the server, never by downloading raw records to the client. Expose them through dedicated GraphQL queries per widget that return chart-ready series.
- Run heavy aggregations on a hidden or analytics replica set member, or from pre-aggregated collections updated by background jobs, per [Database](DATABASE.md). Cache results with an explicit expiry and show the "last updated" time.
- Authorize every widget query on the server: check permissions, scope by tenant and never return personal data the viewer may not see. Prefer aggregated or anonymized values; suppress groups small enough to identify a person.
- Accept the viewer's time zone and date range in every query, and bucket dates in that time zone. Support common ranges (today, 7 days, 30 days, quarter, year, custom) and comparison with the previous period.
- Use GraphQL subscriptions for live widgets only when real-time value justifies the cost; otherwise refresh on an interval or on demand.

## Charts

- Pick the chart type for the question: line for trends, bar for comparing categories, stacked bar for composition, doughnut only for up to five parts of a whole, scatter for correlation, and a single big number (KPI card) for headline metrics.
- Take all chart colors, fonts and grid colors from theme tokens and redraw charts when the theme changes, per [Themes](THEME.md). Use a color-blind-safe categorical palette and never encode meaning by color alone; add labels, patterns or markers.
- Format numbers, currencies, percentages and dates with Intl in the viewer's locale per [Localization](LOCALIZATION_STANDARDS.md). Start bar chart value axes at zero.
- Limit points per series (use Chart.js decimation on web, or server-side downsampling above about 1,000 points for every client) and disable animations for large datasets and when reduced motion is on.
- Make every chart accessible: give it a text summary (title, what it shows and the key takeaway) and a "View as table" option with the same data. Make tooltips reachable by keyboard.

## Dashboards

- Build dashboards from a **widget registry**: each widget type declares its ID, title, data query, chart spec or component, default size, minimum and maximum size and required permission.
- Ship a default dashboard per role. Users can then customize their own copy without changing the default.
- Give each widget its own loading skeleton, empty state, error state with Retry and error boundary per [UI/UX](UI_UX.md), so one failing widget never breaks the dashboard.
- Apply dashboard-level filters (date range, team, region, product) to all widgets, and keep the active filters and dashboard in the URL so views can be shared and bookmarked.
- Let users export a widget as PNG or CSV and a dashboard as PDF, subject to the same permissions as viewing it.

## Custom layouts (drag and drop)

- Let users add, remove, move and resize widgets on a grid, rename their dashboards and create several dashboards. Provide **Reset to default**.
- Provide a non-drag alternative for every drag action, such as move up/down/left/right and resize buttons in a widget menu, and support keyboard operation, to meet WCAG 2.2 Dragging Movements per [Accessibility](ACCESSIBILITY.md).
- Define layouts per breakpoint (for example, 12 columns on desktop, 6 on tablet, 1 on phone). On phones, show widgets in a single reorderable column instead of a free grid.
- Store each layout as versioned JSON per user and dashboard: `schemaVersion`, dashboard name, widget instances (`id`, `type`, `settings`) and positions per breakpoint (`x`, `y`, `w`, `h`). Validate it with serde and `validator` on the server, drop widgets that no longer exist or that the user lost permission for, and migrate older schema versions.
- Save layout changes automatically with debouncing and optimistic updates, and sync them across devices. Keep the last saved layout locally for offline use per [Offline Support](OFFLINE_SUPPORT.md).
- Allow sharing a dashboard with other users or teams as read-only or editable, and let admins publish dashboard templates.

## Data tables

- Paginate, sort and filter on the server for any table that can grow, using the GraphQL connection pattern in [GraphQL](GRAPHQL.md). Virtualize rows when a page shows many records.
- Let users show, hide, reorder and resize columns, choose row density and save named views (columns, filters, sort). Store views per user, like dashboard layouts.
- Keep headers sticky, show totals or summary rows where useful and align numbers to the right.
- Support row selection with bulk actions, and confirm destructive bulk actions.
- Export CSV or XLSX only with permission, apply the same filters and field-level access as the table, run large exports as background jobs, and record exports in the audit trail.
- On phones, render wide tables as cards with the most important fields, with the full record one tap away.

## Product event tracking

- Name events `object_action` in past tense (`project_created`, `checkout_completed`) and properties in camelCase. Keep a version-controlled tracking plan that lists every event, its properties, owner and purpose.
- Send events only after the required consent and never include personal data, tokens or free-text input in event properties, per [Privacy Compliance](PRIVACY_COMPLIANCE.md).
- Track the KPIs that dashboards show from server-side events where possible, so numbers do not depend on ad blockers or client versions.

## Verify

Test each widget query for correct aggregation across time zones, empty data, large data and unauthorized and cross-tenant access. Test drag and drop and its keyboard and button alternatives, layout persistence, reset, sync, offline use and migration of an older layout version. Test charts in every theme, in light and dark occasion variants, with reduced motion and with a screen reader using the table view. Test table sorting, filtering, saved views and exports against permissions.
