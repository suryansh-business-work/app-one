# Feature Flags

## Usage

- Ship risky, incomplete or experimental features behind a server-evaluated feature flag. Ship code dark and enable it separately from deployment.
- Evaluate flags on the server and send results to clients. Never rely on a client-side flag to protect data or paid features; enforce access on the server as well.
- Name flags `<area>.<feature>` (for example, `checkout.newPaymentFlow`) and record each flag's owner, purpose, default and planned removal date.
- Give every flag a safe default that applies when the flag service is unreachable, and cache the last known values for offline use.

## Rollout

- Roll out gradually (for example, internal → 1% → 10% → 50% → 100%), watching error rate, latency, crash rate and business metrics at each step.
- Keep a kill switch for every major feature and external integration so operations can disable it without a release.
- Do not use flags or remote config to enable undisclosed functionality in store-reviewed apps. Follow [App Store Compliance](APP_STORE_COMPLIANCE.md).

## Cleanup

Remove a flag and its dead code path within two releases after it reaches 100% or is abandoned. Fail CI or report in review for flags past their removal date. Test both flag states while a flag exists.
