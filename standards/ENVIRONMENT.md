# Environment

## Environment Management

Isolate development, staging, and production. Inject secrets at runtime and keep them out of source code.

## Environment registry

Before every push, run `node scripts/audit-env-registry.mjs`. For drift, rerun with `--write`, review and commit `server/src/modules/platform/envEntry/env-registry.json` with descriptions, validation and `usedIn` references. Document why each CI secret is required. Prefer `getRuntimeEnvValue` or `publicClientConfig` over build-time injection. The mobile app is the exception: store builds cannot read runtime environment, so it receives only client-safe `PUBLIC_*` values through BuildKonfig at build time, per [Integrations and Environments](INTEGRATIONS.md), and loads everything else from the server. Keep endpoint IPs in configuration.

