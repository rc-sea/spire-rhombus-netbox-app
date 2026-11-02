'use client';
import { useState, useTransition } from 'react';
import { createCollector } from '@/lib/actions/admin';

export function NewCollectorForm() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ id: string; token: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const r = await createCollector(fd);
            if (r.ok && r.data) {
              setResult(r.data);
              setError(null);
            } else if (!r.ok) setError(r.error);
          });
        }}
      >
        <label>
          Id
          <input type="text" name="id" placeholder="spire-collector-1" required />
        </label>
        <label>
          Name
          <input type="text" name="name" placeholder="Spire LAN collector" required />
        </label>
        <button type="submit" className="primary" disabled={pending}>
          Create collector
        </button>
      </form>
      {error ? <p className="err">{error}</p> : null}
      {result ? (
        <div className="card">
          <p>
            <strong>Copy this now; it will not be shown again.</strong> Put it in{' '}
            <code>secrets/cloud_secret</code> on the LAN host.
          </p>
          <pre className="secret">{result.token}</pre>
        </div>
      ) : null}
    </div>
  );
}
