'use server';
/**
 * Server actions for the admin UI. Every mutation: admin role check → service
 * repo → audit entry → revalidate. Inputs are validated with zod.
 */
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requirePageUser } from '@/lib/auth/session';
import { generateSecret, hashSecret } from '@/lib/collector-auth';
import type { Mapping, MappingInput, Settings } from '@/lib/db/repo';
import { getRepo, getRhombus } from '@/lib/services';

const Color = z.enum(['BLUE', 'RED', 'PURPLE', 'TAN', 'ORANGE', 'TEAL', 'GRAY', 'BLACK']);
const MappingSchema = z.object({
  sourceType: z.enum(['reader', 'portal', 'elevator', 'event']),
  sourceKey: z.string().min(1).max(200),
  sourceNameSnapshot: z.string().min(1).max(200),
  cameraUuid: z.string().min(1).max(64),
  enabled: z.boolean().default(true),
  overlay: z.boolean().nullable().default(null),
  colorOverride: Color.nullable().default(null),
});

export type ActionResult<T = undefined> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string };

async function admin() {
  return requirePageUser('admin');
}

function bool(v: FormDataEntryValue | null): boolean {
  return v === 'on' || v === 'true' || v === '1';
}

export async function createMapping(form: FormData): Promise<ActionResult<Mapping>> {
  const user = await admin();
  const parsed = MappingSchema.safeParse({
    sourceType: form.get('sourceType'),
    sourceKey: form.get('sourceKey'),
    sourceNameSnapshot: form.get('sourceNameSnapshot'),
    cameraUuid: form.get('cameraUuid'),
    enabled: true,
    overlay: null,
    colorOverride: null,
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'invalid' };
  const repo = getRepo();
  const row = await repo.upsertMapping(parsed.data);
  await repo.audit({
    actor: user.email,
    action: 'mapping.create',
    objectType: 'mapping',
    objectId: String(row.id),
    after: row,
  });
  revalidatePath('/admin/mappings');
  return { ok: true, data: row };
}

export async function patchMapping(
  id: number,
  patch: Partial<MappingInput>,
): Promise<ActionResult<Mapping>> {
  const user = await admin();
  const parsed = MappingSchema.partial().safeParse(patch);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'invalid' };
  const repo = getRepo();
  const before = (await repo.listMappings()).find((m) => m.id === id) ?? null;
  const row = await repo.updateMapping(id, parsed.data as Partial<MappingInput>);
  if (!row) return { ok: false, error: 'mapping not found' };
  await repo.audit({
    actor: user.email,
    action: 'mapping.update',
    objectType: 'mapping',
    objectId: String(id),
    before,
    after: row,
  });
  revalidatePath('/admin/mappings');
  return { ok: true, data: row };
}

export async function toggleMapping(form: FormData): Promise<void> {
  const id = Number(form.get('id'));
  const enabled = bool(form.get('enabled'));
  await patchMapping(id, { enabled });
}

export async function setMappingOverlay(form: FormData): Promise<void> {
  const id = Number(form.get('id'));
  const v = String(form.get('overlay'));
  await patchMapping(id, { overlay: v === 'default' ? null : v === 'on' });
}

export async function setMappingColor(form: FormData): Promise<void> {
  const id = Number(form.get('id'));
  const v = String(form.get('color'));
  await patchMapping(id, {
    colorOverride: v === 'default' ? null : (v as MappingInput['colorOverride']),
  });
}

export async function removeMapping(form: FormData): Promise<void> {
  const user = await admin();
  const id = Number(form.get('id'));
  const repo = getRepo();
  const before = await repo.deleteMapping(id);
  if (before)
    await repo.audit({
      actor: user.email,
      action: 'mapping.delete',
      objectType: 'mapping',
      objectId: String(id),
      before,
    });
  revalidatePath('/admin/mappings');
}

/**
 * Plain-form variant: the mapping editor submits one `source` field encoded as
 * `type|key|name` (from the inventory select) plus `cameraUuid`.
 */
export async function createMappingForm(form: FormData): Promise<void> {
  const source = String(form.get('source') ?? '');
  if (source) {
    const [sourceType, sourceKey, ...rest] = source.split('|');
    form.set('sourceType', sourceType ?? '');
    form.set('sourceKey', sourceKey ?? '');
    form.set('sourceNameSnapshot', rest.join('|') || sourceKey || '');
  }
  await createMapping(form);
}

export async function saveSettings(form: FormData): Promise<void> {
  const user = await admin();
  const repo = getRepo();
  const before = await repo.getSettings();
  const kinds = form.getAll('publishKinds').map(String);
  const overlayKinds = form.getAll('overlayKinds').map(String);
  const patch: Partial<Settings> = {
    unmappedPolicy: form.get('unmappedPolicy') === 'catch-all' ? 'catch-all' : 'ignore',
    catchAllCamera: String(form.get('catchAllCamera') ?? '') || null,
    publishKinds: kinds,
    overlayKinds,
    quietHours: {
      start: String(form.get('quietStart') ?? '01:00'),
      end: String(form.get('quietEnd') ?? '05:00'),
      days: form.getAll('quietDays').map((d) => Number(d)),
    },
    eventSilenceHours: Math.max(1, Number(form.get('eventSilenceHours') ?? 4) || 4),
    alertRecipients: String(form.get('alertRecipients') ?? '')
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  };
  const slack = String(form.get('slackWebhook') ?? '');
  if (slack !== '') patch.slackWebhook = slack === '-' ? null : slack;
  const after = await repo.updateSettings(patch);
  const { slackWebhook: _b, ...beforeSafe } = before;
  const { slackWebhook: _a, ...afterSafe } = after;
  await repo.audit({
    actor: user.email,
    action: 'settings.update',
    objectType: 'settings',
    objectId: '1',
    before: beforeSafe,
    after: afterSafe,
  });
  revalidatePath('/admin/settings');
}

