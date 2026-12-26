import type { ReactNode } from 'react';
import { useStore } from '../lib/store';
import { VERDICT_LOOK } from './Rail';
import { Priced } from './ui';

/** The stylist's opinion of the try-on on stage, on a hang-tag. */
export default function VerdictTag() {
  const { stage, verdict, verdictStatus, verdictOccasion, verdictError, occasion, skin, requestVerdict } = useStore();

  if (verdictStatus === 'idle') {
    return (
      <Card>
        <p className="text-sm leading-relaxed">
          Want a second opinion for <span className="italic">{occasion}</span>
          {skin.brief ? ', checked against today’s skin read?' : '?'}
        </p>
        <button type="button" onClick={requestVerdict} className="btn btn-ai mt-4 w-full !bg-white">
          <Priced action="verdict">Ask the stylist</Priced>
        </button>
      </Card>
    );
  }

  if (verdictStatus === 'running') {
    return (
      <Card busy>
        <p className="text-sm">Looking you over…</p>
        <div className="mt-4 space-y-2.5" aria-hidden>
          <div className="h-2.5 w-3/4 rounded bg-ink/10" />
          <div className="h-2.5 w-full rounded bg-ink/7" />
          <div className="h-2.5 w-2/3 rounded bg-ink/7" />
        </div>
      </Card>
    );
  }

  if (verdictStatus === 'error') {
    return (
      <Card>
        <p className="text-sm leading-relaxed">{verdictError ?? 'The stylist stepped away.'}</p>
        <button type="button" onClick={requestVerdict} className="btn btn-ai mt-4 w-full !bg-white">
          <Priced action="verdict">Ask again</Priced>
        </button>
      </Card>
    );
  }

  // A look on stage is always judging, judged or failed (with Ask again).
  /* istanbul ignore if -- @preserve */
  if (!verdict) return null;
  const meta = VERDICT_LOOK[verdict.verdict];

  return (
    <div className="tag-swing relative origin-top pt-5" aria-live="polite">
      {/* The string it hangs from, through the punched hole. */}
      <svg viewBox="0 0 60 44" className="absolute -top-1 left-1/2 z-[1] h-11 w-[60px] -translate-x-1/2" fill="none" stroke="#8c7a52" strokeWidth="1.2" aria-hidden>
        <path d="M30 37C24 24 21 10 25 0M30 37c5-13 9-26 6-37" />
      </svg>
      <div className="relative bg-[#fffefb] px-6 pt-11 pb-6 shadow-[0_1px_2px_rgb(34_31_28/0.14),0_14px_34px_rgb(34_31_28/0.13)] [clip-path:none]" style={{ borderRadius: '26px 26px 8px 8px' }}>
        <div className="absolute top-3 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-[#c8a55a] bg-paper shadow-[inset_0_1px_2px_rgb(34_31_28/0.25)]" aria-hidden />
        {/* The occasion this verdict was written for, not the one selected now. */}
        <p className="tag-label text-center">for {verdictOccasion}</p>
        <p className={`mt-3 text-center font-display text-[3.25rem] leading-none font-medium ${meta.color}`}>
          <span className="sr-only">{meta.glyph}</span> {meta.label}
        </p>
        <p className="tag-label mt-2 text-center">{verdict.score}/100</p>
        <p className="mt-4 text-center font-display text-[1.375rem] leading-snug italic">“{verdict.headline}”</p>
        {verdict.reasons.length > 0 && (
          <ul className="mt-5 space-y-2 border-t border-dashed border-ink/25 pt-4 text-sm leading-relaxed">
            {verdict.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        )}
        {verdict.skin_harmony && <p className="mt-3 text-sm leading-relaxed text-ink-soft">{verdict.skin_harmony}</p>}
        {verdict.pairing.length > 0 && (
          <p className="mt-4 border-t border-dashed border-ink/25 pt-4 text-sm leading-relaxed">
            <span className="font-medium">Complete it</span>
            {verdict.pairing.map((p, i) => (
              <span key={i} className="block text-ink-soft">
                {p}
              </span>
            ))}
          </p>
        )}
      </div>
      {stage.phase === 'done' && verdictOccasion !== occasion && (
        <button type="button" onClick={requestVerdict} className="btn btn-ai mt-4 w-full text-left">
          <Priced action="verdict">Ask again for {occasion}</Priced>
        </button>
      )}
    </div>
  );
}

function Card({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <section className={`relative overflow-hidden rounded-2xl bg-sage-tint p-5 ${busy ? 'sheen' : ''}`}>
      <h3 className="heading mb-1.5">Stylist verdict</h3>
      {children}
    </section>
  );
}
