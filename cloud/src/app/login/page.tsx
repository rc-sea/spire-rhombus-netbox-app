import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth/session';
import { supabaseForRequest } from '@/lib/auth/supabase-server';

async function sendLink(formData: FormData) {
  'use server';
  const email = String(formData.get('email') ?? '')
    .trim()
    .toLowerCase();
  if (!email) redirect('/login?error=missing');
  const supabase = await supabaseForRequest();
  const h = await headers();
  const origin = h.get('origin') ?? `https://${h.get('host') ?? ''}`;
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: false },
  });
  redirect(error ? `/login?error=${encodeURIComponent(error.message)}` : '/login?sent=1');
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  if (await currentUser()) redirect('/admin');
  return (
    <main className="narrow">
      <h1>Spire bridge</h1>
      <p>
        Sign in with the email address the board added to the bridge. You will receive a one-time
        link.
      </p>
      {sp.sent ? <p className="ok">Check your email for the sign-in link.</p> : null}
      {sp.error ? (
        <p className="err">{sp.error === 'missing' ? 'Enter your email address.' : sp.error}</p>
      ) : null}
      <form action={sendLink}>
        <label>
          Email
          <input type="email" name="email" required autoComplete="email" />
        </label>
        <button type="submit">Send sign-in link</button>
      </form>
    </main>
  );
}
