import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { dominantColors, sampleColor } from '../lib/image';
import { matchColors } from '../lib/color';

const VERDICT = {
  good: { label: 'Flattering', color: 'text-sage-deep' },
  okay: { label: 'Works', color: 'text-ochre' },
  tricky: { label: 'Tricky near the face', color: 'text-brick' },
} as const;

/** Free color check, worked out from the pixels on this device (no AI). */
export default function ColorMatch() {
  const { stage, selfiePhoto, twinPhoto, skinTone, setSkinTone, skin } = useStore();
  const [colors, setColors] = useState<{ hex: string; share: number }[] | null>(null);
  const [picking, setPicking] = useState(false);

  const piece =
    stage.phase === 'fit' ? stage.garments[0] : stage.phase === 'done' || stage.phase === 'running' ? stage.garment : null;
  const pickFrom = selfiePhoto ?? twinPhoto;

  useEffect(() => {
    let live = true;
    setColors(null);
    if (piece) {
      dominantColors(piece.crop)
        .then((c) => live && setColors(c))
        .catch(() => live && setColors([]));
    }
    return () => {
      live = false;
    };
  }, [piece?.crop]); // eslint-disable-line react-hooks/exhaustive-deps

  const match =
    piece && colors
      ? matchColors({
          colors,
          skinHex: skinTone,
          nearFace: piece.category !== 'lower_body',
          palette: skin.brief?.palette ?? null,
        })
      : null;

  return (
    <section className="rounded-2xl border border-line bg-paper p-4" aria-label="Color match">
      <h2 className="tag-label mb-3">Color match · free</h2>

      <div className="flex items-center gap-2 text-xs">
        <span
          className="h-6 w-6 shrink-0 rounded-full border border-line"
          style={{ background: skinTone ?? 'transparent' }}
          aria-hidden
        />
        <span className="min-w-0 flex-1 text-ink-soft">{skinTone ? `Your skin tone ${skinTone}` : 'No skin tone yet'}</span>
        {pickFrom && (
          <button type="button" onClick={() => setPicking((p) => !p)} className="text-ink underline underline-offset-2">
            {picking ? 'Cancel' : skinTone ? 'Pick again' : 'Pick my skin tone'}
          </button>
        )}
        {skinTone && !picking && (
          <button type="button" onClick={() => setSkinTone(null)} className="text-ink-soft underline underline-offset-2">
            Clear
          </button>
        )}
      </div>

      {picking && pickFrom && (
        <div className="mt-2">
          <p className="mb-1 text-[11px] text-ink-soft">Tap your cheek or forehead in the photo.</p>
          <img
            src={pickFrom}
            alt="Tap your skin to pick its tone"
            data-testid="skin-picker"
            className="aspect-[3/4] w-full cursor-crosshair rounded-lg bg-ink/5 object-cover"
            onClick={async (e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const hex = await sampleColor(pickFrom, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
              setSkinTone(hex);
              setPicking(false);
            }}
          />
        </div>
      )}

      {!piece && <p className="mt-3 text-xs leading-relaxed text-ink-soft">Cut out a piece to see how its colors suit you.</p>}

      {piece && colors && colors.length > 0 && (
        <div className="mt-3">
          <div className="flex h-4 overflow-hidden rounded-full border border-line" aria-label={`Main colors of ${piece.label}`}>
            {colors.map((c) => (
              <span key={c.hex} title={c.hex} style={{ background: c.hex, flexGrow: c.share }} />
            ))}
          </div>
          {match && (
            <>
              <p className={`mt-2 font-display text-lg ${VERDICT[match.verdict].color}`}>{VERDICT[match.verdict].label}</p>
              <ul className="mt-1 space-y-1">
                {match.notes.map((n, i) => (
                  <li key={i} className="text-xs leading-relaxed text-ink-soft">
                    {n}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
