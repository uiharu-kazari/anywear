// The small parts every step shares.

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { energyLabel, type AiAction } from '../lib/energy';
import { sideGradients } from '../lib/image';

const PATHS = {
  close: 'M5 5l10 10M15 5L5 15',
  back: 'M12 4.5L6.5 10l5.5 5.5',
  download: 'M10 3.5v9M6 9l4 4 4-4M4 16.5h12',
  turn: 'M15.5 6.5v-3M15.5 6.5h-3M15 6.2A6.3 6.3 0 1 0 16.3 10',
  size: 'M11.5 4H16v4.5M16 4l-5 5M8.500 16H4v-4.500M4 16l5-5',
  hanger: 'M8 5.8a2 2 0 1 1 2.800 1.850c-.6.25-.8.6-.8 1.150L17 13.300c.9.600.5 1.900-.6 1.900H3.600c-1.100 0-1.500-1.300-.6-1.900L10 8.800',
  photo: 'M3.500 5.500h13v10h-13zM3.500 13l3.500-3.500 3 3 2-2 4.500 4M12.500 8.300h.01',
  top: 'M7 3.500L3 5.500l1.200 3.500L6 8.500v8h8v-8l1.800.5L17 5.500l-4-2c-.5 1.300-1.500 2-3 2s-2.500-.7-3-2z',
  bottoms: 'M6 3.500h8l1 13h-3.500L10 8.500 8.500 16.500H5z',
  dress: 'M7.500 3v3.500L8.500 9 5 16.500h10L11.500 9l1-2.500V3M7.500 5.500c1.500 1.300 3.500 1.300 5 0',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className }: { name: IconName; className: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** A button's words with what it costs beside them (nothing on the web build). */
export function Priced({ action, children }: { action: AiAction; children: ReactNode }) {
  const cost = energyLabel(action);
  return (
    <>
      <span>{children}</span>
      {cost && <span className="sr-only"> · </span>}
      {cost && <span className="text-[0.8125rem] font-normal whitespace-nowrap opacity-80">{cost}</span>}
    </>
  );
}

export function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-[0.8125rem]">
      {label}
      <input type="checkbox" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="grid grid-cols-[4.25rem_minmax(0,1fr)_2.75rem] items-center gap-2 text-[0.8125rem]">
      {label}
      <input
        type="range"
        className="slider"
        min={min}
        max={max}
        value={value}
        style={{ '--at': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="text-right text-ink-soft tabular-nums" aria-hidden>
        {value}
        {unit}
      </span>
    </label>
  );
}

type Sides = Awaited<ReturnType<typeof sideGradients>>;
/** Backdrops already read, so a step that shows the same photo starts with it. */
const known = new Map<string, Sides>();

/** Carries a photo's own backdrop on to the edges of the stage. */
export function Backdrop({ src }: { src: string }) {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (known.has(src)) return;
    sideGradients(src).then(
      (s) => {
        // Only the last few are worth keeping; the oldest goes first.
        if (known.size > 5) known.delete(known.keys().next().value!);
        known.set(src, s);
        redraw((n) => n + 1);
      },
      () => {}, // a picture from elsewhere that can be shown but not read
    );
  }, [src]);
  const sides = known.get(src);
  if (!sides) return null;
  return (
    <div className="absolute inset-0" style={{ background: sides.left }} aria-hidden>
      <div
        className="absolute inset-0 [mask-image:linear-gradient(to_right,transparent_30%,#000_70%)]"
        style={{ background: sides.right }}
      />
      {/* Out at the edges it evens out, like a sweep falling out of the light. */}
      <div
        className="absolute inset-0 [mask-image:linear-gradient(to_right,rgb(0_0_0/0.85),transparent_32%,transparent_68%,rgb(0_0_0/0.85))]"
        style={{ background: sides.tone }}
      />
    </div>
  );
}

/** The largest box of a picture's shape that fits the stage, clear of the rail. */
export function Fitted({ ratio, children }: { ratio: number; children: ReactNode }) {
  return (
    <div className="absolute inset-0 [container-type:size]">
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative" style={{ width: `min(100cqw, calc(100cqh * ${ratio}))`, aspectRatio: String(ratio) }}>
          {children}
        </div>
      </div>
    </div>
  );
}

/** Where a step puts its controls: the side panel's body and its fixed foot. */
export const PanelSlots = createContext<{ body: HTMLElement | null; foot: HTMLElement | null }>({ body: null, foot: null });

export function PanelBody({ children }: { children: ReactNode }) {
  const { body } = useContext(PanelSlots);
  return body && createPortal(children, body);
}

export function PanelFoot({ children }: { children: ReactNode }) {
  const { foot } = useContext(PanelSlots);
  return foot && createPortal(<div className="space-y-2 border-t border-line px-6 py-4 [@media(max-height:700px)]:py-3">{children}</div>, foot);
}

/** The first lines of a step: where it is and what to do. */
export function StepHead({ title, children, back }: { title: ReactNode; children?: ReactNode; back?: { label: string; onClick: () => void } }) {
  return (
    <div>
      {back && (
        <button type="button" onClick={back.onClick} className="btn-quiet mb-3 -ml-1 inline-flex items-center gap-0.5">
          <Icon name="back" className="h-4 w-4" />
          {back.label}
        </button>
      )}
      <h2 className="font-display text-[2rem] leading-[1.05] font-medium">{title}</h2>
      {children && <p className="mt-2 text-sm leading-relaxed text-ink-soft">{children}</p>}
    </div>
  );
}
