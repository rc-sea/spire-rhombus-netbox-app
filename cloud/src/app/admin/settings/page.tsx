import { EventKind } from '@spire/shared';
import { saveSettings } from '@/lib/actions/admin';
import { requirePageUser } from '@/lib/auth/session';
import { getRepo } from '@/lib/services';

export const dynamic = 'force-dynamic';

const KIND_HELP: Record<string, string> = {
  'access-granted': 'Valid credential, door/reader granted',
  'access-denied': 'Credential rejected (unknown card, wrong level, schedule…)',
  'access-not-completed': 'Granted but the door was not opened',
  'door-forced': 'Door opened without a grant or REX',
  'door-held': 'Door held open past its limit',
  'door-restored': 'Door back to normal after forced/held',
  'door-unlock': 'Door unlocked by schedule or operator',
  'elevator-granted': 'Elevator floor access granted',
  'elevator-denied': 'Elevator floor access denied',
  'elevator-free-access': 'Elevator in free-access mode',
  'elevator-not-completed': 'Elevator grant not used',
  'event-activated': 'A named NetBox event fired (alarm, trigger…)',
  'event-normal': 'A named NetBox event returned to normal',
  'netbox-health': 'NetBox/collector health markers',
  other: 'Anything else the collector sees',
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default async function SettingsPage() {
  const user = await requirePageUser('viewer');
  const isAdmin = user.role === 'admin';
  const repo = getRepo();
  const [settings, cameras] = await Promise.all([repo.getSettings(), repo.listCameras()]);

  return (
    <>
      <h1>Settings</h1>
      <form action={saveSettings}>
        <fieldset disabled={!isAdmin}>
          <h2>Which event kinds are published</h2>
          <p className="quiet">
            Unchecked kinds are recorded in the event log but never sent to Rhombus. “Overlay” kinds
            are drawn on the camera video as well as on the timeline (per-mapping overrides win).
          </p>
          <table>
            <thead>
              <tr>
                <th>Kind</th>
                <th>Publish</th>
                <th>Overlay</th>
                <th>Meaning</th>
              </tr>
            </thead>
            <tbody>
              {EventKind.options.map((k) => (
                <tr key={k}>
                  <td>
                    <code>{k}</code>
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      name="publishKinds"
                      value={k}
                      defaultChecked={settings.publishKinds.includes(k)}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      name="overlayKinds"
                      value={k}
                      defaultChecked={settings.overlayKinds.includes(k)}
                    />
                  </td>
                  <td className="quiet">{KIND_HELP[k] ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2>Unmapped events</h2>
          <div className="row">
            <label>
              Policy
              <select name="unmappedPolicy" defaultValue={settings.unmappedPolicy}>
                <option value="ignore">Ignore (record only)</option>
                <option value="catch-all">Send to a catch-all camera</option>
              </select>
            </label>
            <label>
              Catch-all camera
              <select name="catchAllCamera" defaultValue={settings.catchAllCamera ?? ''}>
                <option value="">— none —</option>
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
          </div>

          <h2>Health alerting</h2>
          <p className="quiet">
            “No events” alerts are suppressed during quiet hours (building time). Recipients get one
            email per raised condition and one when it clears. Leave the Slack field blank to keep
            the current webhook; enter “-” to remove it.
          </p>
          <div className="row">
            <label>
              Quiet hours start
              <input type="time" name="quietStart" defaultValue={settings.quietHours.start} />
            </label>
            <label>
              Quiet hours end
              <input type="time" name="quietEnd" defaultValue={settings.quietHours.end} />
            </label>
            <label>
              Alert after this many hours without events
              <input
                type="number"
                name="eventSilenceHours"
                min={1}
                max={72}
                defaultValue={settings.eventSilenceHours}
              />
            </label>
          </div>
          <div className="row">
            {DAYS.map((d, i) => (
              <label key={d} className="check">
                <input
                  type="checkbox"
                  name="quietDays"
                  value={i}
                  defaultChecked={settings.quietHours.days.includes(i)}
                />{' '}
                {d}
              </label>
            ))}
          </div>
          <div className="row">
            <label>
              Alert recipients (emails, comma or space separated)
              <input
                type="text"
                name="alertRecipients"
                defaultValue={settings.alertRecipients.join(', ')}
              />
            </label>
            <label>
              Slack incoming webhook{' '}
              {settings.slackWebhook ? (
                <span className="badge ok">set</span>
              ) : (
                <span className="badge">not set</span>
              )}
              <input
                type="text"
                name="slackWebhook"
                placeholder="https://hooks.slack.com/services/…"
                autoComplete="off"
              />
            </label>
          </div>
          {isAdmin ? (
            <p>
              <button type="submit" className="primary">
                Save settings
              </button>
            </p>
          ) : (
            <p className="quiet">Viewers can read settings; an admin can change them.</p>
          )}
        </fieldset>
      </form>
    </>
  );
}
