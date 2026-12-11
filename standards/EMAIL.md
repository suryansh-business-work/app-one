# Email

Every project sends email through self-hosted [Postal](https://github.com/postalserver/postal) on a VPS. Do not add another email provider or SDK (SendGrid, SES, Mailgun, Gmail SMTP) without an approved ADR. [Postal documentation](https://docs.postalserver.io/)

This standard covers email that apps send. Team mailboxes on a project domain, where people read and reply to mail, are set up per [Mailbox Setup](MAIL_SETUP.md).

## Postal server

- Run Postal on a dedicated VPS with the official Docker-based install. Define the VPS, firewall and DNS records in Terraform per [Operations](OPERATIONS.md).
- Choose a VPS provider that allows outbound port 25 and lets you set reverse DNS (PTR). Set the PTR record of each sending IP to the Postal hostname.
- Serve the Postal web UI and API over HTTPS only. Restrict the web UI by IP allowlist or VPN, require strong unique admin passwords, and keep admin accounts personal.
- Back up the Postal database daily, monitor disk, queue size and delivery failures, and apply Postal and OS security updates monthly. Include Postal in the runbooks and restore drills in [Reliability and Incident Response](INCIDENT_RESPONSE.md).

## Project setup

- Create a separate Postal organization for each project, and separate mail servers for production and staging.
- Put staging and development mail servers in Postal **Development** mode so messages are held and never reach real recipients. Only the production mail server runs in **Live** mode.
- Use separate mail servers, or at least separate IP pools, for transactional and marketing email so marketing reputation cannot block login and receipt emails.
- Create one API credential per environment and service. Store it in the secret store and inject it at runtime as `POSTAL_API_URL` and `POSTAL_API_KEY`, registered in the environment registry per [Environment](ENVIRONMENT.md). Rotate credentials per [Security](SECURITY.md).

## Domain and deliverability

- Send from a project subdomain (for example, `mail.example.com` for transactional and `news.example.com` for marketing) to protect the main domain's reputation.
- Configure and verify the SPF, DKIM, return-path and MX records that Postal generates for each sending domain. Publish DMARC, starting at `p=none` with reporting, and move to `p=quarantine` or `p=reject` once reports are clean.
- Warm up new IPs gradually over several weeks, starting with the most engaged recipients.
- Check new domains and IPs against major blocklists before launch, and monitor them afterward. Target a bounce rate under 2% and a complaint rate under 0.1%.

## Sending

- Send from the server only, through the Postal HTTP API (`/api/v1/send/message`). Use SMTP (an SMTP credential from Postal, port 587 or 465 with TLS, configured as POSTAL_SMTP_* variables) only for software that cannot call the API. Never send email from the website or apps directly.
- Wrap Postal in a single email module in `server/` that exposes typed functions per email (`sendPasswordReset`, `sendReceipt`). Do not call Postal from feature code.
- Queue every send as a background job with bounded retries and an idempotency key, so retries and duplicate events never send twice. Follow [API reliability](API_RELIABILITY.md).
- Render emails from version-controlled templates with a plain-text part. Localize them in the recipient's selected locale per [Localization](LOCALIZATION_STANDARDS.md), and test rendering in major clients and dark mode.
- Keep personal data out of subject lines, tags and logs. Never put passwords or long-lived tokens in emails; use short-lived, single-use links.

## Webhooks and suppression

- Receive Postal webhooks for delivered, bounced, held and failed messages, and for link clicks if tracking is enabled. Verify the webhook signature and process events idempotently.
- Add hard bounces and spam complaints to a suppression list, and check it before every send.
- Store message ID, template, status and timestamps for each send so support can answer "did the email arrive?" without reading content.

## Marketing email

Send marketing email only to recipients with valid consent per [Privacy Compliance](PRIVACY_COMPLIANCE.md). Include a one-click unsubscribe link and `List-Unsubscribe` / `List-Unsubscribe-Post` headers in every marketing email, and the sender's physical address where the law requires it. Apply opt-outs immediately, including to queued sends.

## Verify

Test each email template end to end against the staging mail server in Development mode: correct recipient, locale, links, plain-text part, idempotent retry and suppression. Before launch, confirm SPF, DKIM and DMARC pass using a mail-tester tool, and that a production test email reaches the inbox at Gmail and Outlook.
