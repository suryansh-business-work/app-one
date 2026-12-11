# Observability

## Observability

Use structured logs, crash reporting, and performance monitoring. Propagate trace IDs across requests and downstream calls. Use the existing audit trail for sensitive operations and permission changes.

## Instrumentation

- Instrument the server, web and native apps with OpenTelemetry or an approved equivalent. Propagate W3C trace context from the client through GraphQL, the database and external calls; in the mobile app, add the `traceparent` header in the shared Ktor client.
- Report mobile crashes from both platforms with symbolication: upload the R8 mapping file for Android and the dSYMs (including the Kotlin framework's) for iOS with every release build.
- Emit structured JSON logs with `timestamp`, `level`, `service`, `environment`, `traceId`, `userId` (pseudonymous) and `operation`.
- Use log levels consistently: `error` for failures that need action, `warn` for degraded but handled conditions, `info` for business events, `debug` only outside production.
- Redact passwords, tokens, OTPs, payment data and personal data before logs leave the process. Test redaction.

## Metrics and dashboards

Track request rate, error rate and latency (p50, p95, p99) for each service and GraphQL operation, plus saturation (CPU, memory, connection pools, queue depth). Track mobile crash-free sessions, app start time and ANRs. Maintain one dashboard per service and one for each critical user journey.

## Alerting

Alert on SLO burn rate and user-facing symptoms defined in [Reliability and Incident Response](INCIDENT_RESPONSE.md), not on individual errors. Every alert must link to a runbook and have an owner. Review noisy alerts monthly and remove or tune them.

## Retention

Define retention for logs, traces and metrics by data category, consistent with [Privacy Compliance](PRIVACY_COMPLIANCE.md) and CERT-In log retention where it applies. Keep audit logs tamper-evident and separate from application logs.

