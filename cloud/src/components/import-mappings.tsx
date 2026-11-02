'use client';
import { useState, useTransition } from 'react';
import { applyImport, exportMappings, type ImportDiff, previewImport } from '@/lib/actions/admin';

export function ImportExportMappings() {
  const [text, setText] = useState('');
  const [diff, setDiff] = useState<ImportDiff | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <h2>Export / import</h2>
      <p className="quiet">
        Export downloads the current mappings as JSON. Import previews changes first; nothing is
        applied until you confirm.
      </p>
      <div className="row">
        <button
          type="button"
          onClick={() =>
            start(async () => {
              const json = await exportMappings();
              const blob = new Blob([json], { type: 'application/json' });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = `spire-mappings-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
            })
          }
        >
          Export JSON
        </button>
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste mappings JSON here"
      />
      <div className="row">
        <button
          type="button"
          disabled={pending || !text}
          onClick={() =>
            start(async () => {
              const r = await previewImport(text);
              if (r.ok && r.data) {
                setDiff(r.data);
                setMsg(null);
              } else if (!r.ok) {
                setDiff(null);
                setMsg({ ok: false, text: r.error });
              }
            })
          }
        >
          Preview
        </button>
        {diff ? (
          <button
            type="button"
            className="primary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await applyImport(text);
                setMsg(
                  r.ok
                    ? { ok: true, text: `Applied ${r.data?.count ?? 0} mappings.` }
                    : { ok: false, text: r.error },
                );
                setDiff(null);
              })
            }
          >
            Apply {diff.add.length} adds, {diff.change.length} changes, {diff.remove.length}{' '}
            removals
          </button>
        ) : null}
      </div>
      {diff ? (
        <p className="quiet">
          {diff.add.length} to add · {diff.change.length} to change · {diff.remove.length} to remove
          · {diff.unchanged} unchanged
        </p>
      ) : null}
      {msg ? <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p> : null}
    </div>
  );
}
