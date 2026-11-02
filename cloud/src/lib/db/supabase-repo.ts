/**
 * Repo backed by Supabase Postgres via the service-role key (server only).
 */
import type { BridgeEvent, Heartbeat, InventoryItem } from '@spire/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { serverEnv } from '../env';
import type {
  AuditRow,
  CameraRow,
  CollectorRow,
  EventQuery,
  EventRow,
  EventStatus,
  InventoryRow,
  Mapping,
  MappingInput,
  PublishJob,
  Repo,
  Settings,
} from './repo';

type Row = Record<string, unknown>;

function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  if (r.data === null) throw new Error(`${what}: no data`);
  return r.data;
}

function eventRow(r: Row): EventRow {
  return {
    id: r.id as string,
    collectorId: r.collector_id as string,
    source: r.source as EventRow['source'],
    kind: r.kind as EventRow['kind'],
    occurredAt: r.occurred_at as string,
    receivedAt: r.received_at as string,
    ingestedAt: r.ingested_at as string,
    netbox: r.netbox as EventRow['netbox'],
    status: r.status as EventStatus,
    targetCameras: (r.target_cameras as string[]) ?? [],
  };
}

function collectorRow(d: Row): CollectorRow {
  return {
    id: d.id as string,
    name: d.name as string,
    secretHash: d.secret_hash as string,
    lastSeenAt: (d.last_seen_at as string | null) ?? null,
    lastHeartbeat: (d.last_heartbeat as Heartbeat | null) ?? null,
    refreshRequested: Boolean(d.refresh_requested),
  };
}

function mappingRow(m: Row): Mapping {
  return {
    id: Number(m.id),
    sourceType: m.source_type as Mapping['sourceType'],
    sourceKey: m.source_key as string,
    sourceNameSnapshot: m.source_name_snapshot as string,
    cameraUuid: m.camera_uuid as string,
    enabled: Boolean(m.enabled),
    overlay: (m.overlay as boolean | null) ?? null,
    colorOverride: (m.color_override as Mapping['colorOverride']) ?? null,
  };
}

function mappingPatch(p: Partial<MappingInput>): Row {
  const out: Row = { updated_at: new Date().toISOString() };
  if (p.sourceType !== undefined) out.source_type = p.sourceType;
  if (p.sourceKey !== undefined) out.source_key = p.sourceKey;
  if (p.sourceNameSnapshot !== undefined) out.source_name_snapshot = p.sourceNameSnapshot;
  if (p.cameraUuid !== undefined) out.camera_uuid = p.cameraUuid;
  if (p.enabled !== undefined) out.enabled = p.enabled;
  if (p.overlay !== undefined) out.overlay = p.overlay;
  if (p.colorOverride !== undefined) out.color_override = p.colorOverride;
  return out;
}

function jobRow(r: Row): PublishJob {
  return {
    id: Number(r.id),
    eventId: r.event_id as string,
    cameraUuid: r.camera_uuid as string,
    status: r.status as PublishJob['status'],
    attempts: Number(r.attempts),
    nextAttemptAt: r.next_attempt_at as string,
    lastErrorCode: (r.last_error_code as string | null) ?? null,
    publishedAt: (r.published_at as string | null) ?? null,
  };
}

export class SupabaseRepo implements Repo {
  constructor(private readonly db: SupabaseClient) {}

  static fromEnv(): SupabaseRepo {
    const env = serverEnv();
    return new SupabaseRepo(
      createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    );
  }

  async getCollector(id: string): Promise<CollectorRow | null> {
    const r = await this.db.from('collectors').select('*').eq('id', id).maybeSingle();
    if (r.error) throw new Error(`getCollector: ${r.error.message}`);
    return r.data ? collectorRow(r.data as Row) : null;
  }

  async listCollectors(): Promise<CollectorRow[]> {
    const r = await this.db.from('collectors').select('*').order('id');
    if (r.error) throw new Error(`listCollectors: ${r.error.message}`);
    return (r.data as Row[]).map(collectorRow);
  }

  async createCollector(id: string, name: string, secretHash: string): Promise<void> {
    const r = await this.db.from('collectors').insert({ id, name, secret_hash: secretHash });
    if (r.error) throw new Error(`createCollector: ${r.error.message}`);
  }

  async deleteCollector(id: string): Promise<void> {
    const r = await this.db.from('collectors').delete().eq('id', id);
    if (r.error) throw new Error(`deleteCollector: ${r.error.message}`);
  }

