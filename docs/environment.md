# Environment (no secrets in this file)

| Item | Value | Owner | Status |
| --- | --- | --- | --- |
| GitHub repo | https://github.com/rc-sea/spire-rhombus-netbox-app | RC | created |
| Vercel team / project | _fill in_ | RC | created (2026-11-02) |
| Supabase project | "Spire Netbox Rhombus integration", ref `xrrroiletweovpfjowbq`, Postgres 17 | RC | created (2026-11-02) |
| Supabase region | us-east-2 | RC | |
| NetBox IP / hostname | _fill in_ | Sequoyah | pending |
| NetBox HTTP or HTTPS; certificate | _fill in_ | Sequoyah | pending |
| NetBox version / NBAPI version | _fill in_ (`GetAPIVersion`) | Sequoyah | pending |
| NBAPI enabled (Data Integration tab) | | Sequoyah | pending |
| NetBox API user (read-only role) | username only here; password in collector Docker secret | Sequoyah | pending |
| LAN host for collector | Windows PC on the NetBox LAN (_hostname/owner: fill in_; if vendor-owned, written OK needed); outbound 443 + NetBox only | RC / property manager | pending |
| Rhombus org region | US (`api2.rhombussystems.com`) | | assumed |
| Rhombus API key role | camera read, seekpoint create, media URIs, federated token | Rhombus dealer / RC | pending |
| Rhombus camera UUIDs | from `getMinimalCameraStateList`; stored in `rhombus_cameras` table | | pending |
| Parking lobby display PCs | model, OS, browser version, resolution — _fill in_ | property manager | pending |
| Garage monitor (interim) | Windows mini-PC, hardware H.264 decode, 8 GB RAM, wired; 1920×1080 screen; Rhombus Video Wall app activated to Spire's org; wall: three bay cameras — _fill in_ | RC / property manager | pending |
| Parkworks wiring map | engineer survey → `docs/parkworks.md` | engineer / Parkworks | requested |
| Alert recipients | _fill in_ | board | pending |
| Site timezone | America/Los_Angeles | | |
