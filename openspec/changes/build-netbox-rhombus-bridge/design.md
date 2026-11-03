# Design

## Context

See proposal.md for motivation. The facts that shape the design:

- **NetBox** is an on-prem appliance (Ubuntu, single Ethernet port) on the building LAN. Its API (NBAPI) is XML over HTTP POST: commands at `/goforms/nbapi`, event list/trigger at `/appd/nbapi`, and a long-lived event stream at `/appdevent/nbapi/event`. Authentication is `Login` → session ID (a hash since 5.4) carried on each request; an alternative SHA-1 MAC scheme exists but needs a shared 8-character secret and a monotonic sequence number, which is fragile across restarts, so we use user-login auth. The stream delivers only events after subscription, sends a keep-alive every 10 s, and allows **one** stream client. `GetAccessHistory` supports `AFTERLOGID` for forward catch-up. Spire is on NBAPI v1 until Sequoyah applies the NetBox 6.2+ update (which removes v1 and enables v2); the April 2024 guide (API-UG-22) documents the command set we rely on.
- **Rhombus** is a cloud API at `https://api2.rhombussystems.com`, JSON over POST, authenticated with `x-auth-scheme: api-token` + `x-auth-apikey`. The ingest primitive is `/api/camera/createCustomFootageSeekpoints` (array of `{name ≤32, timestampMs, color, description ≤100, displayOverlay}` per camera). Browser video uses federated session tokens from `/api/org/generateFederatedSessionToken` and media URIs from `/api/camera/getMediaUris`; Rhombus publishes `@rhombussystems/react` (React 18+, DASH/WebSocket players), a Go CLI, a Python examples repo, and a TypeScript MCP server whose source is a useful reference for request shapes. There is no official Node SDK for the REST API.
- **Operators** are the property manager and board members. Sequoyah (LenelS2 integrator) owns NetBox configuration; the Rhombus dealer owns Rhombus licensing.
- **House stack** is Nuxt / Supabase / Vercel (TypeScript); this project deliberately uses Next.js (React) instead — see Decision 3.

## Goals / Non-Goals

**Goals:**
- NetBox never exposed; one outbound-only LAN container.
- At-least-once delivery NetBox → Rhombus with idempotency end to end; no silent loss, no duplicates on the timeline.
- Survive the NBAPI v1 → v2 switch with a config change.
- Property-manager-operable: mapping, displays and alerts configured in a UI, not files.
- Parking displays shippable before the NetBox update (they only need Rhombus).

**Non-Goals:**
- Any write path to NetBox; any door or elevator control.
- Replacing Rhombus's eventual native NetBox integration. If Rhombus ships it, the collector/publisher can be retired and the admin UI, health and displays remain useful.
- Multi-building or multi-tenant support (single site, single org).

## Decisions

### 1. Two deployables: on-prem collector + cloud bridge service

**Choice:** `collector` (a Node service on the LAN host: Windows service via NSSM at Spire, Docker container on Linux) + `cloud` (Vercel + Supabase).
**Why:** NetBox must not be internet-reachable, and Vercel functions cannot hold a long-lived HTTP stream to a LAN host. The collector is the only component that knows NetBox; the cloud holds config, mapping, Rhombus credentials, UI and alerting.
**Alternatives:** (a) everything on-prem — simpler but no cloud UI and the single box is a single point of operational knowledge; (b) tunnel/VPN from cloud to NetBox — moves complexity into networking the HOA does not control and still needs a persistent stream holder. Chosen split keeps the LAN footprint minimal (one process, outbound 443 only).

**Windows host (added 2026-11-02):** the Spire LAN host is a Windows PC and RC develops on a Mac. Docker Desktop on Windows was rejected: it needs WSL2/Hyper-V, runs per-user so a reboot leaves the collector down until someone logs in (or auto-login is enabled on the PC next to the access controller), and an image built on an Apple Silicon Mac is arm64. Instead `collector/scripts/package-windows.sh` produces a zip with the compiled collector, a hoisted symlink-free `node_modules`, and the stock Node.js 26 `node.exe` (checksum-verified from nodejs.org); `install.ps1` registers it with NSSM as a delayed-auto-start service running as `NT AUTHORITY\LocalService`, config in `%ProgramData%\SpireBridge\collector.env` (loaded with `node --env-file`), secrets as files readable only by Administrators/SYSTEM/LocalService, logs rotated by NSSM, clean stop via Ctrl+C (SIGINT). The collector code is identical on both platforms; only the spool default path is OS-aware.

### 2. Collector language and shape

