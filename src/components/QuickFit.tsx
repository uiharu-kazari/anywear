import { useEffect, useRef, useState } from 'react';
import { useStore, FIT_LAYERS_MAX, type GarmentPick } from '../lib/store';
import { bodyOf, composeFit, imageSize, removeBackground, saveFile, type BodyMap, type Cut, type FitLayer } from '../lib/image';
import { placeOnBody, WORN_ORDER, type Placement } from '../lib/fit';
import { IS_ANNA } from '../lib/anna';
import { energyLabel } from '../lib/energy';
import ConfirmSpend from './ConfirmSpend';
import ColorMatch from './ColorMatch';
import { Backdrop, Fitted, Icon, PanelBody, PanelFoot, Priced, Slider, StepHead, Toggle } from './ui';

interface Layer extends Placement {
  rotation: number;
  opacity: number;
  cut: Cut | null; // null: nothing to cut away, the picture stays whole
  cutOn: boolean;
  openNeck: boolean; // show the wearer through an open collar
  tolerance: number;
}

type Drag =
  | { kind: 'move'; key: string; x: number; y: number }
  | { kind: 'size'; key: string; from: number; width: number }
  | { kind: 'turn'; key: string; from: number; rotation: number };

const STRENGTH = 30;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

/** The picture a layer shows: cut out (with its neck open or not), or whole. */
const pictureOf = (g: GarmentPick, l: Layer) =>
  l.cutOn && l.cut ? ((l.openNeck && l.cut.openSrc) || l.cut.src) : g.crop;

/** Free quick fit: the piece is cut out and laid on the body in your photo;
 * move, size and turn it, save the look or download it. The realistic try-on
 * is a separate, paid, confirmed step. */
