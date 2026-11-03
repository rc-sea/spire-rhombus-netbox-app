import { NewCollectorForm } from '@/components/new-collector';
import { removeCollector, requestInventoryRefresh } from '@/lib/actions/admin';
import { requirePageUser } from '@/lib/auth/session';
import { ago } from '@/lib/format';
import { getRepo } from '@/lib/services';

export const dynamic = 'force-dynamic';

export default async function CollectorsPage() {
  const user = await requirePageUser('viewer');
  const isAdmin = user.role === 'admin';
  const repo = getRepo();
  const [collectors, inventory] = await Promise.all([repo.listCollectors(), repo.listInventory()]);
  const now = new Date();
  const invCounts = inventory.reduce<Record<string, number>>((acc, i) => {
    if (!i.missing) acc[i.type] = (acc[i.type] ?? 0) + 1;
    return acc;
  }, {});
  const invSeen =
    inventory
      .map((i) => i.seenAt)
      .sort()
      .at(-1) ?? null;

  return (
    <>
      <h1>Collectors</h1>
      <p className="quiet">
        A collector is the small service on the building LAN that talks to NetBox and pushes events
        here. Each one authenticates with its own token; only the token's hash is stored. Removing a
        collector revokes its token immediately.
      </p>

      {collectors.length === 0 ? (
        <p className="quiet">None yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Collector</th>
              <th>Last heartbeat</th>
              <th>NetBox</th>
              <th>Cloud link</th>
              <th>Inventory refresh</th>
              {isAdmin ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {collectors.map((c) => (
              <tr key={c.id}>
                <td>
                  <strong>{c.name}</strong>
                  <br />
                  <code>{c.id}</code>
                </td>
                <td>{ago(c.lastSeenAt, now)}</td>
                <td>{c.lastHeartbeat?.netboxStatus ?? '—'}</td>
                <td>{c.lastHeartbeat?.cloudStatus ?? '—'}</td>
                <td>
                  {c.refreshRequested ? (
                    <span className="quiet">queued — picked up on the next heartbeat</span>
                  ) : isAdmin ? (
                    <form action={requestInventoryRefresh} className="inline">
                      <input type="hidden" name="id" value={c.id} />
                      <button type="submit" className="small">
                        Refresh NetBox inventory
                      </button>
                    </form>
                  ) : (
                    '—'
                  )}
                </td>
                {isAdmin ? (
                  <td>
                    <form action={removeCollector} className="inline">
                      <input type="hidden" name="id" value={c.id} />
                      <button type="submit" className="small danger">
                        Remove
                      </button>
                    </form>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>NetBox inventory</h2>
      <p className="quiet">
        {inventory.length === 0
          ? 'Nothing received yet.'
          : `${invCounts.reader ?? 0} readers · ${invCounts.portal ?? 0} portals · ${invCounts.elevator ?? 0} elevators · ${invCounts.floor ?? 0} floors · ${invCounts.event ?? 0} events · last snapshot ${ago(invSeen, now)}`}
      </p>

      {isAdmin ? (
        <>
          <h2>New collector</h2>
          <NewCollectorForm />
          <p className="quiet">
            Then on the LAN host: put the token in the <code>cloud_secret</code> secret file, set{' '}
            <code>CLOUD_BASE_URL</code> to this site, and start the service. See{' '}
            <code>collector/DEPLOY-WINDOWS.md</code> (Windows PC) or{' '}
            <code>collector/DEPLOY.md</code> (Linux/Docker).
          </p>
        </>
      ) : null}
    </>
  );
}
