import { serverEnv } from '@/lib/env';
import { localTime } from '@/lib/format';
import { getRepo } from '@/lib/services';

export const dynamic = 'force-dynamic';

function short(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = JSON.stringify(v);
  return s.length > 160 ? `${s.slice(0, 159)}…` : s;
}

export default async function AuditPage() {
  const tz = serverEnv().SITE_TIMEZONE;
  const rows = await getRepo().listAudit(200);
  return (
    <>
      <h1>Audit log</h1>
      <p className="quiet">
        Every change made through this UI, newest first (last 200). Secrets are never recorded.
      </p>
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>Action</th>
            <th>Object</th>
            <th>Before</th>
            <th>After</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{localTime(r.at, tz)}</td>
              <td>{r.actor}</td>
              <td>
                <code>{r.action}</code>
              </td>
              <td>
                {r.objectType}
                {r.objectId ? (
                  <>
                    {' '}
                    <code>{r.objectId}</code>
                  </>
                ) : null}
              </td>
              <td className="quiet">
                <code>{short(r.before)}</code>
              </td>
              <td className="quiet">
                <code>{short(r.after)}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
