# Authentication and Authorization

## Authentication

- Use OAuth 2.1 / OpenID Connect through the project's identity provider or a maintained library. Never build custom password hashing, token signing or session crypto.
- Use the Authorization Code flow with PKCE on web and native. Never embed client secrets in apps or websites.
- Issue short-lived access tokens (15 minutes or less) and rotating refresh tokens. Revoke the whole token family when a refresh token is reused.
- Store tokens in Keychain/Keystore on native, through the common secure storage interface per [Security](SECURITY.md), and in `HttpOnly`, `Secure`, `SameSite` cookies on web. Never store tokens in `localStorage`, DataStore, SQLDelight, logs or URLs.
- On native, run the browser step of the Authorization Code flow in the system browser session (Custom Tabs on Android, `ASWebAuthenticationSession` on iOS), never in an embedded web view, and attach and refresh tokens in one Ktor auth plugin.
- Hash passwords with Argon2id or bcrypt. Check new passwords against known-breached lists, require at least 8 characters, and do not force periodic rotation.
- Offer MFA (TOTP or passkeys) to all users and require it for admin and staff roles. Support passkeys where the platform allows.
- Rate-limit and progressively delay login, OTP, signup and password-reset attempts per account and per IP. Return the same response for unknown and known accounts.
- Expire idle sessions and let users view and revoke active sessions and devices. Revoke all sessions on password change, account deletion or suspected compromise.
- Support SAML or OIDC single sign-on and SCIM provisioning when the product sells to organizations.

## Authorization

- Deny by default. Check permissions on the server for every operation and every record, including GraphQL fields, MCP tools, exports, file URLs and background jobs.
- Model permissions as roles mapped to fine-grained permissions (`profile.read`, `billing.manage`). Check permissions in code, not role names.
- In multi-tenant products, derive the tenant from the authenticated session, never from client input. Scope every database query by tenant and test cross-tenant access as a denied case.
- Require reauthentication for sensitive actions such as changing email, password, MFA, payout details or deleting the account.
- Record role changes, admin impersonation and access to sensitive records in the audit trail. Show impersonation visibly in the UI and limit it in time.

## Verify

Test login, logout, refresh, token reuse, expired sessions, MFA, lockout, password reset and account recovery. For each protected operation, test an anonymous user, a user without permission, a user from another tenant and an authorized user.