export default function QuickFit({ garments, twinPhoto }: { garments: GarmentPick[]; twinPhoto: string }) {
  const { saveQuickLook, saveToCloset, closet, tryGarment, previewTryOn, backToFrame, clearStage, removeFitLayer, stage, showNotice } =
    useStore();
  const [layers, setLayers] = useState<Record<string, Layer>>({});
  const [active, setActive] = useState(0);
  const [photo, setPhoto] = useState<{ ratio: number; body: BodyMap | null } | null>(null);
  const [headFront, setHeadFront] = useState(true);
  const [busy, setBusy] = useState<'save' | 'download' | 'cutout' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const asked = useRef(new Set<string>());
  const hasScreenshot = 'screenshot' in stage && !!stage.screenshot;

  useEffect(() => {
    // A new photo clears the stage, so this one stays for as long as the fit is open.
    void Promise.all([imageSize(twinPhoto), bodyOf(twinPhoto)]).then(([size, body]) =>
      setPhoto({ ratio: size.width / size.height, body }),
    );
  }, [twinPhoto]);

  // Cut out and place every new piece.
  useEffect(() => {
    setActive(garments.length - 1);
    if (!photo) return;
    for (const g of garments) {
      if (asked.current.has(g.crop)) continue;
      asked.current.add(g.crop);
      void Promise.all([removeBackground(g.crop, STRENGTH, g.category), imageSize(g.crop)]).then(([cut, size]) => {
        const ratio = size.height / size.width;
        const spot = placeOnBody(g.category, cut, ratio, photo.body, photo.ratio);
        setLayers((l) => ({
          ...l,
          [g.crop]: { ...spot, cut, cutOn: !!cut, openNeck: true, rotation: 0, opacity: 1, tolerance: STRENGTH },
        }));
      });
    }
  }, [garments, photo]);

  // Right after a layer is removed, `active` may point past the end for one render.
  const current = garments[active] ?? garments[0];
  const cur = layers[current.crop];
  const ready = garments.every((g) => layers[g.crop]);
  const patch = (key: string, p: (l: Layer) => Partial<Layer>) =>
    setLayers((all) => ({ ...all, [key]: { ...all[key], ...p(all[key]) } }));
  const edit = (p: Partial<Layer>) => patch(current.crop, () => p);
  const worn = garments
    .map((g, i) => ({ g, i, l: layers[g.crop] }))
    .filter(({ l }) => l)
    .sort((a, b) => WORN_ORDER[a.g.category] - WORN_ORDER[b.g.category]);
  const head = headFront && photo?.body ? photo.body.headSrc : null;

  function compose() {
    const flat: FitLayer[] = worn.map(({ g, l }) => ({
      src: pictureOf(g, l),
      x: l.x,
      y: l.y,
      width: l.width,
      ratio: l.ratio,
      rotation: l.rotation,
      opacity: l.opacity,
      shadow: l.cutOn,
    }));
    return composeFit(twinPhoto, flat, head);
  }

  async function setStrength(tolerance: number) {
    const key = current.crop;
    patch(key, () => ({ tolerance }));
    setBusy('cutout');
    const cut = await removeBackground(key, tolerance, current.category);
    // Past a point nothing is left of the piece: keep the last good cut.
    patch(key, (l) => (cut && l.tolerance === tolerance ? { cut } : {}));
    setBusy(null);
  }

  async function save() {
    setBusy('save');
    try {
      await saveQuickLook(await compose());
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
      saveFile(await compose(), current.label);
    } catch {
      /* istanbul ignore next -- @preserve: only fails if the device runs out of memory */
      showNotice('Could not make the image — try again.');
    }
    setBusy(null);
  }

  function startTryOn() {
    setConfirming(false);
    const garment = current;
    void tryGarment(garment);
    // The quick fit stays on stage while the AI works.
    compose().then(
      (preview) => previewTryOn(garment, preview),
      /* istanbul ignore next -- @preserve: only fails if the device runs out of memory */
      () => {},
    );
  }

  /** The pointer's distance and angle from the middle of a piece. */
  function polar(e: React.PointerEvent, l: Layer) {
    const r = box.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + l.x * r.width);
    const dy = e.clientY - (r.top + l.y * r.height);
    return { far: Math.hypot(dx, dy), angle: (Math.atan2(dy, dx) * 180) / Math.PI };
  }

  function onMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const l = layers[d.key];
    if (d.kind === 'move') {
      const r = box.current!.getBoundingClientRect();
      const dx = (e.clientX - d.x) / r.width;
      const dy = (e.clientY - d.y) / r.height;
      drag.current = { ...d, x: e.clientX, y: e.clientY };
      patch(d.key, (s) => ({ x: clamp(s.x + dx, -0.2, 1.2), y: clamp(s.y + dy, -0.2, 1.2) }));
    } else if (d.kind === 'size') {
      patch(d.key, () => ({ width: clamp((d.width * polar(e, l).far) / d.from, 0.1, 1.6) }));
    } else {
      let turn = d.rotation + polar(e, l).angle - d.from;
      turn = ((turn + 540) % 360) - 180;
      // Upright is where it usually belongs, so it catches there.
      patch(d.key, () => ({ rotation: Math.abs(turn) < 2 ? 0 : Math.round(clamp(turn, -45, 45)) }));
    }
  }

  const grab = (e: React.PointerEvent, d: Drag) => {
    e.stopPropagation();
    box.current!.setPointerCapture?.(e.pointerId);
    drag.current = d;
  };

  const rough = cur?.cutOn && cur.cut?.clean === false;
  const inCloset = closet.some((c) => c.crop === current.crop);
  const cutBox = cur?.cutOn && cur.cut ? cur.cut.box : WHOLE;
  // An open neck shows less of the piece: start the frame where it starts.
  const from = cur?.cutOn && cur.openNeck && cur.cut?.openSrc ? cur.cut.openTop : cutBox.y;
  const frame = { ...cutBox, y: from, h: cutBox.y + cutBox.h - from };
  const tall = 1000 / (photo?.ratio ?? 1);

  return (
    <>
      <Backdrop src={twinPhoto} />
      <Fitted ratio={photo?.ratio ?? 3 / 4}>
        <div
          ref={box}
          data-testid="fit-canvas"
          className="absolute inset-0 touch-none overflow-hidden select-none [container-type:inline-size]"
          onPointerMove={onMove}
          onLostPointerCapture={() => (drag.current = null)} // let go, or interrupted
        >
          <img src={twinPhoto} alt="You" draggable={false} className="melt pointer-events-none absolute inset-0 h-full w-full" />
          {worn.map(({ g, i, l }) => {
            return (
              <img
                key={g.crop}
                src={pictureOf(g, l)}
                alt={`${g.label} layer`}
                draggable={false}
                data-testid={`fit-layer-${i}`}
                onPointerDown={(e) => {
                  setActive(i);
                  grab(e, { kind: 'move', key: g.crop, x: e.clientX, y: e.clientY });
                }}
                className={`settle absolute max-w-none cursor-move ${l.cutOn ? 'fit-cut' : ''}`}
                style={{
                  left: `${l.x * 100}%`,
                  top: `${l.y * 100}%`,
                  width: `${l.width * 100}%`,
                  aspectRatio: String(1 / l.ratio),
                  opacity: l.opacity,
                  transform: `translate(-50%, -50%) rotate(${l.rotation}deg)`,
                }}
              />
            );
          })}
          {/* Hair and face go back in front, but only where a piece covers them:
              everywhere else the photo itself shows, untouched. */}
          {head && worn.length > 0 && (
            <svg viewBox={`0 0 1000 ${tall}`} data-testid="fit-head" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
              {/* A little past the cloth's edge, so its soft rim and shadow stay under the hair. */}
              <filter id="past-edge">
                <feMorphology operator="dilate" radius="5" />
              </filter>
              <mask id="cloth" style={{ maskType: 'alpha' }} maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height={tall}>
                <g filter="url(#past-edge)">
                {worn.map(({ g, l }) => {
                  const w = l.width * 1000;
                  return (
                    <image
                      key={g.crop}
                      href={pictureOf(g, l)}
                      width={w}
                      height={w * l.ratio}
                      preserveAspectRatio="none"
                      opacity={l.opacity}
                      transform={`translate(${l.x * 1000} ${l.y * tall}) rotate(${l.rotation}) translate(${-w / 2} ${(-w * l.ratio) / 2})`}
                    />
                  );
                })}
                </g>
              </mask>
              <image href={head} width="1000" height={tall} mask="url(#cloth)" className="settle" />
            </svg>
          )}
        </div>
        {/* The handles sit outside the canvas so they are never cut off with it. */}
        {cur && (
          <div
            key={current.crop}
            className="handles pointer-events-none absolute"
            style={{
              left: `${cur.x * 100}%`,
              top: `${cur.y * 100}%`,
              width: `${cur.width * 100}%`,
              aspectRatio: String(1 / cur.ratio),
              transform: `translate(-50%, -50%) rotate(${cur.rotation}deg)`,
            }}
          >
            <div
              data-testid="fit-frame"
              className="absolute border border-white shadow-[0_0_0_1px_rgb(34_31_28/0.35)]"
              style={{ left: `${frame.x * 100}%`, top: `${frame.y * 100}%`, width: `${frame.w * 100}%`, height: `${frame.h * 100}%` }}
            >
              {[
                '-top-2 -left-2 cursor-nwse-resize',
                '-top-2 -right-2 cursor-nesw-resize',
                '-bottom-2 -left-2 cursor-nesw-resize',
                '-right-2 -bottom-2 cursor-nwse-resize',
              ].map((at, i) => (
                <span
                  key={at}
                  data-testid={`fit-corner-${i}`}
                  aria-hidden
                  className={`pointer-events-auto absolute h-4 w-4 touch-none rounded-full border border-ink/50 bg-white shadow-sm before:absolute before:-inset-2 ${at}`}
                  onPointerDown={(e) => grab(e, { kind: 'size', key: current.crop, from: polar(e, cur).far, width: cur.width })}
                />
              ))}
              <span
                data-testid="fit-turn"
                aria-hidden
                className="pointer-events-auto absolute top-1/2 -right-12 flex h-8 w-8 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full bg-white shadow-md active:cursor-grabbing"
                onPointerDown={(e) => grab(e, { kind: 'turn', key: current.crop, from: polar(e, cur).angle, rotation: cur.rotation })}
              >
                <Icon name="turn" className="h-4 w-4" />
              </span>
            </div>
          </div>
        )}
      </Fitted>

      <PanelBody>
        <div className="space-y-6">
          <StepHead
            title="Quick fit"
            back={hasScreenshot ? { label: 'Redraw the box', onClick: backToFrame } : { label: 'Start over', onClick: clearStage }}
          >
            {rough
              ? 'A rough preview: parts of this piece are hidden in the picture. The realistic try-on redraws it whole.'
              : 'It goes over what you are wearing. Drag to move, pull a corner to resize.'}
          </StepHead>

          <ul className="space-y-1.5" aria-label="Pieces">
            {garments.map((g, i) => (
              <li
                key={g.crop}
                className={`relative flex items-center gap-3 rounded-xl border p-2 pr-3 ${i === active && garments.length > 1 ? 'border-ink' : 'border-line'}`}
              >
                <img src={layers[g.crop]?.cut?.src ?? g.crop} alt="" className="h-13 w-11 shrink-0 rounded-lg bg-white object-contain" />
                <div className="min-w-0 flex-1">
                  {/* The whole row picks the piece; the button's ::after covers it. */}
                  <button
                    type="button"
                    aria-pressed={i === active}
                    onClick={() => setActive(i)}
                    className="block w-full cursor-pointer truncate text-left text-sm font-medium after:absolute after:inset-0 after:rounded-xl"
                  >
                    {g.label}
                  </button>
                  {i === active && (
                    <button type="button" disabled={inCloset} onClick={() => saveToCloset(current)} className="btn-quiet relative mt-0.5 !text-ink underline disabled:!text-ink-soft disabled:no-underline">
                      {inCloset ? 'In your closet' : 'Save piece to closet'}
                    </button>
                  )}
                </div>
                {i > 0 && (
                  <button
                    type="button"
                    aria-label={`Remove ${g.label}`}
                    onClick={() => {
                      asked.current.delete(g.crop);
                      removeFitLayer(i);
                    }}
                    className="relative -mr-1 cursor-pointer rounded-full p-1.5 text-ink-soft hover:text-ink"
                  >
                    <Icon name="close" className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {garments.length >= FIT_LAYERS_MAX && <p className="text-[0.8125rem] text-ink-soft">3 pieces at most</p>}

          {cur?.cutOn && cur.cut?.openSrc && (
            <Toggle label="Worn open at the neck" checked={cur.openNeck} onChange={(openNeck) => edit({ openNeck })} />
          )}

          <ColorMatch piece={current} />

          {cur && (
            <details className="group border-t border-line pt-5">
              <summary className="heading flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
                Adjust
                <Icon name="back" className="h-4 w-4 -rotate-90 text-ink-soft transition group-open:rotate-90" />
              </summary>
              <div className="mt-2">
                <Slider label="Size" min={10} max={160} unit="%" value={Math.round(cur.width * 100)} onChange={(v) => edit({ width: v / 100 })} />
                <Slider label="Rotate" min={-45} max={45} unit="°" value={cur.rotation} onChange={(rotation) => edit({ rotation })} />
                <Slider label="Opacity" min={30} max={100} unit="%" value={Math.round(cur.opacity * 100)} onChange={(v) => edit({ opacity: v / 100 })} />
                <div className="mt-3 space-y-3">
                  <Toggle label="Remove background" checked={cur.cutOn} disabled={!cur.cut} onChange={(cutOn) => edit({ cutOn })} />
                  {!cur.cut && (
                    <p className="text-[0.8125rem] leading-relaxed text-ink-soft">
                      This piece has nothing to cut away. A box with a little space around the piece works best.
                    </p>
                  )}
                  {cur.cutOn && cur.cut?.clean && (
                    <Slider label="Clean-up" min={5} max={80} unit="" value={cur.tolerance} onChange={(v) => void setStrength(v)} />
                  )}
                  {photo?.body && <Toggle label="Hair and face in front" checked={headFront} onChange={setHeadFront} />}
                </div>
              </div>
            </details>
          )}
        </div>
      </PanelBody>
      <PanelFoot>
        <div className="flex gap-2">
          <button type="button" disabled={busy != null || !ready} onClick={save} className="btn btn-main flex-1">
            Save look
          </button>
          <button type="button" disabled={busy != null || !ready} onClick={download} className="btn btn-line">
            Download
          </button>
        </div>
        <button type="button" onClick={() => (IS_ANNA ? setConfirming(true) : startTryOn())} className="btn btn-ai w-full">
          <Priced action="tryOn">Realistic AI try-on</Priced>
        </button>
      </PanelFoot>

      {confirming && (
        <ConfirmSpend
          title="Make a realistic try-on?"
          detail={`Anna's image model redraws your photo with you wearing the ${current.label.toLowerCase()}. The quick fit stays free.`}
          pictures={[
            { src: twinPhoto, alt: 'Your photo' },
            { src: current.crop, alt: current.label },
          ]}
          cost={energyLabel('tryOn')!.replace('est. ', '')}
          confirmLabel="Make it"
          onConfirm={startTryOn}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}
