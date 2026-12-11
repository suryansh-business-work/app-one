# Testing

## Testing

Unit-test backend and UI code. Enforce 100% statement, branch, function, and line coverage in CI across all application source files, including untested files. In the Rust server, measure with `cargo llvm-cov` (`--ignore-filename-regex '/src/derived/' --fail-under-lines 100 --fail-under-functions 100`; `src/derived/` holds only declarations whose code comes from derive macros, such as GraphQL input objects, because llvm-cov cannot map proc-macro output to the code that runs; region coverage is reported but not gated, because compiler-generated regions from `?` and macros cannot all be reached) and run MongoDB integration tests against a single-node replica set. In the Kotlin mobile app, write tests with kotlin.test in `commonTest` (with `kotlinx-coroutines-test` and Turbine for Flow), run them with `./gradlew allTests`, and verify 100% line and branch coverage with Kover (`./gradlew koverVerify`), excluding only generated code (Apollo models, SQLDelight queries, BuildKonfig and Compose resource accessors). Kover measures common and Android code, so keep `iosMain` to thin adapters and cover it with `./gradlew iosSimulatorArm64Test` on macOS. In the React web app, measure with `npm run coverage`. Run end-to-end tests through the web app or mobile app, GraphQL, and MongoDB for success, invalid input, and denied access. Stress-test critical operations above expected peak load in a dedicated environment, measure latency and errors, and verify recovery. Include integration tests and deterministic, behavior-based assertions. Exercise relevant boundaries, duplicates, retries, timezones, network failures and stale data.

## Test types

| Type | Scope |
| --- | --- |
| Unit | Pure logic, resolvers, hooks, ViewModels, use cases and components in isolation |
| UI | Compose UI tests for mobile screens and components (`runComposeUiTest` in `commonTest`, or `createComposeRule` with Robolectric in Android host tests), run by `allTests` without an emulator |
| Integration | Server modules against a real MongoDB test instance and the real GraphQL schema; mobile repositories against Apollo `MockServer` and an in-memory SQLDelight driver |
| Contract | GraphQL schema diff and operation validation against the schema for every client |
| End-to-end | The server binary started as a process (config errors, startup retries, signals, a full GraphQL and MCP journey); critical journeys on web (Playwright, against the built images before deploy) and native (Maestro flows in `ui/.maestro/`, run on an Android emulator and an iOS simulator against staging before each release) |
| Accessibility | Automated axe checks on web, Compose semantics assertions in UI tests, and screen-reader checks (TalkBack, VoiceOver) on critical native screens |
| Visual regression | Snapshot comparison of shared UI components across supported themes |
| Load and stress | Critical operations above expected peak, per the Testing section above: k6 scripts against an isolated test stack built from the release images, plus concurrency tests in the server suite (parallel writes, optimistic-locking races, limiter growth) |
| Regression | One test per fixed defect, named after it, in the suite closest to the defect (server, website, or deployment files such as Nginx, Compose and deploy scripts, including an `nginx -t` run in a container) |
| Sanity (smoke) | Read-only checks against production after every deploy: pages, redirects, security headers, TLS versions and certificate expiry, health, GraphQL validation errors, MCP authentication and tools; a failing check fails the pipeline |
| Security | SAST, DAST and authorization tests per [Security](SECURITY.md) and [Authentication and Authorization](AUTH.md) |

## Test data

Use synthetic fixtures and factories. Never copy production personal data into test environments. Reset state between tests so tests can run in any order and in parallel.

## Flaky tests

Treat a flaky test as a defect. Quarantine it with an owner and a tracking issue, fix it within one week, and never retry tests silently to make CI pass.

