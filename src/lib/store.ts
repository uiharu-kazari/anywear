import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { IS_ANNA, friendlyAnnaError, knownAnnaProblem } from './anna';
import { appStorage } from './persist';
import {
  annaApi,
  api,
  pollUntilDone,
  proxied,
  type DetectedGarment,
  type SkinBrief,
  type SkinOutput,
  type StylistVerdict,
} from './api';
import {
  base64Of,
  cropByBox,
  cropByRect,
  fileToDataURL,
  imageSize,
  resizeDataURL,
  shrinkForStorage,
  urlToDataURL,
  type FracRect,
} from './image';

export interface GarmentPick {
  label: string;
  category: DetectedGarment['category'];
  description: string;
  crop: string; // dataURL of the cropped reference image
}

export type LookKind = 'ai' | 'quick';

// The free path: screenshot -> 'frame' (draw a box around the piece) -> 'fit'
// (place it on your photo, save or download). AI is opt-in from either step:
// 'detecting'/'pick' find the pieces for you, 'running'/'done' make a
// realistic try-on.
export type StagePhase =
  | { phase: 'empty' }
  | { phase: 'frame'; screenshot: string }
  | { phase: 'fit'; garments: GarmentPick[]; screenshot?: string }
  | { phase: 'detecting'; screenshot: string }
  | { phase: 'pick'; screenshot: string; garments: DetectedGarment[] }
  // preview: the quick fit, shown while the AI works on the real one.
  | { phase: 'running'; garment: GarmentPick; preview?: string }
  // entryId: the lookbook entry this look is saved as; every verdict for it updates that entry.
  // sameTwin: the look was made from the current full-body photo (so a before/after compare makes sense).
  // kind: 'quick' for a saved quick-fit look (reopened from the lookbook), which the AI stylist does not judge.
  | { phase: 'done'; garment: GarmentPick; result: string; resultUrl: string; entryId: string; sameTwin: boolean; kind?: LookKind }
  | { phase: 'error'; message: string; screenshot?: string };

export interface LookbookEntry {
  id: string;
  at: number;
  garmentLabel: string;
  // Missing on looks saved by v0.1.7 and earlier.
  garmentCategory?: DetectedGarment['category'];
  garmentDescription?: string;
  garmentThumb: string;
  result: string;
  occasion: string;
  verdict: StylistVerdict | null;
  twinId?: string | null; // which full-body photo the look was made from
  kind?: LookKind; // missing on looks saved by v0.1.8 and earlier (all AI try-ons)
}

/** A garment kept for later, to wear again in the quick fit. */
export interface ClosetItem {
  id: string;
  label: string;
  category: DetectedGarment['category'];
  crop: string;
}

export const LOOKBOOK_MAX = 30;
export const CLOSET_MAX = 24;
export const FIT_LAYERS_MAX = 3;

interface SkinState {
  status: 'idle' | 'running' | 'done' | 'error';
  error?: string;
  output: SkinOutput[];
  brief: SkinBrief | null;
  briefStatus: 'idle' | 'running' | 'done' | 'error';
  briefError?: string; // a known cause (e.g. out of credits), shown with Retry
}

interface AnywearState {
  twinPhoto: string | null; // stored downscaled dataURL
  twinFileId: string | null; // web: YouCam file_id (~30 days) · Anna: durable upload r2_key
  twinId: string | null; // identifies the current full-body photo (lookbook entries refer to it)
  selfiePhoto: string | null;
  skin: SkinState;
  occasion: string;
  stage: StagePhase;
  verdict: StylistVerdict | null;
  verdictStatus: 'idle' | 'running' | 'done' | 'error';
  verdictSeq: number; // monotonic; a returning verdict applies only if it is latest
  verdictOccasion: string | null; // the occasion the shown verdict was asked for
  verdictError: string | null; // a known cause of a failed verdict (e.g. out of credits)
  lookbook: LookbookEntry[];
  closet: ClosetItem[];
  skinTone: string | null; // hex picked with the eyedropper (color match)
  notice: string | null; // a short message for the user (e.g. an unreadable file)

