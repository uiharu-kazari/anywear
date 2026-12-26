// Where a cut-out piece goes on the body, so a quick fit starts out worn
// rather than dropped somewhere on the photo.

import type { BodyMap, Cut } from './image';
import type { DetectedGarment } from './api';

type Category = DetectedGarment['category'];

export interface Placement {
  /** Center and width of the piece's picture, in fractions of the photo. */
  x: number;
  y: number;
  width: number;
  /** Height / width it is shown at: a dress may be let out a little. */
  ratio: number;
}

/** A person standing in the middle of a full-length photo, when the photo's
 * background is too busy to read the real outline. */
const TYPICAL: Omit<BodyMap, 'headSrc'> = {
  centerX: 0.5,
  neckY: 0.23,
  shoulderY: 0.26,
  shoulderWidth: 0.3,
  waistY: 0.42,
  waistWidth: 0.22,
  height: 0.84,
};

const WHOLE: Pick<Cut, 'box' | 'widths' | 'waistX' | 'shoulderY'> = {
  box: { x: 0, y: 0, w: 1, h: 1 },
  widths: { waist: 0.7, shoulder: 0.9, bust: 0.8, hip: 0.8 },
  waistX: 0.5,
  shoulderY: 0.1,
};

/** `pictureRatio` is the garment picture's height / width, `photoRatio` the photo's
 * width / height. */
export function placeOnBody(
  category: Category,
  cut: Cut | null,
  pictureRatio: number,
  body: BodyMap | null,
  photoRatio: number,
): Placement {
  const b = body ?? TYPICAL;
  const { box, widths, waistX, shoulderY } = cut ?? WHOLE;
  // How tall a share of the picture is on the photo, for a given picture width.
  const tall = (width: number, share: number) => width * ratio * photoRatio * share;
  let ratio = pictureRatio;
  let width: number;
  let middle = box.x + box.w / 2; // what goes on the body's center line
  let top: number; // where the picture's top edge ends up
  if (category === 'upper_body') {
    // Shoulder on shoulder, a touch over it so nothing underneath peeks out.
    width = (b.shoulderWidth * 1.05) / widths.shoulder;
    top = b.shoulderY - b.height * 0.012 - tall(width, shoulderY);
  } else if (category === 'lower_body') {
    width = (b.waistWidth * 1.08) / widths.waist;
    // A flared waist would make it enormous: never past the floor.
    width *= Math.min(1, (b.height * 0.58) / tall(width, box.h));
    middle = waistX;
    top = b.waistY - b.height * 0.012 - tall(width, box.y);
  } else {
    // Wide enough for the chest and for the hips, whichever needs more...
    width = Math.max((b.shoulderWidth * 0.86) / widths.bust, (b.waistWidth * 1.16) / widths.hip);
    // ...but no longer than to the ankle: past that it is let out, up to a fifth.
    ratio *= Math.max(1 / 1.2, Math.min(1, (b.height * 0.74) / tall(width, box.h)));
    width *= Math.min(1, (b.height * 0.74) / tall(width, box.h));
    top = b.neckY + b.height * 0.012 - tall(width, box.y);
  }
  return { width, ratio, x: b.centerX + width * (0.5 - middle), y: top + tall(width, 0.5) };
}

/** Bottoms go under dresses, dresses under tops, whatever order they were added in. */
export const WORN_ORDER: Record<Category, number> = { lower_body: 0, full_body: 1, upper_body: 2 };
