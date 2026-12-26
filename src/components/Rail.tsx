import { useState, type ReactNode } from 'react';
import { useStore, CLOSET_MAX, LOOKBOOK_MAX, type LookbookEntry } from '../lib/store';
import { Icon, StepHead } from './ui';

export const VERDICT_LOOK = {
  wear_it: { label: 'Wear it', glyph: '✓', color: 'text-sage-deep' },
  maybe: { label: 'Maybe', glyph: '≈', color: 'text-ochre' },
  skip: { label: 'Skip it', glyph: '✕', color: 'text-brick' },
} as const;

function Shelf({ name, count, max, action, children }: { name: string; count: number; max: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={name} className="flex min-h-0 min-w-0 flex-col md:max-h-full md:flex-[0_1_auto]">
      <h2 className="heading flex items-baseline justify-between px-1 pb-1.5 text-[0.8125rem]" title={`${count} of ${max}`}>
        {name} <span className="font-normal text-ink-soft tabular-nums">{count}</span>
      </h2>
      {action}
      <div className="thin-scroll flex gap-2 overflow-auto pb-1 md:min-h-0 md:flex-col">{children}</div>
    </section>
  );
}

function Discard({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="absolute top-1 right-1 cursor-pointer rounded-full bg-paper p-1 opacity-0 shadow transition group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
    >
      <Icon name="close" className="h-3 w-3" />
    </button>
  );
}

/** The closet and the lookbook, hanging beside the stage. */
export default function Rail({
  comparing,
  picked,
  onCompare,
  onPick,
}: {
  comparing: boolean;
  picked: string[];
  onCompare: () => void;
  onPick: (id: string) => void;
}) {
  const { closet, wearFromCloset, removeFromCloset, stage, lookbook, openLookbookEntry, removeLook } = useStore();
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  if (!closet.length && !lookbook.length) return null;
  const adding = stage.phase === 'fit';

  const open = (e: LookbookEntry) => (comparing ? onPick(e.id) : openLookbookEntry(e));

  return (
    <aside className="on-photo rise z-10 flex gap-4 overflow-hidden rounded-2xl p-2 max-md:mx-4 max-md:mt-4 max-md:flex-col md:absolute md:top-4 md:left-4 md:max-h-[calc(100%-2rem)] md:w-[108px] md:flex-col">
      {closet.length > 0 && (
        <Shelf name="Closet" count={closet.length} max={CLOSET_MAX}>
          {closet.map((c) => (
            <div key={c.id} className="group relative w-[92px] shrink-0">
              <button
                type="button"
                onClick={() => wearFromCloset(c)}
                className="block w-full cursor-pointer rounded-xl text-left"
                title={adding ? `Add ${c.label}` : `Wear ${c.label}`}
              >
                <img src={c.crop} alt={c.label} className="aspect-[4/5] w-full rounded-xl bg-white object-contain" />
                <span className="mt-1 line-clamp-2 px-0.5 text-xs leading-tight">{c.label}</span>
              </button>
              <Discard label={`Remove ${c.label} from closet`} onClick={() => removeFromCloset(c.id)} />
            </div>
          ))}
        </Shelf>
      )}
      {lookbook.length > 0 && (
        <Shelf
          name="Lookbook"
          count={lookbook.length}
          max={LOOKBOOK_MAX}
          action={
            lookbook.length > 1 && (
              <button type="button" disabled={comparing} onClick={onCompare} className="btn-quiet mb-2 px-1 text-left text-xs underline disabled:cursor-default disabled:no-underline">
                {comparing ? 'Pick two' : 'Compare two'}
              </button>
            )
          }
        >
          {lookbook.map((e) => (
            <div key={e.id} className="group relative w-[92px] shrink-0">
              <button
                type="button"
                onClick={() => open(e)}
                aria-pressed={comparing ? picked.includes(e.id) : undefined}
                className="block w-full cursor-pointer rounded-xl text-left"
                title={`${e.garmentLabel} — ${e.occasion}`}
              >
                <span
                  className={`block overflow-hidden rounded-xl ring-inset ${comparing && picked.includes(e.id) ? 'ring-3 ring-sage-deep' : ''}`}
                >
                  {broken.has(e.id) ? (
                    <span className="flex aspect-[2/3] w-full items-center justify-center bg-ink/5 p-1 text-center text-xs text-ink-soft">
                      image expired
                    </span>
                  ) : (
                    <img
                      src={e.result}
                      alt={`${e.kind === 'quick' ? 'Quick fit' : 'Try-on'}: ${e.garmentLabel}`}
                      className="relative -z-10 aspect-[2/3] w-full object-cover"
                      onError={() => setBroken((b) => new Set(b).add(e.id))}
                    />
                  )}
                </span>
                <span className="mt-1 flex items-baseline gap-1 px-0.5 text-xs leading-tight">
                  {e.verdict && (
                    <span className={VERDICT_LOOK[e.verdict.verdict].color} aria-hidden>
                      {VERDICT_LOOK[e.verdict.verdict].glyph}
                    </span>
                  )}
                  <span className="line-clamp-2 min-w-0">{e.garmentLabel}</span>
                </span>
              </button>
              {!comparing && <Discard label={`Delete ${e.garmentLabel} look`} onClick={() => removeLook(e.id)} />}
            </div>
          ))}
        </Shelf>
      )}
    </aside>
  );
}