**Choice:** Node 26 (LTS since October 2026, supported into 2029; Vercel's current default) + TypeScript, single process, `undici` for HTTP, `fast-xml-parser` for NBAPI XML, SQLite (Node's built-in `node:sqlite`) for the local spool and `lastLogId`, Pino logs. Shipped as a multi-arch Docker image (amd64/arm64) on `node:26-slim` with `restart: unless-stopped`. The same major is pinned in every package's `engines` so collector and cloud never drift apart. Node 22 was considered and rejected: it entered maintenance in October 2026 and ends in April 2027.
**Why:** Same language as the cloud side so the shared event schema (`packages/shared`, zod) is literally shared; SQLite gives durable at-least-once without another service; Node handles one long-lived stream and periodic polling trivially.
**Alternatives:** Go (great for a daemon, but splits the codebase); Python (Rhombus examples exist, but no shared types). The NBAPI client is its own module with a **command allow-list** so the read-only guarantee is enforced in code, not by convention.

### 3. Cloud framework: Next.js (React) for the whole cloud app

**Choice:** Next.js (App Router) on Vercel for the admin UI, the API (Route Handlers), Vercel Cron jobs and the display pages. Display tiles use the official `@rhombussystems/react` `RhombusPlayer` directly (client components; the SDK is client-only), with `apiOverrideBaseUrl` pointed at our own token/media proxy routes. Supabase for Auth and Postgres as planned. Decided with RC on 2026-11-02.
**Why:** The one risky UI component is the unattended live-video tile; the Rhombus-maintained React SDK already handles reconnect, token refresh via a backend-minted federated token, live/playback switching and offline states, and tracks Rhombus's streaming changes. Everything else is CRUD and API routes, where Next.js and Nuxt are equivalent on Vercel. One framework keeps the bundle, debugging and mental model simple.
**Alternatives:** Nuxt 3 (house stack) with a React island for the player — keeps team familiarity but ships two frameworks and two reactivity systems in one page for a leaf component; Nuxt + Vue + `dash.js` per Rhombus's `player-example` (federated token → `getMediaUris` → DASH) — fully in-house, but we would own reconnect and token-refresh edge cases on a page nobody watches. Rejected in favour of the maintained SDK.

### 3a. NBAPI v1 and v2 at once: version-agnostic client with path probing

