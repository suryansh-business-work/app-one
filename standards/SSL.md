# SSL/TLS Certificates

Every public hostname (website, web app, portals, API, Postal and other services on a VPS) serves HTTPS with a free Let's Encrypt certificate issued and renewed by [Certbot](https://certbot.eff.org/). Do not buy certificates or upload hand-made ones without an approved ADR. [Let's Encrypt documentation](https://letsencrypt.org/docs/)

## Installation

- Install Certbot with the method the Certbot site recommends for the server's OS (currently snap on Ubuntu/Debian), not an outdated OS package. Install it through the server provisioning scripts so every VPS is configured the same way, per [Operations](OPERATIONS.md).
- Run Nginx (or the project's reverse proxy) in front of every application. Application servers (Rust APIs, containers) listen only on localhost or the private Docker network, and the proxy terminates TLS.
- Use one ACME client per hostname. If a component manages its own certificates (for example, Postal's bundled Caddy), do not also issue that hostname with Certbot.

## Issuing certificates

| Case | Method |
| --- | --- |
| Single hostname or a few hostnames on one server | `certbot --nginx -d example.com -d www.example.com` (HTTP-01 challenge) |
| Proxy managed separately from Certbot | `certbot certonly --webroot -w /var/www/certbot -d api.example.com` |
| Wildcard (`*.example.com`) or a server not reachable on port 80 | `certbot certonly --dns-<provider>` with the DNS plugin (DNS-01 challenge) and a DNS API token limited to the domain's TXT records |

- Use ECDSA keys (`--key-type ecdsa`, the default in current Certbot).
- Register with a team mailbox (`--email ops@…`), never a personal address.
- Test new setups against the Let's Encrypt staging environment (`--test-cert`) first to avoid production rate limits, then issue the real certificate.
- Keep port 80 open for HTTP-01 challenges and redirect all other HTTP traffic to HTTPS.
- Add a CAA DNS record (`example.com. CAA 0 issue "letsencrypt.org"`) so no other certificate authority can issue for the domain. Manage DNS records in Terraform.

## Renewal

- Rely on Certbot's automatic renewal (the systemd timer or cron job installed with Certbot). Never renew by hand.
- Add a deploy hook that reloads the proxy after renewal, for example `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh` running `systemctl reload nginx`. Restart other services that read the certificate files directly.
- Run `certbot renew --dry-run` after setup and after every server or proxy change.
- Let's Encrypt is shortening certificate lifetimes and no longer sends expiry emails. Monitor every public hostname's certificate expiry externally, and alert when fewer than 14 days remain or renewal fails, per [Observability](OBSERVABILITY.md).

## TLS configuration

- Allow TLS 1.2 and 1.3 only, with the Mozilla "Intermediate" server configuration for cipher suites. Disable TLS 1.0, 1.1 and SSL.
- Send HSTS (`Strict-Transport-Security: max-age=31536000; includeSubDomains`) once every subdomain serves HTTPS. Add `preload` only after confirming every subdomain will always support HTTPS.
- Enable HTTP/2 (and HTTP/3 where the proxy supports it). Redirect HTTP to HTTPS with a 301, except the `/.well-known/acme-challenge/` path.
- Do not configure OCSP stapling for Let's Encrypt certificates; Let's Encrypt no longer runs OCSP.
- Use valid certificates in staging as well. Never disable certificate verification in clients, scripts or server-to-server calls.

## Keys and access

- Keep `/etc/letsencrypt` readable only by root, and give services access through group permissions or the proxy rather than copying private keys.
- Never commit private keys or certificates to Git, and never copy them to developer machines.
- Back up `/etc/letsencrypt` with the server backups, or rely on reissuing. Revoke and reissue a certificate immediately if its private key may have leaked (`certbot revoke`, then issue again), and follow [Reliability and Incident Response](INCIDENT_RESPONSE.md).

## Multiple servers and load balancers

When several servers serve the same hostname, terminate TLS at the load balancer or a single proxy tier, or use DNS-01 on one host and distribute certificates through the secret store. Do not run HTTP-01 on several servers for the same hostname.

## Mobile apps

Do not pin a Let's Encrypt leaf certificate in mobile apps: it changes at every renewal. If certificate pinning is required per [Security](SECURITY.md), pin the public keys of the intermediate and a backup key, and ship a pin-rotation plan before the pinned keys change.

## Verify

Before launch and after each TLS change, confirm an A or A+ grade on SSL Labs (or equivalent results from `testssl.sh`), a successful `certbot renew --dry-run`, the HTTP-to-HTTPS redirect, HSTS, the CAA record, and an active expiry alert for every hostname.
