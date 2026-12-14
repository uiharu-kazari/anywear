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

/**
 * Erase a plain backdrop around a garment: flood-fill from the image's edges
 * through every pixel close to the backdrop color and make it transparent.
 * `tolerance` is 0-100 (how far a pixel's color may be from the backdrop).
 * Returns a PNG data URL. Runs entirely on the device.
 */
export async function removeBackground(src: string, tolerance: number): Promise<string> {
  const { canvas, ctx, data: img } = await pixelsOf(src, 900);
  const { width: w, height: h, data } = img;
  const bg = borderColor(img);
  const limit = (tolerance / 100) * 441.7 * 0.6; // 441.7 = black-to-white distance
  const lim2 = limit * limit;
  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const seed = (x: number, y: number) => {
    const p = y * w + x;
    if (seen[p] || dist2(data, p * 4, bg) > lim2) return;
    seen[p] = 1;
    queue[tail++] = p;
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  while (head < tail) {
    const p = queue[head++];
    data[p * 4 + 3] = 0;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) seed(x - 1, y);
    if (x < w - 1) seed(x + 1, y);
    if (y > 0) seed(x, y - 1);
    if (y < h - 1) seed(x, y + 1);
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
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
  rotation: number; // degrees
  opacity: number; // 0-1
}

/** Flatten the quick-fit editor into one JPEG (for the lookbook and downloads). */
export async function composeFit(base: string, layers: FitLayer[], maxSide = 1400): Promise<string> {
  const photo = await loadImage(base);
  const scale = Math.min(1, maxSide / Math.max(photo.width, photo.height));
  const [canvas, ctx] = whiteCanvas(photo.width * scale, photo.height * scale);
  ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
  for (const l of layers) {
    const img = await loadImage(l.src);
    const w = l.width * canvas.width;
    const h = w * (img.height / img.width);
    ctx.save();
    ctx.globalAlpha = l.opacity;
    ctx.translate(l.x * canvas.width, l.y * canvas.height);
    ctx.rotate((l.rotation * Math.PI) / 180);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  return toDataURL(canvas, 0.9);
}
