# cloud

Next.js 16 (App Router) on Vercel + Supabase Postgres. Receives events from the collector, maps NetBox sources to Rhombus cameras, publishes timeline markers, hosts the admin UI, and (groups 6–7) health/alerts and the parking lobby displays.

| Piece | State |
| --- | --- |
| Schema (`supabase/migrations/`) | applied to project `xrrroiletweovpfjowbq` |
| `/api/ingest/*`, `/api/cron/publish`, `/api/events`, `/api/health` | done, unit-tested against an in-memory repo; `next build` passes |
| Admin UI (`/admin/*`), magic-link auth, server actions, audit | done; `next build` passes; needs a `profiles` row to sign in (see `docs/operator-guide.md`) |
| Health evaluator, notifications | group 6 |
| Display pages, federated tokens | group 7 |

See `docs/api.md` for endpoints and `.env.example` for configuration. Deploy by connecting the GitHub repo to the Vercel project with root directory `cloud/` and setting the variables from `.env.example`; Vercel Cron picks up `vercel.json`.

```bash
pnpm --filter @spire/cloud test
pnpm --filter @spire/cloud typecheck
pnpm --filter @spire/cloud dev    # needs .env.local
```
