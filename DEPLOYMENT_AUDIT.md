# Repository Integrity & Deployment Readiness Audit

Branch: `audit/repo-integrity-deployment-readiness`. Audited baseline: `main` @ `66746b3`.
Nothing in this audit rotated credentials, rewrote history, force-pushed, touched production
services, deleted data or began the visual redesign. The only repository changes are the CI
repair (lockfile, `.nvmrc`, workflow trigger), new tests, `.env.example` names, and these documents.

Legend: **VERIFIED** = observed directly this audit. **ASSUMED** = inferred from code, not run.
**UNTESTED** = not exercised.

---

## 1. Final report

| # | Item | Result |
|---|------|--------|
| 1 | Local commit | `66746b35ae19853a6f871f996880d44c8f21f19d` (main) — VERIFIED |
| 2 | Remote `origin/main` | `66746b35ae19853a6f871f996880d44c8f21f19d` — VERIFIED identical |
| 3 | Local/remote discrepancies | None in source. Clean tree, no stash, no unpushed commits, no submodules, no LFS. One extra local branch, `replit-agent` (see §2). |
| 4 | Required files missing from GitHub | None found. A fresh clone builds, type-checks and passes tests. Runtime *data* is a separate matter (§5). |
| 5 | Clean install | **`npm ci` FAILED on GitHub Actions for all three prior commits** (VERIFIED via the Actions API). Root cause reproduced and fixed (§3). |
| 6 | Automated tests | 27 → 34 passing + 6 `todo` after this audit. VERIFIED locally on Node 22 in a clean clone. |
| 7 | Production startup | VERIFIED: `npm run build` + `npm start` on Node 22 against an empty disposable Postgres. |
| 8 | Storage findings | §5. Headline: 58 storage methods still persist to local JSON files. |
| 9 | Hosting blockers | §9. |
| 10 | Repairs in priority order | §10. |

---

## 2. Local ↔ remote parity

| Check | Result |
|-------|--------|
| Uncommitted / untracked changes | None (VERIFIED) |
| Unpushed commits | None |
| Branch `replit-agent` | Shares merge-base `37626ad` with main. Its 620 "unique" commits are the pre-`filter-repo` Replit history (same subjects, different hashes). The only source files unique to it are 10 pages main deliberately deleted (`AdminPanel`, `DJSubmit`, `ExplorePage`, `HomePageAlt`, `MixesPage`, `ResidentApplication`, `SchedulePage`, …). **No unique work at risk**, but see the dead link to `/resident-application` in §7. |
| Case-colliding tracked paths | 0. The Linux clean build also resolves every import. |
| Hardcoded Mac paths | None. **Hardcoded Replit paths** `/home/runner/workspace/temp_audio` in `server/routes.ts:2333,2376,2379,2414` and `AzuraCastAdmin.tsx:250` break on any other host. |

### Ignored / untracked files classification

| Path | Class | Needed by app? | Action |
|------|-------|----------------|--------|
| `.env` | secret | local only | Never commit. Provide via host secret manager. |
| `data/admins.json`, `admins_temp.json`, `residents.json` | secret / runtime data | No (auth is DB-backed) | Untracked. Present in git history. |
| `data/*.json` (17 files still tracked) | runtime data / seeds | Partly (§5) | Decide: move seeds to `fixtures/` or untrack. |
| `backups/**` | backups | No | Stay ignored. One tracked admin backup was untracked earlier. |
| `uploads/` (520 KB), `public/artwork/testmix-*.jpg` | runtime media | Served at `/uploads` | Must move to R2 / durable storage. |
| `attached_assets/` (empty), `temp_audio/` (empty) | stale | Referenced by code | Code points at a placeholder mp3 that no longer exists. |
| `dist/`, `node_modules/`, `.DS_Store`, `.claude/`, `.config/`, `.local/` | generated / tooling | No | Correctly ignored. |
| `public/` (51 MB, 7 tracked files) | required assets | Yes | Tracked. |

---

## 3. GitHub Actions

**Corrects the earlier "unconfirmed" status.** Actions is enabled; workflow `CI` is `active`.
It ran on the three newest commits and **all three failed at `npm ci`** (steps 5–7 skipped).

