# Architecture

## Architecture

Organize modules by feature. Separate presentation, business logic, and data access. Apply SOLID principles, reuse components, and inject external dependencies.

## Project layout

Every product is created in the standards library's `apps/<slug>/` folder by the create-app skill or the Standards Portal, and uses the following top-level layout.

| Directory | Responsibility |
| --- | --- |
| `website/` | Public website built with Astro and TypeScript. |
| `ui/` | Product interfaces. The Android and iOS app is a Kotlin Multiplatform project: `composeApp/` holds the shared code (`commonMain`, with `androidMain` and `iosMain` for platform code) and `iosApp/` is the Xcode wrapper. When the product needs a web app or portal, it lives in `ui/web/` (React, MUI and TypeScript). |
| `server/` | Rust backend (Axum, async-graphql, MongoDB, MCP with `rmcp`), shipped as a Docker image. |
| `marketing/` | Product manifest, localized campaign copy, screenshots and rendered assets. All products use the [shared React + Remotion renderer](../tools/react-remotion/README.md). |

## Shared code

Inspect common module docs, exports and dependencies before creating new code. Extend existing implementations first. Move logic used in three or more places to the appropriate common module. Keep `.tsx` and `.kt` files within 200 lines. Use `async/await` in TypeScript and suspend functions and Flow in Kotlin, and load business data from configuration or APIs.

## Mobile app structure

- Put everything that does not need a platform API in `commonMain`. Keep `androidMain` and `iosMain` to thin adapters behind `expect`/`actual` declarations or interfaces injected with Koin (secure storage, locale, haptics, billing, file pickers).
- Inside `commonMain`, organize by feature (`features/profile/`), each with `ui/` (Compose screens and components), a ViewModel that exposes one immutable UI state as `StateFlow`, `domain/` (use cases and models) and `data/` (repositories over Apollo, Ktor and SQLDelight).
- Screens receive state and send events; they never call repositories or the network directly. Repositories return domain models, never generated Apollo or SQLDelight types.
- Wire dependencies with Koin modules per feature. Navigate with Compose Navigation and type-safe routes (`@Serializable` route classes), one navigation graph per feature.

