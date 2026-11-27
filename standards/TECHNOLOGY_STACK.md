# Technology Stack

| Area | Technology | Use |
| --- | --- | --- |
| Language | TypeScript | Enable strict mode for backend and UI code. |
| Backend API | Node.js, GraphQL, DataLoader | Serve the API with Node.js. Batch related resolver reads with a request-scoped DataLoader. |
| API consumers | GraphQL Code Generator | Generate a separate TypeScript types file next to each GraphQL operation with the `near-operation-file` preset. |
| Validation and forms | Zod, React Hook Form | Validate API inputs with Zod. Connect React forms to Zod schemas with `zodResolver`. |
| Server database | MongoDB | Persist server-side application records. |
| Offline storage | SQLite | Persist local records and queue operations for synchronization. |
| Web app | React, MUI, `@mui/icons-material` | Build the web app and all portals (admin, dashboards, internal tools) with MUI, and use the common UI module for shared components. |
| Android and iOS | Expo, React Native, Tamagui, `@expo/vector-icons` | Build native apps with Expo and React Native, using Tamagui for components and theming. |
| Website | Astro, TypeScript | Build every project's public website in `website/`. Apply common design tokens through CSS variables. |
| Marketing | React, Remotion, TypeScript | Use the [shared marketing project](../tools/react-remotion/README.md) to render banners, App Store and Play Store images, and app walkthrough videos. |
| Localization | i18next, react-i18next, expo-localization | Resolve translations in React and detect device locale in Expo. Approved equivalents follow the [localization standard](LOCALIZATION_STANDARDS.md). |
| Formatting and date inputs | Intl/ICU, MUI X date pickers, date-fns | Format locale-sensitive values with Intl/ICU or an equivalent. Use MUI X pickers with date-fns on MUI screens. |
| Charts and dashboards | Chart.js, `react-chartjs-2`, `react-grid-layout` | Render charts with Chart.js on web and build drag-and-drop dashboard layouts with `react-grid-layout`. Native apps render the same shared chart spec with the approved native chart library. Follow the [analytics standard](ANALYTICS.md). |
| SSL/TLS | Certbot, Let's Encrypt, Nginx | Issue and auto-renew HTTPS certificates for every public hostname, with Nginx terminating TLS. Follow the [SSL standard](SSL.md). |
| Email | Postal (self-hosted on a VPS) | Send all transactional and marketing email from the server through the Postal HTTP API. Follow the [email standard](EMAIL.md). |
| Tool integrations | Model Context Protocol (MCP) | Expose application capabilities through authorized MCP tools where needed. |
| Code quality | ESLint, Prettier, SonarQube | Check linting, formatting and the quality gate in CI. |
| Version control and CI | Git, GitHub Actions | Track changes in Git and run the configured PR and staging checks in GitHub Actions. |
| Infrastructure | Terraform | Define reproducible server infrastructure. |
