# Spire bridge — operator guide

This is for the person who runs the building's access system day to day. It covers the web admin for the NetBox → Rhombus bridge: signing in, telling the bridge which camera watches which door, testing it, and reading the health page. No engineering background is assumed.

## What the bridge does

NetBox (the S2 access-control system) knows who badged where and when. Rhombus holds the video. The bridge copies each NetBox event — a badge-in, a denied card, a door forced or held open, an elevator call — onto the matching camera's timeline in the Rhombus Console as a labelled marker, within a few seconds. Searching for "who came through the garage door at 6:40" then means opening that camera in Rhombus and clicking the marker.

The bridge only *reads* from NetBox. It cannot change cards, people, schedules or door settings, so nothing you do in the admin can affect how doors behave.

## Signing in

1. Open the admin site (your IT contact will give you the address; it is a `*.vercel.app` or custom domain).
2. Enter your email and press **Send sign-in link**. Only emails that have been added by an administrator can sign in; anyone else is told so.
3. Open the email and click the link. You land on the **Health** page.

There are two roles. A **viewer** can see everything; an **admin** can also change things. Your role shows in the top-right corner. Sign out with the button next to it; sessions also expire on their own after a period of inactivity.

## The pages

**Health** — the first thing to look at. It shows whether the on-site collector is talking to NetBox and to the cloud, how many events came through in the last 24 hours and what happened to them, how many are still waiting to be sent to Rhombus, and when the last NetBox event arrived. Green `ok` badges mean all is well; an `attention`, `stale` or `backlog` badge means something needs a look (see "When something is wrong").

**Mappings** — the heart of the setup. A mapping says "events at *this* reader (or door, elevator, or NetBox alarm) go onto *this* camera's timeline". One reader can map to several cameras and one camera can serve several readers.

**Cameras** — the list of cameras the bridge knows about, copied from Rhombus. Refresh it after cameras are added or renamed in the Rhombus Console.

**Events** — a searchable log of every NetBox event the bridge has seen, with its status (published to Rhombus, pending, failed, unmapped, ignored). Filter by kind, door, person or time. Times are shown in building time.

**Collectors** — the on-site service(s). You will normally only visit this page to request a fresh copy of the NetBox reader and door list after doors are added or renamed in NetBox, or when IT installs a new collector.

**Settings** — which kinds of events are sent to Rhombus at all, which are drawn on the video itself (an "overlay") rather than only on the timeline, what to do with events at doors that have no mapping, and who gets alert emails.

**Audit** — every change anyone made through this admin, with who, when, and before/after values.

## Mapping a reader to a camera

1. Go to **Cameras** and press **Refresh cameras from Rhombus** if the list is empty or out of date.
2. Go to **Mappings**. The form at the top has two drop-downs.
3. In **NetBox source**, pick the reader (or door, elevator, or event). Names are exactly as they appear in NetBox. If the list is empty, go to **Collectors** and press **Refresh NetBox inventory**; the list fills within about a minute.
4. In **Camera**, pick the camera that sees that door.
5. Press **Add mapping**. It appears in the table below under its group (Readers, Portals, Elevators, NetBox events) and is enabled immediately. New events start appearing on that camera's timeline within seconds.

To add a second camera for the same reader, repeat with the other camera. Each row in the table has:

- **Enabled** — switch a mapping off without deleting it (for example while a camera is being moved).
- **Overlay** — "By kind" uses the Settings page defaults (out of the box, forced doors and denied cards are overlaid on the video; normal badge-ins are timeline-only). "Always" or "Never" override that for this one mapping.
- **Colour** — the marker colour; "By kind" uses sensible defaults (blue for granted, orange for denied, red for forced/held, purple for elevators).
- **Send test marker** — see the next section.
- **Remove** — deletes the mapping. Already-published markers stay in Rhombus.

A row shaded grey with a **not in NetBox** or **not in Rhombus** badge means the reader or camera it refers to has disappeared from the source system. Check whether it was renamed (then re-map it) or removed (then remove the mapping).

### Precedence

If an event matches more than one mapping, the most specific wins: a mapping on the exact reader beats one on the door (portal) it belongs to, which beats one on the elevator, which beats one on a named NetBox event. The catch-all camera (Settings) is used only if nothing else matched and the policy is set to "catch-all".

## Testing a mapping

Press **Send test marker** on any mapping (or on the Cameras page). Within a few seconds a teal marker named **Bridge test** appears at the current time on that camera's timeline in the Rhombus Console, with your email in its description. If instead you see an error next to the button, the bridge could not reach Rhombus — usually the API key has been revoked or the camera no longer exists; tell your IT contact what the message says.

For an end-to-end check, badge at the door and watch for the "Access · <reader name>" marker on the camera. The **Events** page shows the same event with status `published` once Rhombus has accepted it.

## Changing what gets published

On **Settings**:

- Untick a kind under **Publish** to stop sending it at all (it is still recorded in Events). Door-restored and door-unlock events are often more noise than signal; forced-door and denied events are the ones to keep.
- Tick **Overlay** for kinds that should be drawn on the video itself.
- **Unmapped events**: "Ignore" (the default) records them in the log but sends nothing. "Send to a catch-all camera" puts every event that has no mapping onto one chosen camera — useful during setup to see what is coming through, noisy afterwards.
- **Health alerting**: who gets emailed when something is wrong, and the overnight quiet hours during which a lack of events is normal and should not raise an alert.

Press **Save settings**. Changes apply to the next events; nothing needs restarting.

## When something is wrong

| What you see | What it means | What to do |
| --- | --- | --- |
| Health: collector **stale** | The on-site service has not reported in for 5 minutes. The LAN host may be off, or the building's internet is down. Events are not lost: the collector stores them locally and catches up when it reconnects. | Check the LAN host is powered and online. If it stays stale for more than 30 minutes, contact IT. |
| Health: NetBox badge not **connected** | The collector is running but cannot talk to NetBox (`unreachable`, `auth-failed`, `stream-down`, `api-version-mismatch`). | `auth-failed` usually means the API user's password changed in NetBox; `api-version-mismatch` typically follows a NetBox upgrade. Both need IT. |
| Health: **backlog** | Rhombus is not accepting markers quickly enough or is rejecting them. The bridge retries automatically for up to a day. | If it persists an hour, use **Send test marker** to see the error and pass it to IT. |
| Events show **failed** | Rhombus refused that event after all retries (most often the camera was deleted). | Check the camera still exists; fix or remove the mapping. |
| Events show **unmapped** | The reader has no mapping and the policy is "ignore". | Add a mapping if you want those events on a camera. |
| Mapping shaded **not in NetBox** | The reader or door was renamed or removed in NetBox. | Refresh NetBox inventory (Collectors), then re-map or remove. |

Nothing in this admin can lock or unlock a door or change anyone's access; if a door is misbehaving, that is a NetBox matter.

## For administrators: adding a user

Users are added in the Supabase project rather than in this UI (deliberately, so a compromised admin session cannot mint new admins). IT runs, in the Supabase SQL editor:

```sql
-- after the person has been invited or created under Authentication → Users
insert into public.profiles (user_id, email, role)
select id, email, 'viewer' from auth.users where email = 'person@example.com';
-- or 'admin'
```

They can then request a sign-in link from the login page.
