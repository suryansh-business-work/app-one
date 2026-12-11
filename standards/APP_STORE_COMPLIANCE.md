# Mobile App Store Compliance Standards

**Version:** 1.0 | **Policy review:** 27 November 2026  
**Scope:** All Android and iOS apps (Kotlin Multiplatform / Compose Multiplatform), their APIs, SDKs, store listings and release builds.  
**Objective:** Reduce first-submission rejection risk on Apple App Store and Google Play. Approval is not guaranteed.

## 0. Mandatory implementation and review rules

- MUST apply this file alongside [Coding Standards](CODING_STANDARDS.md) from feature design through release.
- MUST identify applicable rules by platform, feature, target audience, distribution country and account type before implementation. Recheck official policy links before every release; current store requirements override this file.
- MUST treat all applicable items as release blockers. Record PASS, FAIL, N/A (with reason), or UNVERIFIED, with evidence. Never treat an unverified item as a pass.
- MUST distinguish official store obligations from stricter internal quality rules in this file. Do not add unnecessary features or collect data merely to satisfy a checklist.
- MUST NOT hide functionality from reviewers, bypass payment rules, fake compliance screens or use remote configuration to enable undisclosed features after approval.

## 1. Privacy and personal information

- [ ] Collect only data demonstrably needed for a current feature. Maintain a data inventory with purpose, recipients, storage, retention and deletion rules for each field and SDK.
- [ ] Do not require name, DOB, gender, phone, email, address, precise location, contacts or identity documents without a documented need. Prefer age range or age eligibility over full DOB where sufficient and permitted; use required age-assurance methods when applicable.
- [ ] Request optional information at the point of use; explain why it is needed and allow skipping. Do not require unrelated personal information to unlock features.
- [ ] Allow guest/local-only use when accounts are not necessary for core functionality. Do not require login merely to display a paywall or use local utilities.
- [ ] Publish an accessible privacy policy in the app and store listing, describing actual data handling, third parties, security, retention, deletion and support contacts. Keep policy and disclosures synchronized with code and SDK changes.
- [ ] Complete Apple App Privacy and Google Play Data safety declarations accurately, including third-party SDK behavior. Do not claim zero collection if analytics, crash logs, billing or other services collect reportable data.
- [ ] Obtain required informed consent before unexpected sensitive-data collection, tracking or sharing; support withdrawal. Apply Apple ATT where tracking is performed under Apple's definition. Never force tracking consent or offer incentives for it.
- [ ] Prefer local storage/processing for sensitive data when feasible. Use Keychain/Keystore for credentials and appropriately encrypted storage for sensitive records; use HTTPS for network traffic. Never log passwords, OTPs, tokens or raw sensitive data.
- [ ] If sending personal data to third-party AI, disclose recipients and purpose and obtain explicit permission before transfer. Do not silently fall back from on-device processing to cloud AI.

## 2. Account and authentication

**Applies when accounts or authentication are offered.**

- [ ] Provide visible account deletion inside the app when account creation is supported. For Google Play, also provide a functional external web deletion-request route and declare its URL in Play Console.
- [ ] Delete the account and associated personal data, including eligible user-generated content; do not substitute deactivation. Explain lawful retention exceptions and processing timelines. Support reauthentication where needed without creating unreasonable barriers.
- [ ] Include logout, session revocation, account recovery and secure token handling. Enforce access control on the server for every protected record.
- [ ] If third-party/social login authenticates the primary account on iOS, provide an equivalent privacy-preserving login satisfying Apple guideline 4.8 (normally Sign in with Apple), unless a documented exception applies.
- [ ] Explain subscription management during account deletion; deleting an account may not cancel a store subscription. Do not force users to retain their account simply because a subscription is active.

## 3. User-generated content and community safety

**Applies to user-shared posts, comments, reviews, profiles, media, chat, community listings and other UGC. Private local notes alone do not automatically trigger public UGC requirements.**

- [ ] Require acceptance of community rules/terms before users publish UGC. Define prohibited behavior, harassment, abuse, illegal content and enforcement consequences.
- [ ] Provide filtering and ongoing moderation appropriate to the content and risk. Reject or quarantine prohibited uploads; support human review and escalation.
- [ ] Provide easy in-app reporting of content and users wherever applicable, including messages and profiles. Let reporters choose a reason and submit without leaving the app.
- [ ] Provide user blocking for social/interaction features where applicable. Enforce it in server-side feeds, messaging and notifications, not merely by hiding UI elements.
- [ ] Maintain a real moderation workflow with report IDs, review queue, removal/suspension actions, audit trail, escalation and published support contact. Internally target urgent safety triage immediately and routine report review within 24 hours; adjust staffing to risk.
- [ ] Do not disclose reporter identity to the reported user. Prevent retaliation and abuse of the reporting mechanism.
- [ ] For anonymous/random chat, dating, social and child-accessible services, check additional store restrictions, age assurance and child-safety requirements. Where applicable, publish child-safety standards, designate a child-safety contact and maintain lawful escalation/reporting procedures.
- [ ] Test reporting and blocking end-to-end with two accounts. Verify a moderator can act on the report and restricted content no longer reaches affected users.

