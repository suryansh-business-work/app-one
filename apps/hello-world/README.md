# Hello World

Greets the user by name: type a name, select **Greet**, and the server answers "Hello, <name>!" (or "Hello, World!" with no name). It is the smallest app that follows every standard, used to check the app pipeline and the Standards Portal end to end. Plan and status: [docs/PLAN.md](docs/PLAN.md).

| Part | What | Stack |
| --- | --- | --- |
| [`server/`](server/) | GraphQL `greet` and `getHealth`, `/health`, MCP `greet` and `get_health` at `/mcp` | Rust, Axum, async-graphql, MongoDB, rmcp |
| [`ui/`](ui/README.md) | Android and iOS app with one greeting screen | Kotlin Multiplatform, Compose Multiplatform |
| [`website/`](website/) | Home page with the greeting form, privacy policy | Astro |

## Run locally

1. **MongoDB** (replica set): `npm run db:start` in `tools/portal`, or any `mongodb://` replica set.
2. **Server:** copy `server/.env.example` to `server/.env.staging`, fill it in, then in `server/`:
   `set -a && . ./.env.staging && set +a && cargo run` (listens on `BIND_ADDR`, default `0.0.0.0:8080`).
3. **Website:** in `website/`, `npm ci && PUBLIC_API_URL=http://localhost:8080 npm run dev`.
4. **Android:** in `ui/`, `./gradlew :composeApp:installDebug` (the emulator reaches the server at `http://10.0.2.2:8080`). **iOS:** open `ui/iosApp/iosApp.xcodeproj` in Xcode on macOS and run the `iosApp` scheme.

## Checks (as CI)

| Part | Command |
| --- | --- |
| server | `cargo fmt --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo llvm-cov --locked --fail-under-lines 100 --fail-under-functions 100` (needs `TEST_MONGODB_URI`) |
| ui | `./gradlew ktlintCheck detekt allTests koverVerify` (JDK 21) |
| website | `npm run build && npm run test` |

## Environments and integrations

`APP_ENV` is `staging` or `production`; production turns off GraphQL introspection. Values come from the Standards Portal ([Integrations](../../standards/INTEGRATIONS.md)); `server/.env.example` lists every server variable:

- **MongoDB:** `MONGODB_URI`, `MONGODB_DB_NAME`. Stores only the MCP audit log (tool and outcome, 90 days).
- **Postal (email):** `POSTAL_API_URL`, `POSTAL_API_KEY`. Wired and tested; no feature sends email yet.
- **MCP:** `MCP_TOKEN` (at least 32 characters) and `PUBLIC_HOST`.
- **Clients:** `PUBLIC_API_URL` for the website and the app, `PUBLIC_APP_ENV` for the app.

Bundle ID and Android package: `com.example.helloworld` (placeholder).

## Deployment

Not deployed yet: it needs a host name (for example `hello.dashapp.cloud`), DNS and an Nginx site. The server and website have Dockerfiles; deployment will go through a GitHub Actions workflow like `dashapp-deploy.yml`, never by hand. Mobile test builds go out through the shared `apps-release.yml` after a push to `staging`.

## Marketing

After approval 1, `/create-app hello-world marketing` renders the store banners and walkthrough video into `marketing/output/` with `tools/react-remotion`.
