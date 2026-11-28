# Deploying to Dokploy

Production: **https://agora-hack.razifauzi.com** — Dokploy on an x86_64 VPS, Cloudflare proxy in front,
Dokploy's Traefik terminating TLS with Let's Encrypt, auto-deploy from GitHub
`razifauzi/pothole-dashboard` branch `main`.

```
ESP Mosaico / browser ──HTTPS──▶ Cloudflare (proxy, SSL Full (strict))
                                   ──HTTPS──▶ Traefik (Dokploy, Let's Encrypt cert)
                                                ──HTTP──▶ app:3000 (dokploy-network)
                                                            ├─ volume photos → /data/photos
                                                            └─ Postgres 18 + PostGIS 3.6
                                                               (a) Dokploy Postgres service (default)
                                                               (b) pothole-db in this stack (profile "bundled")
```

Files involved: `Dockerfile`, `docker-compose.yml`, `.env.production.example`.
On every start the container runs `prisma migrate deploy`, then the server. Health: `GET /api/health`.

## 1. Prerequisites

- Dokploy installed on the VPS, with the GitHub provider connected (Dokploy → Settings → Git → GitHub)
  and access granted to `razifauzi/pothole-dashboard`.
- An S3-compatible backup destination added in Dokploy → Settings → S3 Destinations (needed in section 8).
- The domain `razifauzi.com` on Cloudflare.
- At least 2 GB RAM free for the build (Vite + `npm ci`). On a 1–2 GB VPS add swap first.

## 2. Database

Pick **one** option. (a) is the default.

### 2.1 Option (a): existing Dokploy Postgres 18 service, switched to PostGIS

1. Back it up first: open the Postgres service → **Backups** → run a manual backup (or `pg_dumpall` from its terminal).
2. **General → Docker Image**: replace `postgres:18` with `postgis/postgis:18-3.6` → **Save** → **Redeploy**.
   Do not change its volume/mount: `postgis/postgis:18-3.6` is built on the official `postgres:18` image and uses the same data directory, so existing databases stay.
3. Open the service's terminal (**Docker Terminal**, shell `sh`) and check the server came back with your data:
   ```sh
   psql -U "$POSTGRES_USER" -c 'SELECT version();' -c '\l'
   ```
   Expected: `PostgreSQL 18.x` and your existing databases listed.
