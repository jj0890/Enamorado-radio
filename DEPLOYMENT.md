# Deployment Guide

Status: **draft for a private staging environment, not yet production-ready.** Do not expose the
app publicly until the private pre-launch checklist is complete.
Everything below marked *(verified)* was exercised in a disposable environment.

## 1. Runtime

| Requirement | Value |
|-------------|-------|
| Node.js | **22** (`.nvmrc`; `engines: >=20`) |
| npm | the one bundled with Node 22 (npm 10). Regenerate `package-lock.json` with npm 10 only: a lockfile written by npm 11 failed CI *(verified)* |
| Process model | **One long-running Node process.** Not suitable for serverless/edge: it proxies a continuous audio stream and runs an in-process cron |
| OS packages | `yt-dlp` and `ffmpeg` if mix download/processing is used *(untested)* |

## 2. Build and start

```bash
npm ci
npm run check      # type-check
npm test           # 34 tests (+6 todo)
npm run build      # vite build (client) + esbuild (server) -> dist/
npm start          # NODE_ENV=production node dist/index.js   (verified)
```

The server serves the built client and the API from the same port. `PORT` is honored (default 5001)
*(verified)*.

## 3. Environment variables (names only)

Set these in the host's secret manager. Never commit values. See `.env.example`.

| Variable | Purpose | Required |
|----------|---------|----------|
| `DATABASE_URL` | Postgres connection string (**Neon**, see §4) | Yes: boot fails without it |
| `SESSION_SECRET` | HMAC key for admin/resident session cookies | Yes: set a long random value |
| `ADMIN_USER`, `ADMIN_PASS` | First admin created on an empty DB | Yes for first boot |
| `PORT` | Listen port | No |
| `AZURACAST_BASE_URL`, `AZURACAST_API_KEY`, `AZURACAST_STATION_ID`, `AZURACAST_STATION`, `AZURACAST_STATION_SLUG` | Station API | For radio features |
| `AZ_STREAM_URL` | Upstream MP3 stream the `/stream.mp3` proxy reads | Recommended |
| `AZ_SFTP_HOST/PORT/USER/PASS`, `SFTP_HOST/PORT/USER/PASS` | Delivering uploads to AzuraCast | For uploads |
| `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL` | Editorial image storage. **Required in production**, otherwise uploads return 503 | Yes for images |
| `DISCORD_EDITORIAL_WEBHOOK`, `SITE_URL` | Editorial notifications and links | Optional |
| `SPOTIFY_CLIENT_ID/SECRET`, `LASTFM_API_KEY/SHARED_SECRET`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` | Metadata integrations | Optional |
| `SCRAPER_URL` | Hosted scraper for the editor's URL import | Optional (feature returns 503 when absent) |

## 4. Database

- **Driver caveat:** `server/db.ts` uses `@neondatabase/serverless`. Use **Neon**, or put a Neon
  WebSocket proxy in front of another Postgres. A plain Postgres URL will not connect without code
  changes *(verified the driver works through a proxy; the audit used one)*.
- **First bootstrap** on an empty database *(verified)*:
  ```bash
  DATABASE_URL=... npm run db:push
  ```
  On first boot the app creates initial staff accounts. Set `ADMIN_USER`/`ADMIN_PASS`, then review
  the account list and change or remove anything you did not create yourself.
- **Legacy data:** `npx tsx server/seedFromJson.ts` imports the old JSON files (safe to re-run). It is
  not run automatically.
- **Ongoing schema changes:** there is no `migrations/` directory. Until the project adopts
  `drizzle-kit generate` + `migrate`, treat `db:push` as bootstrap-only and review diffs by hand.

## 5. Storage

| Data | Where it must live |
|------|--------------------|
| Articles, residents, accounts, episodes, mixes, settings | Postgres |
| Editorial photography | Cloudflare R2 |
| Broadcast recordings | AzuraCast storage |
| **Legacy file-backed data** (schedule submissions, song submissions, album suggestions/picks/votes, playback state) | `./data/*.json` on the app's disk, **lost on redeploy and unsafe with >1 instance** *(verified)*. Until migrated, run a **single instance with a persistent volume mounted at `./data`**, or accept the loss |
| `./uploads` (legacy) | Persistent volume until moved to R2 |

## 6. External services

- **AzuraCast**: runs separately (its own host, ideally with a domain and HTTPS). The app currently
  references `http://24.199.109.18` directly in several places; browsers on an HTTPS site will block
  those. Serve all listener audio through `/stream.mp3`.
- **Scraper**: optional. Host it as its own service and set `SCRAPER_URL`, or keep it a local editorial
  tool. The public site works without it *(verified)*.
- Optional-service failures do not stop unrelated pages *(verified for AzuraCast, scraper, R2)*.

## 7. Health checks

- `GET /health` → `{"ok":true}`. **Liveness only**; it does not check the database. Use it for process
  checks. A DB-aware readiness endpoint is a proposed repair.
- Also useful: `GET /api/episodes` (200 with `[]` on an empty DB) as a smoke test.

## 8. Scheduled jobs

An in-process `node-cron` job runs every minute (`server/cron/scheduler.ts`) and publishes `ready`
articles whose `scheduledAt` has passed, using the same code path as manual publishing. Due articles
are claimed atomically, so two instances cannot double-publish *(tested)*. Schedule times are entered
in **America/Chicago**. If the process is down at the scheduled minute, the article publishes on the
next start.

A file-backup job (`backupManager`) copies `./data` into `./backups` on the same disk: this is not a
real backup.

## 9. Backups and restoration

Not yet implemented. Minimum before launch:
1. Postgres: enable the provider's point-in-time recovery or scheduled snapshots; **test a restore** into
   a scratch database.
2. R2: enable bucket versioning.
3. AzuraCast: scheduled station backups.
4. Keep a secrets inventory (names only) outside the repository.

## 10. Rollback

- Keep the previous build artifact (`dist/`) or previous container image/tag.
- Roll back = redeploy the previous artifact. Schema changes from `db:push` are **not** automatically
  reversible, so snapshot the database before any schema change and avoid destructive pushes.

## 11. Recommended architecture

```
Browser ──HTTPS──> Reverse proxy / platform TLS ──> Node 22 (single instance, persistent process)
                                                     ├─ Neon Postgres
                                                     ├─ Cloudflare R2 (images)
                                                     ├─ /stream.mp3 proxy ──> AzuraCast (own host, HTTPS)
                                                     └─ node-cron scheduler (in-process)
Optional: scraper service, Discord webhook
```

Use a host that supports long-lived processes and WebSockets/streaming (a small VM, Fly.io, Render,
Railway). Avoid serverless functions. Configure `trust proxy` when running behind a proxy.
Use a **private staging** deployment first, then promote.

## 12. Before a public launch

- Complete the private pre-launch security checklist and rotate all credentials.
- Move the remaining file-backed collections to the database.
- The database driver currently requires Neon.
- The AzuraCast address needs a domain with HTTPS.
- There is no migrations directory yet.
