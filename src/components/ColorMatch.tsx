import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { dominantColors, sampleColor } from '../lib/image';
import { matchColors } from '../lib/color';

const VERDICT = {
  good: { label: 'Flattering', color: 'text-sage-deep' },
  okay: { label: 'Works', color: 'text-ochre' },
  tricky: { label: 'Tricky near the face', color: 'text-brick' },
} as const;

type Colors = { crop: string; colors: { hex: string; share: number }[] };

/** Free color check, worked out from the pixels on this device (no AI). */
export default function ColorMatch() {
  const { stage, selfiePhoto, twinPhoto, skinTone, setSkinTone, skin } = useStore();
  const [found, setFound] = useState<Colors | null>(null);
  const [picking, setPicking] = useState(false);

  const piece =
    stage.phase === 'fit' ? stage.garments[0] : stage.phase === 'done' || stage.phase === 'running' ? stage.garment : null;
  const crop = piece ? piece.crop : null;
  // The studio always has a twin photo; a selfie, when there is one, shows the face better.
  const pickFrom = (selfiePhoto ?? twinPhoto) as string;

  useEffect(() => {
    if (!crop) return;
    dominantColors(crop).then(
      (colors) => setFound({ crop, colors }),
      /* istanbul ignore next -- @preserve: crops are images this App made itself */
      () => setFound({ crop, colors: [] }),
    );
  }, [crop]);

  // Colors found for an earlier piece are not shown for this one.
  const colors = found && found.crop === crop ? found.colors : null;
  const match =
    piece && colors
      ? matchColors({
          colors,
          skinHex: skinTone,
          nearFace: piece.category !== 'lower_body',
          palette: skin.brief ? skin.brief.palette : null,
        })
      : null;

  async function pick(e: React.MouseEvent<HTMLImageElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    setSkinTone(await sampleColor(pickFrom, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
    setPicking(false);
  }

  return (
    <section className="rounded-2xl border border-line bg-paper p-4" aria-label="Color match">
      <h2 className="tag-label mb-3">Color match · free</h2>

      <div className="flex items-center gap-2 text-xs">
        <span
          data-testid="skin-swatch"
          className="h-6 w-6 shrink-0 rounded-full border border-line"
          style={{ background: skinTone ?? 'transparent' }}
          aria-hidden
        />
        <span className="min-w-0 flex-1 text-ink-soft">{skinTone ? `Your skin tone ${skinTone}` : 'No skin tone yet'}</span>
        <button type="button" onClick={() => setPicking(!picking)} className="text-ink underline underline-offset-2">
          {picking ? 'Cancel' : skinTone ? 'Pick again' : 'Pick my skin tone'}
        </button>
        {skinTone && !picking && (
          <button type="button" onClick={() => setSkinTone(null)} className="text-ink-soft underline underline-offset-2">
            Clear
          </button>
        )}
      </div>

      {picking && (
        <div className="mt-2">
          <p className="mb-1 text-[11px] text-ink-soft">Tap your cheek or forehead in the photo.</p>
          <img
            src={pickFrom}
            alt="Tap your skin to pick its tone"
            className="aspect-[3/4] w-full cursor-crosshair rounded-lg bg-ink/5 object-cover"
            onClick={pick}
          />
        </div>
      )}

      {!piece && <p className="mt-3 text-xs leading-relaxed text-ink-soft">Cut out a piece to see how its colors suit you.</p>}

      {match && (
        <div className="mt-3">
          <div className="flex h-4 overflow-hidden rounded-full border border-line" role="img" aria-label="Main colors of this piece">
            {colors!.map((c) => (
              <span key={c.hex} title={c.hex} style={{ background: c.hex, flexGrow: c.share }} />
            ))}
          </div>
          <p className={`mt-2 font-display text-lg ${VERDICT[match.verdict].color}`}>{VERDICT[match.verdict].label}</p>
          <ul className="mt-1 space-y-1">
            {match.notes.map((n, i) => (
              <li key={i} className="text-xs leading-relaxed text-ink-soft">
                {n}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
