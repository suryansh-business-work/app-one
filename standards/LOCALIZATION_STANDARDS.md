# Localization & Internationalization Standards

Version 1.0 | Applies to Android, iOS, web, backend and store listings.

## 1. Mandatory architecture

- Internationalize every user-facing surface from the first feature. Use stable translation keys and version-controlled locale resources.
- Use i18next/react-i18next with expo-localization for Expo apps, or an equivalent approved implementation. Use Tamagui theme tokens and locale-aware layouts.
- Respect supported device and OS per-app language preferences. Provide a persistent in-app language selector that works without login.
- Resolve keys using server translations first, then bundled resources for the same locale. Use English as the fallback language unless the project specifies another. Update the bundle, server seed, shipped keys and copy revision together.
- English (`en`) and Hindi (`hi`) are the proposed baseline for India-facing apps. Record actual launch languages and regional variants in the locale register. Advertise only supported locales.

## 2. Translation coverage

- Translate onboarding, navigation, forms, validation, errors, empty/loading/offline states, accessibility labels, notifications, emails, SMS, help and support.
- Localize subscription and paywall copy, trial and renewal terms, cancellation instructions, user-generated content reporting and blocking flows, permission explanations, consent, privacy and account deletion.
- Provide accurate translations of legal notices, terms and privacy policies where required. Obtain qualified human/legal review of material translations. Record document version and locale for consent where applicable.
- Localize App Store and Google Play listings, descriptions, screenshots and release notes for advertised locales where supported. Configure native permission strings and platform-specific localized resources.
- Preserve original user-generated content. Translate it on user request, label machine translations and keep the original available. Send private content to an external translation service only with the required authorization, disclosure and safeguards.

## 3. Formatting and backend

- Use Intl/ICU or an equivalent for dates, times, time zones, numbers, plurals, currencies and measurements. Display the actual transaction currency and make any conversion explicit. Display store-provided localized subscription prices.
- On MUI surfaces, use MUI X Core pickers with `date-fns` and honor admin-configured time zones and formats.
- Support Unicode, appropriate fonts, text expansion and right-to-left (RTL) layouts for locales that require them. Avoid concatenated sentences and text embedded in images.
- Return stable GraphQL error codes and safe parameters for client-side translation. Localize server-generated communications using the recipient's selected locale and a deterministic fallback. Store canonical data independently of display language.
- Bundle essential translations offline. Switching between supported bundled locales must work without network access or a paid translation API.

## 4. Quality gates

- Require complete keys, valid interpolation and plural syntax, and resolved placeholders for every supported locale. Fail CI for missing keys, invalid translation resources or newly hardcoded user-facing strings. Document exceptions for brand names and similar non-translatable content.
- Test language switching, persistence, fallback, locale formatting, accessibility, long strings, small screens (320 CSS px on web) and RTL where supported. Verify native dialogs, purchase flows and critical legal and consent text on Android and iOS.
- AI-assisted translation is permitted. Require qualified human review of terminology and meaning for legal, payment, health, safety and other high-impact content.
- Maintain a locale register with supported languages and variants, translation owner, review status and store metadata status. Block release for missing, broken or unverified mandatory localization in any advertised locale. Record evidence and reasons for inapplicable items in the release compliance report.