## 4. Payments, subscriptions and entitlements

**Default internal rule: use platform-native in-app billing for digital features. Own the entitlement service, not an unauthorized checkout.**

| Purchase | iOS default | Android default |
| --- | --- | --- |
| Digital premium features, AI tools, content, credits, subscriptions | StoreKit / Apple In-App Purchase | Google Play Billing |
| One-time permanent digital unlock | StoreKit non-consumable | Play one-time non-consumable product |
| Physical goods and eligible real-world services (e.g. in-person workshop, food, physical venue booking) | External payment processor | External payment processor |
| Alternative digital checkout, external links, reader/multiplatform or other exceptions | Only under applicable storefront rules, eligibility and any required entitlement/terms | Only under applicable market policy, eligibility and any required program enrollment |

- [ ] Classify each SKU by what it unlocks; split mixed digital/physical offerings and verify edge cases such as live online group sessions separately. Do not assume all services qualify for external payment.
- [ ] Do not embed Razorpay/Stripe checkout, UPI links, webviews, QR payment or external purchase calls to action for digital goods unless the specific storefront policy permits the exact flow. Store region and eligibility determine availability; do not assume a global exception.
- [ ] Show localized store-returned price, billing interval, renewal terms, trial duration and post-trial cost before confirmation. No misleading discounts, hidden costs, forced subscriptions or preselected deceptive offers.
- [ ] Offer recurring value for subscriptions. Use one-time purchases for permanent unlocks where appropriate. Include accessible Terms of Use and Privacy Policy links on the paywall.
- [ ] Include Restore Purchases (where restorable purchases exist) and Manage Subscription; link to the correct platform subscription management page and explain cancellation.
- [ ] In-house entitlement service: validate signed store transactions/purchase tokens with the official store APIs when a backend is used. Process signed notifications, renewals, cancellations, refunds, revocations, grace periods and expiration; deduplicate events and prevent replay. Acknowledge/consume Google Play purchases as applicable and complete Apple transactions correctly.
- [ ] For local-only apps, use official store transaction verification and cache legitimate entitlements safely. Define an offline access policy; reconcile when connected. Never grant premium based solely on an editable local flag. Do not force registration solely for purchases unless genuinely needed.
- [ ] Test purchase, cancel, pending, decline, restore, reinstall, renewal, refund, revocation, expiration and offline behavior in appropriate store test environments. Products must be configured and review-ready.
- [ ] RevenueCat is optional (its Kotlin Multiplatform SDK is permitted). Direct StoreKit / Play Billing integration is permitted behind a common `expect`/`actual` billing interface, with Play Billing in `androidMain` and StoreKit in `iosMain`. Test billing with signed builds installed from the store test tracks.

## 5. Device permissions and native integrations

- [ ] Request only permissions essential to implemented, disclosed features. Remove unused Android permissions, iOS entitlements, usage descriptions and SDKs from the final binary.
- [ ] Request permissions in context, with feature-specific explanations. Support denial, limited access and revocation without crashing or repeatedly nagging users.
- [ ] Prefer system photo/file pickers, foreground/coarse location, and scoped APIs instead of broad media, storage or background permissions. Request restricted access only with valid core use cases and declarations.
- [ ] Audit camera, microphone, notifications, contacts, location, health, Bluetooth, accessibility, SMS/call logs, full-screen intents, background services and other restricted permissions. Obtain approvals where required.
- [ ] Clearly indicate active recording; do not perform undisclosed audio/video/screen recording or tracking. Do not bypass platform privacy controls.
- [ ] Do not require notifications or unrelated device access for basic app functionality.
- [ ] Inspect the merged AndroidManifest.xml, iOS Info.plist, entitlements and privacy manifests in the release artifact, not just the source manifests in `composeApp/src/androidMain` and `iosApp/`. Library manifests can add permissions during the merge.

## 6. Health, fitness, nutrition and AI features

**Apply only when the relevant feature is included.**

