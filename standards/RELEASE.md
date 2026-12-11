# Release Management

## Versioning and changelog

Version apps and packages with Semantic Versioning. Generate the changelog from Conventional Commits and publish user-facing release notes for each store and web release. Tag every production release in Git.

## Release process

- Promote the same build artifact from staging to production. Never rebuild between verification and release.
- Freeze the release candidate, run the full test suite and the [App Store Compliance](APP_STORE_COMPLIANCE.md) gate, and record sign-off from the release owner.
- Deploy the server before clients that depend on it, and keep the server compatible with the previous client versions per [GraphQL](GRAPHQL.md) backward compatibility.
- Roll out mobile releases in stages (Play staged rollout, App Store phased release) and halt the rollout if crash rate or error rate rises above the previous release.
- Deploy the server with zero downtime (rolling or blue-green) and run database migrations in an expand → migrate → contract sequence so each step can be rolled back.

## Store pipeline

- Use one Google Play developer account and one App Store Connect account (API key) for all apps, configured once in the Standards Portal's Integrations page, plus one shared Android upload key and one fastlane match repository for iOS signing. Each app has its own bundle ID, package, `apps/<slug>/` folder, GitHub environments, Slack channel and store listing, in the shared repository.
- Push every release through two stages: **test** (Google Play internal testing and TestFlight) and then **production** (Google Play production with a staged rollout, and App Store Connect upload followed by review submission).
- Build Android with Gradle and iOS with Xcode in `apps-release.yml`, and upload both with fastlane. Take each build number from the highest number already in the store plus one, never from a file in the repository, and record each release with who started it, platforms, destination and rollout.
- Store credentials only as encrypted portal settings and GitHub secrets, and rotate them per [Security](SECURITY.md).

## Store analytics

Review downloads, installs, uninstalls and active devices per app in the portal's Analytics tab before increasing a rollout. App Store Connect reports lag about two days; Play Console install reports update daily in the developer account's Cloud Storage bucket.

## Minimum supported version

Expose a minimum supported app version from the server. Show a soft update prompt for outdated versions and a blocking update screen only below the minimum, for example after a security fix. Define how long each app version stays supported.

## Hotfixes

Branch hotfixes from the released tag, apply the smallest possible fix with a regression test, release through the same pipeline, and merge the fix back into `staging`. The Kotlin mobile app has no over-the-air code updates: ship app fixes as store builds, and use server-side changes and feature flag kill switches per [Feature Flags](FEATURE_FLAGS.md) to mitigate until the build is approved.

## Rollback

Document the rollback path for every release before deploying it: previous server image, feature flag kill switch, store rollout halt and data migration reversal. Verify rollback works in staging for releases that change data.
