import { useState } from 'react';
import { useStore } from '../lib/store';
import { proxied } from '../lib/api';
import { IS_ANNA } from '../lib/anna';
import type { SkinBrief } from '../lib/api';
import { SkinTone } from './ColorMatch';
import Occasion from './Occasion';
import { Icon, Priced } from './ui';

const CONCERN_NAMES: Record<string, string> = {
  redness: 'Redness',
  oiliness: 'Oil balance',
  moisture: 'Moisture',
  radiance: 'Radiance',
  acne: 'Clarity',
  texture: 'Texture',
  skin_type: 'Skin type',
};

function PhotoInput({ onPhoto }: { onPhoto: (dataUrl: string) => void }) {
  const readImage = useStore((s) => s.readImage);
  return (
    <input
      type="file"
      accept="image/jpeg,image/png,image/webp"
      className="sr-only"
      onChange={async (e) => {
        const dataUrl = await readImage(e.target.files?.[0]);
        e.target.value = '';
        if (dataUrl) onPhoto(dataUrl);
      }}
    />
  );
}

/** Your photos, today's skin read and the colors that follow from it. */
export default function You() {
  const { twinPhoto, setTwin, selfiePhoto, setSelfie } = useStore();
  return (
    <div className="space-y-7">
      <section aria-label="Your photos" className="grid grid-cols-2 gap-3">
        <div>
          <label className="group block cursor-pointer rounded-2xl has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sage-deep">
            <img src={twinPhoto!} alt="Your full-body photo" className="aspect-[3/4] w-full rounded-2xl bg-ink/5 object-cover" />
            <span className="mt-2 block text-[0.8125rem] font-medium">Full-body photo</span>
            <span className="btn-quiet group-hover:text-ink group-hover:underline">Replace photo</span>
            <PhotoInput onPhoto={setTwin} />
          </label>
        </div>
        <label className="group block cursor-pointer rounded-2xl has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sage-deep">
          {selfiePhoto ? (
            <img src={selfiePhoto} alt="Your selfie" className="aspect-[3/4] w-full rounded-2xl bg-ink/5 object-cover" />
          ) : (
            <span className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-ink/30 bg-white p-3 text-center text-[0.8125rem] leading-snug text-ink-soft group-hover:border-ink">
              <Icon name="photo" className="h-7 w-7" />
              Close up, bare face, even light
            </span>
          )}
          <span className="mt-2 block text-[0.8125rem] font-medium">Selfie</span>
          <span className="btn-quiet group-hover:text-ink group-hover:underline">{selfiePhoto ? 'New selfie' : 'Add selfie'}</span>
          <PhotoInput onPhoto={setSelfie} />
        </label>
      </section>
      <p className="!-mt-3 text-[0.8125rem] leading-relaxed text-ink-soft">
        Every look is tried on your full-body photo. Front-facing and full-length works best.
      </p>
      <Occasion />
      <section aria-label="Skin tone">
        <h3 className="heading">Skin tone</h3>
        <SkinTone />
      </section>
      <Skin />
    </div>
  );
}

