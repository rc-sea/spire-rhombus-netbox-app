import { EventKind } from '@spire/shared';
import type { EventQuery, EventStatus } from '@/lib/db/repo';
import { serverEnv } from '@/lib/env';
import { localTime } from '@/lib/format';
import { getRepo } from '@/lib/services';

export const dynamic = 'force-dynamic';

const STATUSES: EventStatus[] = [
  'pending',
  'published',
  'partial',
  'failed',
  'unmapped',
  'ignored',
];

type Search = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? '';
}

/** Interpret a datetime-local value (building time) as an ISO instant. */
function localToIso(value: string, tz: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(`${value}:00Z`);
  if (Number.isNaN(d.getTime())) return undefined;
  // Find the offset of `tz` at that wall-clock time and shift.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asIfUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  const offsetMs = asIfUtc - d.getTime();
  return new Date(d.getTime() - offsetMs).toISOString();
}

export default async function EventsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const tz = serverEnv().SITE_TIMEZONE;
  const kind = first(sp.kind);
  const status = first(sp.status);
  const reader = first(sp.reader);
  const person = first(sp.person);
  const from = first(sp.from);
  const to = first(sp.to);
  const limit = Math.min(500, Math.max(10, Number(first(sp.limit)) || 100));

  const q: EventQuery = { limit };
  if (kind && (EventKind.options as string[]).includes(kind)) q.kind = kind;
  if (status && (STATUSES as string[]).includes(status)) q.status = status as EventStatus;
  if (reader) q.reader = reader;
  if (person) q.person = person;
  const fromIso = localToIso(from, tz);
  const toIso = localToIso(to, tz);
  if (fromIso) q.from = fromIso;
  if (toIso) q.to = toIso;

  const events = await getRepo().queryEvents(q);

  return (
    <>
      <h1>Events</h1>
      <form method="get" className="row">
        <label>
          Kind
          <select name="kind" defaultValue={kind}>
            <option value="">any</option>
            {EventKind.options.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue={status}>
            <option value="">any</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reader / door contains
          <input type="text" name="reader" defaultValue={reader} />
        </label>
        <label>
          Person contains
          <input type="text" name="person" defaultValue={person} />
        </label>
        <label>
          From ({tz})
          <input type="datetime-local" name="from" defaultValue={from} />
        </label>
        <label>
          To ({tz})
          <input type="datetime-local" name="to" defaultValue={to} />
        </label>
        <label>
          Limit
          <input type="number" name="limit" min={10} max={500} defaultValue={limit} />
        </label>
        <button type="submit">Filter</button>
      </form>
      <p className="quiet">
        {events.length} event{events.length === 1 ? '' : 's'} shown, newest first. Times are
        building time ({tz}). The person column shows what NetBox reported; this bridge never
        changes NetBox data.
      </p>
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>Kind</th>
            <th>Where</th>
            <th>Who</th>
            <th>Detail</th>
            <th>Status</th>
            <th>Cameras</th>
            <th>Src</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id}>
              <td>{localTime(e.occurredAt, tz)}</td>
              <td>
                <code>{e.kind}</code>
              </td>
              <td>
                {e.netbox.readerName ??
                  e.netbox.portalName ??
                  e.netbox.nodeName ??
                  e.netbox.eventName ??
                  '—'}
              </td>
              <td>
                {e.netbox.personName ?? (e.netbox.personId ? `ID ${e.netbox.personId}` : '—')}
              </td>
              <td className="quiet">
                {[e.netbox.descName, e.netbox.detail ?? e.netbox.reason]
                  .filter(Boolean)
                  .join(' — ')}
              </td>
              <td>
                <span className={e.status === 'published' ? 'badge ok' : 'badge'}>{e.status}</span>
              </td>
              <td>{e.targetCameras.length}</td>
              <td className="quiet">{e.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
