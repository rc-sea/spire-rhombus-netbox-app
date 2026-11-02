'use client';
import { useState, useTransition } from 'react';
import { refreshCameras } from '@/lib/actions/admin';

export function RefreshCamerasButton() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await refreshCameras();
            setMsg(
              r.ok ? `Loaded ${r.data?.count ?? 0} cameras from Rhombus.` : `Rhombus: ${r.error}`,
            );
          })
        }
      >
        {pending ? 'Refreshing…' : 'Refresh cameras from Rhombus'}
      </button>
      {msg ? <span className="quiet"> {msg}</span> : null}
    </span>
  );
}
