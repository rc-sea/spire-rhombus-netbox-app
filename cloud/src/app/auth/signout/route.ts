import { NextResponse } from 'next/server';
import { supabaseForRequest } from '@/lib/auth/supabase-server';

export async function POST(req: Request) {
  const supabase = await supabaseForRequest();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL('/login', new URL(req.url).origin), { status: 303 });
}
