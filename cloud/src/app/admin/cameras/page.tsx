import { ActionButton } from '@/components/action-button';
import { RefreshCamerasButton } from '@/components/refresh-cameras';
import { sendTestMarker } from '@/lib/actions/admin';
import { requirePageUser } from '@/lib/auth/session';
import { getRepo } from '@/lib/services';

export const dynamic = 'force-dynamic';

export default async function CamerasPage() {
  const user = await requirePageUser('viewer');
  const isAdmin = user.role === 'admin';
  const repo = getRepo();
  const [cameras, mappings] = await Promise.all([repo.listCameras(), repo.listMappings()]);
  const mappingCount = new Map<string, number>();
  for (const m of mappings)
    mappingCount.set(m.cameraUuid, (mappingCount.get(m.cameraUuid) ?? 0) + 1);
  const sorted = [...cameras].sort(
    (a, b) => Number(a.missing) - Number(b.missing) || a.name.localeCompare(b.name),
  );

  return (
    <>
      <h1>Cameras</h1>
      <p className="quiet">
        The camera list is a copy of what the Rhombus API reports for the organisation the API key
        belongs to. Refresh it after cameras are added, renamed or removed in the Rhombus Console.
        Cameras that disappear are kept here, marked, so their mappings stay visible.
      </p>
      {isAdmin ? (
        <p>
          <RefreshCamerasButton />
        </p>
      ) : null}
      {sorted.length === 0 ? (
        <p className="quiet">No cameras loaded yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Camera</th>
              <th>UUID</th>
              <th>Location</th>
              <th>Mappings</th>
              {isAdmin ? <th>Test</th> : null}
            </tr>
          </thead>
          <tbody>
            {sorted.map((c) => (
              <tr key={c.uuid} className={c.missing ? 'missing' : undefined}>
                <td>
                  {c.name}
                  {c.missing ? <span className="badge"> not in Rhombus</span> : null}
                </td>
                <td>
                  <code>{c.uuid}</code>
                </td>
                <td>{c.location ?? '—'}</td>
                <td>{mappingCount.get(c.uuid) ?? 0}</td>
                {isAdmin ? (
                  <td>
                    {c.missing ? null : (
                      <ActionButton
                        action={sendTestMarker}
                        fields={{ cameraUuid: c.uuid }}
                        label="Send test marker"
                      />
                    )}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
