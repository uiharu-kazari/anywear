import { useEffect, useMemo, useState } from 'react';
import { IS_ANNA } from '../lib/anna';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import MirrorStage from './MirrorStage';
import Rail, { Compare, ComparePanel } from './Rail';
import You from './You';
import { PanelSlots } from './ui';

const RESET_ARM_MS = 4000;

/** The fitting room: your photo fills the stage, the side panel holds whatever
 * the current step needs, and the closet and lookbook hang on the left. */
export default function Studio() {
  const { submitScreenshot, readImage, resetAll, stage, lookbook, openLookbookEntry } = useStore();
  const [units, setUnits] = useState<number | null>(null);
  const [armReset, setArmReset] = useState(false);
  const [tab, setTab] = useState<'look' | 'you'>('look');
  const [comparing, setComparing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const slots = useMemo(() => ({ body, foot }), [body, foot]);

  // An armed "Start fresh" disarms itself if not confirmed within a few seconds.
  useEffect(() => {
    if (!armReset) return;
    const t = setTimeout(() => setArmReset(false), RESET_ARM_MS);
    return () => clearTimeout(t);
  }, [armReset]);

  useEffect(() => {
    // Our YouCam unit balance is operator info, not something Anna users need.
    if (!IS_ANNA) api.credits().then((r) => setUnits(r.units)).catch(() => {});
  }, [stage.phase]);

  // Whatever lands on stage (a paste, a closet piece, a finished try-on) brings its controls up.
  useEffect(() => {
    if (stage.phase !== 'empty') setTab('look');
  }, [stage]);

  // Each step starts at the top of the panel.
  useEffect(() => {
    body?.parentElement?.scrollTo(0, 0);
  }, [body, stage.phase]);

  // Paste a screenshot anywhere in the studio.
  useEffect(() => {
    async function onPaste(e: ClipboardEvent) {
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith('image/'));
      const dataUrl = await readImage(item?.getAsFile());
      if (dataUrl) submitScreenshot(dataUrl);
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [submitScreenshot, readImage]);

  const showing = comparing && lookbook.length > 1;

  return (
    <PanelSlots.Provider value={slots}>
      <div
        className="grid min-h-dvh bg-paper md:h-dvh md:grid-cols-[minmax(0,1fr)_340px] lg:grid-cols-[minmax(0,1fr)_380px]"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setDragOver(false);
          const dataUrl = await readImage(e.dataTransfer.files[0]);
          if (dataUrl) submitScreenshot(dataUrl);
        }}
      >
        <main className="relative flex min-w-0 flex-col md:min-h-0">
          <div className="relative isolate max-md:aspect-[3/4] overflow-hidden stage bg-porcelain md:h-full md:min-h-0">
            <MirrorStage />
            {showing && <Compare picked={picked} />}
            {dragOver && (
              <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-white bg-ink/45">
                <p className="font-display text-4xl font-medium text-white">Drop it here</p>
              </div>
            )}
          </div>
          <Rail
            comparing={showing}
            picked={picked}
            onCompare={() => {
              setComparing(true);
              setPicked([]);
              setTab('look');
            }}
            onPick={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2)))}
          />
        </main>

        <aside className="flex min-w-0 flex-col border-line md:min-h-0 md:border-l">
          <header className="flex items-center justify-between gap-4 px-6 pt-5 pb-3 [@media(max-height:700px)]:pt-3 [@media(max-height:700px)]:pb-1">
            <p className="font-display text-[1.75rem] leading-none font-medium">
              Any<span className="text-sage-deep italic">wear</span>
            </p>
            {units !== null && <span className="text-xs text-ink-soft">{units} youcam units</span>}
            {/* In-page two-step confirm: Anna runs Apps in a sandboxed iframe where
                window.confirm() is blocked (returns false without a dialog), so a
                native dialog made this button a no-op. Never use native dialogs. */}
            <button
              type="button"
              onClick={() => {
                if (armReset) {
                  setArmReset(false);
                  resetAll();
                } else {
                  setArmReset(true);
                }
              }}
              aria-live="polite"
              className={`btn-quiet text-right leading-snug ${armReset ? 'font-medium !text-brick' : ''}`}
            >
              {armReset ? 'Click again to clear photos, skin reading, closet & lookbook' : 'Start fresh'}
            </button>
          </header>

          <div role="tablist" aria-label="Panel" className="flex gap-6 border-b border-line px-6 [@media(max-height:700px)]:gap-5">
            {(['look', 'you'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`-mb-px cursor-pointer border-b-2 pt-1 pb-2.5 text-sm transition ${
                  tab === t ? 'border-ink font-medium' : 'border-transparent text-ink-soft hover:text-ink'
                }`}
              >
                {t === 'look' ? 'The look' : 'You & your skin'}
              </button>
            ))}
          </div>

          {/* The step stays mounted while the other tab is open, so nothing on stage is lost. */}
          <div className={`thin-scroll min-h-0 flex-1 overflow-y-auto px-6 py-6 [@media(max-height:700px)]:py-4 ${tab === 'look' && !showing ? '' : 'hidden'}`}>
            <div ref={setBody} />
          </div>
          <div ref={setFoot} className={tab === 'look' && !showing ? '' : 'hidden'} />
          {tab === 'look' && showing && (
            <ComparePanel
              picked={picked}
              onOpen={(e) => {
                setComparing(false);
                openLookbookEntry(e);
              }}
              onDone={() => setComparing(false)}
            />
          )}
          {tab === 'you' && (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 py-6">
              <You />
            </div>
          )}
        </aside>
      </div>
    </PanelSlots.Provider>
  );
}
