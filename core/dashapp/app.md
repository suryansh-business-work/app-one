# DashApp

Public website and API for dashapp.cloud, plus the company mail portal.

- **dashapp.cloud**: Astro marketing site for DashApp (the App One platform: standards, create-app, per-app portals, integrations, releases, MCP) with a contact form.
- **API** (same host, `/api/graphql`, `/health`, `/mcp`): Rust server that saves contact-form leads to MongoDB and exposes operator tools over MCP.
- **mail.dashapp.cloud**: self-hosted [Mailflare](https://github.com/hieunc229/mailflare) for `@dashapp.cloud` mailboxes, with its own MCP server.