  async setRefreshRequested(id: string, value: boolean): Promise<void> {
    const r = await this.db.from('collectors').update({ refresh_requested: value }).eq('id', id);
    if (r.error) throw new Error(`setRefreshRequested: ${r.error.message}`);
  }

  async touchCollector(id: string, heartbeat: Heartbeat): Promise<void> {
    const r = await this.db
      .from('collectors')
      .update({ last_seen_at: heartbeat.sentAt, last_heartbeat: heartbeat })
      .eq('id', id);
    if (r.error) throw new Error(`touchCollector: ${r.error.message}`);
  }

  async insertEvents(events: BridgeEvent[]): Promise<string[]> {
    if (events.length === 0) return [];
    const rows = events.map((e) => ({
      id: e.id,
      collector_id: e.collectorId,
      source: e.source,
      kind: e.kind,
      occurred_at: e.occurredAt,
      received_at: e.receivedAt,
      netbox: e.netbox,
    }));
    // ON CONFLICT DO NOTHING, returning what was actually inserted.
    const r = await this.db
      .from('events')
      .upsert(rows, { onConflict: 'id', ignoreDuplicates: true })
      .select('id');
    if (r.error) throw new Error(`insertEvents: ${r.error.message}`);
    return (r.data as { id: string }[]).map((x) => x.id);
  }

  async getEvent(id: string): Promise<EventRow | null> {
    const r = await this.db.from('events').select('*').eq('id', id).maybeSingle();
    if (r.error) throw new Error(`getEvent: ${r.error.message}`);
    return r.data ? eventRow(r.data as Row) : null;
  }

  async setEventTargets(id: string, cameras: string[], status: EventStatus): Promise<void> {
    const r = await this.db.from('events').update({ target_cameras: cameras, status }).eq('id', id);
    if (r.error) throw new Error(`setEventTargets: ${r.error.message}`);
  }

  async updateEventStatus(id: string, status: EventStatus): Promise<void> {
    const r = await this.db.from('events').update({ status }).eq('id', id);
    if (r.error) throw new Error(`updateEventStatus: ${r.error.message}`);
  }

  async queryEvents(q: EventQuery): Promise<EventRow[]> {
    let qb = this.db
      .from('events')
      .select('*')
      .order('occurred_at', { ascending: false })
      .limit(Math.min(q.limit ?? 100, 1000));
    if (q.from) qb = qb.gte('occurred_at', q.from);
    if (q.to) qb = qb.lte('occurred_at', q.to);
    if (q.kind) qb = qb.eq('kind', q.kind);
    if (q.status) qb = qb.eq('status', q.status);
    if (q.reader) qb = qb.ilike('netbox->>readerName', `%${q.reader}%`);
    if (q.person) qb = qb.ilike('netbox->>personName', `%${q.person}%`);
    const r = await qb;
    if (r.error) throw new Error(`queryEvents: ${r.error.message}`);
    return (r.data as Row[]).map(eventRow);
  }

  async enqueueJobs(jobs: { eventId: string; cameraUuid: string }[]): Promise<void> {
    if (jobs.length === 0) return;
    const r = await this.db.from('publish_jobs').upsert(
      jobs.map((j) => ({ event_id: j.eventId, camera_uuid: j.cameraUuid })),
      { onConflict: 'event_id,camera_uuid', ignoreDuplicates: true },
    );
    if (r.error) throw new Error(`enqueueJobs: ${r.error.message}`);
  }

  async dueJobs(limit: number, now: string): Promise<PublishJob[]> {
    const r = await this.db
      .from('publish_jobs')
      .select('*')
      .eq('status', 'pending')
      .lte('next_attempt_at', now)
      .order('id', { ascending: true })
      .limit(limit);
    if (r.error) throw new Error(`dueJobs: ${r.error.message}`);
    return (r.data as Row[]).map(jobRow);
  }

  async markJobsPublished(ids: number[], at: string): Promise<void> {
    if (ids.length === 0) return;
    const r = await this.db.rpc('mark_jobs_published', { job_ids: ids, at });
    if (r.error) throw new Error(`markJobsPublished: ${r.error.message}`);
  }

  async markJobsRetry(ids: number[], nextAttemptAt: string, errorCode: string): Promise<void> {
    if (ids.length === 0) return;
    const r = await this.db.rpc('mark_jobs_retry', {
      job_ids: ids,
      next_at: nextAttemptAt,
      code: errorCode,
    });
    if (r.error) throw new Error(`markJobsRetry: ${r.error.message}`);
  }