function Skin() {
  const { selfiePhoto, skin, runSkinAnalysis, writeBrief } = useStore();
  const [mask, setMask] = useState<{ url: string; label: string } | null>(null);

  const scored = skin.output.filter((o) => typeof o.ui_score === 'number' && CONCERN_NAMES[o.type]);
  const skinType = skin.output.find((o) => o.skin_type)?.skin_type;
  const skinAge = skin.output.find((o) => o.type === 'skin_age')?.score;

  return (
    <section aria-label="Skin today" className="border-t border-line pt-6">
      <h2 className="font-display text-[1.75rem] leading-none font-medium">Skin today</h2>

      {!selfiePhoto && (
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          Add a bare-faced selfie to read your skin and tune today's colors.
        </p>
      )}

      {selfiePhoto && skin.status === 'idle' && (
        <>
          <p className="mt-2 mb-4 text-sm leading-relaxed text-ink-soft">
            {IS_ANNA
              ? 'The AI looks at six things in your selfie and picks colors for today. Styling guidance, not a diagnosis.'
              : 'Seven concerns, scored by YouCam Skin AI in seconds.'}
          </p>
          <button type="button" onClick={runSkinAnalysis} className="btn btn-ai w-full">
            <Priced action="skin">Read my skin</Priced>
          </button>
        </>
      )}

      {skin.status === 'running' && (
        <div className="sheen relative mt-4 overflow-hidden rounded-2xl bg-porcelain p-5">
          <p className="text-sm">Reading your skin…</p>
        </div>
      )}

      {skin.status === 'error' && (
        <div className="mt-3 space-y-3">
          <p className="text-sm leading-relaxed text-brick">{skin.error}</p>
          <button type="button" onClick={runSkinAnalysis} className="btn btn-ai w-full">
            <Priced action="skin">Retry</Priced>
          </button>
        </div>
      )}

      {skin.status === 'done' && (
        <div className="mt-3 space-y-6">
          {skin.briefStatus === 'running' && <p className="text-sm text-ink-soft">Writing today's brief…</p>}
          {skin.briefStatus === 'error' && (
            <div className="space-y-3">
              <p className="text-sm text-ink-soft">{skin.briefError ?? "Today's brief didn't come through."}</p>
              <button type="button" onClick={writeBrief} className="btn btn-ai w-full">
                <Priced action="brief">Retry</Priced>
              </button>
            </div>
          )}
          {skin.brief && <Brief brief={skin.brief} />}

          <div>
            <div className="flex items-baseline justify-between">
              <h3 className="heading">Scores</h3>
              <span className="text-xs text-ink-soft">out of 100, higher is better</span>
            </div>
            {mask && (
              <div className="relative mt-3 w-28 overflow-hidden rounded-xl">
                <img src={mask.url} alt={`${mask.label} areas`} className="aspect-[3/4] w-full bg-ink/5 object-contain" onError={() => setMask(null)} />
                <button
                  type="button"
                  className="absolute inset-x-0 bottom-0 cursor-pointer bg-ink/70 py-1 text-center text-xs text-white"
                  onClick={() => setMask(null)}
                >
                  {mask.label} ✕
                </button>
              </div>
            )}
            <ul className="mt-3 grid grid-cols-2 gap-x-5 gap-y-3">
              {scored.map((o) => {
                const row = (
                  <>
                    <span className="flex items-baseline justify-between gap-2 text-[0.8125rem]">
                      <span className="group-hover:underline">{CONCERN_NAMES[o.type]}</span>
                      <span className="font-medium tabular-nums">{o.ui_score}</span>
                    </span>
                    <span className="mt-1.5 block h-[3px] overflow-hidden rounded-full bg-blush-tint">
                      <span className="block h-full rounded-full bg-blush-deep" style={{ width: `${o.ui_score}%` }} />
                    </span>
                  </>
                );
                const url = o.mask_urls?.[0];
                return (
                  <li key={o.type}>
                    {/* Only scores with detection masks (web build) are clickable. */}
                    {url ? (
                      <button
                        type="button"
                        className="group w-full cursor-pointer text-left"
                        title="Show detection areas"
                        onClick={() => setMask({ url: proxied(url), label: CONCERN_NAMES[o.type] })}
                      >
                        {row}
                      </button>
                    ) : (
                      row
                    )}
                  </li>
                );
              })}
            </ul>
            {(skinType || skinAge) && (
              <p className="mt-4 text-[0.8125rem] text-ink-soft">
                {[skinType && `Skin type: ${skinType.toLowerCase()}`, skinAge && `Skin age: ${Math.round(skinAge)}`].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>

          <button type="button" onClick={runSkinAnalysis} className="btn btn-ai w-full">
            <Priced action="skin">Read my skin again</Priced>
          </button>
          <p className="text-xs text-ink-soft">Styling guidance, not medical advice.</p>
        </div>
      )}
    </section>
  );
}

function Brief({ brief }: { brief: SkinBrief }) {
  const { wear, avoid, guidance } = brief.palette;
  return (
    <div className="space-y-6">
      <div>
        <p className="font-display text-[1.375rem] leading-snug font-medium italic">“{brief.headline}”</p>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">{brief.summary}</p>
      </div>
      <div>
        <h3 className="heading">Today's palette</h3>
        <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-soft">{guidance}</p>
        <ul className="mt-3 flex gap-1.5">
          {wear.map((c, i) => (
            <li key={`${c.hex}-${i}`} className="min-w-0 flex-1" title={c.why}>
              <span className="block h-20 rounded-xl ring-1 ring-ink/10 ring-inset" style={{ background: c.hex }} />
              <span className="mt-1.5 block text-xs leading-tight">{c.name}</span>
            </li>
          ))}
        </ul>
        {avoid.length > 0 && (
          <ul className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <li className="text-ink-soft">Go easy on</li>
            {avoid.map((c, i) => (
              <li key={`${c.hex}-${i}`} className="flex items-center gap-1.5" title={`Avoid: ${c.why}`}>
                <span className="h-4 w-4 rounded-full ring-1 ring-ink/10 ring-inset" style={{ background: c.hex }} />
                {c.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      {brief.care_focus.length > 0 && (
        <ul className="space-y-2.5">
          {brief.care_focus.map((c, i) => (
            <li key={`${c.title}-${i}`} className="text-sm leading-relaxed">
              <span className="font-medium">{c.title}.</span> <span className="text-ink-soft">{c.action}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
