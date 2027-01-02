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
npm test
npm run build      # vite build (client) + esbuild (server) -> dist/
npm start          # NODE_ENV=production node dist/index.js   (verified)
```

Install **with** development dependencies and do not prune them: the built server and the release
command both need them.

**Release command** (run before each new version starts; most hosts have a field for it):

```bash
npm run release    # db:upgrade, then db:verify
```

It only adds what is missing and applies all of its changes or none. It exits with an error if the
upgrade cannot be applied, the database can't be reached, or a critical difference remains, and the
host must then keep the previous version running. **Back up the database first** (§9).

CI runs `npm run test:startup`, which deploys the built app onto a throwaway Postgres and checks each
of those refusals.

The server serves the built client and the API from the same port. `PORT` is honored (default 5001)
*(verified)*.

## 3. Environment variables (names only)

Set these in the host's secret manager. Never commit values. See `.env.example`.

| Variable | Purpose | Required |
|----------|---------|----------|
| `DATABASE_URL` | Postgres connection string (**Neon**, see §4) | Yes: boot fails without it |
| `SESSION_SECRET` | HMAC key for admin/resident session cookies | Yes: set a long random value. Production refuses to start without it |
| `ADMIN_USER`, `ADMIN_PASS` | First admin created on an empty DB | Yes for first boot |
| `FILES_DIR` | Persistent folder for uploaded audio, artwork and avatars (see §5) | Yes in production |
| `PORT` | Listen port | No |
| `TRUST_PROXY` | Number of reverse proxies in front of the app (usually `1`), so sign-in and public form limits see each visitor's own address | Yes behind a proxy |
| `STATION_MODE` | `off` (default), `simulated`, `test` or `live`. See §6 | Yes for radio features |
| `AZURACAST_BASE_URL`, `AZURACAST_API_KEY`, `AZURACAST_STATION_ID`, `AZURACAST_STATION_SLUG` | Station API | For `test` and `live` |
| `AZ_STATION_TIMEZONE` | The station's time zone, used to put broadcasts on its timetable. Default `America/Chicago` | If the station is elsewhere |
| `AZ_STREAM_URL` | Upstream MP3 stream the `/stream.mp3` proxy reads. There is no default | For listening |
| `SFTP_HOST/PORT/USER/PASS` | Delivering recordings to the station (`AZ_SFTP_*` also accepted) | For uploads |
| `STATION_LIVE_HOSTS` | Extra addresses of the live station that `test` mode must refuse | If it has a domain name |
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
  On first boot the app creates one administrator from `ADMIN_USER`/`ADMIN_PASS` (in production it
  creates none if `ADMIN_PASS` is empty). Everyone else is invited from **Admin → Staff**.
- **Upgrading an existing database:** run this before starting the new code, or nobody can sign in
  and articles will not load. This is the supported way to upgrade. In one transaction it creates
  missing tables, adds missing columns and the links to tables it has just created, and lifts
  "required" from columns the app now allows to be empty or no longer fills in. It never drops or
  renames anything and leaves existing rows as they are. If existing rows make a change impossible,
  it says which and writes nothing. Back up first, or rehearse on a Neon branch.
  ```bash
  npm run db:upgrade -- --dry-run
  npm run db:upgrade
  ```

  Then check the result. `npm run db:verify` only reads: it compares tables, column types, required
  fields, defaults, primary keys, unique rules, links between tables and indexes with what the code
  expects. It exits 1 on a critical difference (stop the deployment) and 2 if it could not run.
  `db:upgrade` adds what is missing but does not restore a lost rule on an existing column, so fix
  those by hand, after a backup and after checking for rows that already break the rule.

  ```bash
  npm run db:verify
  ```
  Use it instead of `db:push` here: `db:push` can propose unrelated changes, and on newer Postgres
  versions *(seen on 19 beta)* it fails while still exiting successfully. Existing articles keep their
  typed assignee names; an editor can attach an account to each when convenient.
- **Legacy data:** two one-time imports for records that predate the database. Neither runs
  automatically, and both are safe to re-run.
  - `npm run db:import-local` copies episode submissions and album data from `./data/*.json`. **Run it
    once, from the machine that holds the current JSON files, before relying on the database.** Until
    then existing album data will not appear. It only adds rows and keeps their ids.
    1. Back up the database, or better, rehearse on a copy of it (Neon can branch a database).
    2. `npm run db:import-local -- --dry-run` reports what would happen and writes nothing.
    3. `npm run db:import-local`. It is all or nothing: if the database already holds a different
       record under an id, month or slug that the files use, it lists them and writes nothing.
    4. Running it again adds nothing. To reverse a successful import, restore the backup, or delete
       the ids it printed (list items and votes before the lists and albums they belong to).

    Import **before** anyone adds albums on the database, otherwise ids can clash.
  - `server/seedFromJson.ts` imports mixes, residents, episodes, settings and accounts. Review the
    account list in the JSON file before running it.
- **Ongoing schema changes:** there is no `migrations/` directory. Until the project adopts
  `drizzle-kit generate` + `migrate`, treat `db:push` as bootstrap-only and review diffs by hand.

### Moving residents onto staff accounts

Residents sign in with staff accounts. The old resident sign-in is shut unless
`RESIDENT_LEGACY_LOGIN=on`, and profiles, show relationships and submissions are unchanged.

1. Run `npm run db:upgrade` **before** starting this version: it adds `admins.resident_id`, and
   sign-in fails without it.
2. In Admin → Staff → Residents, invite each person (or link the account they already have) and send
   them the one-time link. Inviting creates a DJ account and makes them host of their show.
3. While people are still moving you may set `RESIDENT_LEGACY_LOGIN=on`. It stays shut for anyone who
   has chosen a new password.
4. When every resident shows "active", remove the variable.

The old resident passwords remain in the `residents` table, unused while the variable is unset.
Clearing them is a separate, deliberate step once you are satisfied with the move.

## 5. Storage

| Data | Where it lives |
|------|----------------|
| Articles, residents, accounts, episodes, mixes, settings | Postgres |
| Resident episode submissions, album suggestions, votes, notes and lists, now-playing state | Postgres *(verified across a restart and a fresh clone)* |
| Uploaded audio, artwork, avatars | `FILES_DIR` on a persistent volume *(submission and mix audio verified across a fresh clone)* |
| Editorial photography | Cloudflare R2 |
| Broadcast recordings | AzuraCast storage |

Inside `FILES_DIR`: `uploads/` (served at `/uploads`), `public/` (artwork and avatars),
`submissions/` (submitted recordings: served only to the host and producers, and to listeners through `/api/episodes/:id/audio` while an episode is published) and `incoming/` (scratch).

**Hosting setup:** attach a persistent volume (the examples use `/data`), give the app user write
access and set `FILES_DIR=/data`. **Production will not start** unless `FILES_DIR` is a full path to
an existing, writable folder other than the app folder, so a missing volume stops the deployment. It
cannot tell whether that folder really survives redeployment: confirm it by redeploying once after a
test upload and running `npm run files:verify`. Size it for audio: one upload can be up to 500 MB and
nothing is deleted automatically.

| Upload | Stored in | Must survive |
|---|---|---|
| Radio desk recording (`/api/studio/submissions/:id/audio`) and the old resident submission | `submissions/` | Yes |
| Radio desk artwork, admin episode artwork | `public/artwork/` | Yes |
| Listener avatars (`/api/user/avatar`) | `incoming/`, then `public/avatars/` | Yes |
| Public mix uploads, mix file attach and mix auto-download | `uploads/` | Yes |
| Magazine images | `uploads/magazine/` | Yes |
| Editorial media | Cloudflare R2 (production refuses without it) | Kept by R2 |
| Admin episode upload (`/api/admin/episode/upload`) | `/tmp`, then the station. If the station can't be reached, `submissions/` | Once held, yes |
| Station mix upload (`/api/mix/upload`) | `/tmp`, then the station | No |

- With a volume, run **one instance**, or move files to object storage first. R2 is the natural home
  for audio and artwork; only editorial media uses it today.
- Rows store each file's full path. If the files move, `submissions/` and `uploads/` paths are found
  under the new `FILES_DIR`.
- `temp_audio/`, `/tmp` and `dist/` are disposable.
- Files uploaded before `FILES_DIR` was set stay in the app folder. Copy `uploads/`, `public/artwork/`
  and `public/avatars/` onto the volume before discarding that folder, then run `files:verify`.
- Resident audio submitted before recordings moved out of `/tmp` may already be gone.

### Staff accounts

Administrators create accounts under **Admin → Staff** and send each person a one-time link (there is
no email sending). Invitations last 72 hours, resets 2 hours. Deactivating an account or changing its
role applies to open sessions immediately and keeps the person's published work. Editors and
administrators can publish and schedule; only administrators delete articles or manage accounts.

**Sign-in limits.** 8 wrong attempts for one account, or 30 from one address, pause further attempts
for 15 minutes. Counts are kept in memory, so they assume a single running instance and reset on restart.
**Behind a proxy without `TRUST_PROXY`, every visitor shares the proxy's address** and a few mistakes
could lock everyone out.

**Notifications** appear in the app. To add email, call `setEmailSender(...)` from
`server/notifications/inbox.ts` once at startup with a function that sends one message; accounts with
an email address then receive a copy. No provider is configured and none is required.

### Radio desk

`/admin/radio` is where hosts and producers work. Give each person a **radio role** under
**Admin → Staff**: a DJ submits recordings for their own programmes; a producer runs programmes,
bookings, review, the station transfer and the archive. A radio role sits beside the newsroom role,
and "None (radio only)" keeps someone out of the newsroom. **Editors do not approve radio unless they
also hold the producer role.** Administrators can do both.

A recording moves through: draft → sent for approval → approved → on the station timetable → confirmed
aired → published. Each step is a person's action. A booked or scheduled broadcast is never marked as
aired on its own. A live show's recording can be added after it has played.

The transfer to AzuraCast (SFTP upload, playlist, timetable entry) has been tested against a simulated
station only. Rehearse it with a short test file before relying on it.

**Station modes.** `STATION_MODE` decides what a copy of the app may change:

| Copy | Setting | Effect |
|------|---------|--------|
| Development | `simulated` | A stand-in station in memory. Configured addresses are ignored |
| Staging | `simulated`, or `test` with a separate test station | `test` refuses to change the known live station |
| Production | `live`, with `NODE_ENV=production` | Changes the configured station |
| Anything else | unset | Nothing is uploaded, scheduled or controlled |

The startup log states the mode and, when changes are refused, why. The radio desk shows the same to
producers. Station settings are read from the environment only; values saved in the database are
ignored. No address is built in: without `AZ_STREAM_URL` the player has nothing to play.

`test` mode recognises the live station by its address. If you reach it by a domain name, add that
name to `STATION_LIVE_HOSTS`.

## 6. External services

- **AzuraCast**: runs separately (its own host, ideally with a domain and HTTPS). Listeners get audio
  from `/stream.mp3` on this app, so the station itself is never loaded by their browsers.
- **Scraper**: optional. Host it as its own service and set `SCRAPER_URL`, or keep it a local editorial
  tool. The public site works without it *(verified)*.
- Optional-service failures do not stop unrelated pages *(verified for AzuraCast, scraper, R2)*.

## 7. Health checks

| Address | Answers | Use it for |
|---|---|---|
| `GET /health` | 200 while the process is up | Restarting a stuck process |
| `GET /ready` | 200, or 503 naming what failed | Deciding whether a new version gets traffic; alerting |

`/ready` checks the database (3-second limit), that its structure has no critical difference (until it
has passed once), the upload folder, and that the publishing job ran in the last three minutes. It
reports `ok` or `failed` for each; the reason is in the server log, on lines starting `[ready]`. The
station is deliberately not checked, so a station outage does not take the site out of service.

Do not use `/ready` to restart the process: a database outage would restart it in a loop.

## 8. Scheduled jobs

An in-process `node-cron` job runs every minute (`server/cron/scheduler.ts`) and publishes `ready`
articles whose `scheduledAt` has passed, using the same code path as manual publishing. Due articles
are claimed atomically, so two instances cannot double-publish *(tested)*. Schedule times are entered
in **America/Chicago**. If the process is down at the scheduled minute, the article publishes on the
next start.

Some delete actions still copy the old `./data` files into `./backups` on the same disk. The app no
longer reads its records from those files, so this is not a backup.

## 9. Backups and restoration

No automated backup exists, and the app cannot make or restore one: the admin Backups page says so,
and the old backup and reset endpoints answer 410 without changing anything. Set these up on the host:

1. **Postgres:** enable point-in-time recovery, and take a scheduled dump stored off the host:
   ```bash
   pg_dump "$DATABASE_URL" -Fc -f enamorado.dump
   ```
2. **`FILES_DIR`:** snapshot the volume on the same schedule, so rows and files match.
3. **R2:** enable bucket versioning.
4. **AzuraCast:** scheduled station backups.
5. Keep a secrets inventory (names only) outside the repository.

**Before the first deployment,** see which media exists only on the old machine
(read-only; give it the folder that holds the files):

```bash
npm run files:inventory -- /path/to/app
```

**To restore,** always into a new database and a new folder, leaving the originals alone:

1. ```bash
   pg_restore --no-owner -d "$SCRATCH_DATABASE_URL" enamorado.dump
   ```
2. Copy the file snapshot to a folder.
3. With `DATABASE_URL` and `FILES_DIR` pointing at those two:
   ```bash
   npm run db:verify
   npm run files:verify
   ```
   Both only read. `files:verify` lists every file the database refers to that is not there.
4. Start a copy of the app against them, play an archived episode, and only then switch over.

The automated test restores a database dump and a file copy into a new folder and plays an episode
from it. The `pg_dump` and `pg_restore` commands have not been run against your database: rehearse
them once before relying on them.

## 10. Rollback

**Application:** keep the previous image or build and redeploy it. The release command only adds to
the database, so an older version can usually run against a newer one. Check `/ready` afterwards.

**Database:** there is no automatic undo. If a release changed data or structure and the previous
version will not work with it, restore the backup taken before that release into a **new** database
(§9), verify it, then point `DATABASE_URL` at it. Anything written since the backup is not in it.
With Neon, a branch taken just before the release does the same job.

**Files:** deployments do not change `FILES_DIR`, so a rollback leaves uploads in place.

### Monitoring

Nothing is set up yet. Recommended, in order:

| Watch | How | Alert when |
|---|---|---|
| Site and database | An outside uptime service on `/ready` | Not 200 twice in a row |
| Publishing job | Same (`scheduler` in the answer) | `failed` |
| Backups | The backup job reports to the same service | No report for 24 hours |
| Archive files | `npm run files:verify`, weekly | Exit code not 0 |
| Upload volume | Host disk metric | Over 80% full |
| Station stream | An outside check on `/stream.mp3`, once a station exists | Silent or unreachable |
| Errors | Host log alerts on `Fatal`, `[ready]`, `[scheduler] Error` | Any |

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
- Review **Admin → Staff**: deactivate accounts nobody uses (older builds created `editor1`
  automatically) and have everyone set a new password. Passwords set before hashing was added stay
  readable in the database until changed.
- Set up the backups in §9 and the monitoring in §10, and complete one test restore.
- The database driver currently requires Neon.
- The AzuraCast address needs a domain with HTTPS.
- There is no migrations directory yet.