  async markJobsFailed(ids: number[], errorCode: string): Promise<void> {
    if (ids.length === 0) return;
    const r = await this.db.rpc('mark_jobs_failed', { job_ids: ids, code: errorCode });
    if (r.error) throw new Error(`markJobsFailed: ${r.error.message}`);
  }

  async jobsForEvent(eventId: string): Promise<PublishJob[]> {
    const r = await this.db.from('publish_jobs').select('*').eq('event_id', eventId);
    if (r.error) throw new Error(`jobsForEvent: ${r.error.message}`);
    return (r.data as Row[]).map(jobRow);
  }

  async countPendingJobs(): Promise<number> {
    const r = await this.db
      .from('publish_jobs')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending');
    if (r.error) throw new Error(`countPendingJobs: ${r.error.message}`);
    return r.count ?? 0;
  }

  async listMappings(): Promise<Mapping[]> {
    const r = await this.db.from('mappings').select('*').order('id');
    if (r.error) throw new Error(`listMappings: ${r.error.message}`);
    return (r.data as Row[]).map(mappingRow);
  }

  async upsertMapping(m: MappingInput): Promise<Mapping> {
    const r = await this.db
      .from('mappings')
      .upsert(
        {
          source_type: m.sourceType,
          source_key: m.sourceKey,
          source_name_snapshot: m.sourceNameSnapshot,
          camera_uuid: m.cameraUuid,
          enabled: m.enabled,
          overlay: m.overlay,
          color_override: m.colorOverride,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'source_type,source_key,camera_uuid' },
      )
      .select('*')
      .single();
    if (r.error) throw new Error(`upsertMapping: ${r.error.message}`);
    return mappingRow(r.data as Row);
  }

  async updateMapping(id: number, patch: Partial<MappingInput>): Promise<Mapping | null> {
    const r = await this.db
      .from('mappings')
      .update(mappingPatch(patch))
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (r.error) throw new Error(`updateMapping: ${r.error.message}`);
    return r.data ? mappingRow(r.data as Row) : null;
  }

  async deleteMapping(id: number): Promise<Mapping | null> {
    const r = await this.db.from('mappings').delete().eq('id', id).select('*').maybeSingle();
    if (r.error) throw new Error(`deleteMapping: ${r.error.message}`);
    return r.data ? mappingRow(r.data as Row) : null;
  }

  async replaceMappings(items: MappingInput[]): Promise<void> {
    const del = await this.db.from('mappings').delete().gte('id', 0);
    if (del.error) throw new Error(`replaceMappings(delete): ${del.error.message}`);
    if (items.length === 0) return;
    const ins = await this.db.from('mappings').insert(
      items.map((m) => ({
        source_type: m.sourceType,
        source_key: m.sourceKey,
        source_name_snapshot: m.sourceNameSnapshot,
        camera_uuid: m.cameraUuid,
        enabled: m.enabled,
        overlay: m.overlay,
        color_override: m.colorOverride,
      })),
    );
    if (ins.error) throw new Error(`replaceMappings(insert): ${ins.error.message}`);
  }

  async getSettings(): Promise<Settings> {
    const d = must(
      await this.db.from('settings').select('*').eq('id', 1).single(),
      'getSettings',
    ) as Row;
    return {
      unmappedPolicy: d.unmapped_policy as Settings['unmappedPolicy'],
      catchAllCamera: (d.catch_all_camera as string | null) ?? null,
      publishKinds: (d.publish_kinds as string[]) ?? [],
      overlayKinds: (d.overlay_kinds as string[]) ?? [],
      quietHours: d.quiet_hours as Settings['quietHours'],
      eventSilenceHours: Number(d.event_silence_hours),
      alertRecipients: (d.alert_recipients as string[]) ?? [],
      slackWebhook: (d.slack_webhook as string | null) ?? null,
    };
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const row: Row = { updated_at: new Date().toISOString() };
    if (patch.unmappedPolicy !== undefined) row.unmapped_policy = patch.unmappedPolicy;
    if (patch.catchAllCamera !== undefined) row.catch_all_camera = patch.catchAllCamera;
    if (patch.publishKinds !== undefined) row.publish_kinds = patch.publishKinds;
    if (patch.overlayKinds !== undefined) row.overlay_kinds = patch.overlayKinds;
    if (patch.quietHours !== undefined) row.quiet_hours = patch.quietHours;
    if (patch.eventSilenceHours !== undefined) row.event_silence_hours = patch.eventSilenceHours;
    if (patch.alertRecipients !== undefined) row.alert_recipients = patch.alertRecipients;
    if (patch.slackWebhook !== undefined) row.slack_webhook = patch.slackWebhook;
    const r = await this.db.from('settings').update(row).eq('id', 1);
    if (r.error) throw new Error(`updateSettings: ${r.error.message}`);
    return this.getSettings();
  }

