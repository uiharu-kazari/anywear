import { useState } from 'react';
import { useStore, LOOKBOOK_MAX, type LookbookEntry } from '../lib/store';

const GLYPH = { wear_it: '✓', maybe: '≈', skip: '✕' } as const;
const COLOR = { wear_it: 'text-sage-deep', maybe: 'text-ochre', skip: 'text-brick' } as const;

export default function Lookbook() {
  const { lookbook, openLookbookEntry, removeLook } = useStore();
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const [comparing, setComparing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  if (!lookbook.length) return null;

  const pair = picked.map((id) => lookbook.find((e) => e.id === id)).filter((e): e is LookbookEntry => !!e);

  function tap(e: LookbookEntry) {
    if (!comparing) return openLookbookEntry(e);
    setPicked((p) => (p.includes(e.id) ? p.filter((x) => x !== e.id) : [...p, e.id].slice(-2)));
  }

  return (
    <section aria-label="Lookbook">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="tag-label">lookbook · your latest {LOOKBOOK_MAX} looks</h2>
        {lookbook.length > 1 && (
          <button
            type="button"
            aria-pressed={comparing}
            onClick={() => {
              setComparing((c) => !c);
              setPicked([]);
            }}
            className="text-xs text-ink-soft underline-offset-2 hover:underline"
          >
            {comparing ? 'Done comparing' : 'Compare two'}
          </button>
        )}
      </div>
      {comparing && pair.length < 2 && <p className="mb-2 text-xs text-ink-soft">Pick two looks to see them side by side.</p>}
      {comparing && pair.length === 2 && (
        <div className="mb-3 grid grid-cols-2 gap-3 rounded-2xl border border-line bg-paper p-3" data-testid="compare">
          {pair.map((e) => (
            <figure key={e.id}>
              <img src={e.result} alt={`Compare: ${e.garmentLabel}`} className="aspect-[3/4] w-full rounded-lg bg-ink/5 object-contain" />
              <figcaption className="mt-1 truncate text-xs">
                {e.garmentLabel}
                {e.verdict && <span className={`ml-1 ${COLOR[e.verdict.verdict]}`}>{GLYPH[e.verdict.verdict]}</span>}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      <div className="flex gap-3 overflow-x-auto pb-2">
        {lookbook.map((e) => (
          <div key={e.id} className="group relative w-24 shrink-0">
            <button
              type="button"
              onClick={() => tap(e)}
              aria-pressed={comparing ? picked.includes(e.id) : undefined}
              className="block w-full text-left"
              title={`${e.garmentLabel} — ${e.occasion}`}
            >
              <span
                className={`block overflow-hidden rounded-xl border transition group-hover:border-sage ${
                  picked.includes(e.id) ? 'border-sage-deep ring-2 ring-sage/50' : 'border-line'
                }`}
              >
                {broken.has(e.id) ? (
                  <span className="flex aspect-[3/4] w-full items-center justify-center bg-ink/5 p-2 text-center text-[10px] text-ink-soft">
                    image expired
                  </span>
                ) : (
                  <img
                    src={e.result}
                    alt={`${e.kind === 'quick' ? 'Quick fit' : 'Try-on'}: ${e.garmentLabel}`}
                    className="aspect-[3/4] w-full bg-ink/5 object-contain"
                    onError={() => setBroken((b) => new Set(b).add(e.id))}
                  />
                )}
              </span>
              <span className="mt-1 flex items-center gap-1">
                {e.verdict && (
                  <span className={`font-tag text-[11px] ${COLOR[e.verdict.verdict]}`} aria-hidden>
                    {GLYPH[e.verdict.verdict]}
                  </span>
                )}
                {e.kind === 'quick' && <span className="tag-label !text-[9px]">quick</span>}
                <span className="truncate text-[11px] text-ink-soft">{e.garmentLabel}</span>
              </span>
            </button>
            {!comparing && (
              <button
                type="button"
                aria-label={`Delete ${e.garmentLabel} look`}
                onClick={() => removeLook(e.id)}
                className="absolute top-1 right-1 rounded-full bg-paper/90 px-1.5 text-[10px] opacity-0 shadow transition group-hover:opacity-100 focus:opacity-100"
              >
                ✕
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