- [ ] Complete Google Play health-app declaration accurately; provide any required medical regulatory evidence. Apply Apple health/medical and HealthKit policies and Google Health Connect requirements where relevant.
- [ ] Clearly distinguish wellness features from diagnosis or treatment. Provide appropriate non-medical disclaimers and advise professional consultation where needed. A disclaimer does not cure unsafe or unsupported medical functionality.
- [ ] For calorie-photo recognition, label nutrition/portion values as estimates, show assumptions, allow editing, and calculate against validated nutrition data. Do not imply exact calories or medical accuracy without evidence.
- [ ] For fitness plans, use validated safe rules, appropriate limitations and warnings. Do not provide unsupported health claims or high-risk automated medical decisions.
- [ ] Protect health data; do not sell it or repurpose it for advertising or other prohibited uses. Request only health data needed by the feature and comply with platform-specific storage and sharing restrictions.
- [ ] For generative AI apps in Google Play policy scope, prevent prohibited generated content and provide an in-app report/flag mechanism for AI outputs. Review AI safety and moderation on both platforms.
- [ ] For on-device AI, document model license, benchmark accuracy, verify downloaded model integrity, support cancellation and low-memory fallback. Disclose download size and connectivity needs before a large download.
- [ ] Use only downloaded data/model weights allowed under platform policies; do not use model download or OTA updates to introduce prohibited executable code or unreviewed material functionality.

## 7. Children, age ratings and regulated features

- [ ] Complete honest age rating, target audience and content questionnaires; include UGC, chat, ads, AI and sensitive content when applicable.
- [ ] Implement age screening/assurance only as required by actual audience, features, laws and store policies. Do not encourage false ages or use arbitrary DOB collection for all apps.
- [ ] If children are in scope, meet Apple Kids Category rules (when applicable), Google Families policy, consent and applicable privacy obligations. Audit advertising/analytics SDK eligibility and content access.
- [ ] For financial services, gambling, crypto, medical devices, VPN, dating, news and other regulated categories, perform a separate policy/legal review, obtain required licenses and file applicable declarations.

## 8. App quality and user experience

- [ ] Submit complete, useful functionality; no placeholder screens, dead links, fake data presented as real, unfinished buttons, debug menus or development credentials.
- [ ] Do not ship a thin website wrapper, copycat, or mass-produced near-identical app without genuine independent value. Verify ownership/licensing for all brand assets, content, fonts, music and models.
- [ ] Support accessible layouts, screen readers, scalable text, contrast, keyboard/focus where appropriate, safe areas, supported device sizes and orientation behavior.
- [ ] Handle first launch, empty/error/loading states, poor connectivity, offline mode, permission denial, app resume, low memory and backend downtime.
- [ ] Use platform review-prompt APIs when asking for ratings; do not buy, gate, manipulate or incentivize ratings/reviews.
- [ ] Ads, if present, must be clearly distinguishable, dismissible as required, age-appropriate and not deceptively placed; check consent and SDK policy compliance.

## 9. Store metadata and declarations

- [ ] App name, description, screenshots, preview videos and category must reflect actual released functionality. No misleading claims, unsupported medical promises, unauthorized trademarks or false rankings.
- [ ] Disclose paid features and subscription requirements where relevant. Provide valid privacy, support, terms and deletion URLs as applicable.
- [ ] Complete required App Store Connect and Play Console forms: privacy/data safety, content rating, target audience, ads, app access, health, permissions, regional trader/legal status, export compliance and other feature-specific declarations.
- [ ] Verify developer identity, applicable distribution agreements, tax/banking setup for paid apps, geographic availability and intellectual property rights.

## 10. Kotlin Multiplatform release requirements

- [ ] Use supported Kotlin, Compose Multiplatform, Android Gradle Plugin, native dependencies, iOS SDK/Xcode and Android target API meeting current store deadlines. Check live requirements before every submission rather than relying on pinned policy numbers.
- [ ] Use release builds from `apps-release.yml` (Gradle `bundleRelease` for Android, Xcode archive for iOS) with correct bundle identifier/package name, signing, version and monotonically increasing build number/versionCode. Keep development and production environments separate.
- [ ] Include valid Apple privacy manifests (`PrivacyInfo.xcprivacy` in `iosApp/`) and approved reasons for required-reason APIs, including those used by the Kotlin/Native runtime and linked frameworks; verify signatures/manifests for SDKs that require them.
- [ ] Verify Android App Bundle, Play App Signing, R8 minification rules, supported billing library version, 64-bit and applicable 16 KB memory-page compatibility including all native libraries.
- [ ] Do not rely on debug builds, emulators or simulators for native billing, permissions or on-device AI validation. Test actual signed release candidates on physical iOS and Android devices.
- [ ] Do not download or execute code after review. Change behavior after approval only through server data and disclosed feature flags; never introduce undisclosed core features.
- [ ] Remove secrets, test endpoints, debug certificates and unsafe network exceptions from release builds. Check the generated BuildKonfig values in the release artifact. Run dependency and artifact scans.

