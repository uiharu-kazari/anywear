import { useState } from 'react';
import { IS_ANNA } from '../lib/anna';
import { SAMPLES } from '../lib/samples';
import { useStore } from '../lib/store';
import { urlToDataURL } from '../lib/image';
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

  // The photo step is compact so its buttons fit Anna's smallest window (900x620).
  const setup = mode === 'setup';
  return (
    <main className="flex min-h-dvh flex-col bg-porcelain lg:flex-row">
      {/* Copy column */}
      <section className={`flex flex-1 flex-col justify-center px-8 sm:px-14 lg:px-20 ${setup ? 'py-8' : 'py-16'}`}>
        <p className={`tag-label ${setup ? 'mb-3' : 'mb-6'}`}>Your fitting room, everywhere</p>
        <h1
          className={`font-display leading-[0.9] font-medium tracking-tight ${
            setup ? 'text-6xl lg:text-7xl' : 'text-[17vw] sm:text-8xl lg:text-[7.5rem]'
          }`}
        >
          Any<span className="italic text-sage-deep">wear</span>
        </h1>
        <p className={`max-w-md font-light text-ink-soft ${setup ? 'mt-4 text-base' : 'mt-8 text-lg'}`}>
          Screenshot any look, anywhere — see it on your own body, judged honestly for your skin, your
          colors, and your day.
        </p>

        {mode === 'hero' ? (
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={startDemo}
              disabled={loadingDemo}
              className="rounded-full bg-sage-deep px-7 py-3.5 text-sm font-medium text-white transition hover:bg-ink disabled:opacity-60"
            >
              {loadingDemo ? 'Setting up…' : 'Step in with the demo persona'}
            </button>
            <button
              type="button"
              onClick={() => setMode('setup')}
              disabled={loadingDemo}
              className="rounded-full border border-ink/25 px-7 py-3.5 text-sm font-medium transition hover:border-ink"
            >
              Use my own photos
            </button>
          </div>
        ) : (
          <div className="mt-6 max-w-sm">
            <div className="grid grid-cols-2 gap-4">
              <PhotoSlot
                label="Full-body photo · required"
                hint="Front-facing, standing, whole body in frame"
                photo={twinDraft}
                onPhoto={setTwinDraft}
              />
              <PhotoSlot
                label="Selfie · for skin analysis"
                hint="Close up, bare face, even light"
                photo={selfieDraft}
                onPhoto={setSelfieDraft}
              />
            </div>
            <div className="mt-6 flex items-center gap-4">
              <button
                type="button"
                onClick={() => finishSetup(twinDraft!)}
                disabled={!twinDraft || entering}
                className="rounded-full bg-sage-deep px-7 py-3.5 text-sm font-medium text-white transition hover:bg-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                Enter the fitting room
              </button>
              <button type="button" onClick={() => setMode('hero')} className="text-sm text-ink-soft hover:text-ink">
                Back
              </button>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-ink-soft">
              {IS_ANNA
                ? "Cropping, quick fit, color match, closet and lookbook run on your device and use no Energy. Photos go to Anna's AI models only when you press an AI button (find the clothes, realistic try-on, skin read or stylist), which uses your Anna Energy and shows its estimated cost first. Your photos and looks are saved privately to your Anna account."
                : "Photos are sent to Perfect Corp's YouCam AI for analysis and try-on, and the finished try-on image is sent to Google Gemini for styling feedback. Your originals are kept on this device."}
            </p>
          </div>
        )}

        <p className="tag-label mt-16">Powered by {IS_ANNA ? 'Anna AI' : 'YouCam Skin AI · Apparel VTO · Gemini'}</p>
      </section>

      {/* Full-height image plane */}
      <section className="relative min-h-[46vh] flex-1 lg:min-h-dvh">
        <img
          src={SAMPLES + 'hero_result.jpg'}
          alt="A virtual try-on result: the demo persona wearing a sage satin slip dress"
          // Narrow windows stack this under the copy in a short box: show the
          // whole look there rather than a crop of the face.
          className="absolute inset-0 h-full w-full bg-[#c9c9c9] object-contain lg:object-cover lg:object-top"
        />
        <div className="absolute inset-x-0 bottom-0 flex justify-end bg-gradient-to-t from-ink/45 to-transparent px-6 pt-16 pb-4">
          <p className="tag-label !text-white/80">A real Anywear try-on · sage slip dress, from a screenshot</p>
        </div>
      </section>
    </main>
  );
}
