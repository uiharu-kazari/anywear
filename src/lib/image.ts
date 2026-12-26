import { cleanRim, cutGarment, neckOpening, readBody, SLOPE_AT, type Body, type Category } from './cutout';

// Client-side image plumbing: downscaling for upload/storage and cropping
// detected garments out of screenshots.

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image.'));
    img.src = src;
  });
}

function toDataURL(canvas: HTMLCanvasElement, quality = 0.92): string {
  return canvas.toDataURL('image/jpeg', quality);
}

/** A canvas ready for JPEG output: at least 1px each way, and painted white so
 * transparent PNG areas don't turn black. */
function whiteCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, ctx];
}

export function base64Of(dataUrl: string): string {
  return dataUrl.replace(/^data:[^;]+;base64,/, '');
}

export async function fileToDataURL(file: File | Blob, maxSide = 2000): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    // A File the user just picked is always readable.
    reader.onerror = /* istanbul ignore next -- @preserve */ () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
  return resizeDataURL(raw, maxSide);
}

export async function resizeDataURL(dataUrl: string, maxSide: number, quality = 0.92): Promise<string> {
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const [canvas, ctx] = whiteCanvas(img.width * scale, img.height * scale);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return toDataURL(canvas, quality);
}

export async function urlToDataURL(url: string, maxSide = 2000): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load the image.');
  return fileToDataURL(await res.blob(), maxSide);
}

/**
 * Crop a garment out of a screenshot using a Gemini box_2d
 * ([ymin,xmin,ymax,xmax] in 0-1000 normalized coordinates), with a little
 * breathing room. The VTO engine wants at least ~512px on the short side, so
 * small crops are upscaled.
 */
export async function cropByBox(
  dataUrl: string,
  box: [number, number, number, number],
  padFrac = 0.05,
): Promise<string> {
  const img = await loadImage(dataUrl);
  const [ymin, xmin, ymax, xmax] = box;
  let x = (xmin / 1000) * img.width;
  let y = (ymin / 1000) * img.height;
  let w = ((xmax - xmin) / 1000) * img.width;
  let h = ((ymax - ymin) / 1000) * img.height;
  const pad = Math.max(w, h) * padFrac;
  x = Math.max(0, x - pad);
  y = Math.max(0, y - pad);
  w = Math.min(img.width - x, w + pad * 2);
  h = Math.min(img.height - y, h + pad * 2);

  // Upscale small crops, but keep the long side within what canvases allow
  // (a thin crop like a belt would otherwise become 560x40000).
  const minShort = 560;
  const maxLong = 2048;
  const scale = Math.max(1, Math.min(minShort / Math.min(w, h), maxLong / Math.max(w, h)));
  const [canvas, ctx] = whiteCanvas(w * scale, h * scale);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return toDataURL(canvas);
}

export async function imageSize(src: string): Promise<{ width: number; height: number }> {
  const img = await loadImage(src);
  return { width: img.naturalWidth, height: img.naturalHeight };
}

/** Downscale a data: URL for persistence. Anything else (e.g. a remote URL we
 * could not read into pixels) is kept as-is rather than failing the save. */
export async function shrinkForStorage(src: string, maxSide: number, quality: number): Promise<string> {
  if (!src.startsWith('data:')) return src;
  // Our data: URLs come from our own canvases, so decoding them doesn't fail.
  return resizeDataURL(src, maxSide, quality).catch(/* istanbul ignore next -- @preserve */ () => src);
}

// --- Free tools (no AI): manual crop, background eraser, colors, quick fit ---