## 11. Reviewer access and submission readiness

- [ ] Provide a stable reviewer account or complete demo mode for gated features. Supply valid access instructions, authentication codes or a safe review-access mechanism, sample QR codes and required hardware/resources if relevant. Never expose real customer data or create a production admin backdoor.
- [ ] Keep review backend and external services available throughout review. Provide instructions for location-restricted features and any optional model downloads; make core features reviewable.
- [ ] Include review notes explaining business model, purchase classification, account deletion, UGC moderation, AI functionality, sensitive permissions and any special eligibility/exception.
- [ ] For affected new Google Play personal developer accounts, satisfy the current closed-testing requirements before applying for production access. Check Play Console for the specific account.
- [ ] Run TestFlight and Google Play internal/closed testing as appropriate, validate store sandbox billing and check pre-launch reports. Resolve release-blocking crashes, ANRs, accessibility and policy findings.

## 12. Mandatory release gate and evidence

Create or update `APP_STORE_COMPLIANCE_REPORT.md` for each release with the following:

| Check area | Status | Evidence / test | Owner |
| --- | --- | --- | --- |
| Feature applicability and current policy review | UNVERIFIED | Policy URLs + date | Product |
| Privacy, consent and data deletion | UNVERIFIED | Data map + E2E tests | Engineering |
| Authentication and permissions | UNVERIFIED | Device tests + artifact audit | Engineering |
| UGC / AI safety / age protection | UNVERIFIED | Moderation and safety tests | Product / QA |
| Payments and subscription lifecycle | UNVERIFIED | Store test evidence | Engineering / QA |
| Release artifact and device compatibility | UNVERIFIED | Signed build + CI results | Engineering |
| Store forms, metadata and reviewer access | UNVERIFIED | Console screenshots or records | Release owner |

- MUST test clean install, onboarding, denied permissions, account deletion, purchases and restorations, applicable reporting/blocking, offline behavior, app upgrade and accessibility.
- MUST enforce existing code standards in CI, including coverage, lint, type checks, security scans and end-to-end tests. Automated checks supplement manual policy review; they cannot certify store approval.
- MUST block submission if any applicable item is FAIL or UNVERIFIED. N/A requires a reason. Record signed build identifiers and reviewer instructions; require release-owner sign-off.
- MUST record rejection reasons, fix underlying implementation and add regression tests before resubmitting. Never repeatedly submit unchanged rejected builds.

## Official references (recheck on every release)

### Apple
- App Review Guidelines (especially 1.2, 2.1, 3.1, 4.8, 5.1): https://developer.apple.com/app-store/review/guidelines/
- Account deletion: https://developer.apple.com/support/offering-account-deletion-in-your-app/
- Privacy disclosures: https://developer.apple.com/app-store/app-privacy-details/
- Privacy and tracking: https://developer.apple.com/app-store/user-privacy-and-data-use/
- SDK requirements: https://developer.apple.com/support/third-party-SDK-requirements/
- Health and fitness: https://developer.apple.com/health-fitness/
- Reviewer information: https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review/
- Upcoming requirements: https://developer.apple.com/news/upcoming-requirements/
- StoreKit: https://developer.apple.com/documentation/storekit

### Google Play
- Developer Program Policy: https://support.google.com/googleplay/android-developer/answer/18265346
- Payments: https://support.google.com/googleplay/android-developer/answer/9858738
- Subscriptions: https://support.google.com/googleplay/android-developer/answer/9900533
- UGC: https://support.google.com/googleplay/android-developer/answer/9876937
- User data: https://support.google.com/googleplay/android-developer/answer/10144311
- Account deletion: https://support.google.com/googleplay/android-developer/answer/13327111
- Data safety: https://support.google.com/googleplay/android-developer/answer/10787469
- AI-generated content: https://support.google.com/googleplay/android-developer/answer/13985936
- Child safety standards: https://support.google.com/googleplay/android-developer/answer/14747720
- Health content: https://support.google.com/googleplay/android-developer/answer/16679511
- Target API: https://support.google.com/googleplay/android-developer/answer/11926878
- New personal-account testing: https://support.google.com/googleplay/android-developer/answer/14151465
- App review preparation: https://support.google.com/googleplay/android-developer/answer/9859455
- Billing integration: https://developer.android.com/google/play/billing/integrate
- Android 16 KB pages: https://developer.android.com/guide/practices/page-sizes
