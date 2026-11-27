# Testing

## Testing

Unit-test backend and UI code. Enforce 100% statement, branch, function, and line coverage in CI across all application source files, including untested files. Run end-to-end tests through React, GraphQL, and MongoDB for success, invalid input, and denied access. Stress-test critical operations above expected peak load in a dedicated environment, measure latency and errors, and verify recovery. Include integration tests and deterministic, behavior-based assertions. Exercise relevant boundaries, duplicates, retries, timezones, network failures and stale data.

## Test types

| Type | Scope |
| --- | --- |
| Unit | Pure logic, resolvers, hooks and components in isolation |
| Integration | Server modules against a real MongoDB test instance and the real GraphQL schema |
| Contract | GraphQL schema diff and operation validation against the schema for every client |
| End-to-end | Critical journeys on web (Cypress or Playwright) and native (Maestro or Detox) |
| Accessibility | Automated axe checks on web and screen-reader checks on critical native screens |
| Visual regression | Snapshot comparison of shared UI components across supported themes |
| Load and stress | Critical operations above expected peak, per the Testing section above |
| Security | SAST, DAST and authorization tests per [Security](SECURITY.md) and [Authentication and Authorization](AUTH.md) |

## Test data

Use synthetic fixtures and factories. Never copy production personal data into test environments. Reset state between tests so tests can run in any order and in parallel.

## Flaky tests

Treat a flaky test as a defect. Quarantine it with an owner and a tracking issue, fix it within one week, and never retry tests silently to make CI pass.

