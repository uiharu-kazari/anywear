import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { suggestPiece, type FracRect } from '../lib/image';
import type { DetectedGarment } from '../lib/api';
import { Fitted, Icon, PanelBody, PanelFoot, Priced, StepHead, type IconName } from './ui';

export const CATEGORIES: { value: DetectedGarment['category']; label: string; icon: IconName }[] = [
  { value: 'upper_body', label: 'Top', icon: 'top' },
  { value: 'lower_body', label: 'Bottoms', icon: 'bottoms' },
  { value: 'full_body', label: 'Dress', icon: 'dress' },
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const GRAB = 16; // px around a corner that still grabs it

type Hold = { kind: 'draw'; x: number; y: number } | { kind: 'move'; dx: number; dy: number };

/** Free step: draw a box around the piece yourself, or ask the AI to find it. */
export default function FrameStage({ screenshot }: { screenshot: string }) {
  const { cropManually, detectWithAI, clearStage } = useStore();
  const [rect, setRect] = useState<FracRect | null>(null);
  const [category, setCategory] = useState<DetectedGarment['category']>('upper_body');
  const [label, setLabel] = useState('');
  const [ratio, setRatio] = useState(1);
  const [found, setFound] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const hold = useRef<Hold | null>(null);
  const touched = useRef(false);

  // A plain product shot frames itself; a first press on the picture wins.
  useEffect(() => {
    let live = true;
    void suggestPiece(screenshot).then((s) => {
      if (!live || touched.current || !s) return;
      setRect(s.rect);
      setCategory(s.category);
      setFound(true);
    });
    return () => {
      live = false;
    };
  }, [screenshot]);

  function point(e: React.PointerEvent) {
    const r = box.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height), r };
  }

  function press(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    touched.current = true;
    const { x, y, r } = point(e);
    if (usable) {
      // A corner resizes from the opposite one; inside moves the box.
      const right = rect.x + rect.w;
      const bottom = rect.y + rect.h;
      const near = (cx: number, cy: number) => Math.hypot((cx - x) * r.width, (cy - y) * r.height) < GRAB;
      for (const [cx, cy, ox, oy] of [
        [rect.x, rect.y, right, bottom],
        [right, rect.y, rect.x, bottom],
        [rect.x, bottom, right, rect.y],
        [right, bottom, rect.x, rect.y],
      ]) {
        if (near(cx, cy)) {
          hold.current = { kind: 'draw', x: ox, y: oy };
          return;
        }
      }
      if (x > rect.x && x < right && y > rect.y && y < bottom) {
        hold.current = { kind: 'move', dx: x - rect.x, dy: y - rect.y };
        return;
      }
    }
    hold.current = { kind: 'draw', x, y };
    setRect(null);
  }

  function update(e: React.PointerEvent) {
    const h = hold.current;
    if (!h) return;
    const p = point(e);
    if (h.kind === 'draw') setRect({ x: Math.min(h.x, p.x), y: Math.min(h.y, p.y), w: Math.abs(p.x - h.x), h: Math.abs(p.y - h.y) });
    else {
      setRect((r) => ({
        ...r!,
        x: Math.min(1 - r!.w, Math.max(0, p.x - h.dx)),
        y: Math.min(1 - r!.h, Math.max(0, p.y - h.dy)),
      }));
    }
  }

  const usable = rect != null && rect.w > 0.03 && rect.h > 0.03;

  return (
    <>
      <div className="absolute inset-0 bg-[#d6d4cf]" />
      <div className="absolute inset-6 md:inset-8">
        <Fitted ratio={ratio}>
          <div
            ref={box}
            data-testid="frame-canvas"
            className="absolute inset-0 cursor-crosshair touch-none overflow-hidden rounded-lg shadow-[0_12px_40px_rgb(34_31_28/0.22)] select-none"
            onPointerDown={press}
            onPointerMove={update}
            onPointerUp={(e) => {
              update(e);
              hold.current = null;
            }}
          >
            <img
              src={screenshot}
              alt="Your screenshot"
              draggable={false}
              className="pointer-events-none absolute inset-0 h-full w-full"
              onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
            />
            {rect && (
              <div
                data-testid="frame-box"
                className="absolute cursor-move shadow-[0_0_0_9999px_rgb(24_22_20/0.5)] ring-1 ring-white"
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.w * 100}%`,
                  height: `${rect.h * 100}%`,
                }}
              >
                {['-top-1 -left-1 border-t-[3px] border-l-[3px] cursor-nwse-resize', '-top-1 -right-1 border-t-[3px] border-r-[3px] cursor-nesw-resize', '-bottom-1 -left-1 border-b-[3px] border-l-[3px] cursor-nesw-resize', '-right-1 -bottom-1 border-r-[3px] border-b-[3px] cursor-nwse-resize'].map(
                  (corner) => (
                    <span key={corner} className={`absolute h-5 w-5 border-white ${corner}`} aria-hidden />
                  ),
                )}
              </div>
            )}
          </div>
        </Fitted>
      </div>

      <PanelBody>
        <div className="space-y-6">
          <StepHead title="Frame the piece" back={{ label: 'Choose another screenshot', onClick: clearStage }}>
            {found
              ? 'We boxed the piece for you. Drag a corner to adjust it, or draw a new box.'
              : 'Drag a box around the piece you want to try on.'}
          </StepHead>
          <fieldset>
            <legend className="heading mb-2">What is it?</legend>
            <div className="grid grid-cols-3 gap-2">
              {CATEGORIES.map((c) => (
                <label
                  key={c.value}
                  className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-1 py-3 text-center text-[0.8125rem] leading-tight transition hover:border-ink/40 has-checked:border-ink has-checked:ring-1 has-checked:ring-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sage-deep"
                >
                  <input
                    type="radio"
                    name="category"
                    className="sr-only"
                    checked={category === c.value}
                    onChange={() => setCategory(c.value)}
                  />
                  <Icon name={c.icon} className="h-6 w-6" />
                  {c.label}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="heading block">
            Name (optional)
            <input
              placeholder="e.g. Camel blazer"
              value={label}
              maxLength={40}
              onChange={(e) => setLabel(e.target.value)}
              className="field mt-2 font-normal"
            />
          </label>
        </div>
      </PanelBody>
      <PanelFoot>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!usable}
            onClick={() => rect && usable && cropManually(rect, category, label)}
            className="btn btn-main flex-1"
          >
            Use this piece
          </button>
          <button
            type="button"
            aria-label="Use the whole image"
            onClick={() => cropManually({ x: 0, y: 0, w: 1, h: 1 }, category, label)}
            className="btn btn-line"
          >
            Whole image
          </button>
        </div>
        <button type="button" onClick={detectWithAI} className="btn btn-ai w-full" title="Finds and names every piece in the picture">
          <Priced action="detect">Find the clothes with AI</Priced>
        </button>
      </PanelFoot>
    </>
  );
}
