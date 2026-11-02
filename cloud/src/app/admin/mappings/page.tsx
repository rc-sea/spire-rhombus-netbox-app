import { ActionButton } from '@/components/action-button';
import { ImportExportMappings } from '@/components/import-mappings';
import {
  createMappingForm,
  removeMapping,
  sendTestMarker,
  setMappingColor,
  setMappingOverlay,
  toggleMapping,
} from '@/lib/actions/admin';
import { requirePageUser } from '@/lib/auth/session';
import type { InventoryRow, Mapping, SeekpointColor } from '@/lib/db/repo';
import { getRepo } from '@/lib/services';

export const dynamic = 'force-dynamic';

const COLORS: SeekpointColor[] = [
  'BLUE',
  'RED',
  'PURPLE',
  'TAN',
  'ORANGE',
  'TEAL',
  'GRAY',
  'BLACK',
];
const SOURCE_ORDER: Mapping['sourceType'][] = ['reader', 'portal', 'elevator', 'event'];
const SOURCE_LABEL: Record<Mapping['sourceType'], string> = {
  reader: 'Readers',
  portal: 'Portals (doors)',
  elevator: 'Elevators',
  event: 'NetBox events',
};

function sourceValue(i: InventoryRow): string {
  return `${i.type}|${i.key}|${i.name}`;
}