const usePair = (picked: string[]) => {
  const lookbook = useStore((s) => s.lookbook);
  return picked.map((id) => lookbook.find((e) => e.id === id)).filter((e): e is LookbookEntry => !!e);
};

/** Two looks side by side, filling the stage. */
export function Compare({ picked }: { picked: string[] }) {
  const pair = usePair(picked);
  return (
    <div className="absolute inset-0 z-[5] bg-porcelain md:pl-[140px]">
      {pair.length < 2 ? (
        <p className="flex h-full items-center justify-center p-8 text-center font-display text-3xl font-medium">
          Pick two looks to see them side by side.
        </p>
      ) : (
        <div className="grid h-full grid-cols-2 gap-px" data-testid="compare">
          {pair.map((e) => (
            <img key={e.id} src={e.result} alt={`Compare: ${e.garmentLabel}`} className="h-full min-h-0 w-full object-cover object-[50%_40%]" />
          ))}
        </div>
      )}
    </div>
  );
}

/** What the panel says about the two looks on stage. */
export function ComparePanel({ picked, onOpen, onDone }: { picked: string[]; onOpen: (e: LookbookEntry) => void; onDone: () => void }) {
  const pair = usePair(picked);
  return (
    <>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <StepHead title="Compare">
          {pair.length < 2 ? 'Tap two looks in your lookbook.' : 'Tap another look in your lookbook to swap it in.'}
        </StepHead>
        <ul className="mt-6 divide-y divide-line">
          {pair.map((e, i) => (
            <li key={e.id} className="flex items-center gap-3 py-4">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-ink-soft">{i ? 'Right' : 'Left'}</p>
                <p className="mt-0.5 text-sm font-medium">{e.garmentLabel}</p>
                {e.verdict && (
                  <p className={`mt-0.5 text-[0.8125rem] ${VERDICT_LOOK[e.verdict.verdict].color}`}>
                    <span aria-hidden>{VERDICT_LOOK[e.verdict.verdict].glyph}</span> {VERDICT_LOOK[e.verdict.verdict].label}, {e.verdict.score}/100
                  </p>
                )}
              </div>
              <button type="button" aria-label={`Open ${e.garmentLabel}`} onClick={() => onOpen(e)} className="btn btn-line btn-small">
                Open
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="border-t border-line px-6 py-4">
        <button type="button" onClick={onDone} className="btn btn-main w-full">
          Back to the fitting
        </button>
      </div>
    </>
  );
}