  setTwin: (dataUrl: string) => Promise<void>;
  setSelfie: (dataUrl: string) => void;
  showNotice: (message: string | null) => void;
  readImage: (file: File | undefined | null) => Promise<string | null>;
  runSkinAnalysis: () => Promise<void>;
  writeBrief: () => Promise<void>;
  setOccasion: (occasion: string) => void;
  submitScreenshot: (dataUrl: string) => Promise<void>;
  cropManually: (rect: FracRect, category: DetectedGarment['category'], label: string) => Promise<void>;
  detectWithAI: () => Promise<void>;
  backToFrame: () => void;
  pickGarment: (garment: DetectedGarment) => Promise<void>;
  removeFitLayer: (index: number) => void;
  saveQuickLook: (result: string) => Promise<void>;
  previewTryOn: (garment: GarmentPick, preview: string) => void;
  saveToCloset: (garment: GarmentPick) => void;
  removeFromCloset: (id: string) => void;
  wearFromCloset: (item: ClosetItem) => void;
  removeLook: (id: string) => void;
  setSkinTone: (hex: string | null) => void;
  tryGarment: (garment: GarmentPick) => Promise<void>;
  requestVerdict: () => Promise<void>;
  openLookbookEntry: (entry: LookbookEntry) => void;
  clearStage: () => void;
  resetAll: () => void;
}

const initialSkin: SkinState = { status: 'idle', output: [], brief: null, briefStatus: 'idle' };

// "Start fresh" begins a new session. Work started in an older session (a
// try-on, skin read, verdict…) must not write its results into the new one.
let session = 0;
// Each screenshot -> try-on run is one "stage op". A new screenshot, Cancel, a
// new twin or opening a saved look starts a new op, and the old op stops.
let stageOp = 0;
// Each skin read / brief is one "skin op"; a new selfie or a newer read stops older ones.
let skinOp = 0;
const STOPPED = new Promise<never>(() => {});

/** Called when an action starts; wrap each of its awaits in the returned
 * function. Once the user starts fresh, the action stops at its next await
 * (that promise never settles) instead of writing stale results back. */
function sessionScope() {
  const mine = session;
  return <T>(p: Promise<T>): Promise<T> =>
    p.then(
      (v) => (mine === session ? v : STOPPED),
      (err) => (mine === session ? Promise.reject(err) : STOPPED),
    );
}

/** Like sessionScope, but also stops once a newer stage op has started. */
function stageScope() {
  const mySession = session;
  const myOp = stageOp;
  const current = () => mySession === session && myOp === stageOp;
  return <T>(p: Promise<T>): Promise<T> =>
    p.then(
      (v) => (current() ? v : STOPPED),
      (err) => (current() ? Promise.reject(err) : STOPPED),
    );
}

/** Like sessionScope, but also stops once a newer skin op has started. */
function skinScope() {
  const mySession = session;
  const myOp = skinOp;
  const current = () => mySession === session && myOp === skinOp;
  return <T>(p: Promise<T>): Promise<T> =>
    p.then(
      (v) => (current() ? v : STOPPED),
      (err) => (current() ? Promise.reject(err) : STOPPED),
    );
}

export const UNREADABLE_FILE =
  "That file couldn't be opened as a photo. Please use a JPG, PNG or WebP image (iPhone HEIC photos: export them as JPG first).";

// Lookbook images for a look, re-encoded once even when several verdicts for
// it are in flight; they share one promise, so they resume (and save) in the
// order they were asked.
const encoding = new Map<string, Promise<[string, string]>>();
function encodeLook(id: string, crop: string, result: string): Promise<[string, string]> {
  let p = encoding.get(id);
  if (!p) {
    p = Promise.all([shrinkForStorage(crop, 260, 0.8), shrinkForStorage(result, IS_ANNA ? 1100 : 700, 0.82)]);
    encoding.set(id, p);
    void p.finally(() => encoding.delete(id));
  }
  return p;
}

const DEFAULT_LABEL: Record<DetectedGarment['category'], string> = {
  upper_body: 'Top',
  lower_body: 'Bottoms',
  full_body: 'Outfit',
};

