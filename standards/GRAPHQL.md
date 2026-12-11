# GraphQL

## GraphQL

Serve GraphQL from the Rust server with async-graphql on Axum. Validate inputs (serde with `deny_unknown_fields`, then `validator`) before business logic. Batch related reads with request-scoped async-graphql `DataLoader` instances to prevent N+1 queries. Limit query depth, complexity, and execution time.

## Schema design

- Design schema-first. Name operations verb + noun (`getProfile`, `updateProfile`). Use PascalCase for types, camelCase for fields and arguments, and UPPER_CASE for enum values.
- Give each mutation a single `input` argument and a dedicated payload type. Make fields non-null only when the server can always resolve them.
- Give every entity a stable `id` field so clients can normalize their caches.
- Document every type, field and argument with a schema description. Include the reason and replacement field in each `@deprecated` directive.

## Pagination

Paginate every list with cursor-based Relay connections (`edges`, `node`, `pageInfo`). Enforce a server-side maximum for `first`. Do not use offset pagination for growing collections.

## Errors

Return expected business failures as typed result unions, for example `UpdateProfileResult = UpdateProfileSuccess | ValidationError | NotFoundError`. Use top-level `errors` only for unexpected failures, with a stable `extensions.code`. Never expose stack traces or internal messages in production.

## Security

- Authorize in the resolver or service layer for every field that returns protected data. Never rely on the client to hide fields.
- Disable introspection and field suggestions in production. Accept only persisted or allowlisted operations from production clients.
- Rate-limit per user and per client, weighting by query cost.
- Upload files directly to storage with short-lived signed URLs, and pass only the storage key through a mutation. Do not use GraphQL multipart uploads.

## Subscriptions

Use subscriptions only for real-time requirements. Authenticate the connection, reauthorize each event per subscriber, and reconnect with bounded backoff.

## Caching

Use a normalized client cache keyed by `__typename` and `id` (the Apollo Kotlin normalized cache in the mobile app, with the SQLite store for data that must survive restarts). Update or evict cache entries after each mutation. Set cache hints on public, non-personal queries and serve them through a CDN.

## GraphQL consumers

Use generated types for every API call: GraphQL Code Generator in React consumers (web app, portals, website) and Apollo Kotlin in the mobile app. Never hand-write types for operations, variables or results. Reuse operations and fragments, select only needed fields, filter server-side, avoid duplicate requests, and check resolver and database performance.

### Code generation (React)

- Put each query, mutation, subscription and fragment in its own `.graphql` file inside its feature folder, for example `features/profile/api/getProfile.graphql`.
- Generate a separate types file for each operation in the same folder, next to its source, with the `near-operation-file` preset. `getProfile.graphql` produces `getProfile.generated.ts` with that operation's result and variables types and its typed document.
- Generate shared schema types (scalars, enums, inputs) once into a single base file, and import them into the per-operation files. Do not regenerate them in each file.
- Configure codegen in `codegen.ts` at the consumer root with the `typescript`, `typescript-operations` and `typed-document-node` plugins. Map custom scalars explicitly and enable `strictScalars` and `enumsAsTypes`.
- Add `npm run codegen` and run it after every schema or operation change. Commit generated files, never edit them by hand, and fail CI when `npm run codegen` changes any tracked file.

### Code generation (mobile)

- Put each query, mutation, subscription and fragment in its own `.graphql` file inside its feature folder in `commonMain`, for example `features/profile/api/GetProfile.graphql`, and point the Apollo Kotlin service's source folder at them.
- Keep the server schema as `schema.graphqls` in the app, exported from the Rust server's async-graphql schema, and update it with every schema change. The build fails when an operation no longer validates against it.
- Let the Apollo Gradle plugin generate the Kotlin models at build time into `build/`; never commit or edit them. Map custom scalars explicitly with adapters (for example, `DateTime` to kotlinx-datetime `Instant`), and generate an operation manifest for persisted or allowlisted operations.
- Send requests through Apollo Kotlin's Ktor engine so the app uses one configured HTTP client (timeouts, auth header, trace context), and use the Ktor client directly only for non-GraphQL calls such as signed upload URLs.
- Map generated models to domain models in the repository layer, so screens never depend on generated types.

### Fragment colocation

Colocate a fragment with each component (React component or composable) that renders API data, declaring only the fields that component uses. Compose screen queries from those fragments.

## Observability and testing

- Log the operation name, duration, cost and error code for each request, and trace slow resolvers. Alert on rising error rates and latency.
- Unit-test resolvers, and run integration tests against the real schema. Build client test mocks from generated types (Apollo Kotlin test builders or `MockServer` in the mobile app).

## Backward compatibility

Keep existing mWeb, Android and iOS versions functional across API, database, package export and user-flow changes. Mark obsolete GraphQL fields `@deprecated` and keep them operational for older clients. Verify schemas, generated types, validation, and old and new consumers together. Evolve the schema instead of versioning it. Run a schema diff (for example, GraphQL Inspector) in CI and fail on breaking changes.

