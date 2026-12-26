import { useEffect, useRef, useState } from 'react';
import { Backdrop } from './ui';

const SWEEP_MS = 1500;

/** Draggable before/after reveal: the moment in the mirror.
 * `pos` is the divider's place across the stage (0-100): "before" on its left,
 * the look on its right. It opens on the photo and draws the look in once, then
 * is yours to drag. Both pictures fill the same frame, so they line up. */
export default function BeforeAfter(props: {
  before: string;
  after: string;
  altAfter: string;
  /** Where the divider comes to rest; 0 leaves only the look, with a handle to pull. */
  rest?: number;
  onAfterError?: () => void;
}) {
  const rest = props.rest ?? 0;
  const [pos, setPos] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? rest : 100));
  const [loaded, setLoaded] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const taken = useRef(false);

  useEffect(() => {
    if (!loaded || taken.current || pos === rest) return;
    let frame = 0;
    let from = 0;
    const step = (now: number) => {
      from ||= now;
      const t = Math.min(1, (now - from) / SWEEP_MS);
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      setPos(100 + (rest - 100) * eased);
      if (t < 1 && !taken.current) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // The sweep runs once, when the look has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  function fromPointer(clientX: number) {
    // Only called from this element's own pointer events, so the ref is set.
    const rect = ref.current!.getBoundingClientRect();
    taken.current = true;
    setPos(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)));
  }

  const label = 'on-photo pointer-events-none absolute bottom-5 rounded-full px-3 py-1.5 text-xs font-medium transition-opacity duration-300';

  return (
    <div
      ref={ref}
      className="absolute inset-0 cursor-ew-resize touch-none overflow-hidden select-none"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        fromPointer(e.clientX);
      }}
      onPointerMove={(e) => e.buttons === 1 && fromPointer(e.clientX)}
    >
      <Backdrop src={props.after} />
      <img
        src={props.after}
        alt={props.altAfter}
        draggable={false}
        className="melt absolute inset-0 mx-auto h-full max-w-full object-contain"
        onLoad={() => setLoaded(true)}
        onError={props.onAfterError}
      />
      {/* the original photo, clipped to the left of the divider */}
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} aria-hidden>
        <Backdrop src={props.before} />
        <img src={props.before} alt="" draggable={false} className="melt absolute inset-0 mx-auto h-full max-w-full object-contain" />
      </div>
      {pos === 0 && (
        <span className="on-photo rise pointer-events-none absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full py-1.5 pr-4 pl-3 text-xs font-medium whitespace-nowrap" aria-hidden>
          <Arrows /> Drag across to see before
        </span>
      )}
      <div className={`pointer-events-none absolute inset-y-0 transition-opacity duration-300 ${pos === 0 ? 'opacity-0' : ''}`} style={{ left: `${pos}%` }} aria-hidden>
        <div className="absolute inset-y-0 -left-px w-0.5 bg-white shadow-[0_0_8px_rgb(0_0_0/0.25)]" />
        <div className="absolute top-1/2 -left-5 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink shadow-lg">
          <Arrows />
        </div>
        <span className={`${label} right-4 ${pos > 14 ? '' : 'opacity-0'}`}>Before</span>
        <span className={`${label} left-4 whitespace-nowrap ${pos < 86 ? '' : 'opacity-0'}`}>After</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(pos)}
        onChange={(e) => {
          taken.current = true;
          setPos(Number(e.target.value));
        }}
        aria-label="Reveal the try-on result"
        className="peer absolute inset-x-0 bottom-0 h-3 cursor-ew-resize opacity-0"
      />
      <span className="pointer-events-none absolute inset-0 peer-focus-visible:ring-3 peer-focus-visible:ring-sage-deep peer-focus-visible:ring-inset" aria-hidden />
    </div>
  );
}

function Arrows() {
  return (
    <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7.500 6L3.500 10l4 4M12.500 6l4 4-4 4" />
    </svg>
  );
}
