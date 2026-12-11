# Hello World: plan

## 1. Summary

Hello World greets the user by name. It is the smallest app that still follows every standard, used to check the app pipeline and the Standards Portal end to end.

- **Users:** visitors only. No accounts, no roles, no sign-in.
- **Non-goals:** accounts, payments, notifications, saving greetings, offline greetings, more languages.

## 2. Features

### Greeting

The user types a name and selects **Greet**. The server answers "Hello, <name>!", or "Hello, World!" when the name is empty.

| Part | What |
| --- | --- |
| `ui/` (Android, iOS) | Home screen: name field, Greet button, the greeting, a loading state and an error state with Retry. |
| `website/` | Home page with the same form; Privacy policy page. |
| GraphQL | `greet(name: String): GreetResult!` (query: it changes nothing). |
| MCP | `greet` tool with the same rules; `get_health`. |
| Data | Nothing about the visitor is stored. |
| Integrations | None used by the feature. |

Validation, on the server and mirrored in the clients: the name is trimmed; it may be empty; at most 50 characters; no control characters.

### Health

`GET /health` and the `getHealth` query report whether the server and MongoDB respond. The app shows that the server is reachable through the greeting itself.

### GraphQL contract

```graphql
type Query {
  "Greets `name`, or the world when it is empty or missing."
  greet(name: String): GreetResult!
  "Reports whether the API and its database are up."
  getHealth: Health!
}
union GreetResult = Greeting | ValidationError
type Greeting { message: String! }
type ValidationError { fields: [FieldError!]! }
type FieldError { field: String!, message: String! }
type Health { status: String!, database: Boolean! }
```

### Data model

| Collection | Fields | Indexes |
| --- | --- | --- |
| `mcp_audit` | `tool` (string), `outcome` (string), `at` (date) | TTL on `at` (90 days) |

The collection has a JSON Schema validator. The audit entry records the tool and outcome only, never the name that was greeted.

## 3. Design

- **References:** `resource/` has none, so nothing was taken from references.
- **Theme:** dashapp.cloud brand colours as the primary colour, Material 3 roles from the design tokens, light and dark. 8 dp spacing grid, system fonts, one column at most 480 dp wide, centred.

## 4. Assumptions and trade-offs

- Android package and iOS bundle ID: `com.example.helloworld` (none given).
- No collection for greetings: the app saves nothing, so the only collection is the MCP audit log the MCP standard requires.
- Postal is wired as required (config and a tested client) but no feature sends email.
- No `ui/web/`: the website already offers the greeting on the web.
- The greeting is a GraphQL query, not a mutation, because it changes nothing. Public and cheap, so it has no rate limit beyond the body limit and query depth and complexity limits.
- No deployment workflow yet: it needs a host name (for example `hello.dashapp.cloud`) and Nginx and DNS entries. The server has its Dockerfile; deployment is added once the host is chosen.

## 5. Standards checklist

| Standard | How |
| --- | --- |
| Technology stack | Rust (Axum, async-graphql, mongodb, rmcp), Kotlin Multiplatform with Compose Multiplatform, Astro. |
| Architecture | Server: config, GraphQL, MCP and greeting rules in separate modules. App: screen, ViewModel, repository, Apollo client, Koin. |
| GraphQL | One operation file per operation, schema checked into `ui/` as `schema.graphqls`, expected errors as a union, introspection off in production. |
| Database | Replica-set URI, JSON Schema validator and TTL index created at startup. |
| Security | Body limit, depth and complexity limits, MCP bearer token compared in constant time, MCP host check, no secrets in code. |
| Privacy | Names are not stored or logged. Privacy page on the website. |
| Forms and accessibility | Labelled field, inline error, 48 dp targets, content descriptions, keyboard submit. |
| Integrations | MongoDB and Postal read from typed config that fails fast; `.env.example` lists every variable. |
| Email | Postal HTTP API client with timeout, tested against a mock. |
| MCP | `greet` and `get_health` tools, bearer token, audit log. |
| Testing | Server: unit and integration tests, `cargo llvm-cov` at 100% lines and functions. App: unit and Compose UI tests, Kover at 100% lines and branches. Website: build and unit tests. |
| Mobile and Build | Gradle wrapper, version catalog, BuildKonfig, `APP_VERSION_NAME`, `APP_BUILD_NUMBER`, release signing from the environment, `iosApp` scheme. |

## 6. Verification

| Feature | Proof |
| --- | --- |
| Greeting rules | Server unit tests for empty, trimmed, too long and control characters. |
| GraphQL greet and health | Server integration tests against a real MongoDB. |
| MCP | Integration tests: initialize, list tools, call `greet`, wrong token. |
| Postal client | Tests against a mock HTTP server: success, error status, timeout. |
| App screen | Compose UI tests: greet, empty name, too long, server error and Retry. |
| Website | `npm run build` and unit tests for the GraphQL client. |

## 7. Status

- [x] Build: server, ui and website, each passing its CI checks
- [ ] Local preview: Android app ran on the emulator (error state without a server); the server could not run on this machine (no Rust toolchain, Docker Desktop down)
- [ ] Approval 1
- [ ] Marketing
- [ ] Approval 2