4. Create the app database and prove PostGIS is available (the app's first migration also runs `CREATE EXTENSION IF NOT EXISTS postgis`):
   ```sh
   psql -U "$POSTGRES_USER" -c 'CREATE DATABASE pothole;'
   psql -U "$POSTGRES_USER" -d pothole -c 'CREATE EXTENSION IF NOT EXISTS postgis;' -c 'SELECT postgis_lib_version();'
   ```
   Expected: `CREATE DATABASE`, `CREATE EXTENSION`, and `3.6.x`.
5. Note the **Internal Host** and credentials from the service's **Internal Credentials** box. The app's URL is:
   `DATABASE_URL=postgresql://<user>:<password>@<internal-host>:5432/pothole`
   The app reaches it over `dokploy-network`, which `docker-compose.yml` already joins.
   If the password contains `@ : / ? # %`, URL-encode it (or rotate it to a hex password).

### 2.2 Option (b): bundled PostGIS inside this compose stack

Add these to the service environment (section 3.2) instead of the option (a) `DATABASE_URL`:
```
COMPOSE_PROFILES=bundled
POSTGRES_PASSWORD=<openssl rand -hex 24>
DATABASE_URL=postgresql://pothole:<same password>@pothole-db:5432/pothole
```
Docker Compose reads `COMPOSE_PROFILES` from the `.env` file Dokploy writes, so `pothole-db` starts with the app,
stores data in the named volume `<appName>_pgdata` (mounted at `/var/lib/postgresql`, the Postgres 18 layout) and
the app waits for its healthcheck. The database is never exposed outside the stack.

## 3. Create the Compose service

### 3.1 Service

1. Dokploy → your project → **Create Service → Compose**. Name: `pothole`. Compose type: **Docker Compose**.
2. **General → Provider: GitHub**. Repository `razifauzi/pothole-dashboard`, branch `main`, Compose path `./docker-compose.yml`. **Save**.
3. Keep **Autodeploy** on (every push to `main` redeploys).
4. Leave **Isolated Deployments** off: option (a) needs the app on the shared `dokploy-network`.

### 3.2 Environment

**Environment** tab: paste `.env.production.example` and replace every `CHANGE_ME`. Generate secrets on any machine with
`openssl rand -hex 32`. Required now: `DATABASE_URL`. Set the rest now as well, so later releases need no edits:
`JWT_SECRET`, `COOKIE_SECURE=true`, `AI_PROVIDER=openai`, `AI_MODEL=gpt-5.4-nano`, `AI_API_KEY`,
`PUBLIC_URL=https://agora-hack.razifauzi.com`, `TRUST_PROXY=1`. **Save.**

Dokploy writes these to `.env` next to `docker-compose.yml`; `env_file` hands all of them to the app.
`PHOTO_DIR` and `WEB_DIST_DIR` are forced by `docker-compose.yml`. Changing a variable needs a **Redeploy**.
Never put real values in git.

### 3.3 Domain and HTTPS

**Domains → Add Domain**: Host `agora-hack.razifauzi.com`, Path `/`, Service Name `app`, Container Port `3000`,
**HTTPS on**, Certificate Provider **Let's Encrypt**. **Save**. **Preview Compose** must now show `traefik.*` labels on `app`.
There are no host ports: Traefik reaches the container over `dokploy-network`.

### 3.4 Cloudflare DNS and SSL

Let's Encrypt validates with HTTP-01 on port 80, and Full (strict) needs a valid origin certificate. So the first
certificate is issued with the proxy off:

1. Cloudflare → DNS: `A agora-hack → <VPS IPv4>`, proxy status **DNS only** (grey cloud) for now.
2. Deploy (section 4). Within a minute of the app turning healthy,
   `curl -sI https://agora-hack.razifauzi.com/api/health` must answer `HTTP/2 200` with a valid certificate
   (no `-k`). `curl -v` shows `issuer: C=US; O=Let's Encrypt`.
3. Switch the record to **Proxied** (orange cloud).
4. Cloudflare → SSL/TLS → Overview: encryption mode **Full (strict)**.
5. Renewals (every ~60 days) also use HTTP-01 through Cloudflare. Cloudflare must forward `http://…/.well-known/acme-challenge/*`
   to the origin on port 80 instead of redirecting it: leave **Always Use HTTPS** off for this hostname (Traefik already
   redirects HTTP to HTTPS), or add a Configuration Rule for that path that turns it off.

**Alternative: Cloudflare Origin CA certificate.** Instead of Let's Encrypt you can keep the record proxied from the
start: Cloudflare → SSL/TLS → Origin Server → **Create Certificate** (hostname `agora-hack.razifauzi.com`, up to
15 years), add the certificate and private key in Dokploy → **Certificates**, and keep the domain's **HTTPS on** with
Certificate Provider **None** instead of Let's Encrypt (Traefik then serves the uploaded certificate by hostname). Full (strict) accepts it, no HTTP-01 challenge or
renewal is involved, but the certificate is only trusted by Cloudflare, so the origin can no longer be reached
directly with a browser-valid certificate. Use it too if Let's Encrypt renewals ever fail.

### 3.5 Real client IPs (`TRUST_PROXY`) — optional

Requests arrive as client → Cloudflare → Traefik → app. With the default `TRUST_PROXY=1` the app sees the address
Traefik reports. Traefik only keeps Cloudflare's `X-Forwarded-For` if it trusts Cloudflare's IPs; by default it
replaces it, so the app sees a Cloudflare edge IP. That is harmless for devices (they are rate-limited per device
key) but makes the per-IP login limit (Plan 3) shared by everyone using the same edge. This section is optional;
the default works without it.

To see real client IPs:
1. Dokploy → **Web Server → Traefik → Modify** (`traefik.yml`), under the `web` and `websecure` entry points add
   `forwardedHeaders: { trustedIPs: [ … ] }` with the current ranges from https://www.cloudflare.com/ips-v4 and
   https://www.cloudflare.com/ips-v6. Reload Traefik.
2. Set `TRUST_PROXY=2` (Cloudflare + Traefik) in the service environment and **Redeploy**.

Never set `TRUST_PROXY=true`: it trusts any client-supplied header. Optionally firewall ports 80/443 on the VPS to
Cloudflare's ranges so nobody can bypass the proxy.

## 4. Deploy

Click **Deploy** (or push to `main`). In **Deployments → logs**, expect the image build, then in **Logs** (app):
```
1 migration found in prisma/migrations        (first deploy; later: "No pending migrations to apply.")
All migrations have been successfully applied.
{"level":30,…,"msg":"API listening on http://localhost:3000"}
```
The container turns `healthy` after `/api/health` answers (start period 60 s). Then:
```bash
curl -s https://agora-hack.razifauzi.com/api/health
```
Expected: `{"status":"ok","db":"ok"}`.

## 5. First admin user (after Plan 3 is deployed)

Portal login arrives with Plan 3. Until then, skip this section. Once deployed:
Dokploy → `pothole` service → **Docker Terminal** → container `app` → shell `sh` (working directory `/app/server`)
and run Plan 3's user CLI directly with `tsx` (the container has no `.env`, so `npm run user:create` would fail
while that script uses `--env-file=.env`):
```sh
tsx scripts/create-user.ts --email <admin email> --name "Admin" --role ADMIN
```
It asks for the password with a hidden prompt (or reads `NEW_USER_PASSWORD` / the first line of piped stdin) and
never prints it. Then log in at https://agora-hack.razifauzi.com.

