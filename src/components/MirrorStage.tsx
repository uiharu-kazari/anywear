import { useEffect, useState } from 'react';
import { SAMPLES as SAMPLE_DIR } from '../lib/samples';
import { useStore, UNREADABLE_FILE } from '../lib/store';
import { saveFile, urlToDataURL } from '../lib/image';
import { IS_ANNA } from '../lib/anna';
import BeforeAfter from './BeforeAfter';
import FrameStage, { CATEGORIES } from './FrameStage';
import QuickFit from './QuickFit';
import ColorMatch from './ColorMatch';
import Occasion from './Occasion';
import VerdictTag from './VerdictTag';
import { Backdrop, Fitted, Icon, PanelBody, PanelFoot, StepHead } from './ui';

const SAMPLES = [
  { src: SAMPLE_DIR + 'garment_jacket.png', label: 'Blazer product shot' },
  { src: SAMPLE_DIR + 'garment_dress.png', label: 'Slip dress shot' },
  { src: SAMPLE_DIR + 'street_model.png', label: 'Street-style photo' },
];

/** A photo filling the stage, melting into its own backdrop. */
function Portrait({ src, alt, dim, onError }: { src: string; alt: string; dim?: boolean; onError?: () => void }) {
  return (
    <div className={`absolute inset-0 transition-opacity duration-500 ${dim ? 'opacity-60' : ''}`}>
      <Backdrop src={src} />
      <img src={src} alt={alt} onError={onError} className="melt absolute inset-0 mx-auto h-full max-w-full object-contain" />
    </div>
  );
}

/** Seconds since the wait began. */
function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="text-xs text-ink-soft tabular-nums" aria-hidden>{seconds}s</span>;
}

/** One piece of a screenshot, filling a small tile. */
function Detail({ src, box: [ymin, xmin, ymax, xmax], ratio }: { src: string; box: [number, number, number, number]; ratio: number }) {
  const W = 52;
  const H = 64;
  // The size the whole screenshot needs for the piece to cover the tile.
  const tall = Math.max((H * 1000) / (ymax - ymin), (W * 1000) / (xmax - xmin) / ratio);
  const wide = tall * ratio;
  return (
    <span className="relative shrink-0 overflow-hidden rounded-lg" style={{ width: W, height: H }}>
      <img
        src={src}
        alt=""
        className="absolute max-w-none"
        style={{
          height: tall,
          width: wide,
          left: W / 2 - ((xmin + xmax) / 2000) * wide,
          top: H / 2 - ((ymin + ymax) / 2000) * tall,
        }}
      />
    </span>
  );
}

