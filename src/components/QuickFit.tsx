import { useEffect, useRef, useState } from 'react';
import { useStore, FIT_LAYERS_MAX, type GarmentPick } from '../lib/store';
import { composeFit, removeBackground, type FitLayer } from '../lib/image';
import { energyLabel } from '../lib/energy';
import { IS_ANNA } from '../lib/anna';
import ConfirmSpend from './ConfirmSpend';

interface LayerState {
  x: number;
  y: number;
  width: number;
  rotation: number;
  opacity: number;
  cutout: string | null; // background-removed copy, when on
  tolerance: number;
}

const START: Record<GarmentPick['category'], Pick<LayerState, 'y' | 'width'>> = {
  upper_body: { y: 0.36, width: 0.5 },
  lower_body: { y: 0.68, width: 0.42 },
  full_body: { y: 0.55, width: 0.55 },
};

const freshLayer = (g: GarmentPick): LayerState => ({
  x: 0.5,
  ...START[g.category],
  rotation: 0,
  opacity: 1,
  cutout: null,
  tolerance: 30,
});

/** Free quick fit: lay the cut-out piece over your photo, move and size it,
 * save the look or download it. The realistic try-on is a separate, paid,
 * confirmed step. */
export default function QuickFit({ garments, twinPhoto }: { garments: GarmentPick[]; twinPhoto: string }) {
  const { saveQuickLook, saveToCloset, closet, tryGarment, backToFrame, clearStage, removeFitLayer, stage, showNotice } =
    useStore();
  const [layers, setLayers] = useState<Record<string, LayerState>>({});
  const [active, setActive] = useState(0);
  const [ratio, setRatio] = useState(3 / 4);
  const [busy, setBusy] = useState<'save' | 'download' | 'cutout' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ key: string; x: number; y: number } | null>(null);
  const tryOnCost = energyLabel('tryOn');
  const hasScreenshot = 'screenshot' in stage && !!stage.screenshot;

  // Give every new piece a starting position (and forget removed ones).
  useEffect(() => {
    setLayers((prev) => {
      const next: Record<string, LayerState> = {};
      for (const g of garments) next[g.crop] = prev[g.crop] ?? freshLayer(g);
      return next;
    });
    setActive((a) => Math.min(a, garments.length - 1));
  }, [garments]);

  // One place that falls back to a starting position, before the effect above
  // has given a new piece its own.
  const layerOf = (g: GarmentPick) => layers[g.crop] ?? freshLayer(g);
  // Right after a layer is removed, `active` may point past the end for one render.
  const current = garments[active] ?? garments[0];
  const cur = layerOf(current);
  // Merge into the layer as it is now, not as it was when an async change began,
  // so moving or sizing a piece while its background is removed is kept.
  const patch = (p: Partial<LayerState>) =>
    setLayers((l) => ({ ...l, [current.crop]: { ...cur, ...l[current.crop], ...p } }));

  function fitLayers(): FitLayer[] {
    return garments.map((g) => {
      const l = layerOf(g);
      return { src: l.cutout ?? g.crop, x: l.x, y: l.y, width: l.width, rotation: l.rotation, opacity: l.opacity };
    });
  }

  async function setCutout(on: boolean, tolerance = cur.tolerance) {
    if (!on) return patch({ cutout: null, tolerance });
    setBusy('cutout');
    try {
      patch({ cutout: await removeBackground(current.crop, tolerance), tolerance });
    } catch {
      /* istanbul ignore next -- @preserve: pieces are images this App cropped itself */
      showNotice('Could not remove the background from that piece.');
    }
    setBusy(null);
  }

  async function save() {
    setBusy('save');
    try {
      await saveQuickLook(await composeFit(twinPhoto, fitLayers()));
      showNotice('Saved to your lookbook.');
    } catch {
      /* istanbul ignore next -- @preserve: only fails if the device runs out of memory */
      showNotice('Could not save that look — try again.');
    }
    setBusy(null);
  }

  async function download() {
    setBusy('download');
    try {
      const a = document.createElement('a');
      a.href = await composeFit(twinPhoto, fitLayers());
      a.download = `anywear-${current.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      /* istanbul ignore next -- @preserve: only fails if the device runs out of memory */
      showNotice('Could not make the image — try again.');
    }
    setBusy(null);
  }

  function startTryOn() {
    setConfirming(false);
    void tryGarment(current);
  }

  const inCloset = closet.some((c) => c.crop === current.crop);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1 [container-type:size]">
        <div className="absolute inset-0 flex items-center justify-center">
          <div
            ref={box}
            data-testid="fit-canvas"
            className="relative touch-none overflow-hidden rounded-lg select-none"
            style={{
              width: `min(calc(100cqw - 24px), calc((100cqh - 24px) * ${ratio}))`,
              aspectRatio: String(ratio),
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const r = box.current!.getBoundingClientRect();
              const dx = (e.clientX - d.x) / r.width;
              const dy = (e.clientY - d.y) / r.height;
              drag.current = { ...d, x: e.clientX, y: e.clientY };
              setLayers((l) => {
                const s = l[d.key];
                return { ...l, [d.key]: { ...s, x: s.x + dx, y: s.y + dy } };
              });
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerLeave={() => (drag.current = null)}
          >
            <img
              src={twinPhoto}
              alt="You"
              draggable={false}
              className="pointer-events-none absolute inset-0 h-full w-full"
              onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
            />
            {garments.map((g, i) => {
              const l = layerOf(g);
              return (
                <img
                  key={g.crop}
                  src={l.cutout ?? g.crop}
                  alt={`${g.label} layer`}
                  draggable={false}
                  data-testid={`fit-layer-${i}`}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    setActive(i);
                    drag.current = { key: g.crop, x: e.clientX, y: e.clientY };
                  }}
                  className={`absolute cursor-move ${i === active ? 'outline-2 outline-sage-deep/70 outline-dashed' : ''}`}
                  style={{
                    left: `${l.x * 100}%`,
                    top: `${l.y * 100}%`,
                    width: `${l.width * 100}%`,
                    opacity: l.opacity,
                    transform: `translate(-50%, -50%) rotate(${l.rotation}deg)`,
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>

      <div className="space-y-2 border-t border-line px-5 py-3">
        {garments.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Pieces">
            {garments.map((g, i) => (
              <span key={g.crop} className="flex items-center">
                <button
                  type="button"
                  aria-pressed={i === active}
                  onClick={() => setActive(i)}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    i === active ? 'border-sage-deep bg-sage-deep text-white' : 'border-ink/25'
                  }`}
                >
                  {g.label}
                </button>
                {i > 0 && (
                  <button
                    type="button"
                    aria-label={`Remove ${g.label}`}
                    onClick={() => removeFitLayer(i)}
                    className="px-1.5 text-xs text-ink-soft hover:text-brick"
                  >
                    ✕
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        <div className="grid grid-cols-3 gap-3 text-[11px] text-ink-soft">
          <label className="flex flex-col gap-1">
            Size
            <input
              type="range"
              min={10}
              max={120}
              value={Math.round(cur.width * 100)}
              onChange={(e) => patch({ width: Number(e.target.value) / 100 })}
            />
          </label>
          <label className="flex flex-col gap-1">
            Rotate
            <input
              type="range"
              min={-45}
              max={45}
              value={cur.rotation}
              onChange={(e) => patch({ rotation: Number(e.target.value) })}
            />
          </label>
          <label className="flex flex-col gap-1">
            Opacity
            <input
              type="range"
              min={30}
              max={100}
              value={Math.round(cur.opacity * 100)}
              onChange={(e) => patch({ opacity: Number(e.target.value) / 100 })}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-soft">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={cur.cutout != null || busy === 'cutout'} // ticks at once, while the cut-out is made
              disabled={busy === 'cutout'}
              onChange={(e) => void setCutout(e.target.checked)}
            />
            Remove background
          </label>
          {cur.cutout != null && (
            <label className="flex items-center gap-1.5">
              Strength
              <input
                type="range"
                min={5}
                max={80}
                value={cur.tolerance}
                onChange={(e) => void setCutout(true, Number(e.target.value))}
              />
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy != null}
            onClick={save}
            className="rounded-full bg-ink px-4 py-2 text-xs font-medium text-white transition hover:bg-sage-deep disabled:opacity-40"
          >
            Save look
          </button>
          <button
            type="button"
            disabled={busy != null}
            onClick={download}
            className="rounded-full border border-ink/25 px-4 py-2 text-xs font-medium transition hover:border-ink disabled:opacity-40"
          >
            Download
          </button>
          <button
            type="button"
            disabled={inCloset}
            onClick={() => saveToCloset(current)}
            className="rounded-full border border-ink/25 px-4 py-2 text-xs font-medium transition hover:border-ink disabled:opacity-40"
          >
            {inCloset ? 'In your closet' : 'Save piece to closet'}
          </button>
          {garments.length >= FIT_LAYERS_MAX && <span className="text-[11px] text-ink-soft">3 pieces at most</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-dashed border-line pt-2">
          <button
            type="button"
            onClick={() => (IS_ANNA ? setConfirming(true) : startTryOn())}
            className="rounded-full border border-sage-deep/50 px-4 py-2 text-xs font-medium text-sage-deep transition hover:bg-sage-deep hover:text-white"
          >
            Realistic AI try-on{tryOnCost && ` · ${tryOnCost}`}
          </button>
          {hasScreenshot && (
            <button
              type="button"
              onClick={backToFrame}
              className="rounded-full px-3 py-2 text-xs text-ink-soft underline-offset-2 hover:underline"
            >
              Redraw the box
            </button>
          )}
          <button
            type="button"
            onClick={clearStage}
            className="rounded-full px-3 py-2 text-xs text-ink-soft underline-offset-2 hover:underline"
          >
            Start over
          </button>
        </div>
      </div>

      {confirming && tryOnCost && (
        <ConfirmSpend
          title="Make a realistic try-on?"
          detail={`Anna's image model will draw you wearing ${current.label.toLowerCase()}. The quick fit above stays free.`}
          cost={tryOnCost.replace('est. ', '')}
          confirmLabel="Make it"
          onConfirm={startTryOn}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
