import { useRef, useState } from 'react';
import { useStore } from '../lib/store';
import type { FracRect } from '../lib/image';
import type { DetectedGarment } from '../lib/api';
import { energyLabel } from '../lib/energy';

const CATEGORIES: { value: DetectedGarment['category']; label: string }[] = [
  { value: 'upper_body', label: 'Top' },
  { value: 'lower_body', label: 'Bottoms' },
  { value: 'full_body', label: 'Dress or outfit' },
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Free step: draw a box around the piece yourself, or ask the AI to find it. */
export default function FrameStage({ screenshot }: { screenshot: string }) {
  const { cropManually, detectWithAI, clearStage } = useStore();
  const [rect, setRect] = useState<FracRect | null>(null);
  const [category, setCategory] = useState<DetectedGarment['category']>('upper_body');
  const [label, setLabel] = useState('');
  const [ratio, setRatio] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const cost = energyLabel('detect');

  function point(e: React.PointerEvent) {
    const r = box.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  }

  function update(e: React.PointerEvent) {
    const s = start.current;
    if (!s) return;
    const p = point(e);
    setRect({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  }

  const usable = rect != null && rect.w > 0.03 && rect.h > 0.03;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1 [container-type:size]">
        <div className="absolute inset-0 flex items-center justify-center">
          <div
            ref={box}
            data-testid="frame-canvas"
            className="relative cursor-crosshair touch-none select-none"
            style={{
              width: `min(calc(100cqw - 24px), calc((100cqh - 24px) * ${ratio}))`,
              aspectRatio: String(ratio),
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              start.current = point(e);
              setRect(null);
            }}
            onPointerMove={update}
            onPointerUp={(e) => {
              update(e);
              start.current = null;
            }}
          >
            <img
              src={screenshot}
              alt="Your screenshot"
              draggable={false}
              className="pointer-events-none absolute inset-0 h-full w-full rounded-lg"
              onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
            />
            {rect && (
              <div
                data-testid="frame-box"
                className="pointer-events-none absolute rounded-md border-2 border-sage-deep bg-sage/15 shadow-[0_0_0_9999px_rgba(34,31,28,0.35)]"
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.w * 100}%`,
                  height: `${rect.h * 100}%`,
                }}
              />
            )}
          </div>
        </div>
      </div>
      <div className="space-y-2 border-t border-line px-5 py-3 text-center">
        <p className="text-sm text-ink-soft">Drag a box around the piece you want to try on.</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <label className="sr-only" htmlFor="frame-category">
            What is it?
          </label>
          <select
            id="frame-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as DetectedGarment['category'])}
            className="rounded-full border border-ink/25 bg-paper px-3 py-1.5 text-xs"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <input
            aria-label="Name (optional)"
            placeholder="Name (optional)"
            value={label}
            maxLength={40}
            onChange={(e) => setLabel(e.target.value)}
            className="w-36 rounded-full border border-ink/25 bg-paper px-3 py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={!usable}
            onClick={() => rect && usable && cropManually(rect, category, label)}
            className="rounded-full bg-ink px-4 py-1.5 text-xs font-medium text-white transition hover:bg-sage-deep disabled:opacity-40"
          >
            Use this piece
          </button>
          <button
            type="button"
            onClick={() => cropManually({ x: 0, y: 0, w: 1, h: 1 }, category, label)}
            className="rounded-full border border-ink/25 px-4 py-1.5 text-xs font-medium transition hover:border-ink"
          >
            Use the whole image
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={detectWithAI}
            className="rounded-full border border-sage-deep/50 px-4 py-1.5 text-xs font-medium text-sage-deep transition hover:bg-sage-deep hover:text-white"
          >
            Find the clothes with AI{cost && ` · ${cost}`}
          </button>
          <button
            type="button"
            onClick={clearStage}
            className="rounded-full px-3 py-1.5 text-xs text-ink-soft underline-offset-2 hover:underline"
          >
            Choose another screenshot
          </button>
        </div>
      </div>
    </div>
  );
}
