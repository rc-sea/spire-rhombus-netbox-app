import { serverEnv } from '@/lib/env';
import { ago, localTime, stale } from '@/lib/format';
import { getRepo } from '@/lib/services';

export const dynamic = 'force-dynamic';

const DAY_MS = 24 * 60 * 60 * 1000;
const COLLECTOR_STALE_MS = 5 * 60 * 1000;

export default async function HealthPage() {
  const repo = getRepo();
  const tz = serverEnv().SITE_TIMEZONE;
  const now = new Date();
  const [collectors, counts, pending, cameras, mappings, recent] = await Promise.all([
    repo.listCollectors(),
    repo.countEventsSince(new Date(now.getTime() - DAY_MS).toISOString()),
    repo.countPendingJobs(),
    repo.listCameras(),
    repo.listMappings(),
    repo.queryEvents({ limit: 1 }),
  ]);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const anyStale =
    collectors.length === 0 || collectors.some((c) => stale(c.lastSeenAt, COLLECTOR_STALE_MS, now));
  const missingCams = cameras.filter((c) => c.missing).length;
  const lastEvent = recent[0]?.occurredAt ?? null;

  return (
    <>
      <h1>Health</h1>
      <div className="cards">
        <div className="card">
          <div className="quiet">Collectors</div>
          <div className="big">
            {collectors.length}{' '}
            <span className={anyStale ? 'badge' : 'badge ok'}>{anyStale ? 'attention' : 'ok'}</span>
          </div>
        </div>
        <div className="card">
          <div className="quiet">Events in last 24 h</div>
          <div className="big">{total}</div>
          <div className="quiet">
            {counts.published} published · {counts.pending} pending · {counts.partial} partial ·{' '}
            {counts.failed} failed · {counts.unmapped} unmapped · {counts.ignored} ignored
          </div>
        </div>
        <div className="card">
          <div className="quiet">Publish backlog</div>
          <div className="big">
            {pending}{' '}
            <span className={pending > 500 ? 'badge' : 'badge ok'}>
              {pending > 500 ? 'backlog' : 'ok'}
            </span>
          </div>
          <div className="quiet">jobs waiting for Rhombus</div>
        </div>
        <div className="card">
          <div className="quiet">Last NetBox event</div>
          <div className="big">{ago(lastEvent, now)}</div>
          <div className="quiet">{localTime(lastEvent, tz)}</div>
        </div>
        <div className="card">
          <div className="quiet">Mappings / cameras</div>
          <div className="big">
            {mappings.filter((m) => m.enabled).length} / {cameras.length}
          </div>
          <div className="quiet">
            {mappings.length - mappings.filter((m) => m.enabled).length} disabled
            {missingCams ? ` · ${missingCams} camera(s) no longer in Rhombus` : ''}
          </div>
        </div>
      </div>

      <h2>Collectors</h2>
      {collectors.length === 0 ? (
        <p className="quiet">
          No collectors yet. Create one under Collectors and install it on the building LAN.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Collector</th>
              <th>Last heartbeat</th>
              <th>NetBox</th>
              <th>NBAPI</th>
              <th>Last event</th>
              <th>Last reconcile</th>
              <th>Spool</th>
              <th>Version</th>
            </tr>
          </thead>
          <tbody>
            {collectors.map((c) => {
              const hb = c.lastHeartbeat;
              const isStale = stale(c.lastSeenAt, COLLECTOR_STALE_MS, now);
              return (
                <tr key={c.id} className={isStale ? 'missing' : undefined}>
                  <td>
                    <strong>{c.name}</strong>
                    <br />
                    <code>{c.id}</code>
                  </td>
                  <td>
                    {ago(c.lastSeenAt, now)}
                    {isStale ? (
                      <span className="badge"> stale</span>
                    ) : (
                      <span className="badge ok"> live</span>
                    )}
                  </td>
                  <td>
                    {hb ? (
                      <span className={hb.netboxStatus === 'connected' ? 'badge ok' : 'badge'}>
                        {hb.netboxStatus}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {hb ? `v${hb.nbapiVersionConfigured} → ${hb.nbapiVersionReported ?? '?'}` : '—'}
                  </td>
                  <td>{hb ? ago(hb.lastEventAt, now) : '—'}</td>
                  <td>
                    {hb ? ago(hb.lastReconcileAt, now) : '—'}
                    {hb?.lastReconcileResult ? (
                      <span className="quiet">
                        {' '}
                        (+{hb.lastReconcileResult.newRecords}
                        {hb.lastReconcileResult.error ? `, ${hb.lastReconcileResult.error}` : ''})
                      </span>
                    ) : null}
                  </td>
                  <td>{hb ? hb.spoolSize : '—'}</td>
                  <td>{hb ? hb.collectorVersion : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="quiet">
        A collector is marked stale after 5 minutes without a heartbeat. Full alerting (email/Slack)
        arrives with the health evaluator; this page is the live view.
      </p>
    </>
  );
}
