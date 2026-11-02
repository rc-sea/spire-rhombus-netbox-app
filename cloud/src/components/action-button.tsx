'use client';
import { useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/actions/admin';

/** A button that runs a server action taking FormData and shows its result inline. */
export function ActionButton({
  action,
  fields,
  label,
  className,
}: {
  action: (form: FormData) => Promise<ActionResult<unknown>>;
  fields: Record<string, string>;
  label: string;
  className?: string;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span>
      <button
        type="button"
        className={className ?? 'small'}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const fd = new FormData();
            for (const [k, v] of Object.entries(fields)) fd.set(k, v);
            const r = await action(fd);
            setMsg(r.ok ? { ok: true, text: r.message ?? 'Done' } : { ok: false, text: r.error });
          })
        }
      >
        {pending ? '…' : label}
      </button>
      {msg ? <span className={msg.ok ? 'ok' : 'err'}> {msg.text}</span> : null}
    </span>
  );
}
