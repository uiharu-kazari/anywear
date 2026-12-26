import { useState } from 'react';
import { IS_ANNA } from '../lib/anna';
import { SAMPLES } from '../lib/samples';
import { useStore } from '../lib/store';
import { urlToDataURL } from '../lib/image';
import BeforeAfter from './BeforeAfter';
import PhotoSlot from './PhotoSlot';

export default function Welcome() {
  const { setTwin, setSelfie, showNotice } = useStore();
  const [mode, setMode] = useState<'hero' | 'setup'>('hero');
  const [twinDraft, setTwinDraft] = useState<string | null>(null);
  const [selfieDraft, setSelfieDraft] = useState<string | null>(null);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [entering, setEntering] = useState(false);

  async function startDemo() {
    setLoadingDemo(true);
    try {
      const [person, selfie] = await Promise.all([
        urlToDataURL(SAMPLES + 'person.png'),
        urlToDataURL(SAMPLES + 'selfie.png'),
      ]);
      setSelfie(selfie);
      await setTwin(person); // setting the twin last flips App into the studio
    } catch {
      showNotice('The demo photos could not be loaded — please try again.');
    } finally {
      setLoadingDemo(false);
    }
  }

  async function finishSetup(twin: string) {
    // One entry per click: React disables the button before a double-click's
    // second click lands, so the photo is not uploaded twice.
    setEntering(true);
    if (selfieDraft) setSelfie(selfieDraft);
    await setTwin(twin);
  }

  const setup = mode === 'setup';
  return (
    <main className="grid min-h-dvh bg-paper md:h-dvh md:grid-cols-[minmax(420px,5fr)_7fr]">
      <section className="flex min-w-0 flex-col justify-center overflow-y-auto px-8 py-8 lg:px-14">
        <h1
          className={`font-display leading-[0.9] font-medium tracking-[-0.02em] ${
            setup ? 'text-5xl' : 'text-[clamp(4.5rem,9.5vw,8.5rem)]'
          }`}
        >
          Any<span className="text-sage-deep italic">wear</span>
        </h1>

        {setup ? (
          <div className="mt-5 max-w-md">
            <p className="text-ink-soft">One full-body photo, used for every look. Add a selfie for color advice.</p>
            <div className="mt-5 grid max-w-sm grid-cols-2 gap-4">
              <PhotoSlot
                label="Full-body photo"
                need="required"
                hint="Front-facing, standing, whole body in frame"
                photo={twinDraft}
                onPhoto={setTwinDraft}
              />
              <PhotoSlot
                label="Selfie"
                need="optional, for color advice"
                hint="Close up, bare face, even light"
                photo={selfieDraft}
                onPhoto={setSelfieDraft}
              />
            </div>
            <div className="mt-5 flex items-center gap-4">
              <button type="button" onClick={() => finishSetup(twinDraft!)} disabled={!twinDraft || entering} className="btn btn-main">
                Enter the fitting room
              </button>
              <button type="button" onClick={() => setMode('hero')} className="btn-quiet">
                Back
              </button>
            </div>
            <p className="mt-5 text-xs leading-relaxed text-ink-soft">
              {IS_ANNA
                ? "Cropping, quick fit, color match, closet and lookbook run on your device and use no Energy. Photos go to Anna's AI models only when you press an AI button (find the clothes, realistic try-on, skin read or stylist), which uses your Anna Energy and shows its estimated cost first. Your photos and looks are saved privately to your Anna account."
                : "Photos are sent to Perfect Corp's YouCam AI for analysis and try-on, and the finished try-on image is sent to Google Gemini for styling feedback. Your originals are kept on this device."}
            </p>
          </div>
        ) : (
          <>
            <p className="mt-7 max-w-[25rem] text-lg leading-relaxed text-ink-soft">
              Screenshot any look, anywhere. See it on your own body, with an honest word on whether it suits you.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <button type="button" onClick={startDemo} disabled={loadingDemo} className="btn btn-main !min-h-12 !px-6">
                {loadingDemo ? 'Setting up…' : 'Try it with our model'}
              </button>
              <button type="button" onClick={() => setMode('setup')} disabled={loadingDemo} className="btn btn-line !min-h-12 !px-6">
                Use my own photos
              </button>
            </div>
            <p className="mt-9 text-[0.8125rem] text-ink-soft">
              {IS_ANNA ? 'Free to use. AI extras show their Energy cost first.' : 'Powered by YouCam Skin AI, Apparel VTO and Gemini.'}
            </p>
          </>
        )}
      </section>

      {/* The product in one picture: a screenshot, and the same dress on you. */}
      <section className="relative isolate overflow-hidden bg-[#a9aaac] max-md:aspect-[3/4]" aria-label="A real Anywear try-on">
        <BeforeAfter
          before={SAMPLES + 'person.png'}
          after={SAMPLES + 'hero_result.jpg'}
          altAfter="A virtual try-on result: the demo persona wearing a sage satin slip dress"
          rest={50}
        />
        <figure className="pointer-events-none absolute top-[9%] right-[6%] w-[19%] max-w-[150px] rotate-3 rounded-lg bg-white p-1.5 pb-0 shadow-[0_14px_36px_rgb(24_22_20/0.28)]">
          <img src={SAMPLES + 'garment_dress.png'} alt="" className="aspect-[3/4] w-full rounded object-cover" />
          <figcaption className="py-1.5 text-center text-xs">The screenshot</figcaption>
        </figure>
      </section>
    </main>
  );
}