## 6. Register devices

In the same container terminal, once per ESP Mosaico device:
```sh
npm run device:create -- --name "Car 1"
```
Output: `.env not found. Continuing without it.` (expected), `Device created: <id> (Car 1)` and
`API key (shown once, store it on the device): <key>`. Store the key on the device; it cannot be shown again
(after Plan 3 an admin can rotate it in the portal). Firmware settings: base URL `https://agora-hack.razifauzi.com`,
header `X-Device-Key: <key>`. The device connects to Cloudflare's edge certificate, so the firmware needs a current
root CA bundle (not a pinned leaf certificate). Create one extra device named `Smoke Test` for section 7.

## 7. Seed initial data

Dokploy → `pothole` service → **Docker Terminal** → container `app` → shell `sh`
(working directory is `/app/server`; `npm run seed` reads the container environment — no `.env` needed):

```sh
# Minimal: creates 4 KL zones, 1 admin + 4 crew + 1 device "Car 1".
# Generated passwords and device key are printed once — copy them before closing this terminal.
npm run seed

# With explicit credentials (nothing is printed for provided passwords):
SEED_ADMIN_EMAIL=admin@agora.my \
SEED_ADMIN_PASSWORD=<strong-password> \
SEED_CREW_PASSWORD=<strong-password> \
SEED_DEVICES="Car 1,Car 2" \
  npm run seed

# With a demo dataset (~30 reports with varied statuses for a live-looking map):
npm run seed -- --demo
```

The command is **idempotent**: run it again at any time and it only reports "exists" for records that already exist.
Device keys and generated passwords are printed only on the run that creates the record — never on a repeat run.

## 9. Smoke test against the public URL

From a dev machine with the repo checked out (Git Bash):
```bash
URL=https://agora-hack.razifauzi.com
KEY='<Smoke Test key>'
curl -s "$URL/api/health"; echo
mkdir -p data
(cd server && node -e "require('sharp')({create:{width:64,height:64,channels:3,background:'#555555'}}).jpeg().toFile('../data/smoke.jpg').then(()=>console.log('jpeg ok'))")
ID=$(node -e "console.log(crypto.randomUUID())")
DATA="{\"clientReportId\":\"$ID\",\"gps\":{\"lat\":3.139,\"lng\":101.6869,\"headingDeg\":90,\"speedKmh\":30},\"accel\":{\"peakG\":2.1}}"
for i in 1 2; do
  curl -s -w ' HTTP %{http_code}\n' -H "X-Device-Key: $KEY" --form-string "data=$DATA" \
    -F "photo=@data/smoke.jpg;type=image/jpeg" "$URL/api/v1/device/reports"
done
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "X-Device-Key: wrong" "$URL/api/v1/device/heartbeat"
```
Expected: `{"status":"ok","db":"ok"}`; `… "isNewPothole":true} HTTP 201`; the same ids with `"isNewPothole":false} HTTP 200`; `401`.

