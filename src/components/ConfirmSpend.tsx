import { useEffect, useRef } from 'react';

/** In-page confirmation before a heavy AI action (Anna blocks native dialogs
 * in its app frame, so this is a plain modal). */
export default function ConfirmSpend({
  title,
  detail,
  cost,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  detail: string;
  cost: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-6" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-spend-title"
        className="w-full max-w-sm rounded-2xl bg-paper p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-spend-title" className="font-display text-2xl font-medium">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">{detail}</p>
        <p className="mt-3 rounded-lg bg-ochre/10 px-3 py-2 text-sm font-medium">Estimated cost: {cost}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="rounded-full border border-ink/25 px-4 py-2 text-xs font-medium transition hover:border-ink"
          >
            Not now
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-full bg-ink px-4 py-2 text-xs font-medium text-white transition hover:bg-sage-deep"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