  async listInventory(): Promise<InventoryRow[]> {
    const r = await this.db.from('netbox_inventory').select('*').order('type').order('name');
    if (r.error) throw new Error(`listInventory: ${r.error.message}`);
    return (r.data as Row[]).map((i) => ({
      type: i.type as InventoryRow['type'],
      key: i.key as string,
      name: i.name as string,
      description: (i.description as string | null) ?? null,
      readers: (i.readers as InventoryRow['readers']) ?? null,
      seenAt: i.seen_at as string,
      missing: Boolean(i.missing),
    }));
  }

  async listAudit(limit: number): Promise<AuditRow[]> {
    const r = await this.db
      .from('audit_log')
      .select('*')
      .order('id', { ascending: false })
      .limit(limit);
    if (r.error) throw new Error(`listAudit: ${r.error.message}`);
    return (r.data as Row[]).map((a) => ({
      id: Number(a.id),
      actor: a.actor as string,
      action: a.action as string,
      objectType: a.object_type as string,
      objectId: (a.object_id as string | null) ?? null,
      before: a.before,
      after: a.after,
      at: a.at as string,
    }));
  }

  async countEventsSince(since: string): Promise<Record<EventStatus, number>> {
    const out: Record<EventStatus, number> = {
      pending: 0,
      published: 0,
      partial: 0,
      failed: 0,
      unmapped: 0,
      ignored: 0,
    };
    const r = await this.db.from('events').select('status').gte('ingested_at', since);
    if (r.error) throw new Error(`countEventsSince: ${r.error.message}`);
    for (const row of r.data as { status: EventStatus }[]) out[row.status] += 1;
    return out;
  }

  async listCameras(): Promise<CameraRow[]> {
    const r = await this.db.from('rhombus_cameras').select('*').order('name');
    if (r.error) throw new Error(`listCameras: ${r.error.message}`);
    return (r.data as Row[]).map((c) => ({
      uuid: c.uuid as string,
      name: c.name as string,
      location: (c.location as string | null) ?? null,
      missing: Boolean(c.missing),
    }));
  }

  async upsertCameras(
    cameras: { uuid: string; name: string; location: string | null }[],
  ): Promise<void> {
    const seenAt = new Date().toISOString();
    if (cameras.length > 0) {
      const r = await this.db.from('rhombus_cameras').upsert(
        cameras.map((c) => ({
          uuid: c.uuid,
          name: c.name,
          location: c.location,
          seen_at: seenAt,
          missing: false,
        })),
        { onConflict: 'uuid' },
      );
      if (r.error) throw new Error(`upsertCameras: ${r.error.message}`);
    }
    const r2 = await this.db
      .from('rhombus_cameras')
      .update({ missing: true })
      .lt('seen_at', seenAt);
    if (r2.error) throw new Error(`upsertCameras(missing): ${r2.error.message}`);
  }

  async replaceInventory(items: InventoryItem[], seenAt: string): Promise<void> {
    if (items.length > 0) {
      const r = await this.db.from('netbox_inventory').upsert(
        items.map((i) => ({
          type: i.type,
          key: i.key,
          name: i.name,
          description: i.description ?? null,
          readers: i.readers ?? null,
          raw: i.raw ?? null,
          seen_at: seenAt,
          missing: false,
        })),
        { onConflict: 'type,key' },
      );
      if (r.error) throw new Error(`replaceInventory: ${r.error.message}`);
    }
    const r2 = await this.db
      .from('netbox_inventory')
      .update({ missing: true })
      .lt('seen_at', seenAt);
    if (r2.error) throw new Error(`replaceInventory(missing): ${r2.error.message}`);
  }

  async audit(entry: {
    actor: string;
    action: string;
    objectType: string;
    objectId?: string;
    before?: unknown;
    after?: unknown;
  }): Promise<void> {
    const r = await this.db.from('audit_log').insert({
      actor: entry.actor,
      action: entry.action,
      object_type: entry.objectType,
      object_id: entry.objectId ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
    });
    if (r.error) throw new Error(`audit: ${r.error.message}`);
  }
}
