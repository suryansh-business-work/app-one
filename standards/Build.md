# Mobile builds, CI and releases

All apps live in one repository, each in its own `apps/<slug>/` folder with its own identifiers, dependencies, GitHub environments and Slack channel. Two root workflows in `.github/workflows/` check and release every app, so a new app needs no workflow files of its own. All apps release through one shared Google Play account, one App Store Connect account and one Expo account, managed in the [Standards Portal](../tools/portal/README.md).

| Workflow | Behavior |
| --- | --- |
| `apps-ci.yml` | On PRs, staging pushes and manual runs (optionally for one app), finds the apps and parts that changed and runs one job per changed part: `<app> / ui` and `<app> / server` (`npm run coverage`, 100% lines, statements, functions and branches, including untested application files) and `<app> / website` (`npm run build`). Changes to the `apps-*` workflows, manual runs and new branches check everything. The `CI result` job always reports and fails if any check failed. On a staging push, every app whose `ui/` changed is sent to the test track through `apps-release.yml` once all checks pass. |
| `apps-release.yml` | Started by `apps-ci.yml`, from the portal, or manually with an `app` input. Builds `apps/<app>/ui` with the EAS `production` profile (version numbers increase automatically) and submits with EAS Submit. **test**: Google Play internal testing and TestFlight. **production**: Google Play production with a staged rollout fraction, and App Store Connect upload (submit for review in App Store Connect). Writes a build summary and posts the result to the app's Slack channel. |

Require `CI result` in branch protection. It is always reported, even when no app changed.

Each app has two GitHub environments in the repository, `<slug>-staging` and `<slug>-production`, holding the app's identifiers and its integration secrets and variables (see [Integrations and Environments](INTEGRATIONS.md)). Test releases use `<slug>-staging`; production releases use `<slug>-production`, which the portal creates with the signed-in GitHub user as required reviewer so production releases need approval. Credentials shared by every app are repository secrets. Client-safe `EXPO_PUBLIC_*` variables are injected into the EAS build profile at run time; server secrets never reach mobile builds.

## From request to test build

1. In the portal, **Create app** with a name and a description of what the app should do. The agent writes `docs/PLAN.md` against the standards and builds the app in `apps/<slug>/`.
2. With **Auto publish** on (Configuration → Portal settings), the portal then syncs the app's GitHub values, commits `apps/<slug>` and pushes it to the release branch (`staging` by default). The local repository must be on that branch.
3. `apps-ci.yml` checks the app and, when its `ui/` changed, `apps-release.yml` sends test builds to Google Play internal testing and TestFlight.
4. Later changes start from the app's **Prompts** tab and follow the same path. Production releases start only from the app's **Release** tab, with confirmation and environment approval.

## One-time setup

1. Use Node.js 24. Commit the generated lockfiles. Verify locally with `npm ci` and `npm run coverage` in both `ui/` and `server/`, and `npm run build` in `website/`.
2. Push the repository to GitHub with the root workflows on the release branch (`staging` by default), and keep the local checkout on that branch.
3. In the portal's **Integrations** page, configure App Store Connect, Google Play, Expo, GitHub and Slack once for all apps, plus the staging and production defaults for services such as Postal, MSG91, AiSensy, Google Maps, GA4, social accounts, Cloudflare and DNS.
4. Publishing syncs the values below; the app's **Integrations** and **Release** tabs can also sync them by hand.
   - Repository secrets `EXPO_TOKEN`, `SLACK_BOT_TOKEN`, `ASC_API_KEY_P8_BASE64` and `GOOGLE_SERVICE_ACCOUNT_JSON_BASE64`, and repository variables `ASC_API_KEY_ID`, `ASC_API_ISSUER_ID` and `APPLE_TEAM_ID`.
   - In `<slug>-staging` and `<slug>-production`: `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `SLACK_CHANNEL_ID`, `ASC_APP_ID` and the app's integration values.
5. Per app, create the store records once: the App Store Connect app with the same bundle ID, and the Play Console app with the same package. Google Play requires the first Android build to be uploaded manually before the API can publish to a track, and EAS needs signing credentials for each platform (run `eas credentials` or one interactive `eas build` per platform from `apps/<slug>/ui`). `apps-release.yml` links the EAS project if `app.json` has no project ID; commit the ID to skip that step. [Expo CI setup](https://docs.expo.dev/build/building-on-ci/) · [EAS Submit](https://docs.expo.dev/submit/introduction/)
6. Invite the Slack bot to each app's channel.