/** A rectangle in fractions (0-1) of an image's width and height. */
export interface FracRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Hand the user an image as a file. */
export function saveFile(dataUrl: string, name: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `anywear-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.jpg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Crop a hand-drawn rectangle out of a screenshot (same output as an AI crop). */
export function cropByRect(dataUrl: string, r: FracRect): Promise<string> {
  const box: [number, number, number, number] = [r.y * 1000, r.x * 1000, (r.y + r.h) * 1000, (r.x + r.w) * 1000];
  return cropByBox(dataUrl, box, 0);
}

/** Draw an image onto a transparent canvas, at most `maxSide` px on its long side. */
async function pixelsOf(src: string, maxSide: number) {
  const img = await loadImage(src);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx, data: ctx.getImageData(0, 0, canvas.width, canvas.height) };
}

/** The median color of an image's outer edge: in a product shot or a crop,
 * that is almost always the backdrop. */
function borderColor(d: ImageData): [number, number, number] {
  const { width: w, height: h, data } = d;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const push = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    rs.push(data[i]);
    gs.push(data[i + 1]);
    bs.push(data[i + 2]);
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
  return [med(rs), med(gs), med(bs)];
}

const dist2 = (data: Uint8ClampedArray, i: number, c: [number, number, number]) =>
  (data[i] - c[0]) ** 2 + (data[i + 1] - c[1]) ** 2 + (data[i + 2] - c[2]) ** 2;

/** A garment cut out of its picture. The PNG keeps the picture's size, so it can
 * be swapped with the original without moving; `box` is where the cloth is. */
export interface Cut {
  src: string;
  box: FracRect;
  /** False when the background was busy and the edge is a best guess. */
  clean: boolean;
  /** How wide the cloth is, as a share of the picture's width, a given way
   * (0-1) down its box. */
  widths: { waist: number; shoulder: number; bust: number; hip: number };
  /** Where the middle of its top edge is (a skirt can hang off center). */
  waistX: number;
  /** Top of the cloth part way out along the shoulders, as `Body.shoulderY`. */
  shoulderY: number;
  /** The same with the inside of an open neck taken out, when it has one. */
  openSrc: string | null;
  /** What is left to see of it then. */
  openTop: number;
  /** The picture's height / width. */
  ratio: number;
}

/**
 * Cut the garment out of its picture and make the rest transparent. `tolerance`
 * is 0-100 (how far a pixel's color may be from the backdrop). Null when there
 * is nothing believable to cut. Runs entirely on the device.
 */
export async function removeBackground(src: string, tolerance: number, category: Category): Promise<Cut | null> {
  const { canvas, ctx, data: img } = await pixelsOf(src, 900);
  const cut = cutGarment(img, tolerance, category);
  if (!cut) return null;
  const { width: w, height: h, data } = img;
  const { box, alpha } = cut;
  const rowSpan = (f: number) => {
    const y = Math.round(box.y + (box.h - 1) * f);
    const row = alpha.subarray(y * w, (y + 1) * w);
    const on = (a: number) => a > 128;
    return [row.findIndex(on), row.findLastIndex(on)];
  };
  const widthAt = (f: number) => {
    const [a, b] = rowSpan(f);
    return Math.max(1, b - a) / w;
  };
  const shoulder = widthAt(0.17);
  const cx = box.x + box.w / 2;
  const topAt = (x: number) => {
    let y = box.y;
    while (y < h - 1 && alpha[y * w + Math.round(x)] < 128) y++;
    return y;
  };
  const out = shoulder * w * SLOPE_AT;
  // On a person, what is worn above rounds off the top of a skirt or trousers.
  const waistAt = cut.plain ? 0.04 : 0.12;
  const waist = rowSpan(waistAt);
  const opening = neckOpening(img, cut);
  // With its neck open, a jacket starts at the shoulders, not at the back of the collar.
  let openTop = box.y;
  const shows = (y: number) => {
    for (let i = y * w; i < (y + 1) * w; i++) if (alpha[i] > 128 && opening![i] < 0.5) return true;
    return false;
  };
  if (opening) while (!shows(openTop)) openTop++;
  const paint = (a: (i: number) => number) => {
    for (let i = 0; i < alpha.length; i++) data[i * 4 + 3] = a(i);
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png');
  };
  return {
    src: paint((i) => alpha[i]),
    openSrc: opening && paint((i) => alpha[i] * (1 - opening[i])),
    openTop: openTop / h,
    box: { x: box.x / w, y: box.y / h, w: box.w / w, h: box.h / h },
    clean: cut.plain,
    widths: { waist: widthAt(waistAt), shoulder, bust: widthAt(0.24), hip: widthAt(0.5) },
    waistX: (waist[0] + waist[1]) / 2 / w,
    shoulderY: Math.min(topAt(cx - out), topAt(cx + out)) / h,
    ratio: h / w,
  };
}

/** The backdrop at a photo's two sides, top to bottom, as CSS gradients (and
 * their average): the stage carries the photo's own backdrop on to the window's edges. */
export async function sideGradients(src: string): Promise<{ left: string; right: string; tone: string }> {
  // A picture from a plain URL taints the canvas in Anna's sandboxed frame.
  const { data: img } = await pixelsOf(src.startsWith('data:') ? src : await urlToDataURL(src, 400), 400);
  const { width: w, height: h, data } = img;
  const strip = Math.max(2, Math.round(w * 0.02));
  const STOPS = 10;
  const mean = [0, 0, 0];
  const side = (from: number) => {
    const stops: string[] = [];
    for (let s = 0; s <= STOPS; s++) {
      const mid = (s / STOPS) * (h - 1);
      const reach = h / 7;
      const sum = [0, 0, 0, 0];
      for (let y = Math.max(0, Math.round(mid - reach)); y <= Math.min(h - 1, mid + reach); y++) {
        const near = 1.05 - Math.abs(y - mid) / reach;
        for (let x = from; x < from + strip; x++) {
          for (let c = 0; c < 3; c++) sum[c] += data[(y * w + x) * 4 + c] * near;
          sum[3] += near;
        }
      }
      const rgb = sum.slice(0, 3).map((v) => v / sum[3]);
      rgb.forEach((v, c) => (mean[c] += v / (2 * (STOPS + 1))));
      stops.push(`rgb(${rgb.map((v) => v.toFixed(1)).join(' ')}) ${(s / STOPS) * 100}%`);
    }
    return `linear-gradient(to bottom, ${stops.join(', ')})`;
  };
  const left = side(1);
  const right = side(w - strip - 1);
  return { left, right, tone: `rgb(${mean.map((v) => v.toFixed(1)).join(' ')})` };
}

/** Frame the piece in a plain product shot, so nobody has to draw the box by
 * hand. Null for street photos and pages, where it could be anything. */
export async function suggestPiece(
  src: string,
): Promise<{ rect: FracRect; category: 'upper_body' | 'lower_body' | 'full_body' } | null> {
  const { data: img } = await pixelsOf(src, 420);
  const cut = cutGarment(img, 30);
  if (!cut?.plain) return null;
  const { width: w, height: h } = img;
  const { x, y, w: bw, h: bh } = cut.box;
  const pad = 0.02;
  const x0 = Math.max(0, x / w - pad);
  const y0 = Math.max(0, y / h - pad);
  // Long pieces: two legs near the hem make trousers, one hem a dress.
  const hem = Math.round(y + bh * 0.85);
  let runs = 0;
  for (let i = x + 1; i < x + bw; i++) runs += +(cut.alpha[hem * w + i] > 128 && cut.alpha[hem * w + i - 1] <= 128);
  return {
    rect: { x: x0, y: y0, w: Math.min(1, (x + bw) / w + pad) - x0, h: Math.min(1, (y + bh) / h + pad) - y0 },
    category: bh / bw < 1.9 ? 'upper_body' : runs > 1 ? 'lower_body' : 'full_body',
  };
}

/** The body in the full-body photo, with the head as an image of its own. */
export type BodyMap = Omit<Body, 'head'> & { headSrc: string };

let lastBody: { photo: string; map: Promise<BodyMap | null> } | null = null;

/** Where the body is in the full-body photo (null when it can't be told). The
 * photo rarely changes, so the last answer is kept. */
export function bodyOf(photo: string): Promise<BodyMap | null> {
  if (lastBody?.photo !== photo) lastBody = { photo, map: mapBody(photo) };
  return lastBody.map;
}

async function mapBody(photo: string): Promise<BodyMap | null> {
  const { canvas, ctx, data: img } = await pixelsOf(photo, 1200);
  // Read it small (fast), then lift the head out at full size.
  const small = await pixelsOf(photo, 640);
  const body = readBody(small.data);
  if (!body) return null;
  const { head, ...map } = body;
  const mask = small.data;
  head.forEach((a, i) => mask.data.set([0, 0, 0, a], i * 4));
  small.ctx.putImageData(mask, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small.canvas, 0, 0, canvas.width, canvas.height);
  const soft = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  // Pull the edge in a little: what is outside it is the old backdrop or shirt.
  const alpha = Uint8ClampedArray.from({ length: soft.length / 4 }, (_, i) => soft[i * 4 + 3] * 1.5 - 128);
  cleanRim(img.data, alpha, img.width, img.height);
  alpha.forEach((a, i) => (img.data[i * 4 + 3] = a));
  ctx.putImageData(img, 0, 0);
  return { ...map, headSrc: canvas.toDataURL('image/png') };
}

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0');
export const toHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

/** The average color of a small patch around a point given in fractions (0-1). */
export async function sampleColor(src: string, fx: number, fy: number): Promise<string> {
  const { data: img } = await pixelsOf(src, 600);
  const { width: w, height: h, data } = img;
  const cx = Math.min(w - 1, Math.max(0, Math.round(fx * (w - 1))));
  const cy = Math.min(h - 1, Math.max(0, Math.round(fy * (h - 1))));
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = Math.max(0, cy - 3); y <= Math.min(h - 1, cy + 3); y++) {
    for (let x = Math.max(0, cx - 3); x <= Math.min(w - 1, cx + 3); x++) {
      const i = (y * w + x) * 4;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n++;
    }
  }
  return toHex(r / n, g / n, b / n);
}

/**
 * The main colors of a garment crop (k-means on a downscaled copy), largest
 * share first. The backdrop is left out when enough of the garment remains
 * without it. Crops are JPEGs (flattened on white), so there is no alpha.
 */
export async function dominantColors(src: string, k = 4): Promise<{ hex: string; share: number }[]> {
  const { data: img } = await pixelsOf(src, 72);
  const { data } = img;
  const bg = borderColor(img);
  const all: [number, number, number][] = [];
  const garment: [number, number, number][] = [];
  for (let i = 0; i < data.length; i += 4) {
    const px: [number, number, number] = [data[i], data[i + 1], data[i + 2]];
    all.push(px);
    if (dist2(data, i, bg) > 40 * 40) garment.push(px);
  }
  // Never empty: every image has at least one pixel.
  const pts = garment.length >= all.length * 0.1 ? garment : all;
  // Deterministic farthest-point start, then a few Lloyd iterations.
  const centers: [number, number, number][] = [pts[0]];
  while (centers.length < Math.min(k, pts.length)) {
    let best = pts[0];
    let bestD = -1;
    for (const p of pts) {
      const d = Math.min(...centers.map((c) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    if (bestD <= 0) break;
    centers.push(best);
  }
  let counts = new Array(centers.length).fill(0);
  for (let iter = 0; iter < 8; iter++) {
    const sums = centers.map(() => [0, 0, 0]);
    counts = new Array(centers.length).fill(0);
    for (const p of pts) {
      let j = 0;
      let bestD = Infinity;
      centers.forEach((c, ci) => {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < bestD) {
          bestD = d;
          j = ci;
        }
      });
      sums[j][0] += p[0];
      sums[j][1] += p[1];
      sums[j][2] += p[2];
      counts[j]++;
    }
    centers.forEach((c, ci) => {
      // A center always keeps at least its own point, so its count is never 0.
      const n = Math.max(1, counts[ci]);
      c[0] = sums[ci][0] / n;
      c[1] = sums[ci][1] / n;
      c[2] = sums[ci][2] / n;
    });
  }
  return centers
    .map((c, ci) => ({ hex: toHex(c[0], c[1], c[2]), share: counts[ci] / pts.length }))
    .filter((c) => c.share >= 0.05)
    .sort((a, b) => b.share - a.share);
}

/** One garment placed on the photo in the quick-fit editor. */
export interface FitLayer {
  src: string;
  x: number; // center, fraction of the photo's width
  y: number; // center, fraction of the photo's height
  width: number; // fraction of the photo's width
  ratio: number; // height / width it is drawn at
  rotation: number; // degrees
  opacity: number; // 0-1
  shadow: boolean; // a cut-out casts a soft shadow on the body
}

/** Flatten the quick-fit editor into one JPEG (for the lookbook and downloads).
 * `front` is drawn last: the head and hair, over a collar. */
export async function composeFit(base: string, layers: FitLayer[], front: string | null, maxSide = 1400): Promise<string> {
  const photo = await loadImage(base);
  const scale = Math.min(1, maxSide / Math.max(photo.width, photo.height));
  const [canvas, ctx] = whiteCanvas(photo.width * scale, photo.height * scale);
  ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
  const draw = async (ctx: CanvasRenderingContext2D, l: FitLayer) => {
    const img = await loadImage(l.src);
    const w = l.width * canvas.width;
    const h = w * l.ratio;
    ctx.save();
    ctx.globalAlpha = l.opacity;
    ctx.translate(l.x * canvas.width, l.y * canvas.height);
    ctx.rotate((l.rotation * Math.PI) / 180);
    ctx.imageSmoothingQuality = 'high';
    if (l.shadow) {
      // The same shadow as the editor's (see .fit-cut in index.css).
      ctx.shadowColor = 'rgba(24, 20, 16, 0.34)';
      ctx.shadowBlur = canvas.width * 0.012;
      ctx.shadowOffsetY = canvas.width * 0.004;
    }
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  };
  for (const l of layers) await draw(ctx, l);
  if (front) {
    // Hair goes back in front only where there is cloth; elsewhere the photo stays untouched.
    const [over, top] = whiteCanvas(canvas.width, canvas.height);
    top.clearRect(0, 0, over.width, over.height);
    // A little past the cloth's edge, so its soft rim and shadow stay under the hair.
    const past = canvas.width * 0.005;
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
      top.setTransform(1, 0, 0, 1, dx * past, dy * past);
      for (const l of layers) await draw(top, { ...l, shadow: false });
    }
    top.setTransform(1, 0, 0, 1, 0, 0);
    top.globalCompositeOperation = 'source-in';
    top.drawImage(await loadImage(front), 0, 0, over.width, over.height);
    ctx.drawImage(over, 0, 0);
  }
  return toDataURL(canvas, 0.9);
}
