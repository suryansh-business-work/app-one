# Coding Standards

## TypeScript

Enable `strict` in every TypeScript config (web app, portals, website, tools). Avoid `any`, unsafe type assertions, and `@ts-ignore`. Narrow `unknown` values at external boundaries. Avoid redundant casts and non-null assertions.

## Rust

Use the 2024 edition and stable toolchain, pinned in `rust-toolchain.toml`. Format with `rustfmt` and pass `cargo clippy --all-targets -- -D warnings`. Forbid `unsafe` (`#![forbid(unsafe_code)]`) unless an ADR approves it. Do not call `unwrap()`, `expect()` or `panic!` outside tests and startup configuration; return typed errors (`thiserror`) and map them to GraphQL or HTTP errors at the edge. Use `tracing` for logs, never `println!`. Keep modules small and one responsibility per file, and commit `Cargo.lock`.

## Kotlin

Use the current stable Kotlin with the JVM toolchain pinned to 21, and keep every version in `gradle/libs.versions.toml`. Format with ktlint and pass `./gradlew ktlintCheck detekt` with zero findings; do not add `@Suppress` or baseline entries without a reason in the PR. Enable explicit API mode (`explicitApi()`) in shared library modules, and keep declarations `internal` or `private` unless another module needs them. Never use `!!`, `lateinit` for injectable state, or unchecked casts; handle nullability with safe calls, `requireNotNull` with a message at boundaries, or early returns. Return expected failures as sealed result types (`sealed interface ProfileResult { data class Success(...); data class Invalid(...); data object NotFound }`) and reserve exceptions for programmer errors; never swallow `CancellationException`. Use coroutines with structured concurrency: launch only in `viewModelScope` or an injected `CoroutineScope`, never `GlobalScope` or `runBlocking` outside tests, inject dispatchers, and expose state as `StateFlow` and one-off events as `Flow`. Prefer immutable `data class` and `val`, `kotlinx.serialization` for JSON, and Koin modules over service locators in feature code. Keep platform code behind `expect`/`actual` or injected interfaces, and keep composables stateless where possible (state hoisted to the ViewModel).

## Before coding

Trace existing consumers and business flows. State material assumptions and tradeoffs, clarify blocking ambiguity, and pair each implementation step with a verification. Keep edits minimal and task-specific.

## Code Quality

Run rustfmt and Clippy (server), ktlint and detekt (mobile app in `ui/`), ESLint and Prettier (web app in `ui/web/`, website) and SonarQube in CI. Require a passing Quality Gate, zero actionable security, reliability or maintainability findings at every severity, and reviews of all security hotspots. Keep cognitive complexity ≤15. Fix valid findings at source and request secure token provisioning if needed.

## Dependency Management

Lock dependency versions, scan for known vulnerabilities, and choose maintained packages.

## Third-party packages and vendors

- Before adding a dependency, SDK or external service, check maintenance activity, security history, bundle size, license and the data it collects. Record the decision in the PR.
- Allow permissive licenses (MIT, Apache-2.0, BSD, ISC). Get approval before adding copyleft licenses (GPL, AGPL, LGPL) or unlicensed code.
- Generate a software bill of materials (SBOM) for each release.
- Review vendors that receive personal data for security, data location and contract terms, and add them to the data inventory in [Privacy Compliance](PRIVACY_COMPLIANCE.md).
- Update dependencies regularly with automated PRs (Dependabot or Renovate), and patch critical vulnerabilities within 30 days.

