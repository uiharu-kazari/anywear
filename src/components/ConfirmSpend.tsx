import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/** In-page confirmation before a heavy AI action (Anna blocks native dialogs
 * in its app frame, so this is a plain modal). */
export default function ConfirmSpend({
  title,
  detail,
  pictures,
  cost,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  detail: string;
  pictures: { src: string; alt: string }[];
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

  // On the page itself: inside the stage, the closet and the panel would cover it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-6" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-spend-title"
        className="rise w-full max-w-lg rounded-3xl bg-paper p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-5">
          <div className="flex shrink-0">
            {pictures.map((p, i) => (
              <img
                key={p.alt}
                src={p.src}
                alt={p.alt}
                className={`h-28 w-21 rounded-xl border-2 border-paper bg-white object-cover shadow-md ${i ? '-ml-8 mt-3 rotate-3' : '-rotate-2'}`}
              />
            ))}
          </div>
          <div className="min-w-0">
            <h2 id="confirm-spend-title" className="font-display text-[1.75rem] leading-[1.05] font-medium">
              {title}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{detail}</p>
          </div>
        </div>
        <p className="mt-6 border-t border-line pt-4 text-sm">
          Estimated cost: <span className="font-medium">{cost}</span>
        </p>
        <div className="mt-4 flex gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} className="btn btn-line flex-1">
            Not now
          </button>
          <button type="button" onClick={onConfirm} className="btn btn-main flex-1">
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