- **Root cause (VERIFIED, reproduced locally):** the lockfile written by npm 11 lacked the nested
  `esbuild@0.28.2` that `vitest` needs. Node 22 ships npm 10, which rejects it: *"Missing:
  esbuild@0.28.2 from lock file"*. Newer npm accepts it, which is why an independent clean clone with
  a newer npm passed.
- **Fix:** lockfile regenerated with npm 10 on Node 22; `npm ci` verified under npm 10 **and** npm 11;
  check, test and build verified in a clean clone; `.nvmrc` = 22.
- **Result:** run on `c8f664d` — **success** (first green run). VERIFIED.
- **Trigger change:** was `push: [main]` + `pull_request`, so feature branches got no checks until a PR
  existed. Now runs on every branch push; `timeout-minutes: 15` added.
- Required status checks / branch protection: **not changed** (needs your approval). Recommended once
  you start using PRs: require the `build` check on `main`.
- Note: Actions warns Node 20 *actions* are being forced to Node 24; harmless today.

---

## 4. Production simulation (VERIFIED unless marked)

Disposable environment: clean clone, Node 22.24 / npm 10.9, throwaway Postgres (embedded server) behind
a Neon-protocol WebSocket bridge, synthetic credentials, no production services contacted.

| Step | Result |
|------|--------|
| `npm ci` / `check` / `test` / `build` | Pass |
| Empty DB init via `npm run db:push` | Pass (all tables created) |
| `npm start`, `PORT` env honored | Pass (listened on 5099) |
| Static assets, direct URL, refresh | Pass: `/`, `/radio`, `/editorial`, `/episode/1`, unknown deep route all return the SPA; hashed JS/CSS return 200 |
| JSON APIs with empty DB | `episodes`, `schedule`, `public/residents`, `community`, `editorial/*`, `magazine/content` all 200 |
| AzuraCast unconfigured | Server stays up. `/stream.mp3` → 502 JSON, `/api/nowplaying` → 500, `/api/nowplaying-enhanced` → 502. Player logs an error; pages still work |
| Scraper absent | `scrape-url` → 503 with a clear message (graceful) |
| Admin login, create → ready → publish → public list | Pass |
| HTML sanitization on write | Pass (`<script>` stripped) |
| Restart / "new container" (data dir wiped, DB kept) | Editorial article **survived**. Album suggestion **lost** (§5) |
| Real browser (production build) | Loads; no horizontal overflow; client-side navigation keeps the **same `<audio>` element** (playback persists across routes) |
| R2 unconfigured in production | Startup warning; editorial uploads refused (by design) |
| Resident functionality, audio playback with local fixtures, Spotify/SFTP/Last.fm | **UNTESTED** (need those services or fixtures) |

**Driver finding:** `server/db.ts` uses `@neondatabase/serverless` (WebSocket). It only works with
Neon, or with a Neon WebSocket proxy in front of a normal Postgres. Any other managed Postgres
(Render, Fly, Railway, RDS, Supabase direct) will not connect without switching to the `pg` driver.

---

## 5. Persistent storage audit

`server/storage.ts` exports `DrizzleStorage`, which **extends `FileStorage`**. 71 methods are
overridden to use Postgres; **58 are inherited and use `./data/*.json`** (relative to the working
directory):

`episodeSubmissions` (feeds `/api/schedule`), `songSubmissions`, `albumSuggestions`, `albumVotes`,
`albumPicks`, `albumPickItems`, `albumSuggestionNotes`, `currentPlayback`, live shows, rotation tracks,
program state, track metadata/likes, year-end lists.

Postgres tables **already exist** in `shared/schema.ts` for episode submissions, album suggestions /
votes / picks / pick items / notes and current playback, but `DrizzleStorage` does not use them.