export async function createCollector(
  form: FormData,
): Promise<ActionResult<{ id: string; token: string }>> {
  const user = await admin();
  const id = String(form.get('id') ?? '').trim();
  const name = String(form.get('name') ?? '').trim();
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id))
    return { ok: false, error: 'id: lowercase letters, digits and dashes' };
  if (!name) return { ok: false, error: 'name is required' };
  const repo = getRepo();
  if (await repo.getCollector(id)) return { ok: false, error: 'a collector with that id exists' };
  const secret = generateSecret();
  await repo.createCollector(id, name, hashSecret(secret));
  await repo.audit({
    actor: user.email,
    action: 'collector.create',
    objectType: 'collector',
    objectId: id,
    after: { id, name },
  });
  revalidatePath('/admin/collectors');
  return { ok: true, data: { id, token: `${id}.${secret}` } };
}

export async function removeCollector(form: FormData): Promise<void> {
  const user = await admin();
  const id = String(form.get('id'));
  const repo = getRepo();
  await repo.deleteCollector(id);
  await repo.audit({
    actor: user.email,
    action: 'collector.delete',
    objectType: 'collector',
    objectId: id,
  });
  revalidatePath('/admin/collectors');
}

export async function requestInventoryRefresh(form: FormData): Promise<void> {
  const user = await admin();
  const id = String(form.get('id'));
  const repo = getRepo();
  await repo.setRefreshRequested(id, true);
  await repo.audit({
    actor: user.email,
    action: 'collector.refresh-inventory',
    objectType: 'collector',
    objectId: id,
  });
  revalidatePath('/admin/collectors');
  revalidatePath('/admin/mappings');
}

export async function refreshCameras(): Promise<ActionResult<{ count: number }>> {
  const user = await admin();
  try {
    const cams = await getRhombus().listCameras();
    const repo = getRepo();
    await repo.upsertCameras(
      cams.map((c) => ({ uuid: c.uuid, name: c.name, location: c.locationUuid ?? null })),
    );
    await repo.audit({
      actor: user.email,
      action: 'cameras.refresh',
      objectType: 'rhombus',
      after: { count: cams.length },
    });
    revalidatePath('/admin/cameras');
    revalidatePath('/admin/mappings');
    return { ok: true, data: { count: cams.length } };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function sendTestMarker(form: FormData): Promise<ActionResult> {
  const user = await admin();
  const cameraUuid = String(form.get('cameraUuid') ?? '');
  if (!cameraUuid) return { ok: false, error: 'camera required' };
  try {
    await getRhombus().createSeekpoints(cameraUuid, [
      {
        name: 'Bridge test',
        timestampMs: Date.now(),
        color: 'TEAL',
        description: `Test marker sent by ${user.email}`,
        displayOverlay: true,
      },
    ]);
    await getRepo().audit({
      actor: user.email,
      action: 'rhombus.test-marker',
      objectType: 'camera',
      objectId: cameraUuid,
    });
    return { ok: true, message: 'Marker sent. Check the camera timeline in the Rhombus Console.' };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Export all mappings as JSON text. */
export async function exportMappings(): Promise<string> {
  await requirePageUser('viewer');
  const rows = await getRepo().listMappings();
  return JSON.stringify(
    rows.map(({ id: _id, ...m }) => m),
    null,
    2,
  );
}

export interface ImportDiff {
  add: MappingInput[];
  change: { before: Mapping; after: MappingInput }[];
  remove: Mapping[];
  unchanged: number;
}

function key(m: { sourceType: string; sourceKey: string; cameraUuid: string }): string {
  return `${m.sourceType}|${m.sourceKey}|${m.cameraUuid}`;
}

export async function previewImport(text: string): Promise<ActionResult<ImportDiff>> {
  await admin();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'not valid JSON' };
  }
  const parsed = z.array(MappingSchema).safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: `row ${String(parsed.error.issues[0]?.path[0] ?? '?')}: ${parsed.error.issues[0]?.message}`,
    };
  const current = await getRepo().listMappings();
  const curByKey = new Map(current.map((m) => [key(m), m]));
  const incoming = new Map(parsed.data.map((m) => [key(m), m]));
  const diff: ImportDiff = { add: [], change: [], remove: [], unchanged: 0 };
  for (const [k, m] of incoming) {
    const c = curByKey.get(k);
    if (!c) diff.add.push(m);
    else if (
      c.enabled !== m.enabled ||
      c.overlay !== m.overlay ||
      c.colorOverride !== m.colorOverride ||
      c.sourceNameSnapshot !== m.sourceNameSnapshot
    )
      diff.change.push({ before: c, after: m });
    else diff.unchanged += 1;
  }
  for (const [k, c] of curByKey) if (!incoming.has(k)) diff.remove.push(c);
  return { ok: true, data: diff };
}

export async function applyImport(text: string): Promise<ActionResult<{ count: number }>> {
  const user = await admin();
  const preview = await previewImport(text);
  if (!preview.ok) return preview;
  const items = z.array(MappingSchema).parse(JSON.parse(text));
  const repo = getRepo();
  const before = await repo.listMappings();
  await repo.replaceMappings(items);
  await repo.audit({
    actor: user.email,
    action: 'mapping.import',
    objectType: 'mapping',
    before: { count: before.length },
    after: { count: items.length, diff: preview.data },
  });
  revalidatePath('/admin/mappings');
  return { ok: true, data: { count: items.length } };
}
