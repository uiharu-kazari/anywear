// Energy estimates for the AI actions (Anna edition only).
//
// Anna's App Publishing Standards v1.0 ask every action that spends the
// user's Energy to show an estimate before it runs, and heavy actions (over
// 20 Energy) to be confirmed in a dialog first. Everything else in Anywear
// (cropping, quick fit, color match, closet, lookbook, download) is free and
// never calls a model.
//
// These numbers are the average of three runs on a standard free-tier
// account. Re-measure them whenever a prompt, model hint or image size
// changes, and keep this table the one place they live.

import { IS_ANNA } from './anna';

export type AiAction = 'skin' | 'brief' | 'detect' | 'tryOn' | 'verdict';

export const ENERGY: Record<AiAction, number> = {
  // Skin read (vision) + the daily brief that follows it.
  skin: 4,
  // The daily brief alone (Retry).
  brief: 2,
  // Find the clothes in a screenshot (vision, box_2d grounding).
  detect: 3,
  // One realistic try-on image (image generation at 1K).
  tryOn: 12,
  // The stylist verdict on a finished try-on (vision).
  verdict: 3,
};

/** Above this, an action must be confirmed in a dialog before it runs. */
export const CONFIRM_ABOVE = 20;

/** Image generation is the heaviest call we make; always confirm it, whatever
 * the current estimate, so a model change can never make it silent. */
export function needsConfirm(action: AiAction): boolean {
  return action === 'tryOn' || ENERGY[action] > CONFIRM_ABOVE;
}

/** "est. 3 Energy" in the Anna build; null on the self-hosted web build, which
 * bills its operator's own API keys and not the user. */
export function energyLabel(action: AiAction): string | null {
  return IS_ANNA ? `est. ${ENERGY[action]} Energy` : null;
}