const NEW_ID = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

let hydrationError: unknown = null;
const hydrationErrorListeners = new Set<(err: unknown) => void>();

/** Fires (immediately, if it already happened) when loading saved state fails. */
export function onHydrationError(cb: (err: unknown) => void): () => void {
  // Race guard: loading failed before the App subscribed.
  /* istanbul ignore next -- @preserve */
  if (hydrationError) cb(hydrationError);
  hydrationErrorListeners.add(cb);
  return () => hydrationErrorListeners.delete(cb);
}

export const useStore = create<AnywearState>()(
  persist(
    (set, get) => ({
      twinPhoto: null,
      twinFileId: null,
      twinId: null,
      selfiePhoto: null,
      skin: initialSkin,
      occasion: 'a regular day out',
      stage: { phase: 'empty' },
      verdict: null,
      verdictStatus: 'idle',
      verdictSeq: 0,
      verdictOccasion: null,
      verdictError: null,
      lookbook: [],
      closet: [],
      skinTone: null,
      notice: null,

      setTwin: async (dataUrl) => {
        const live = sessionScope();
        const stored = await live(resizeDataURL(dataUrl, 1100, 0.86));
        // Replacing the twin invalidates any result generated for the old body,
        // including a try-on still running for it.
        stageOp++;
        set((s) => ({
          verdictSeq: s.verdictSeq + 1,
          twinPhoto: stored,
          twinFileId: null,
          twinId: NEW_ID(),
          stage: { phase: 'empty' },
          verdict: null,
          verdictStatus: 'idle',
        }));
        // Anna: the photo is handed to Anna's AI storage only when the user
        // confirms a realistic try-on (see annaApi.tryOn), never on arrival.
        if (IS_ANNA) return;
        try {
          const { fileId } = await live(api.uploadPhoto(base64Of(dataUrl), 'image/jpeg', 'twin.jpg'));
          // Only keep this fileId if the twin hasn't been replaced again meanwhile.
          if (get().twinPhoto === stored) set({ twinFileId: fileId });
        } catch {
          // Upload retried lazily on the first try-on.
        }
      },

      setSelfie: (dataUrl) => {
        skinOp++; // a read or brief still running for the old selfie is dropped
        set({ selfiePhoto: dataUrl, skin: initialSkin });
      },

      showNotice: (message) => set({ notice: message }),

      readImage: async (file) => {
        if (!file) return null;
        try {
          if (file.type && !file.type.startsWith('image/')) throw new Error('not an image');
          const dataUrl = await fileToDataURL(file);
          set({ notice: null });
          return dataUrl;
        } catch {
          set({ notice: UNREADABLE_FILE });
          return null;
        }
      },

      runSkinAnalysis: async () => {
        // Only reachable from buttons shown once a selfie is set.
        const selfiePhoto = get().selfiePhoto!;
        skinOp++;
        const live = skinScope();
        set({ skin: { ...initialSkin, status: 'running' } });
        try {
          let output: SkinOutput[];
          if (IS_ANNA) {
            output = await live(annaApi.skinRead(selfiePhoto));
          } else {
            const { taskId } = await live(api.skinStart(base64Of(selfiePhoto), 'image/jpeg'));
            const st = await live(pollUntilDone(() => api.skinStatus(taskId), { intervalMs: 2500 }));
            if (st.status !== 'success') throw new Error(st.error ?? 'Skin analysis failed.');
            output = st.output ?? [];
          }
          set({ skin: { status: 'done', output, brief: null, briefStatus: 'idle' } });
        } catch (err) {
          set({ skin: { ...initialSkin, status: 'error', error: friendlyAnnaError(err) || 'Failed.' } });
          return;
        }
        await get().writeBrief();
      },

      writeBrief: async () => {
        skinOp++;
        const live = skinScope();
        const { output } = get().skin;
        set((s) => ({ skin: { ...s.skin, brief: null, briefStatus: 'running', briefError: undefined } }));
        const concerns = output
          .filter((o) => typeof o.ui_score === 'number' && o.type !== 'all')
          .map((o) => ({ type: o.type, raw_score: o.raw_score ?? 0, ui_score: o.ui_score as number }));
        try {
          const { brief } = await live(api.skinBrief(concerns));
          set((s) => ({ skin: { ...s.skin, brief, briefStatus: 'done' } }));
        } catch (err) {
          set((s) => ({ skin: { ...s.skin, briefStatus: 'error', briefError: knownAnnaProblem(err) ?? undefined } }));
        }
      },

      setOccasion: (occasion) => set({ occasion }),

      submitScreenshot: async (dataUrl) => {
        // A screenshot that finished loading after "Start fresh" has no twin
        // to try on.
        if (!get().twinPhoto) return;
        stageOp++;
        set((s) => ({
          stage: { phase: 'frame', screenshot: dataUrl },
          verdict: null,
          verdictStatus: 'idle',
          verdictSeq: s.verdictSeq + 1,
        }));
      },

      cropManually: async (rect, category, label) => {
        const st = get().stage;
        // The crop button only exists in the frame step.
        /* istanbul ignore if -- @preserve */
        if (st.phase !== 'frame') return;
        const live = stageScope();
        let crop: string;
        try {
          crop = await live(cropByRect(st.screenshot, rect));
        } catch {
          set({ stage: { phase: 'error', message: 'Could not cut that piece out of the screenshot — try another one.' } });
          return;
        }
        const name = label.trim() || DEFAULT_LABEL[category];
        set({ stage: { phase: 'fit', garments: [{ label: name, category, description: '', crop }], screenshot: st.screenshot } });
      },

      backToFrame: () => {
        const st = get().stage;
        const screenshot = 'screenshot' in st ? st.screenshot : /* istanbul ignore next -- @preserve */ undefined;
        // Every step that offers "redraw" still holds its screenshot.
        /* istanbul ignore if -- @preserve */
        if (!screenshot) return get().clearStage();
        stageOp++;
        set({ stage: { phase: 'frame', screenshot } });
      },

      detectWithAI: async () => {
        const st = get().stage;
        // Only offered in the frame step.
        /* istanbul ignore if -- @preserve */
        if (st.phase !== 'frame') return;
        const dataUrl = st.screenshot;
        stageOp++;
        const live = stageScope();
        set({ stage: { phase: 'detecting', screenshot: dataUrl } });
        try {
          const { garments } = await live(api.detectGarments(base64Of(dataUrl), 'image/jpeg'));
          if (!garments.length) {
            set({
              stage: {
                phase: 'error',
                message:
                  'No clothing found in that image. Anywear tries on tops, bottoms, dresses and outerwear (not shoes, bags or accessories) — try a screenshot where the clothes are clearly visible, or draw a box around the piece yourself.',
                screenshot: dataUrl,
              },
            });
            return;
          }
          if (garments.length === 1) {
            const crop = await live(cropByBox(dataUrl, garments[0].box_2d));
            set({
              stage: {
                phase: 'fit',
                garments: [{ label: garments[0].label, category: garments[0].category, description: garments[0].description, crop }],
                screenshot: dataUrl,
              },
            });
            return;
          }
          set({ stage: { phase: 'pick', screenshot: dataUrl, garments } });
        } catch (err) {
          set({
            stage: { phase: 'error', message: friendlyAnnaError(err) || 'Detection failed.', screenshot: dataUrl },
          });
        }
      },

      pickGarment: async (garment) => {
        const st = get().stage;
        // Only the pick list calls this.
        /* istanbul ignore if -- @preserve */
        if (st.phase !== 'pick') return;
        // A pick only crops (free); the paid try-on is its own button in the fit step.
        stageOp++;
        const live = stageScope();
        let crop: string;
        try {
          crop = await live(cropByBox(st.screenshot, garment.box_2d));
        } catch {
          set({ stage: { phase: 'error', message: 'Could not cut that piece out of the screenshot — try another one.' } });
          return;
        }
        set({
          stage: {
            phase: 'fit',
            garments: [{ label: garment.label, category: garment.category, description: garment.description, crop }],
            screenshot: st.screenshot,
          },
        });
      },

      removeFitLayer: (index) => {
        const st = get().stage;
        // The remove control is only shown on a second or third layer.
        /* istanbul ignore if -- @preserve */
        if (st.phase !== 'fit' || st.garments.length < 2) return;
        set({ stage: { ...st, garments: st.garments.filter((_, i) => i !== index) } });
      },

      previewTryOn: (garment, preview) =>
        set((s) => (s.stage.phase === 'running' && s.stage.garment === garment ? { stage: { ...s.stage, preview } } : s)),

      saveQuickLook: async (result) => {
        const st = get().stage;
        // Only the fit step can save a quick look.
        /* istanbul ignore if -- @preserve */
        if (st.phase !== 'fit') return;
        const live = sessionScope();
        const id = NEW_ID();
        const [thumb, resultSmall] = await live(encodeLook(id, st.garments[0].crop, result));
        const entry: LookbookEntry = {
          id,
          at: Date.now(),
          garmentLabel: st.garments.map((g) => g.label).join(' + '),
          garmentCategory: st.garments[0].category,
          garmentDescription: st.garments[0].description,
          twinId: get().twinId,
          garmentThumb: thumb,
          result: resultSmall,
          occasion: get().occasion,
          verdict: null,
          kind: 'quick',
        };
        set((s) => ({ lookbook: [entry, ...s.lookbook].slice(0, LOOKBOOK_MAX), notice: null }));
      },

      saveToCloset: (garment) => {
        // The button turns into "In your closet" once the piece is saved.
        /* istanbul ignore if -- @preserve */
        if (get().closet.some((c) => c.crop === garment.crop)) return;
        const item: ClosetItem = { id: NEW_ID(), label: garment.label, category: garment.category, crop: garment.crop };
        set((s) => ({ closet: [item, ...s.closet].slice(0, CLOSET_MAX) }));
      },

      removeFromCloset: (id) => set((s) => ({ closet: s.closet.filter((c) => c.id !== id) })),

      wearFromCloset: (item) => {
        const st = get().stage;
        const pick: GarmentPick = { label: item.label, category: item.category, description: '', crop: item.crop };
        if (st.phase === 'fit') {
          if (st.garments.length >= FIT_LAYERS_MAX || st.garments.some((g) => g.crop === item.crop)) return;
          set({ stage: { ...st, garments: [...st.garments, pick] } });
          return;
        }
        stageOp++;
        set((s) => ({
          stage: { phase: 'fit', garments: [pick] },
          verdict: null,
          verdictStatus: 'idle',
          verdictSeq: s.verdictSeq + 1,
        }));
      },

      removeLook: (id) => set((s) => ({ lookbook: s.lookbook.filter((e) => e.id !== id) })),

      setSkinTone: (hex) => set({ skinTone: hex }),

      tryGarment: async (garment) => {
        // A double-press must not start a second paid try-on.
        if (get().stage.phase === 'running') return;
        stageOp++;
        const live = stageScope();
        set({ stage: { phase: 'running', garment }, verdict: null, verdictStatus: 'idle' });
        if (IS_ANNA) {
          try {
            // Try-ons start from the studio, which only exists with a twin, and
            // work from an older session stops at its next await (sessionScope).
            const twinPhoto = get().twinPhoto!;
            const { width, height } = await live(imageSize(twinPhoto));
            // Always a full-length portrait frame (a square or landscape output
            // made the model zoom in on the torso). For portrait twins, match the
            // photo's own ratio so before/after line up.
            const ratios: [string, number][] = [['9:16', 9 / 16], ['2:3', 2 / 3], ['3:4', 3 / 4]];
            const r = width / height;
            const [aspectRatio, best] = ratios.reduce((a, b) => (Math.abs(Math.log(b[1] / r)) < Math.abs(Math.log(a[1] / r)) ? b : a));
            const size = `${Math.round((1024 * best) / 16) * 16}x1024`;
            const { url, twinKey } = await live(annaApi.tryOn({ twinKey: get().twinFileId, twinPhoto, garment, size, aspectRatio }));
            if (get().twinPhoto === twinPhoto) set({ twinFileId: twinKey });
            // Anna result URLs expire in ~30 min; keep the pixels when the host
            // lets us read them, otherwise show the URL for this session.
            const result = await live(urlToDataURL(url, 1400).catch(() => url));
            const entryId = NEW_ID();
            set({ stage: { phase: 'done', garment, result, resultUrl: url, entryId, sameTwin: true, kind: 'ai' } });
            void saveTryOn(entryId, garment, result);
          } catch (err) {
            set({ stage: { phase: 'error', message: friendlyAnnaError(err) || 'Try-on failed.' } });
          }
          return;
        }
        try {
          let fileId = get().twinFileId;
          if (!fileId) {
            const photo = get().twinPhoto!; // see the Anna branch above
            fileId = (await live(api.uploadPhoto(base64Of(photo), 'image/jpeg', 'twin.jpg'))).fileId;
            set({ twinFileId: fileId });
          }
          const { taskId } = await live(api.vtoStart(fileId, base64Of(garment.crop), 'image/jpeg', garment.category));
          const st = await live(pollUntilDone(() => api.vtoStatus(taskId), { intervalMs: 3000 }));
          if (st.status !== 'success' || !st.url) throw new Error(st.error ?? 'Try-on failed.');
          const result = await live(urlToDataURL(proxied(st.url), 1400));
          const entryId = NEW_ID();
          set({ stage: { phase: 'done', garment, result, resultUrl: st.url, entryId, sameTwin: true, kind: 'ai' } });
          void saveTryOn(entryId, garment, result);
        } catch (err) {
          // A failed try-on may mean the stored twin file expired; drop it so
          // the next attempt re-uploads the photo instead of failing forever.
          set({
            twinFileId: null,
            stage: { phase: 'error', message: friendlyAnnaError(err) || 'Try-on failed.' },
          });
        }
      },

      requestVerdict: async () => {
        const { stage, occasion, skin } = get();
        // Judge the look on stage: a fresh try-on, or a saved look reopened
        // from the lookbook (judged from its stored image). Callers only offer
        // judging while a look is on stage; this guards against misuse.
        /* istanbul ignore if -- @preserve */
        if (stage.phase !== 'done') return;
        const live = sessionScope();
        const seq = get().verdictSeq + 1;
        set({ verdictStatus: 'running', verdict: null, verdictSeq: seq, verdictOccasion: occasion, verdictError: null });
        let verdict: StylistVerdict | null = null;
        try {
          ({ verdict } = await live(api.verdict({
            tryOnUrl: stage.resultUrl || stage.result,
            tryOnDataUrl: stage.result,
            garment: { label: stage.garment.label, description: stage.garment.description },
            occasion,
            brief: skin.brief,
          })));
          // A newer request (occasion change / new try-on) supersedes this one.
          if (get().verdictSeq !== seq) return;
          set({ verdict, verdictStatus: 'done' });
        } catch (err) {
          if (get().verdictSeq !== seq) return;
          // Still keep the look in the book, just without a verdict.
          set({ verdictStatus: 'error', verdictError: knownAnnaProblem(err) });
        }
        // Save the look under its entry id (fixed when the try-on finished), so
        // re-judging (another occasion, "Ask again", a reopened look) updates
        // that one entry instead of adding a duplicate.
        const id = stage.entryId;
        const savedEntry = () => get().lookbook.find((e) => e.id === id);
        // A failed re-judge keeps the verdict the look already had.
        if (!verdict && savedEntry()) return;
        const first = savedEntry();
        const [thumb, resultSmall] = first
          ? [first.garmentThumb, first.result]
          : await live(encodeLook(id, stage.garment.crop, stage.result));
        // An older verdict may have saved the look meanwhile; a failure still
        // never replaces a verdict it already has.
        if (!verdict && savedEntry()?.verdict) return;
        const entry: LookbookEntry = {
          id,
          at: Date.now(),
          garmentLabel: stage.garment.label,
          garmentCategory: stage.garment.category,
          garmentDescription: stage.garment.description,
          // A reopened look keeps the photo it was made from; a fresh one uses the current photo.
          twinId: first ? first.twinId : get().twinId,
          garmentThumb: thumb,
          result: resultSmall,
          occasion,
          verdict,
          kind: 'ai',
        };
        set((s) => ({ lookbook: [entry, ...s.lookbook.filter((e) => e.id !== id)].slice(0, LOOKBOOK_MAX) }));
      },

      openLookbookEntry: (entry) => {
        stageOp++;
        set((s) => ({
          stage: {
            phase: 'done',
            garment: {
              label: entry.garmentLabel,
              // Looks saved before v0.1.8 have no category/description.
              category: entry.garmentCategory ?? /* istanbul ignore next -- @preserve */ 'full_body',
              description: entry.garmentDescription ?? /* istanbul ignore next -- @preserve */ '',
              crop: entry.garmentThumb,
            },
            result: entry.result,
            resultUrl: '',
            entryId: entry.id,
            sameTwin: entry.twinId != null && entry.twinId === s.twinId,
            // Looks saved before v0.2.0 were all AI try-ons.
            kind: entry.kind ?? /* istanbul ignore next -- @preserve */ 'ai',
          },
          verdict: entry.verdict,
          // A look saved without a verdict offers "Ask the stylist".
          verdictStatus: entry.verdict ? 'done' : 'idle',
          verdictOccasion: entry.occasion,
          verdictError: null,
          verdictSeq: s.verdictSeq + 1,
        }));
      },

      clearStage: () => {
        stageOp++;
        set((s) => ({ stage: { phase: 'empty' }, verdict: null, verdictStatus: 'idle', verdictSeq: s.verdictSeq + 1 }));
      },

      resetAll: () => {
        session++;
        set({
          twinPhoto: null,
          twinFileId: null,
          twinId: null,
          selfiePhoto: null,
          skin: initialSkin,
          stage: { phase: 'empty' },
          verdict: null,
          verdictStatus: 'idle',
          lookbook: [],
          closet: [],
          skinTone: null,
          notice: null,
        });
      },
    }),
    {
      name: 'anywear',
      storage: createJSONStorage(appStorage),
      // zustand never marks the store hydrated when getItem throws; surface the
      // error so the UI can say so instead of loading forever.
      onRehydrateStorage: () => (_state, error) => {
        if (!error) return;
        hydrationError = error;
        hydrationErrorListeners.forEach((cb) => cb(error));
      },
      partialize: (s) => ({
        twinPhoto: s.twinPhoto,
        twinFileId: s.twinFileId,
        twinId: s.twinId,
        selfiePhoto: s.selfiePhoto,
        occasion: s.occasion,
        lookbook: s.lookbook,
        closet: s.closet,
        skinTone: s.skinTone,
        // A brief still being written when the window closed is not coming
        // back; save it as failed so the panel offers Retry after reopening.
        skin:
          s.skin.status !== 'done'
            ? initialSkin
            : s.skin.briefStatus === 'running'
              ? { ...s.skin, briefStatus: 'error' as const }
              : s.skin,
      }),
    },
  ),
);

/** Keep a finished AI try-on in the lookbook right away (without a verdict;
 * asking the stylist is its own, optional step). A verdict that was saved for
 * it first is never overwritten. */
async function saveTryOn(id: string, garment: GarmentPick, result: string) {
  const mine = session;
  const [thumb, resultSmall] = await encodeLook(id, garment.crop, result);
  const s = useStore.getState();
  // Start fresh, or a verdict that saved the look first, while the images were
  // being encoded. Both races are timing-dependent.
  /* istanbul ignore if -- @preserve */
  if (mine !== session || s.lookbook.some((e) => e.id === id)) return;
  const entry: LookbookEntry = {
    id,
    at: Date.now(),
    garmentLabel: garment.label,
    garmentCategory: garment.category,
    garmentDescription: garment.description,
    twinId: s.twinId,
    garmentThumb: thumb,
    result: resultSmall,
    occasion: s.occasion,
    verdict: null,
    kind: 'ai',
  };
  useStore.setState((st) => ({ lookbook: [entry, ...st.lookbook].slice(0, LOOKBOOK_MAX) }));
}
