import type { ReactNode } from 'react';
import { NavLink } from '@/components/nav-link';
import { requirePageUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requirePageUser('viewer');
  return (
    <>
      <nav className="top">
        <strong>Spire bridge</strong>
        <NavLink href="/admin">Health</NavLink>
        <NavLink href="/admin/mappings">Mappings</NavLink>
        <NavLink href="/admin/cameras">Cameras</NavLink>
        <NavLink href="/admin/events">Events</NavLink>
        <NavLink href="/admin/collectors">Collectors</NavLink>
        <NavLink href="/admin/settings">Settings</NavLink>
        <NavLink href="/admin/audit">Audit</NavLink>
        <span className="spacer" />
        <span className="quiet">
          {user.email} · {user.role}
        </span>
        <form action="/auth/signout" method="post" className="inline">
          <button type="submit" className="small">
            Sign out
          </button>
        </form>
      </nav>
      <main>{children}</main>
    </>
  );
}
