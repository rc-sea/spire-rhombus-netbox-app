# Deploying the collector on a Windows PC

The collector runs as a native Windows service — no Docker. It bundles its own Node.js, runs as the low-privilege `LocalService` account, starts at boot before anyone logs in, restarts itself on failure, and makes outbound connections only (to NetBox on the LAN and to the cloud service over HTTPS). Nothing needs to reach it.

For a Linux host use [`DEPLOY.md`](DEPLOY.md) (Docker) instead.

## Host

- Windows 10/11 or Windows Server 2019+, 64-bit, on the same network as NetBox. 2 GB RAM and 1 GB disk are plenty.
- If the PC belongs to a vendor (the S2 client workstation, the braXos server), get their written OK first.
- Set the BIOS to power on after power loss; Windows Update to install and restart outside business hours. The service survives reboots; nobody needs to be logged in.
- Firewall: outbound TCP 443 to the cloud service (`*.vercel.app` or the custom domain) and outbound to NetBox's IP on its web port (80 or 443). No inbound rules. The collector never talks to Rhombus.
- Time: Windows Time service on (default). Event timestamps come from NetBox; spool and health use PC time.
- [NSSM](https://nssm.cc) — `winget install NSSM.NSSM` in an elevated prompt, or download `nssm.exe` and drop it next to `install.ps1`.

## Before first start (from Sequoyah)

| Item | Where it goes |
| --- | --- |
| NetBox IP/hostname and web port, HTTP or HTTPS | `NETBOX_BASE_URL` in `collector.env` |
| A dedicated NetBox user with API privileges and a read-only role | `NETBOX_USERNAME` in `collector.env`; password in `secrets\netbox_password` |
| NBAPI enabled on Configuration → Site Settings → Network Controller → Data Integration: Enabled, Use Authentication, Use login username/password (and "Enable V2" if present) | nothing to configure here; the collector probes |
| Current NetBox version | record in `docs/environment.md` |

And from the cloud admin UI, **Collectors → New collector**: a token of the form `spire-collector-1.XXXX…`. It is shown once; it goes in `secrets\cloud_secret`.

## Install

1. Download `spire-collector-windows-x64-<version>.zip` from the GitHub release (or build it on a Mac/Linux box with `collector/scripts/package-windows.sh`) and unzip it anywhere, e.g. `C:\Users\<you>\Downloads\spire-collector`.
2. Open **PowerShell as Administrator**, then:

   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   cd C:\Users\<you>\Downloads\spire-collector
   .\install.ps1
   ```

   The script installs to `C:\Program Files\SpireBridge`, creates `C:\ProgramData\SpireBridge\` with `collector.env`, `secrets\`, `data\`, `logs\`, registers the service, and tells you which secret files are still missing.

3. Fill in the configuration and secrets:

   ```powershell
   notepad C:\ProgramData\SpireBridge\collector.env          # NETBOX_BASE_URL, NETBOX_USERNAME, CLOUD_BASE_URL
   Set-Content -NoNewline C:\ProgramData\SpireBridge\secrets\netbox_password 'THE-NETBOX-PASSWORD'
   Set-Content -NoNewline C:\ProgramData\SpireBridge\secrets\cloud_secret    'spire-collector-1.XXXX'
   Start-Service SpireBridgeCollector
   ```

4. Watch it come up:

   ```powershell
   Get-Content -Tail 50 -Wait C:\ProgramData\SpireBridge\logs\collector.log
   ```

   A healthy start logs, in order: `NetBox probe` (with `pathFamily` and `apiVersion`), `collector started`, `NetBox stream connected`, `inventory published`. The cloud **Health** page shows the collector live within a minute.

## Operating

| Task | Command (elevated PowerShell) |
| --- | --- |
| Status | `Get-Service SpireBridgeCollector` |
| Logs | `Get-Content -Tail 100 -Wait C:\ProgramData\SpireBridge\logs\collector.log` (JSON lines; `LOG_LEVEL=debug` in `collector.env` for more) |
| Health from the box | `Invoke-RestMethod http://127.0.0.1:9108/` — the same heartbeat the cloud sees |
| Change config | edit `collector.env`, then `Restart-Service SpireBridgeCollector` |
| Rotate a secret | overwrite the file in `secrets\`, then `Restart-Service SpireBridgeCollector` |
| Upgrade | unzip the new release, run its `install.ps1` again — config, secrets and the spool are kept |
| Rollback | run the previous release's `install.ps1` |
| Stop (e.g. during the NetBox update) | `Stop-Service SpireBridgeCollector`; on `Start-Service` it reconciles the gap from access history |
| Remove | `.\uninstall.ps1` (add `-PurgeData` to also delete config, secrets and spool) |

**NetBox update day:** nothing to change. The collector logs `HTTP 410` on the legacy path, moves to `/nbws`, and reports the new `apiVersion` in the next heartbeat. If the stream stays `stream-down` afterwards, set `NBAPI_STREAM_PATH` after checking with Sequoyah (see `docs/netbox-nbapi.md`).

## What is on the box

| Path | Contents | Who can read |
| --- | --- | --- |
| `C:\Program Files\SpireBridge\app` | compiled collector + dependencies, `build.json` (version/commit) | everyone (no secrets inside) |
| `C:\Program Files\SpireBridge\node` | `node.exe` | everyone |
| `C:\ProgramData\SpireBridge\collector.env` | configuration (no secrets) | Administrators, SYSTEM, LocalService |
| `C:\ProgramData\SpireBridge\secrets\` | `netbox_password`, `cloud_secret` | Administrators, SYSTEM; LocalService read-only |
| `C:\ProgramData\SpireBridge\data\spool.sqlite` | undelivered events (survives restarts and outages) | Administrators, SYSTEM, LocalService |
| `C:\ProgramData\SpireBridge\logs\` | `collector.log`, rotated at 10 MB / daily | Administrators, SYSTEM, LocalService |

The service runs as `NT AUTHORITY\LocalService`: it cannot read other users' files, install software, or accept inbound connections, and it has no NetBox write capability because the collector's command allow-list is read-only.

## Troubleshooting

- **Service stops immediately / restarts in a loop** — read the end of `collector.log`. `Missing NETBOX_PASSWORD` means a secret file is absent or unreadable by LocalService (re-run `install.ps1` to fix permissions). `NetBox probe failed` with `ECONNREFUSED`/`ETIMEDOUT` means wrong `NETBOX_BASE_URL` or a firewall between the PC and NetBox.
- **`auth-failed`** in the heartbeat — the NetBox API user's password changed, or the NetBox user lacks API privileges.
- **`cloudStatus: auth-failed`** — the collector token was removed in the admin UI; create a new collector and replace `secrets\cloud_secret`.
- **Script won't run** ("running scripts is disabled") — you skipped `Set-ExecutionPolicy -Scope Process Bypass`, which affects only that window.
- **Antivirus quarantines `node.exe`** — it's the stock Node.js binary; the installer prints its path, add an exclusion for `C:\Program Files\SpireBridge\node\node.exe`.
