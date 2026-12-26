// Energy estimates for the AI actions (Anna edition only).
//
// Anna's App Publishing Standards v1.0 ask every action that spends the
// user's Energy to show an estimate before it runs, and heavy actions (over
// 20 Energy) to be confirmed in a dialog first. Everything else in Anywear
// (cropping, quick fit, color match, closet, lookbook, download) is free and
// never calls a model.
//
// Measured on 2026-12-27 against the real Anna host: the `quotaConsumed` each
// call reports, averaged over three runs with the sample photos and rounded up
// to a whole Energy (the averages are next to each number). A user who picks a
// pricier model in Anna can pay more, hence "est.". Re-measure whenever a
// prompt, model hint or image size changes, and keep this table the one place
// the numbers live.

import { IS_ANNA } from './anna';

export type AiAction = 'skin' | 'brief' | 'detect' | 'tryOn' | 'verdict';

export const ENERGY: Record<AiAction, number> = {
  // Skin read (vision) + the daily brief that follows it: 0.31.
  skin: 1,
  // The daily brief alone (Retry): 0.17.
  brief: 1,
  // Find the clothes in a screenshot (vision, box_2d grounding): 0.14.
  detect: 1,
  // One realistic try-on image (Nano Banana 2 at 1K): 30.65.
  tryOn: 31,
  // The stylist verdict on a finished try-on (vision): 0.18.
  verdict: 1,
};

/** Anna asks for a confirmation dialog before anything over 20 Energy. The
 * realistic try-on (image generation, our heaviest call) is always confirmed,
 * whatever its current estimate, so a model change can never make it silent. */
export const CONFIRM_ABOVE = 20;

/** "est. 1 Energy" in the Anna build; null on the self-hosted web build, which
 * bills its operator's own API keys and not the user. */
export function energyLabel(action: AiAction): string | null {
  return IS_ANNA ? `est. ${ENERGY[action]} Energy` : null;
}
