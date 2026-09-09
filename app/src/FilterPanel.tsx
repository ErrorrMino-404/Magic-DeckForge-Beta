import { useEffect, useRef, type ReactNode } from 'react';

export default function FilterPanel({ children, count, onClose }: {
  children: ReactNode; count: number; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} className="filter-dialog" aria-labelledby="filter-title"
    onCancel={e => { e.preventDefault(); onClose(); }}
    onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="filter-content">
      <div className="filter-heading"><h2 id="filter-title">Filtri</h2>
        <button type="button" className="chip" onClick={onClose} aria-label="Chiudi filtri">✕</button></div>
      <div className="filter-options">{children}</div>
      <button type="button" className="cta" onClick={onClose}>Mostra {count.toLocaleString('it')} carte</button>
    </div>
  </dialog>;
}
