# Reliability and Incident Response

## Service level objectives

Define SLOs for each user-facing service and record them in the project README. Default targets, unless the project sets stricter ones:

| Indicator | Target |
| --- | --- |
| API availability | 99.9% monthly |
| API latency | p95 under 300 ms, p99 under 1 s |
| Crash-free sessions (mobile) | 99.5% or higher |
| Successful critical journeys (login, checkout, core action) | 99.5% or higher |

Track an error budget per SLO. When a service exhausts its monthly budget, prioritize reliability work over new features until the budget recovers.

## Severity levels

| Severity | Definition | Response |
| --- | --- | --- |
| Sev1 | Outage, data loss, security breach or payments failing for many users | Page on-call immediately, open an incident channel, post status updates every 30 minutes |
| Sev2 | Major feature broken or severe degradation for some users | Respond within 30 minutes |
| Sev3 | Minor feature broken with a workaround | Fix within the next sprint |
| Sev4 | Cosmetic issue | Track in the backlog |

## Incident handling

- Maintain an on-call rotation with a documented escalation path. Alert on SLO burn rate and user impact, not on every error.
- Assign an incident commander for Sev1 and Sev2. Mitigate first: roll back, disable the feature flag or scale up, then investigate.
- Route security and personal-data incidents to the privacy and security owners immediately, and track legal deadlines in [Privacy Compliance](PRIVACY_COMPLIANCE.md).
- Keep a public or customer-facing status page for products with external users.
- Write a blameless postmortem within five working days for every Sev1 and Sev2, covering timeline, root cause, impact, what went well and action items with owners. Track action items to completion.

## Disaster recovery

- Define a recovery point objective (RPO) and recovery time objective (RTO) for each data store. Defaults: RPO 1 hour or less, RTO 4 hours or less.
- Store encrypted backups in a separate region and account from production. Use point-in-time recovery for MongoDB.
- Run a restore drill at least every quarter, measure actual RPO and RTO, and record the results.
- Keep runbooks for common failures (database down, third-party outage, expired certificate, leaked secret) next to the code.
