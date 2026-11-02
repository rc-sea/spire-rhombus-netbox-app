/**
 * Admin-UI sessions via Supabase Auth cookies. Roles come from public.profiles.
 */

import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { supabaseForRequest } from './supabase-server';

export interface SessionUser {
  id: string;
  email: string;
  role: 'viewer' | 'admin';
}

export async function currentUser(): Promise<SessionUser | null> {
  const supabase = await supabaseForRequest();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const prof = await supabase
    .from('profiles')
    .select('role')
    .eq('user_id', data.user.id)
    .maybeSingle();
  const role = prof.data?.role as SessionUser['role'] | undefined;
  if (!role) return null;
  return { id: data.user.id, email: data.user.email ?? '', role };
}

/** For route handlers: 401/403 responses. */
export async function requireUser(
  role: 'viewer' | 'admin' = 'viewer',
): Promise<SessionUser | NextResponse> {
  const u = await currentUser();
  if (!u) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (role === 'admin' && u.role !== 'admin')
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  return u;
}

/** For pages and server actions: redirect or throw. */
export async function requirePageUser(role: 'viewer' | 'admin' = 'viewer'): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect('/login');
  if (role === 'admin' && u.role !== 'admin') throw new Error('Admin role required');
  return u;
}
