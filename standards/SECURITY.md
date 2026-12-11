# Security

## Security

Follow applicable OWASP guidance. Authenticate securely, authorize each protected operation and record on the server, rate-limit requests, and sanitize inputs for their context. Encrypt sensitive data in transit and at rest. Follow [Authentication and Authorization](AUTH.md) for identity, sessions and permissions.

## Secure design

- Threat-model each new feature that handles authentication, payments, personal data, file uploads or external integrations. Record threats, mitigations and accepted risks in the PR or an ADR.
- Validate all input on the server with allowlisted typed structs (serde `deny_unknown_fields` plus `validator` rules). Use parameterized queries and reject MongoDB operator keys (`$`, `.`) in user input.
- Validate uploaded files by type, size and content, scan them for malware, store them outside the web root and serve them through short-lived signed URLs.
- Protect against SSRF by allowlisting outbound hosts for any server request built from user input.

## Web and API hardening

- Serve HTTPS only with HSTS, using Certbot-managed certificates per [SSL/TLS Certificates](SSL.md). Set a strict Content-Security-Policy, `X-Content-Type-Options: nosniff`, `Referrer-Policy` and `frame-ancestors`.
- Restrict CORS to known origins. Protect cookie-authenticated mutations against CSRF.
- Return generic error messages and never expose stack traces, internal IDs or versions in production responses.

## Mobile hardening

Follow OWASP MASVS. Store secrets only in Keychain/Keystore, through one `expect`/`actual` secure storage interface in the common code (Android Keystore-backed encryption in `androidMain`, iOS Keychain in `iosMain`). Disable cleartext traffic (Android network security config, iOS App Transport Security), and consider certificate pinning for high-risk apps (configured in the Ktor engines) with a documented pin-rotation plan. Enable R8 obfuscation for Android release builds. Detect rooted or jailbroken devices for high-risk flows such as payments, and degrade gracefully rather than blocking all use. Never ship API secrets in the app bundle: BuildKonfig fields are readable by anyone who unpacks the app, so only client-safe values may go there.

## Secrets

Store secrets in a managed secret store, never in code, CI logs or `.env` files committed to Git. Rotate secrets on a schedule and immediately after a suspected leak. Run secret scanning on every push and as a pre-commit hook.

## Security testing

- Run SAST, dependency scanning and secret scanning on every PR, and block merging on high or critical findings.
- Run DAST against staging before major releases.
- Commission an external penetration test at least yearly and before launching to enterprise customers. Track findings to closure.
- Publish a vulnerability disclosure contact (`security.txt`) and a process for handling reports.