export default async function MappingsPage() {
  const user = await requirePageUser('viewer');
  const isAdmin = user.role === 'admin';
  const repo = getRepo();
  const [mappings, inventory, cameras, settings] = await Promise.all([
    repo.listMappings(),
    repo.listInventory(),
    repo.listCameras(),
    repo.getSettings(),
  ]);
  const camName = new Map(cameras.map((c) => [c.uuid, c]));
  const invByKey = new Map(inventory.map((i) => [`${i.type}|${i.key}`, i]));
  const mappable = inventory.filter((i) => i.type !== 'floor' && !i.missing);
  const grouped = SOURCE_ORDER.map((t) => ({
    type: t,
    rows: mappings
      .filter((m) => m.sourceType === t)
      .sort(
        (a, b) =>
          a.sourceNameSnapshot.localeCompare(b.sourceNameSnapshot) ||
          a.cameraUuid.localeCompare(b.cameraUuid),
      ),
  })).filter((g) => g.rows.length > 0);

  return (
    <>
      <h1>Mappings</h1>
      <p className="quiet">
        A mapping says which Rhombus camera timeline receives a NetBox event. Precedence when an
        event matches several: reader → portal → elevator → named event → catch-all (
        {settings.unmappedPolicy === 'catch-all' ? 'on' : 'off'}). Overlay and colour default to the
        per-kind settings unless overridden here.
      </p>

      {inventory.length === 0 ? (
        <p className="err">
          No NetBox inventory yet. The collector publishes readers, portals, elevators and events on
          its first run and when you request a refresh under Collectors.
        </p>
      ) : null}
      {cameras.length === 0 ? (
        <p className="err">
          No cameras loaded yet. Use “Refresh cameras from Rhombus” on the Cameras page.
        </p>
      ) : null}

      {isAdmin ? (
        <form action={createMappingForm} className="row">
          <label>
            NetBox source
            <select name="source" required defaultValue="">
              <option value="" disabled>
                Choose a reader, portal, elevator or event…
              </option>
              {SOURCE_ORDER.map((t) => {
                const items = mappable.filter((i) => i.type === t);
                if (items.length === 0) return null;
                return (
                  <optgroup key={t} label={SOURCE_LABEL[t]}>
                    {items.map((i) => (
                      <option key={sourceValue(i)} value={sourceValue(i)}>
                        {i.name}
                        {i.description ? ` — ${i.description}` : ''}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </label>
          <label>
            Camera
            <select name="cameraUuid" required defaultValue="">
              <option value="" disabled>
                Choose a camera…
              </option>
              {cameras
                .filter((c) => !c.missing)
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((c) => (
                  <option key={c.uuid} value={c.uuid}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="submit"
            className="primary"
            disabled={mappable.length === 0 || cameras.length === 0}
          >
            Add mapping
          </button>
        </form>
      ) : null}

      {grouped.length === 0 ? <p className="quiet">No mappings yet.</p> : null}
      {grouped.map((g) => (
        <section key={g.type}>
          <h2>{SOURCE_LABEL[g.type]}</h2>
          <table>
            <thead>
              <tr>
                <th>Source</th>
                <th>Camera</th>
                <th>Enabled</th>
                <th>Overlay</th>
                <th>Colour</th>
                <th>Test</th>
                {isAdmin ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {g.rows.map((m) => {
                const inv = invByKey.get(`${m.sourceType}|${m.sourceKey}`);
                const cam = camName.get(m.cameraUuid);
                const gone = (inv?.missing ?? inventory.length > 0) || cam?.missing;
                return (
                  <tr key={m.id} className={gone ? 'missing' : undefined}>
                    <td>
                      {inv?.name ?? m.sourceNameSnapshot}
                      {inv && inv.name !== m.sourceNameSnapshot ? (
                        <span className="quiet"> (was “{m.sourceNameSnapshot}”)</span>
                      ) : null}
                      {!inv && inventory.length > 0 ? (
                        <span className="badge"> not in NetBox</span>
                      ) : null}
                      <br />
                      <code className="quiet">{m.sourceKey}</code>
                    </td>
                    <td>
                      {cam?.name ?? <code>{m.cameraUuid}</code>}
                      {cam?.missing ? <span className="badge"> not in Rhombus</span> : null}
                    </td>
                    <td>
                      {isAdmin ? (
                        <form action={toggleMapping} className="inline">
                          <input type="hidden" name="id" value={m.id} />
                          <input
                            type="hidden"
                            name="enabled"
                            value={m.enabled ? 'false' : 'true'}
                          />
                          <button type="submit" className="small">
                            {m.enabled ? 'On — disable' : 'Off — enable'}
                          </button>
                        </form>
                      ) : m.enabled ? (
                        'On'
                      ) : (
                        'Off'
                      )}
                    </td>
                    <td>
                      {isAdmin ? (
                        <form action={setMappingOverlay} className="inline">
                          <input type="hidden" name="id" value={m.id} />
                          <select
                            name="overlay"
                            defaultValue={m.overlay === null ? 'default' : m.overlay ? 'on' : 'off'}
                          >
                            <option value="default">By kind</option>
                            <option value="on">Always</option>
                            <option value="off">Never</option>
                          </select>{' '}
                          <button type="submit" className="small">
                            Save
                          </button>
                        </form>
                      ) : m.overlay === null ? (
                        'By kind'
                      ) : m.overlay ? (
                        'Always'
                      ) : (
                        'Never'
                      )}
                    </td>
                    <td>
                      {isAdmin ? (
                        <form action={setMappingColor} className="inline">
                          <input type="hidden" name="id" value={m.id} />
                          <select name="color" defaultValue={m.colorOverride ?? 'default'}>
                            <option value="default">By kind</option>
                            {COLORS.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>{' '}
                          <button type="submit" className="small">
                            Save
                          </button>
                        </form>
                      ) : (
                        (m.colorOverride ?? 'By kind')
                      )}
                    </td>
                    <td>
                      {isAdmin ? (
                        <ActionButton
                          action={sendTestMarker}
                          fields={{ cameraUuid: m.cameraUuid }}
                          label="Send test marker"
                        />
                      ) : null}
                    </td>
                    {isAdmin ? (
                      <td>
                        <form action={removeMapping} className="inline">
                          <input type="hidden" name="id" value={m.id} />
                          <button type="submit" className="small danger">
                            Remove
                          </button>
                        </form>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}

      {isAdmin ? <ImportExportMappings /> : null}
    </>
  );
}
