# Mobile builds, CI and releases

The create-app skill adds four GitHub Actions workflows to each new project's `.github/workflows/` directory. Every app has its own repository, identifiers and Slack channel, and all apps release through one shared Google Play account, one App Store Connect account and one Expo account, managed in the [Standards Portal](../tools/portal/README.md).

| Workflow | Behavior |
| --- | --- |
| `ci.yml` | On PRs, staging pushes and manual runs, detects which folders changed and runs only those jobs: `Coverage / ui`, `Coverage / server` and `Build / website`. Changes to `.github/workflows/` and manual runs run everything. Each coverage job must reach 100% lines, statements, functions and branches, including untested application files. On a staging push that changed `ui/`, calls `android.yml` and `ios.yml` after the checks that ran pass. |
| `android.yml` | Reusable. Builds the EAS internal APK and uploads it to the app's Slack channel. |
| `ios.yml` | Reusable. Builds the EAS internal IPA and uploads it to the app's Slack channel. Ad hoc builds require registered devices. |
| `release.yml` | Manual or started from the portal. Builds with the EAS `production` profile (version numbers increase automatically) and submits with EAS Submit. **test**: Google Play internal testing and TestFlight. **production**: Google Play production with a staged rollout fraction, and App Store Connect upload (submit for review in App Store Connect). Writes a build summary and posts the result to Slack. |

Require `Coverage / ui`, `Coverage / server` and `Build / website` in branch protection. Jobs skipped because their folder did not change count as passing.

Every repository has two GitHub environments, `staging` and `production`, holding that environment's integration secrets and variables (see [Integrations and Environments](INTEGRATIONS.md)). Preview builds and test releases use `staging`; production releases use `production`. Add required reviewers to `production` so production releases need approval. Client-safe `EXPO_PUBLIC_*` variables are injected into the EAS build profile at run time; server secrets never reach mobile builds.

## Product repository setup

1. Use Node.js 24. Commit the generated lockfiles. Verify locally with `npm ci` and `npm run coverage` in both `ui/` and `server/`, and `npm run build` in `website/`.
2. Create the GitHub repository (`<owner>/<slug>`) and push to the release branch (`staging` by default).
3. In the portal's **Integrations** page, configure App Store Connect, Google Play, Expo, GitHub and Slack once for all apps, plus the staging and production defaults for services such as Postal, MSG91, AiSensy, Google Maps, GA4, social accounts, Cloudflare and DNS.
3a. In the app's **Integrations** tab, enable the services the app uses (inherit or customize each per environment), then select **Sync to GitHub environments**. Apply the app's DNS records from the DNS panel.
4. In the app's **Release** tab, confirm the iOS bundle ID, Android package, repository and Slack channel, then select **Sync secrets to GitHub**. It sets the secrets `EXPO_TOKEN`, `SLACK_BOT_TOKEN`, `ASC_API_KEY_P8_BASE64` and `GOOGLE_SERVICE_ACCOUNT_JSON_BASE64`, and the variables `SLACK_CHANNEL_ID`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `ASC_API_KEY_ID`, `ASC_API_ISSUER_ID`, `APPLE_TEAM_ID` and `ASC_APP_ID`.
5. Create the app records once: the App Store Connect app with the same bundle ID, and the Play Console app with the same package. Google Play requires the first Android build to be uploaded manually before the API can publish to a track. Link the app to its EAS project, commit the project ID, and complete an initial preview build per platform. [Expo CI setup](https://docs.expo.dev/build/building-on-ci/) · [EAS Submit](https://docs.expo.dev/submit/introduction/)
6. Invite the Slack bot to the app's channel. Slack upload errors fail the corresponding build job.