With the simulator (Plan 4), keep the run small, since it creates real rows:
```bash
npm run sim -w @pothole/simulator -- --url https://agora-hack.razifauzi.com --keys "$KEY" --reports 10 --interval 1s --seed 42
```
Expected: the summary ends with `Errors         : 0`.

After Plans 3 and 5: open the site, log in as the admin, and check that the smoke potholes are on the map and list.
Reject them as `NOT_POTHOLE`, then deactivate the smoke device in the portal (or in the Postgres terminal:
`UPDATE "Device" SET active = false WHERE name = 'Smoke Test';`).

## 10. Backups

| What | Where it lives | How |
|---|---|---|
| Database, option (a) | Dokploy Postgres service | Postgres service → **Backups** → destination = your S3, database `pothole`, schedule `0 3 * * *`, keep ≥ 14. Click **Test/Run now** once and check the object appears in S3. |
| Database, option (b) | volume `<appName>_pgdata` | Prefer a logical dump: Dokploy → service → **Schedules** (cron command in container `pothole-db`): `pg_dump -U pothole -Fc pothole > /var/lib/postgresql/pothole-$(date +%u).dump` daily, then a **Volume Backup** of `<appName>_pgdata` to S3 after it (the dumps travel with the volume; 7 rolling files). A raw volume copy of a running Postgres is not guaranteed consistent; restore from the `.dump` with `pg_restore`. |
| Photos | volume `<appName>_photos` | Service → **Volume Backups** → volume `<appName>_photos`, destination S3, schedule `30 3 * * *`. |

`<appName>` is the Compose service's app name shown in Dokploy (volume names are `<appName>_<volume>`).
Run a restore drill once: restore the latest DB backup into a scratch database
(`CREATE DATABASE pothole_restore;` then `pg_restore -U <user> -d pothole_restore <file>`) and count `"Report"` rows.

Before deploying a release that contains a new Prisma migration, run a manual DB backup first (migrations only go forward).

## 11. Rollback

- **Code**: revert on `main` and push. Autodeploy builds the previous code:
  ```bash
  git revert <bad-commit-sha> && git push origin main
  ```
  Data and photos are in volumes/the DB service and are untouched by redeploys.
- **Bad migration**: `prisma migrate deploy` never rolls back. If a release's migration broke data, stop the app
  (service → **Stop**), restore the DB backup taken before the deploy (section 8), revert the commit that added the
  migration, push, and deploy. Additive migrations (new tables/nullable columns) usually do not need a DB restore to
  run the previous code.
- **Config**: fix the variable in **Environment** and **Redeploy**.

## 12. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Cloudflare `526 Invalid SSL certificate` | Origin has no valid cert yet. Set the DNS record to DNS only, wait for Let's Encrypt (section 3.4), then re-enable the proxy. |
| Cloudflare `521/522` | App not healthy or the domain is not attached to service `app` port `3000`. Check **Logs** and **Domains**. |
| `P1001: Can't reach database server` in logs | Wrong host in `DATABASE_URL`, app not on `dokploy-network` (Isolated Deployments on?), or the bundled db is not running (`COMPOSE_PROFILES=bundled` missing). |
| `extension "postgis" is not available` | Postgres service still runs `postgres:18`; do section 2.1 step 2. |
| `EACCES: permission denied … /data/photos` | `/data/photos` is a bind mount owned by root. Use the named volume from `docker-compose.yml` or `chown 1000:1000` the host directory. |
| `ERR_ERL_PERMISSIVE_TRUST_PROXY` warning | `TRUST_PROXY=true`; set a hop count (section 3.5). |
| Container `unhealthy`, restarting | `docker logs` in the service terminal: Zod env validation errors name the missing variable. |
| Build killed / `exit code: 137` during `npm ci` or `vite build` | VPS out of memory; add swap or build on a bigger node. |
