import { useEffect, useRef, useState } from 'react';

interface Props {
  title: string;
  initialName?: string;
  description?: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: (name: string) => Promise<void>;
  onClose: () => void;
}

export default function ActionDialog({ title, initialName, description, confirmLabel, danger, onConfirm, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(initialName ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => { ref.current?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} className="action-dialog" aria-labelledby="action-title"
    onCancel={e => { e.preventDefault(); if (!inFlight.current) onClose(); }}>
    <form onSubmit={async e => {
      e.preventDefault();
      if (inFlight.current) return;
      inFlight.current = true; setBusy(true); setError('');
      try { await onConfirm(name.trim()); onClose(); }
      catch (e) { setError(e instanceof Error ? e.message : 'Operazione non riuscita. Riprova.'); }
      finally { inFlight.current = false; setBusy(false); }
    }}>
      <h2 id="action-title">{title}</h2>
      {description && <p>{description}</p>}
      {initialName !== undefined && <label>Nome del mazzo
        <input autoFocus value={name} maxLength={120} required disabled={busy}
          onChange={e => setName(e.target.value)} />
      </label>}
      {error && <p role="alert" className="err">{error}</p>}
      <div className="dactions">
        <button type="button" autoFocus={initialName === undefined} disabled={busy} onClick={onClose}>Annulla</button>
        <button type="submit" className={danger ? 'danger' : 'primary'}
          disabled={busy || (initialName !== undefined && !name.trim())}>{busy ? 'Attendi…' : confirmLabel}</button>
      </div>
    </form>
  </dialog>;
}
