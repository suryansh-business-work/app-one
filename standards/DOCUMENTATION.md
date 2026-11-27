# Documentation

## Documentation

Keep the README, architecture diagrams, API documentation, and environment setup guides current when behavior or setup changes. Update common module docs and runnable demos when the module changes.

## Required documents

| Document | Contents |
| --- | --- |
| `README.md` | Purpose, setup, start commands, test commands, environment variables, SLOs and owners |
| `docs/adr/` | Architecture Decision Records: one numbered file per significant decision with context, decision, alternatives and consequences |
| `docs/runbooks/` | Steps to diagnose and recover from known failures, linked from alerts |
| `CHANGELOG.md` | User-facing and API changes per release, per [Release Management](RELEASE.md) |
| `CONTRIBUTING.md` | Branching, commit, review and local development workflow for new contributors |
| `SECURITY.md` (in the product repository) | How to report vulnerabilities |

Write an ADR before introducing a new framework, database, external service or cross-cutting pattern. Generate API reference documentation from the GraphQL schema descriptions instead of maintaining it by hand.