**Choice:** One `NbapiClient` that does not care which version it is talking to. The wire format is identical between v1 and v2 (verified by a community client against NetBox 6.2.0); what changes on 6.x firmware is the URL family (`/goforms/nbapi` → `/nbws/goforms/nbapi`, legacy answering HTTP 410). The client takes `version: 1 | 2 | 'auto'` and `pathFamily: 'legacy' | 'nbws' | 'auto'`, defaults to auto, and on every start runs `probe()`: try legacy, then nbws, log in, read `GetAPIVersion`, and report which family answered. The result goes into the heartbeat so the health page shows the version and path family the collector is actually using. The fake NetBox used in tests can be started in either mode, and the contract suite runs against both.
**Why:** RC wants experience on both versions before the NetBox update and a non-event on upgrade day. Probing means no configuration change when Sequoyah updates the unit: the collector notices the 410, moves to `/nbws`, and says so. It also means we can run the collector on v2 immediately if Spire's current firmware (5.6–5.x) exposes the "Enable V2" checkbox alongside v1, leaving braXos on v1 until its own upgrade.
**Alternatives:** Two client implementations selected by config — more code for no protocol difference; a single fixed path with a manual switch — the original plan, brittle on the day that matters.
**Still open:** the 6.x event-stream path (assumed `/nbws/appdevent/nbapi/event`), and whether any of the nine commands changed in v2 are ones we read. Both are settled by task 2.5 against the real unit and by obtaining the v2 guide (#API2-UG-8) from the NetBox help portal.

### 4. Transport collector → cloud

**Choice:** HTTPS POST to `/api/ingest/events` (batches ≤100, JSON, zod-validated) and `/api/ingest/heartbeat`, authenticated with a per-collector bearer secret (32-byte random, stored hashed in Supabase). Cloud → collector requests (inventory refresh) are **pulled** by the collector on each heartbeat response (`actions: ["refresh-inventory"]`), so the collector never listens.
**Why:** Outbound-only from the LAN; no WebSocket needed because latency of a few seconds is fine; heartbeat-piggybacked commands avoid any inbound path.
**Alternatives:** Supabase Realtime channel (adds a dependency and a persistent socket for little gain); message queue (overkill for tens of events per hour).

### 5. Ingest → publish pipeline on Vercel

**Choice:** Ingest route stores events and enqueues publish jobs in a Postgres table (`publish_jobs`, status machine pending → published | failed). A Vercel Cron (every minute) plus an immediate best-effort publish call after ingest drains the queue, grouping by camera and calling `createCustomFootageSeekpoints` once per camera. Backoff state is stored on the job.
**Why:** Vercel functions are short-lived; a DB-backed queue makes retries durable and visible in the UI. The immediate attempt keeps normal latency under 10 s; the cron guarantees drain after failures.
**Alternatives:** Supabase Edge Functions + pg_cron (possible, splits logic between two runtimes); an always-on worker on AWS (more infrastructure for a small queue). If volume ever exceeds what cron-per-minute handles, move the publisher to a small container next to the collector.

### 6. Data model (Supabase Postgres)

- `events` — id (idempotency key = `${netboxSerial}:${activityId|logId}:${source}`), occurred_at, received_at, kind, source, netbox jsonb, status, mapped_camera_uuids[].
- `publish_jobs` — event_id, camera_uuid, status, attempts, next_attempt_at, last_error_code.
- `netbox_inventory` — type (reader|portal|elevator|event), netbox_key, name, raw jsonb, seen_at.
- `rhombus_cameras` — uuid, name, location, seen_at.
- `mappings` — source_type, source_key, source_name_snapshot, camera_uuid, enabled, overlay, color_override.
- `settings` — singleton jsonb (default for unmapped, quiet hours, recipients, etc.).
- `collectors` — id, name, secret_hash, last_heartbeat jsonb, last_seen_at.
- `displays` — id, name, layout jsonb, device_token_hash, last_checkin_at, last_error.
- `health_states` — state, raised_at, cleared_at, last_notified_at, context jsonb.
- `audit_log` — actor, action, object_type, object_id, before, after, at.
Row-level security: admin UI uses Supabase Auth; service routes use the service-role key server-side only.

### 7. Identity of the person on the timeline

**Choice:** Seekpoint `name` = `<kind label> · <reader short name>` (≤32), `description` = `<person name> — <detail>` (≤100). PERSONID is stored in `events` but not sent to Rhombus. Person names are what the property manager already sees in NetBox; no photos or credential numbers leave NetBox.
**Why:** Keeps PII in Rhombus to what an operator needs to find footage; avoids pushing credential data to a second system.

### 8. Time handling

**Choice:** Collector requests `dateformat="tzoffset"` so NetBox returns GMT-offset timestamps; stream `CDT`/`NDT` values are parsed with the configured site timezone (`America/Los_Angeles`) as fallback. `timestampMs` sent to Rhombus is always UTC epoch ms from `occurredAt`.
**Why:** NetBox returns local time by default; a wrong offset puts markers hours off on the timeline.

### 9. Secrets and roles

- NetBox: dedicated user with a custom role granting API privileges and read-only access (Sequoyah creates it); password only in the collector's Docker secret.
- Rhombus: API key with a custom role limited to camera read, seekpoint create, media-URI read and federated-token generation; stored only as a Vercel environment variable and rotated there (redeploy picks it up). Deliberately *not* a database field or admin-UI setting, so a compromised admin session cannot read or swap the key; the Slack webhook, which is lower-value, is the one secret kept in `settings` (write-only in the UI, never audited).
- Collector bearer secret: generated in admin UI, shown once, stored hashed.
- Display device tokens: per display, revocable, scoped by token → display id.
- Federated session tokens: minted per request for the display's cameras only; TTL per Rhombus default; refreshed by the page before expiry.

### 10. Observability

Pino JSON logs in both deployables; Vercel log drain optional. Health states computed by a per-minute cron from heartbeats and job tables (see spec). Email via Resend (or Supabase SMTP); Slack via incoming webhook. `/api/health` for an external uptime monitor (e.g. UptimeRobot) so the bridge is watched from outside its own platform.

### 11. Garage monitor: Rhombus Video Wall app now, bridge call-up later

**Choice (2026-11-03):** restore the garage monitor (1920×1080, three bay cameras) with Rhombus's free **Video Wall for Windows** app; build only the event-driven call-up in this repo.
**Why:** the app (announced 18 Aug 2026) mirrors a wall defined in the Rhombus Console, activates with a five-character code (no API key or user password on the box), runs in kiosk mode with a watchdog, rebuilds stalled tiles, streams from cameras over the LAN when it can and falls back to the cloud relay, and auto-updates in a nightly window. That covers every resilience requirement in the `parking-lobby-display` spec for a static wall, for free, with no code to maintain. Requirements: Windows 10 1809+ (11 Pro/IoT recommended), hardware H.264 decode (N100/i3 class), 8 GB RAM, wired Ethernet, outbound 443 plus `ws.rhombus.com:8443`, Windows auto sign-in for unattended recovery.
**What it does not do:** react to NetBox. Its rotation is by interval or Rhombus motion. Calling up a bay when a garage reader, gate or Parkworks input fires needs the bridge's events, so our display page keeps that job: it receives display commands derived from the same mapping table as seekpoints and promotes the mapped camera for a configurable dwell.
**Alternatives:** (a) a Rhombus shared Video Wall link in Edge kiosk mode — also no code, but the link is a bearer URL to garage video that anyone who sees it can open; (b) build the static wall ourselves now — duplicates the free app and adds maintenance; (c) Magic Monitor + NetBox video licensing — rejected by Sequoyah on cost.
**Note:** the Video Wall app needs an interactive (auto-signed-in) Windows session, unlike the collector, which is a service. One PC can host both; a separate mini-PC at the monitor is simpler if the collector PC is not where the screen is.

## Risks / Trade-offs

- [NBAPI v1 behaviour differs subtly from the v2 guide] → Build against v1 on Spire's current NetBox first, keep the NBAPI client behind one interface, add a contract test suite that runs against a recorded fixture set for each version; re-run on the day of the NetBox update.
- [Only one `StreamEvents` client allowed] → If Sequoyah or braXos ever opens a stream, the collector's connection may fail; detect via "stream-down" state and document that the collector owns the stream. Reconciliation via `GetAccessHistory` ensures access events still arrive even with the stream down (door forced/held events do not appear in access history, so stream health matters).
- [Clock skew between NetBox, collector and Rhombus] → Use NetBox-provided tzoffset timestamps; monitor skew between NetBox `CDT` and collector receive time and surface it on the health page.
- [Vercel function limits during a large catch-up (thousands of events)] → Cron drains in bounded pages (≤500 jobs per run); the collector throttles history delivery to 100 events per batch, 1 batch/second.
- [Rhombus seekpoint limits or rate limits are undocumented] → Batch per camera, honour 429 with backoff, and ask the Rhombus dealer for limits; make the per-kind publish toggle available so noisy kinds (e.g. "Event normal") can be excluded.
- [`@rhombussystems/react` has a gap for kiosk use (e.g. no hook for a per-tile offline placeholder or a breaking release)] → Pin the SDK version; wrap `RhombusPlayer` in our own tile component that owns the placeholder, check-in and reload logic; fallback is `dash.js` per Rhombus's `player-example` (federated token → `getMediaUris` → DASH), documented in docs/rhombus-api.md.
- [Node 26 `fetch` behaviour change (HTTP/1.1 opt-out noted by Vercel)] → The collector uses `undici` explicitly for the NBAPI stream; the cloud side calls Rhombus over HTTPS with standard `fetch`; cover both with the recorded-response tests on Node 26 in CI.
- [Team is Nuxt-first] → Next.js is close enough for an app this size; keep the admin UI to a small set of pages, and lean on Supabase for auth and data access patterns the team already knows.
- [Display PCs are old Magic Monitor machines] → Verify Chrome/Edge version and H.264/WebCodecs support in task 1; fallback static panel is specified.
- [Rhombus ships native NetBox integration mid-project] → Collector/publisher become redundant; displays, admin and health keep value. Keep the publisher behind a feature flag so it can be turned off without redeploying.

## Migration Plan

1. Deploy cloud service with no collector; configure Rhombus key; verify camera inventory and a manual test seekpoint.
2. Ship parking lobby display (needs only Rhombus) — early, visible win.
3. Sequoyah enables NBAPI (Data Integration tab), creates the read-only API user, and confirms the NetBox IP and HTTP/HTTPS. Collector deployed on the LAN host against NBAPI v1; verify stream and history; verify first real seekpoints.
4. Property manager completes mappings in the admin UI; alerts configured.
5. On the NetBox 6.2+ update day: switch `NBAPI_VERSION=2`, run contract tests, confirm `GetAPIVersion`, confirm events flow.
Rollback at any step: stop the collector container (no NetBox state is changed by the bridge); disable publishing via feature flag; displays are independent.

## Open Questions

- HTTP vs HTTPS for NBAPI on Spire's NetBox, and whether its certificate is self-signed (affects collector CA config only).
- Exact NBAPI `GetElevators`/`GetFloors` response shapes on Spire's firmware (used for elevator mapping; readers/portals suffice for v1 if they differ).
- Rhombus federated token TTL and whether `getMediaUris` requires the token to be scoped per camera (affects refresh cadence only).
- Which LAN host: a dedicated mini PC (recommended, ~$300) versus a VM on the braXos replacement server (only with braXos's written agreement).
- Whether the Rhombus dealer's plan includes API access and the number of cameras per display tile that Rhombus licensing allows for continuous live viewing.
- Parkworks: which outputs land on which NetBox inputs and what each means (engineer survey, task 2.7). Until known, garage call-up maps only garage readers and gates.
