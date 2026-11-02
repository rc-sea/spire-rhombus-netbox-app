import { type CollectorAction, Heartbeat } from '@spire/shared';
import { NextResponse } from 'next/server';
import { json, readJson, requireCollector } from '@/lib/http';
import { recordHeartbeat } from '@/lib/ingest';
import { getRepo } from '@/lib/services';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const who = await requireCollector(req);
  if (who instanceof NextResponse) return who;
  const parsed = Heartbeat.safeParse(await readJson(req));
  if (!parsed.success) return json({ error: 'invalid heartbeat' }, 400);
  if (parsed.data.collectorId !== who.id) return json({ error: 'collectorId mismatch' }, 400);
  // The admin UI sets collectors.refresh_requested; we hand the action out once and clear it.
  const repo = getRepo();
  const row = await repo.getCollector(who.id);
  const actions: CollectorAction[] = row?.refreshRequested ? ['refresh-inventory'] : [];
  const res = await recordHeartbeat(repo, who.id, parsed.data, actions);
  if (row?.refreshRequested) await repo.setRefreshRequested(who.id, false);
  return json(res);
}