| Data | Authoritative store | Needed at startup | Survives restart | Survives clean deploy | Multi-instance safe | Backup / restore |
|------|--------------------|-------------------|------------------|-----------------------|---------------------|------------------|
| Editorial projects, revisions, media rows, magazine content, contributors, residents, admins, episodes, mixes, playlists, hero banners, settings | Postgres | DB reachable | Yes (VERIFIED) | Yes | Yes | None documented; rely on provider snapshots |
| Episode submissions / schedule, song submissions, album suggestions/votes/picks, playback state | **Local JSON** in `./data` | No (starts empty) | Only if the disk persists | **No** (VERIFIED: wiped on new container) | **No** (each instance has its own files, last-write-wins) | `backupManager` copies `./data` to `./backups` on the same disk |
| Editorial images | R2 when configured; **base64 in DB in dev** | No | Yes | Yes | Yes | R2 versioning (assumed, unconfigured) |
| Legacy uploads | `./uploads` on disk, served at `/uploads` | No | Disk only | **No** | **No** | None |
| Sessions | Stateless signed cookie (HMAC with `SESSION_SECRET`) | `SESSION_SECRET` | Yes | Yes if secret is stable | Yes | n/a |
| Broadcast audio | AzuraCast (external) | No | External | External | External | AzuraCast backups (unverified) |
| Tracked `data/*.json` (17 files) | Read on boot by the file layer, so a fresh clone starts with those 6 mixes etc. in the *file* store, not in Postgres | No | n/a | They *are* the repo | n/a | git |

`server/mixStorage.json` (699 B) is tracked, legacy.
`server/seedFromJson.ts` is a manual, re-runnable seed (`ON CONFLICT DO NOTHING`); it is not run at
startup, so a fresh Postgres has none of the legacy mixes/residents.

**Database readiness:** `drizzle.config.ts` outputs to `./migrations` but that directory does not exist.
The project uses `drizzle-kit push` only, which has no history, no review step, and can drop columns
(`--force` auto-approves). Fine for first bootstrap; not sufficient for ongoing production schema change.

---

## 6. External dependencies

| Service | Used for | Hardcoded / default | Failure behavior (VERIFIED where noted) |
|---------|----------|---------------------|------------------------------------------|
| PostgreSQL (Neon driver) | everything DB-backed | `DATABASE_URL` required; throws on boot if absent | Server will not start |
| AzuraCast | stream, now-playing, uploads, streamer mgmt | **`http://24.199.109.18` (bare IP, plain HTTP) in ~15 places** in server and client | Stream 502, now-playing 500/502; site otherwise works (VERIFIED) |
| Cloudflare R2 | editorial images | env | Production: uploads refused 503 (by design) |
| SFTP (`SFTP_*`, `AZ_SFTP_*`) | episode/mix delivery to AzuraCast | env | UNTESTED |
| Spotify, Last.fm, Google Sheets | metadata / lookups | env | `albums/suggest` calls MusicBrainz + Spotify inline (slow request) |
| Discord webhook | editorial notifications | env | Optional; failures are caught |
| Local web scraper | URL metadata for the editor | `SCRAPER_URL` else `http://localhost:8080` | 503 JSON, graceful (VERIFIED). **Not present when hosted.** |
| yt-dlp | mix/audio download | needs binary on host | UNTESTED; also uses `temp_audio` |

Mixed content: when the site is served over HTTPS, `client/src/components/{AudioPlayer,AzuraCastPlayer,
RadioStreamPlayer}.tsx` and `lib/audioManager.ts` reference `http://24.199.109.18…` directly and will be
blocked by browsers. Only the proxied `/stream.mp3` path is HTTPS-safe.

---

## 7. Other findings

**Security / exposure (VERIFIED by HTTP against the production build):**
- Anonymous `GET /api/editorial/projects` returns **drafts**; `GET …/:id/revisions` returns draft history.
- Anonymous **`DELETE /api/editorial/media/:id`** returns 200 (and calls R2 delete for R2-hosted media).
- Anonymous `POST /api/editorial/projects/from-submission/:id`, `POST /api/editorial/content-mapping`,
  `POST /api/editorial/scrape-url` (forwards arbitrary URLs to the scraper).
- A fresh database **auto-creates an `editor1` account** with a fixed password in code, and an admin from
  `ADMIN_USER`/`ADMIN_PASS` (defaults `admin` / `change-me` if unset, with a warning).
- `SESSION_SECRET` falls back to the literal `change-me-in-production` if unset, no production guard.
- Admin passwords are stored/compared in plaintext. No rate limiting on login. `cors()` allows all origins.
  No `trust proxy` setting (matters behind a reverse proxy).
