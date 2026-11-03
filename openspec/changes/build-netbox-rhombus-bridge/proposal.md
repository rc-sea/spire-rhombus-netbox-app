# Proposal: NetBox ↔ Rhombus bridge for the Spire Condominium

## Why

Spire's access control (LenelS2 NetBox, on-prem) and its video platform (Rhombus, cloud) are not connected: a fob read, a forced door, an elevator call or a ButterflyMX visitor release leaves no mark on any camera timeline, so every incident means scrubbing footage by hand. Rhombus has shipped LenelS2 integrations for Elements (June 2026) and OnGuard (August 2026) but not for NetBox, and Sequoyah has confirmed that pulling Rhombus video *into* NetBox is both unnecessary and expensive (third-party video licensing plus a per-camera fee; the old camera server licence alone was about $5,500/yr). Pushing NetBox events *out* to Rhombus carries no NetBox licensing and makes Rhombus the single place to look after an incident.

A second, time-sensitive gap rides along: the parking lobby displays went dark when the old NetVR/VRx camera server died. Sequoyah's view is that a Rhombus-based display needs no Sequoyah involvement. **Interim (2026-11-03):** Rhombus now ships a free Video Wall app for Windows (August 2026) that shows a Console-defined wall in kiosk mode, so the garage monitor (three bay cameras on a 1920×1080 screen) is restored with that app and no code. What only the bridge can add is the **event-driven call-up**: when NetBox reports an event at a garage reader or a Parkworks input, the monitor brings that bay's camera forward. That is this change's display capability.

## What Changes

- New on-prem **collector** service (Docker, building LAN) that subscribes to the NetBox activity stream (NBAPI `StreamEvents`), reconciles gaps from `GetAccessHistory`, and forwards normalized access events outbound over HTTPS to the cloud service. NetBox is never exposed to the internet.
- New cloud **bridge service** (Vercel + Supabase, TypeScript) that receives collector events, maps NetBox readers/portals/elevators to Rhombus cameras, and publishes each event as a custom footage seekpoint on the mapped camera(s) via `/api/camera/createCustomFootageSeekpoints`.
- New **admin UI** (property-manager friendly) for maintaining the reader-to-camera mapping, viewing recent bridged events, and seeing collector/Rhombus health, with an audit log of changes.
- New **health monitoring and alerting**: heartbeat from the collector, detection of stream drops, Rhombus rejections and "no events for N minutes", with email (and optionally Slack) notifications.
- New **parking lobby display** page: a kiosk-mode web page per display that shows live Rhombus camera views plus configurable static text, and **calls up the mapped camera when a NetBox event arrives** (garage readers, gates, Parkworks inputs), authenticated with short-lived federated session tokens minted server-side (no API key in the browser). Until it ships, the garage monitor runs the Rhombus Video Wall app (operations task, no code).
- Repository scaffolding: monorepo with `collector/` and `cloud/` packages, shared event schema, CI, and docs.

Out of scope for v1 (explicitly):
- Writing anything to NetBox (people, credentials, access levels, portals, outputs, events). The bridge is read-only toward NetBox.
- Streaming Rhombus video into NetBox or Magic Monitor. Sequoyah has confirmed this is not needed; licensing makes it unattractive.
- Replacing braXos, ButterflyMX–braXos visitor floor grants, or any elevator logic. braXos remains the Otis Compass head-end.
- Integrating with Parkworks directly. Sequoyah confirmed it is hard-wired (Parkworks outputs → NetBox inputs); no API is involved. The bridge sees Parkworks only as NetBox input/event activity, which needs the wiring map an engineer is being engaged to produce (tasks 2.7).
- Rhombus Access Control hardware, door unlock from the bridge, or two-way control of any kind.
- Face/person identity matching in Rhombus beyond what the seekpoint name/description carries.

## Capabilities

### New Capabilities

- `netbox-event-collection`: Subscribing to NetBox activity in real time, recovering missed activity after disconnects, normalizing events into a stable bridge schema, and delivering them to the cloud service reliably (at-least-once, idempotent) from inside the building network.
- `rhombus-event-publishing`: Turning bridged events into Rhombus footage seekpoints on the correct camera(s) with correct timestamps, names, colours and descriptions; de-duplicating; handling Rhombus rate limits and errors; retaining a queryable event log.
- `camera-mapping-admin`: Authenticated admin web UI and API for maintaining the mapping between NetBox sources (readers, portals, elevators, event names) and Rhombus cameras, with validation against live NetBox and Rhombus inventories and an audit trail.
- `bridge-health-alerting`: Heartbeats, health states, and notifications for collector connectivity, NetBox stream status, Rhombus publishing failures, and event silence; a health page and a machine-readable health endpoint.
- `parking-lobby-display`: Kiosk web pages for the parking lobby PCs that render live Rhombus camera views and static content and call up the mapped camera on NetBox events, using short-lived server-minted tokens, resilient to network blips and unattended for weeks.

### Modified Capabilities

(none — greenfield project)

## Impact

- **New repository code**: `collector/` (Node 26 + TypeScript, Docker image), `cloud/` (Next.js on Vercel with Supabase Auth and Postgres — see design.md Decision 3), `packages/shared/` (event schema, zod validators).
- **External systems touched**: NetBox (read-only NBAPI user with API privileges; Data Integration enabled by Sequoyah), Rhombus (API key with a least-privilege role; federated session tokens for displays), email/Slack for alerts.
- **Building network**: one always-on LAN host with outbound HTTPS to Vercel only (the collector never talks to Rhombus) and outbound HTTP(S) to NetBox. No inbound rules. At Spire this is a **Windows PC**, so the collector ships as a native Windows service (NSSM, bundled Node.js, runs as LocalService); a Docker image is also built for a Linux host. If the PC is vendor-owned (S2 workstation, braXos server) the vendor agrees in writing first.
- **Vendors**: Sequoyah must enable NBAPI and create the API user; Rhombus dealer must confirm API access on Spire's plan and camera UUIDs; ButterflyMX is untouched (its releases appear as NetBox portal events).
- **Dependencies on the wider plan**: NBAPI v1 until the NetBox 6.2+ update, v2 after; the collector must survive that switch with a config change only. The interim garage monitor (Rhombus Video Wall app) can go up immediately; the event call-up needs the collector live and, for Parkworks signals, the wiring map.
