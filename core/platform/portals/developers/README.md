# Developers portal

API keys, API docs and request logs, webhooks and integrations for the people who build on the organization's data (developers.dashapp.cloud).

- `portal.json`: the records. API clients, API keys, API requests, webhooks, integrations and integration logs.
- `server/`: the `portal-developers` crate. The engine plus an extension for API keys and the request log.
- `web/`: the portal's pages. The generic ones come from `@dashapp/platform-ui`; the custom sections (API keys, request logs, API docs, integration logs) are in `web/src/`.

## API keys

A key is `dk_live_` followed by 48 hex characters (24 random bytes). It is shown once, when it is made or rotated. Only its SHA-256 hash is stored, so a lost key cannot be shown again: rotate it instead. The first 10 characters stay on the record so the key can be recognised in lists.

A key is refused when it is revoked, expired, or belongs to a suspended client, or when its client is over its per-minute rate limit. Every call made with a key is written to **API requests**.

## Extension API (`/api/...`)

| Route | What it does |
| --- | --- |
| `POST o/:org/keys` | Make a key from the form (name, client, scopes, expiry). Answers the record and the raw key. Owners and admins. |
| `POST o/:org/keys/:id/rotate` | A new key with the same name, client, scopes and expiry; the old one is revoked and points at the new one. |
| `POST o/:org/keys/:id/revoke` | Revoke now, optionally naming the key that replaced it; the stored hash is forgotten. |
| `GET o/:org/requests/stats` | Calls, failures, and mean and 95th-percentile duration, per day. |
| `GET v1/whoami` | Called with an API key (`Authorization: Bearer` or `x-api-key`), not a sign-in: the organization and the key's name and scopes. |

## Who writes what

API keys and API requests are `"writes": "extension"`: the generic records API and MCP refuse to write them (403). Everything else is a plain record.

## Tests

- Rust (`server/src/tests.rs`, with MongoDB and RabbitMQ): a key is shown once, stored as a hash and answers whoami; unknown and missing keys are refused without a log; revoking, revoking on the record, rotating; form checks and members cannot manage keys; expired keys and suspended clients; the client rate limit.
- Web (`web/src/*.test.tsx`): API keys, request logs and API docs pages.
