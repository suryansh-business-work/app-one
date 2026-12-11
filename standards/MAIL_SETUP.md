# Mailbox Setup (Mailflare)

Team mailboxes on a project domain (`hello@`, `support@`, `postmaster@`) run on self-hosted [Mailflare](https://github.com/hieunc229/mailflare) at `mail.<domain>`, with a Postfix relay that DKIM-signs outgoing mail. Email that an app sends to its users (password resets, receipts, marketing) is not covered here: it goes through Postal per [Email](EMAIL.md).

## Architecture

| Part | What it does | Where |
| --- | --- | --- |
| Mailflare | Web mail UI and admin, and inbound SMTP on port 25 | `mailflare` container; UI on `127.0.0.1:3000`, port 25 public |
| Postfix relay (`boky/postfix`) | Signs outgoing mail with DKIM (selector `mail`) and delivers it to the recipient's MX | `postfix` container, private `mail` network only |
| Nginx | Terminates TLS for `mail.<domain>` and proxies to Mailflare | Host Nginx, Let's Encrypt certificate per [SSL/TLS Certificates](SSL.md) |

- Keep the stack in the project's `deploy/docker-compose.yml` and deploy it only through GitHub Actions per [CI/CD](CI_CD.md). Never edit the server by hand.
- Generate `mailflare.env` on the server on first deploy (mode 600). It holds `APP_URL=https://mail.<domain>`, `TRUST_PROXY=1`, `SMTP_INBOUND_PORT=25`, `MAIL_HOSTNAME=mail.<domain>`, `SMTP_URL=smtp://postfix:587` and a random `MCP_ENCRYPTION_KEY`. Never commit it.
- Set `ALLOWED_SENDER_DOMAINS=<domain>`, `POSTFIX_myhostname=mail.<domain>`, `DKIM_AUTOGENERATE=true` and `DKIM_SELECTOR=mail` on the relay.
- Set `SMTP_TLS_REJECT_UNAUTHORIZED=false` on Mailflare in `docker-compose.yml` (not in `mailflare.env`, which is written only on first deploy). The relay's STARTTLS certificate is self-signed; without this, Mailflare drops the connection after STARTTLS and sends nothing (Postfix logs `SSL_accept error ... lost connection after STARTTLS`). It is safe only because the relay is on the private `mail` network and publishes no port.
- Keep three named volumes: `mailflare-data` (mailboxes and accounts), `dkim-keys` (the DKIM private key) and the certificate directory. Back up `mailflare-data` daily. Never delete `dkim-keys`: a new key breaks DKIM until the DNS record is updated.
- Open ports 22, 80, 443 and 25 in the firewall (`ufw`). Choose a VPS provider that allows outbound port 25 and lets you set reverse DNS.

## First-run setup

Mailflare's `/setup` wizard is public until the primary admin exists, and the first person to finish it becomes that admin. Before the admin exists, `/login` redirects to `/setup` (307), and `/api/auth/register` answers 400. Once the admin exists, both `/setup` and `/api/auth/register` refuse new admins (`/api/auth/register` answers 403).

1. Deploy, then open `https://mail.<domain>/setup` **immediately**: an unfinished wizard can be claimed by anyone.
2. **System:** accept the defaults.
3. **Domain:** enter the bare domain, for example `dashapp.cloud`. Never enter `https://` or a path: the server rejects it (400) and the wizard only shows "Domain setup failed". Leave **Skip DNS setup** off. Without Cloudflare credentials (`CF_TOKEN`), Mailflare already treats the domain as manually managed and changes no DNS; Skip DNS setup would instead save the domain with receiving turned off (`receivingProvider: none`), which disables features such as DMARC reports.
4. **Account:** create the primary admin with a team-owned address and a password from the password manager. Turn on two-factor authentication if offered.
5. Add every other user from **Admin → Accounts**. There is no public sign-up.
6. Create an MCP key in Mailflare for agents, store it in the secret store as `MAILFLARE_MCP_KEY`, and register it per [MCP](MCP.md).

## DNS records

Create these records at the DNS host for the domain (Hostinger hPanel for `dashapp.cloud`). Manage them in Terraform or the portal's DNS plan where the provider allows it, per [Integrations](INTEGRATIONS.md).

| Type | Name | Value | Notes |
| --- | --- | --- | --- |
| A | `mail` | VPS IPv4 | Already needed for the certificate |
| MX | `@` | `mail.<domain>`, priority 10 | Delete any null MX (`0 .`) |
| TXT | `@` | `v=spf1 mx a:mail.<domain> -all` | Exactly one SPF record. Add other senders (Postal, Google) with `include:` in the same record |
| TXT | `mail._domainkey` | `v=DKIM1; k=rsa; p=…` from the relay (below) | Paste as one line; the DNS host splits long values |
| TXT | `_dmarc` | `v=DMARC1; p=quarantine; rua=mailto:postmaster@<domain>` | Use `p=none` first if other services already send as the domain, and tighten once reports are clean, per [Email](EMAIL.md) |
| CAA | `@` | `0 issue "letsencrypt.org"` | Per [SSL/TLS Certificates](SSL.md) |
| PTR | VPS IP | `mail.<domain>` | Set by the VPS provider (Hostinger: hPanel or support), not in the domain's DNS |

- New domains often come with "no mail" defaults: a null MX (`0 .`), `v=spf1 -all` and `_dmarc` `p=reject`. Replace all three, or mail is refused and nothing you send is accepted.
- After saving, reload the DNS page and check every record again. Some providers (Hostinger) drop the TXT records when an MX record is edited.
- Read the DKIM public key from the relay with `docker compose exec postfix cat /var/lib/rspamd/dkim/<domain>.mail.txt`, run by a deploy step or a read-only check, never by editing the server.
- Use a TTL of 3600 or less while setting up so mistakes clear quickly.

## Verification

Before announcing a mailbox, confirm each item:

- [ ] `dig +short MX <domain> @8.8.8.8`, `dig +short TXT <domain> @8.8.8.8`, `dig +short TXT mail._domainkey.<domain> @8.8.8.8` and `dig +short TXT _dmarc.<domain> @8.8.8.8` return the new values. Other resolvers (1.1.1.1) can show old values until the old TTL expires.
- [ ] `dig +short -x <VPS IP>` returns `mail.<domain>.`
- [ ] Mailflare's domain page shows every DNS check as passing.
- [ ] A test message to a Gmail address arrives in the inbox, and **Show original** reports `SPF: PASS`, `DKIM: PASS` and `DMARC: PASS`.
- [ ] A message from Gmail to the new mailbox arrives.
- [ ] [mail-tester.com](https://www.mail-tester.com/) scores 9/10 or higher.
- [ ] The production sanity suite (`deploy/tests/sanity.sh`) passes: login reachable, `/setup` reachable, register refuses an empty request, HTTP redirects to HTTPS, the certificate is valid for more than 14 days, TLS 1.1 is refused and SMTP on port 25 answers.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| "Domain setup failed" in the wizard | `https://` or a path in the domain field (the API answers 400 with a field error the wizard does not show) | Enter the bare domain, for example `dashapp.cloud`, with **Skip DNS setup** off |
| `/login` redirects to `/setup` | No primary admin yet | Finish the wizard now |
| `/setup` returns 404 | Nginx blocks it (an old config) | Deploy the current Nginx config; `/setup` must stay reachable |
| Register returns 403 | The primary admin exists | Expected; add users from **Admin → Accounts** |
| Mail lands in spam | Missing PTR or DKIM, or `p=none` with failing alignment | Check the verification list; request the PTR record |
| Mail to the domain bounces | Null MX or the MX record points elsewhere | Fix the MX record; confirm port 25 is open |
| DKIM fails after a rebuild | The `dkim-keys` volume was recreated | Publish the new key from the relay in `mail._domainkey` |

Resetting Mailflare (removing `mailflare-data`) deletes every mailbox and account. Do it only with the owner's written approval, keep `dkim-keys`, and finish `/setup` straight after.

## Current deployment: dashapp.cloud

| Item | Value |
| --- | --- |
| Web mail | https://mail.dashapp.cloud |
| Server | Hostinger VPS 148.135.136.107, stack in `/opt/dashapp` |
| MX | `mail.dashapp.cloud`, priority 10 |
| SPF | `v=spf1 mx a:mail.dashapp.cloud -all` |
| DKIM | `mail._domainkey`, key from the `dkim-keys` volume |
| DMARC | `v=DMARC1; p=quarantine; rua=mailto:postmaster@dashapp.cloud` |
| PTR | `148.135.136.107 → mail.dashapp.cloud` (requested from Hostinger) |
| Code | [apps/dashapp/deploy](../apps/dashapp/deploy) and [apps/dashapp/README.md](../apps/dashapp/README.md) |
