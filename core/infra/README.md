# Tools on the server: Redis and SonarQube

Two tools next to DashApp on its server, in a Docker project of their own (`dashapp-infra`, `/opt/dashapp-infra`). Stopping or losing them never stops DashApp.

| Address | What | Sign-in |
| --- | --- | --- |
| https://redis.dashapp.cloud | Redis Commander: look into the cache | `dashapp` + `REDIS_UI_PASSWORD` (Nginx) |
| https://sonarqube.dashapp.cloud | Code quality of this repo, filled by the `sonar` job of the CI | `admin` + `SONAR_ADMIN_PASSWORD` |
| `redis:6379` on the Docker network `dashapp_platform` | The cache itself, for the portals only; no port is open to the internet | `REDIS_PASSWORD` |

- Redis is a cache and nothing else: 256 MB, the least used entries go first, nothing is kept on disk. The portals work without it.
- SonarQube has limits on memory and CPU and is the first thing the kernel stops when memory runs out.
- Passwords are made by `setup.sh` on the server and live only in `/opt/dashapp-infra/.env` (mode 600). CI has `SONAR_HOST_URL` and `SONAR_TOKEN` as GitHub secrets.
- Certificate: `infra.dashapp.cloud`, renewed by `certbot.timer` like the others and checked by `.github/workflows/certificates.yml`.

## Set up or change

Copy this folder to `/opt/dashapp-infra` and run `bash setup.sh` there. It can run again at any time: it keeps the passwords and changes only what is different.

## Remove

`docker compose down` in `/opt/dashapp-infra` (add `-v` to delete SonarQube's data too), then remove `/etc/nginx/sites-enabled/dashapp-infra.conf` and reload Nginx.