/** What is on stage, step by step, with each step's controls in the panel. */
export default function MirrorStage() {
  const { stage, twinPhoto, submitScreenshot, pickGarment, clearStage, backToFrame, readImage, showNotice } = useStore();
  const [hovered, setHovered] = useState<number | null>(null);
  const [ratio, setRatio] = useState(1);
  // A saved look whose image can no longer be loaded (Anna image links expire).
  const [brokenResult, setBrokenResult] = useState<string | null>(null);
  const twin = twinPhoto!; // the studio only opens with a photo

  if (stage.phase === 'frame') return <FrameStage screenshot={stage.screenshot} />;
  if (stage.phase === 'fit') return <QuickFit garments={stage.garments} twinPhoto={twin} />;

  if (stage.phase === 'detecting' || stage.phase === 'running') {
    const finding = stage.phase === 'detecting';
    return (
      <>
        <div className="sheen absolute inset-0 overflow-hidden">
          <Portrait src={finding ? stage.screenshot : (stage.preview ?? twin)} alt={finding ? 'Your screenshot' : 'You'} />
        </div>
        <div className="on-photo rise absolute top-4 left-1/2 [@media(max-height:700px)]:top-2 flex max-w-[calc(100%-3rem)] -translate-x-1/2 items-center gap-3 rounded-2xl py-1.5 pr-4 pl-1.5" role="status">
          <img src={finding ? stage.screenshot : stage.garment.crop} alt={finding ? '' : stage.garment.label} className="h-11 w-9 shrink-0 rounded-xl bg-white object-contain" />
          <p className="text-sm font-medium">
            {finding ? 'Reading the look…' : `Fitting ${stage.garment.label.toLowerCase()} on you…`}
          </p>
          <Elapsed />
        </div>
        <PanelBody>
          <StepHead title={finding ? 'Finding the pieces' : 'Making your try-on'}>
            {finding
              ? 'The AI is boxing and naming every piece in your screenshot.'
              : 'What you see now is your quick fit. The AI is redrawing your photo with the piece really on, and the result goes into your lookbook.'}
          </StepHead>
          {/* Set while you wait: the stylist judges the look for it next. */}
          {!finding && (
            <div className="mt-6 border-t border-line pt-5">
              <p className="mb-4 text-sm text-ink-soft">While you wait: what is it for? The stylist can judge the look for that.</p>
              <Occasion />
            </div>
          )}
        </PanelBody>
        <PanelFoot>
          <button type="button" onClick={clearStage} className="btn btn-line w-full">
            Cancel
          </button>
        </PanelFoot>
      </>
    );
  }

  if (stage.phase === 'pick') {
    return (
      <>
        <div className="absolute inset-0 bg-[#d6d4cf]" />
        <div className="absolute inset-6 md:inset-8">
          <Fitted ratio={ratio}>
            <img
              src={stage.screenshot}
              alt="Your screenshot"
              className="absolute inset-0 h-full w-full rounded-lg shadow-[0_12px_40px_rgb(34_31_28/0.22)]"
              onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
            />
            {/* Biggest boxes first, so smaller pieces inside an outfit box
                sit on top and stay clickable. */}
            {stage.garments
              .map((g, i) => ({ g, i }))
              .sort((a, b) => area(b.g.box_2d) - area(a.g.box_2d))
              .map(({ g, i }) => {
                const [ymin, xmin, ymax, xmax] = g.box_2d;
                return (
                  <button
                    key={i}
                    type="button"
                    // Mouse shortcut only; the named buttons in the panel serve
                    // keyboards and screen readers.
                    aria-hidden
                    tabIndex={-1}
                    title={g.label}
                    onClick={() => pickGarment(g)}
                    onMouseEnter={() => setHovered(i)}
                    onMouseLeave={() => setHovered(null)}
                    className={`absolute cursor-pointer rounded-md transition ${
                      hovered === i ? 'bg-white/20 ring-3 ring-white' : 'ring-1 ring-white/80'
                    }`}
                    style={{
                      top: `${ymin / 10}%`,
                      left: `${xmin / 10}%`,
                      width: `${(xmax - xmin) / 10}%`,
                      height: `${(ymax - ymin) / 10}%`,
                    }}
                  >
                    <span
                      className={`absolute top-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-full px-2.5 py-1 text-xs font-medium shadow transition ${
                        hovered === i ? 'bg-ink text-white' : 'bg-paper text-ink'
                      }`}
                    >
                      {g.label}
                    </span>
                  </button>
                );
              })}
          </Fitted>
        </div>
        <PanelBody>
          <div className="space-y-5">
            <StepHead title="Pick a piece" back={{ label: 'Draw it myself', onClick: backToFrame }}>
              Found {stage.garments.length} pieces. Which one do you want to try?
            </StepHead>
            <ul className="space-y-2">
              {stage.garments.map((g, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => pickGarment(g)}
                    onMouseEnter={() => setHovered(i)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(i)}
                    onBlur={() => setHovered(null)}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-line bg-white p-2 text-left text-sm font-medium transition hover:border-ink"
                  >
                    <Detail src={stage.screenshot} box={g.box_2d} ratio={ratio} />
                    <span className="min-w-0">
                      {g.label}
                      <span className="block text-xs font-normal text-ink-soft" aria-hidden>
                        {CATEGORIES.find((c) => c.value === g.category)!.label}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </PanelBody>
      </>
    );
  }

  if (stage.phase === 'done') {
    const quick = stage.kind === 'quick';
    return (
      <>
        {stage.result === brokenResult ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-8 text-center">
            <p className="font-display text-3xl font-medium">This look's image has expired</p>
            <p className="max-w-sm text-sm text-ink-soft">Try the garment on again to see it.</p>
          </div>
        ) : stage.sameTwin ? (
          <BeforeAfter
            key={stage.entryId}
            before={twin}
            after={stage.result}
            altAfter={`You wearing ${stage.garment.label}`}
            onAfterError={() => setBrokenResult(stage.result)}
          />
        ) : (
          // Made from an earlier full-body photo: comparing it with the
          // current photo would put two different bodies side by side.
          <>
            <Portrait src={stage.result} alt={`You wearing ${stage.garment.label}`} onError={() => setBrokenResult(stage.result)} />
            <span className="on-photo absolute top-4 right-4 rounded-full px-3 py-1.5 text-xs font-medium">From an earlier photo</span>
          </>
        )}
        <PanelBody>
          <div className="space-y-6">
            <div className="flex items-center gap-4">
              <img src={stage.garment.crop} alt="" className="h-20 w-16 shrink-0 rounded-xl bg-white object-contain" />
              <div className="min-w-0">
                <h2 className="font-display text-[1.75rem] leading-[1.05] font-medium break-words">{stage.garment.label}</h2>
                <p className="mt-1 text-[0.8125rem] text-ink-soft">
                  {quick ? 'Quick fit' : CATEGORIES.find((c) => c.value === stage.garment.category)!.label}
                </p>
              </div>
            </div>
            {/* Quick-fit looks are the user's own layout; the AI stylist only judges realistic try-ons. */}
            {!quick && (
              <>
                <VerdictTag />
                <Occasion />
              </>
            )}
            <ColorMatch piece={stage.garment} />
          </div>
        </PanelBody>
        <PanelFoot>
          <div className="flex gap-2">
            <button type="button" onClick={clearStage} className="btn btn-main flex-1">
              Try another
            </button>
            {/* A result that stayed a link could not be read, so there is no file to give. */}
            {stage.result.startsWith('data:') && (
              <button type="button" onClick={() => saveFile(stage.result, stage.garment.label)} className="btn btn-line">
                Download
              </button>
            )}
          </div>
        </PanelFoot>
      </>
    );
  }

  if (stage.phase === 'error') {
    return (
      <>
        <Portrait src={twin} alt="You" dim />
        <PanelBody>
          <StepHead title="That one didn't work">{stage.message}</StepHead>
        </PanelBody>
        <PanelFoot>
          {stage.screenshot && (
            <button type="button" onClick={backToFrame} className="btn btn-main w-full">
              Draw a box instead
            </button>
          )}
          <button type="button" onClick={clearStage} className="btn btn-line w-full">
            Start over
          </button>
        </PanelFoot>
      </>
    );
  }

  return (
    <>
      <Portrait src={twin} alt="You" />
      <PanelBody>
        <div className="space-y-6">
          <StepHead
            title={
              <>
                Drop any <span className="text-sage-deep italic">screenshot</span>
              </>
            }
          >
            A shop page, a social post, a street photo. Cut out the piece you like and wear it on your photo, free.
          </StepHead>
          <label className="flex cursor-pointer flex-col items-center gap-3 rounded-2xl border border-dashed border-ink/30 bg-white px-5 py-7 text-center transition hover:border-ink has-focus-visible:outline-2 has-focus-visible:outline-sage-deep">
            <Icon name="photo" className="h-8 w-8 text-ink-soft" />
            <span className="btn btn-main pointer-events-none">Choose an image</span>
            <span className="text-[0.8125rem] text-ink-soft">or paste one with ⌘V / Ctrl+V</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const dataUrl = await readImage(e.target.files?.[0]);
                e.target.value = '';
                if (dataUrl) submitScreenshot(dataUrl);
              }}
            />
          </label>
          <div>
            <h3 className="heading mb-3">Or try one of these</h3>
            <div className="grid grid-cols-3 gap-2">
              {SAMPLES.map((s) => (
                <button
                  key={s.src}
                  type="button"
                  onClick={async () => {
                    try {
                      submitScreenshot(await urlToDataURL(s.src));
                    } catch {
                      showNotice(UNREADABLE_FILE);
                    }
                  }}
                  className="group cursor-pointer overflow-hidden rounded-xl"
                  title={s.label}
                >
                  <img
                    src={s.src}
                    alt={s.label}
                    className="aspect-[3/4] w-full object-cover transition duration-300 group-hover:scale-[1.04]"
                  />
                </button>
              ))}
            </div>
          </div>
          <p className="border-t border-line pt-4 text-[0.8125rem] leading-relaxed text-ink-soft">
            {IS_ANNA
              ? 'Cropping, quick fit, color match, closet and lookbook are free. The AI find, try-on, skin read and stylist are optional, and each shows its Energy cost first.'
              : 'YouCam Skin AI and Apparel VTO, styled by Gemini.'}
          </p>
        </div>
      </PanelBody>
    </>
  );
}

function area([ymin, xmin, ymax, xmax]: [number, number, number, number]): number {
  return (ymax - ymin) * (xmax - xmin);
}
