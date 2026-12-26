import { useEffect, useState } from 'react';
import { useStore, type GarmentPick } from '../lib/store';
import { dominantColors, sampleColor } from '../lib/image';
import { matchColors } from '../lib/color';

const VERDICT = {
  good: { label: 'Flattering', color: 'text-sage-deep' },
  okay: { label: 'Works', color: 'text-ochre' },
  tricky: { label: 'Tricky near the face', color: 'text-brick' },
} as const;

type Colors = { crop: string; colors: { hex: string; share: number }[] };

/** Free color check, worked out from the pixels on this device (no AI). */
export default function ColorMatch({ piece }: { piece: GarmentPick }) {
  const { skinTone, skin } = useStore();
  const [found, setFound] = useState<Colors | null>(null);
  const crop = piece.crop;

  useEffect(() => {
    dominantColors(crop).then(
      (colors) => setFound({ crop, colors }),
      /* istanbul ignore next -- @preserve: crops are images this App made itself */
      () => setFound({ crop, colors: [] }),
    );
  }, [crop]);

  // Colors found for an earlier piece are not shown for this one.
  const colors = found && found.crop === crop ? found.colors : null;
  const match =
    colors
      ? matchColors({
          colors,
          skinHex: skinTone,
          nearFace: piece.category !== 'lower_body',
          palette: skin.brief ? skin.brief.palette : null,
        })
      : null;

  return (
    <section className="border-t border-line pt-5" aria-label="Color match">
      <h3 className="heading">Color match</h3>

      {match && (
        <>
          {/* Without a skin tone or a brief there is nothing to judge it by. */}
          {(skinTone || skin.brief) && (
            <p className={`mt-1 font-display text-2xl font-medium ${VERDICT[match.verdict].color}`}>{VERDICT[match.verdict].label}</p>
          )}
          <div className="mt-2 flex h-9 gap-1" role="img" aria-label="Main colors of this piece">
            {colors!.map((c) => (
              <span
                key={c.hex}
                title={c.hex}
                className="min-w-3 rounded-lg ring-1 ring-ink/10 ring-inset"
                style={{ background: c.hex, flexGrow: c.share * 100, flexBasis: 0 }}
              />
            ))}
          </div>
          <ul className="mt-3 space-y-1.5">
            {match.notes.map((n, i) => (
              <li key={i} className="text-[0.8125rem] leading-relaxed text-ink-soft">
                {n}
              </li>
            ))}
          </ul>
        </>
      )}

      <SkinTone />
    </section>
  );
}

/** Your skin tone, picked from your own photo; the color match works from it. */
export function SkinTone() {
  const { selfiePhoto, twinPhoto, skinTone, setSkinTone } = useStore();
  const [picking, setPicking] = useState(false);
  // The studio always has a twin photo; a selfie, when there is one, shows the face better.
  const pickFrom = (selfiePhoto ?? twinPhoto) as string;

  async function pick(e: React.MouseEvent<HTMLImageElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    setSkinTone(await sampleColor(pickFrom, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
    setPicking(false);
  }

  return (
    <>
      <div className="mt-3 flex items-center gap-2.5 text-[0.8125rem]">
        <span
          data-testid="skin-swatch"
          className={`h-7 w-7 shrink-0 rounded-full border ${skinTone ? 'border-ink/10' : 'border-dashed border-ink/35'}`}
          style={{ background: skinTone ?? 'transparent' }}
          aria-hidden
        />
        <span className="min-w-0 flex-1 text-ink-soft" title={skinTone ?? undefined}>
          {skinTone ? 'Your skin tone' : 'No skin tone yet'}
        </span>
        {skinTone && !picking && (
          <button type="button" onClick={() => setSkinTone(null)} className="btn-quiet">
            Clear
          </button>
        )}
        <button type="button" onClick={() => setPicking(!picking)} className="btn btn-line btn-small">
          {picking ? 'Cancel' : skinTone ? 'Pick again' : 'Pick my skin tone'}
        </button>
      </div>

      {picking && (
        <div className="rise mt-3">
          <p className="mb-2 text-[0.8125rem] text-ink-soft">Tap your cheek or forehead in the photo.</p>
          <img src={pickFrom} alt="Tap your skin to pick its tone" className="w-full cursor-crosshair rounded-2xl" onClick={pick} />
        </div>
      )}
    </>
  );
}
