# Architecture

## Architecture

Organize modules by feature. Separate presentation, business logic, and data access. Apply SOLID principles, reuse components, and inject external dependencies.

## Project layout

Every product is created in the standards library's `apps/<slug>/` folder by the create-app skill or the Standards Portal, and uses the following top-level layout.

| Directory | Responsibility |
| --- | --- |
| `website/` | Public website built with Astro and TypeScript. |
| `ui/` | Product interfaces for web, Android and iOS. |
| `server/` | Node.js and TypeScript backend with GraphQL and MongoDB. |
| `marketing/` | Product manifest, localized campaign copy, screenshots and rendered assets. All products use the [shared React + Remotion renderer](../tools/react-remotion/README.md). |

## Shared code

Inspect common module docs, exports and dependencies before creating new code. Extend existing implementations first. Move logic used in three or more places to the appropriate common module. Keep `.tsx` files within 200 lines. Use `async/await` and load business data from configuration or APIs.