- Credentials remain in git history (previously reported; needs your decision on rewrite + rotation).

**Robustness:**
- Unknown `/api/*` and missing `/uploads/*`, `/attached_assets/*` return the SPA HTML with **200**.
- `/health` returns `{ok:true}` without checking the database.
- Dead internal links: `/resident-application` (homepage CTA, `MixesLanding`, `SubmitMix`),
  `/editorial-picks`, `/albums/top-10-2025` (route is `…top-10-albums-2025`), `/discover/featured`,
  `/discover/archives`. No missing static assets found.
- `.env.example` is missing `PORT`, `SCRAPER_URL` (added in this PR) and lists `PG*` vars the app does not read.

---

## 8. Test coverage

Added in this PR: `tests/editorialRoutes.test.ts` — real Express routes against in-memory Postgres:
empty-database responses, anonymous-write rejection, editor privilege limits, draft→ready→publish→public
list, sanitization on write, untouched legacy body preserved, unreadable body blocked (422), and
survives-restart (second server instance, same DB). Six `it.todo` entries mark the §7 auth gaps.

| Gap (from the requested list) | Status |
|-------------------------------|--------|
| HTTP route tests | Editorial routes covered; the other ~170 routes in `routes.ts` are not |
| Persistence after restart | Covered for DB-backed editorial data; not for file-backed data |
| Public article rendering | **Not covered** (needs a DOM/browser test) |
| Browser editor initialization (legacy HTML, JSON, empty, corrupt, StrictMode) | **Not covered** |
| Persistent audio across navigation | Verified manually in a real browser; **not automated** |
| Production static asset availability | Verified manually; not automated |
| Empty content states | Covered at API level; UI not covered |

Recommended next: Playwright smoke test (`npm start` against the in-memory Postgres bridge) in CI.

---

## 9. Hosting blockers

1. **File-backed collections** (schedule/episode submissions, song submissions, album suggestions/picks/votes,
   playback) are lost on redeploy and cannot run on more than one instance.
2. **Anonymous access to draft content and anonymous media/record deletion** (§7).
3. **Default and fixed credentials created on a fresh DB; default `SESSION_SECRET`**.
4. **Database driver is Neon-only.** Choose Neon, or switch to `pg`.
5. **AzuraCast is referenced by bare HTTP IP**; HTTPS-served pages will have mixed-content failures in
   several components, and the IP is hardcoded in ~15 places.
6. **`temp_audio` hardcoded to a Replit path**; yt-dlp/ffmpeg must exist on the host.
7. **Scraper `localhost:8080`** has no hosted equivalent.
8. **No migrations** for ongoing schema change; no automated DB backup/restore procedure.

---

## 10. Proposed repairs (not yet applied), in priority order

1. Add `requireAdmin` to the open editorial routes; hide drafts from anonymous `GET /projects` (use `published`/`spotlights` for public). Turn the six `it.todo` into tests.
2. Remove the fixed `editor1` bootstrap; require `ADMIN_USER`, `ADMIN_PASS`, `SESSION_SECRET` in production (fail fast). Hash admin/resident passwords with the scrypt helper that already exists in `server/userAuth.ts`, with a migration for existing rows.
3. Move the 58 file-backed methods onto the existing Postgres tables; seed or import `data/*.json` once; then untrack `data/`.
4. Decide on the DB driver: stay on Neon (document it) or switch to `pg` for portability.
5. Put AzuraCast behind `AZURACAST_BASE_URL` only; route all browser audio through the `/stream.mp3` proxy; give AzuraCast a domain + HTTPS.
6. Replace Replit paths with `os.tmpdir()`/`TEMP_AUDIO_DIR`; document yt-dlp/ffmpeg or drop the feature.
7. Return JSON 404 for unknown `/api/*` and 404 for missing `/uploads/*`; make `/health` check the DB (add `/ready`).
8. Adopt generated migrations (`drizzle-kit generate` + `migrate`) before the first production schema change.
9. Add rate limiting on login, restrict CORS, set `trust proxy`.
10. Fix the five dead links; add Playwright smoke test to CI; require the `build` check on `main` (needs your approval).
11. Credential history cleanup + rotation (your decision; not done).
