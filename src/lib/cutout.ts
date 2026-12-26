// Pixel work behind the free quick fit: cutting a garment out of its picture
// and reading where the body is in the full-body photo. Plain functions over
// RGBA pixels, no AI and no network, so it all runs on the device.

export type Category = 'upper_body' | 'lower_body' | 'full_body';

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

type Vec = [number, number, number];

/** Luma and chroma. Backdrops change in brightness (shadows, falloff) far more
 * than in hue, so chroma counts for more when comparing colors. */
function toYcc({ data, width, height }: Pixels): Float32Array {
  const out = new Float32Array(width * height * 3);
  for (let i = 0, j = 0; j < out.length; i += 4, j += 3) {
    const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    out[j] = y * 0.75;
    out[j + 1] = (data[i + 2] - y) * 1.47;
    out[j + 2] = (data[i] - y) * 1.85;
  }
  return out;
}

const gap = (a: Float32Array, i: number, b: Float32Array, j: number) =>
  Math.hypot(a[i] - b[j], a[i + 1] - b[j + 1], a[i + 2] - b[j + 2]);

const median = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];

/** One edge of the picture as a smooth run of backdrop color: a moving median
 * drops whatever pokes into the edge, a moving average evens it out. */
function edgeLine(ycc: Float32Array, start: number, step: number, n: number): Float32Array {
  const med = new Float32Array(n * 3);
  const out = new Float32Array(n * 3);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) {
      const win: number[] = [];
      for (let k = Math.max(0, i - 20); k <= Math.min(n - 1, i + 20); k += 2) win.push(ycc[(start + k * step) * 3 + c]);
      med[i * 3 + c] = median(win);
    }
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let count = 0;
      for (let k = Math.max(0, i - 15); k <= Math.min(n - 1, i + 15); k++) {
        sum += med[k * 3 + c];
        count++;
      }
      out[i * 3 + c] = sum / count;
    }
  }
  return out;
}

/** The backdrop predicted at every pixel from the four edges (a studio sweep
 * is rarely one flat color). */
function backdropField(ycc: Float32Array, w: number, h: number): Float32Array {
  const top = edgeLine(ycc, 0, 1, w);
  const bottom = edgeLine(ycc, (h - 1) * w, 1, w);
  const left = edgeLine(ycc, 0, w, h);
  const right = edgeLine(ycc, w - 1, w, h);
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    const wy = 1 / (Math.min(v, 1 - v) + 0.02);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const wx = 1 / (Math.min(u, 1 - u) + 0.02);
      const j = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) {
        const across = left[y * 3 + c] * (1 - u) + right[y * 3 + c] * u;
        const down = top[x * 3 + c] * (1 - v) + bottom[x * 3 + c] * v;
        out[j + c] = (across * wx + down * wy) / (wx + wy);
      }
    }
  }
  return out;
}

/** Share of the picture's edge that is one backdrop (a studio or shop shot is
 * near 1, a street photo well below). */
function plainness(p: Pixels): number {
  const { width: w, height: h, data } = p;
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) edge.push(y * w, y * w + w - 1);
  const mid = [0, 1, 2].map((c) => median(edge.map((i) => data[i * 4 + c])));
  const near = edge.filter((i) => [0, 1, 2].every((c) => Math.abs(data[i * 4 + c] - mid[c]) < 60));
  return near.length / edge.length;
}

/** How uneven the backdrop is along the edges, next to its smooth prediction.
 * On a clean sweep a pale highlight in the cloth can be told from the backdrop;
 * on a rough one the cut has to be more forgiving. */
function roughness(ycc: Float32Array, w: number, h: number): number {
  const bg = backdropField(ycc, w, h);
  const off: number[] = [];
  for (let x = 0; x < w; x += 2) off.push(gap(ycc, (w + x) * 3, bg, (w + x) * 3));
  for (let y = 0; y < h; y += 2) off.push(gap(ycc, (y * w + 1) * 3, bg, (y * w + 1) * 3), gap(ycc, (y * w + w - 2) * 3, bg, (y * w + w - 2) * 3));
  return median(off);
}

/** Flood the backdrop in from the edges; what it does not reach is the subject. */
function floodSubject(p: Pixels, limit: number, step: number): Uint8Array {
  const { width: w, height: h } = p;
  const ycc = toYcc(p);
  const bg = backdropField(ycc, w, h);
  const subject = new Uint8Array(w * h).fill(1);
  const queue = new Int32Array(w * h);
  let tail = 0;
  const reach = (i: number, from: number) => {
    if (!subject[i] || gap(ycc, i * 3, bg, i * 3) > limit) return;
    if (gap(ycc, i * 3, ycc, from * 3) > step) return;
    subject[i] = 0;
    queue[tail++] = i;
  };
  for (let x = 0; x < w; x++) {
    reach(x, x);
    reach((h - 1) * w + x, (h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    reach(y * w, y * w);
    reach(y * w + w - 1, y * w + w - 1);
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    const x = i % w;
    if (x > 0) reach(i - 1, i);
    if (x < w - 1) reach(i + 1, i);
    if (i >= w) reach(i - w, i);
    if (i < w * (h - 1)) reach(i + w, i);
  }
  // Backdrop seen through a small loop (a strap, a handle) is cut off from the
  // edges. Take it out too, but only where it is all but the backdrop's color.
  const seen = new Uint8Array(w * h);
  for (let start = 0; start < seen.length; start++) {
    const inside = (i: number) => subject[i] && !seen[i] && gap(ycc, i * 3, bg, i * 3) < 9;
    if (!inside(start)) continue;
    tail = 0;
    const add = (i: number) => {
      if (!inside(i)) return;
      seen[i] = 1;
      queue[tail++] = i;
    };
    add(start);
    for (let head = 0; head < tail; head++) {
      const i = queue[head];
      add(i - 1);
      add(i + 1);
      add(i - w);
      add(i + w);
    }
    if (tail > seen.length * 0.0003 && tail < seen.length * 0.008) {
      for (let k = 0; k < tail; k++) subject[queue[k]] = 0;
    }
  }
  return subject;
}

/** Mean over a (2r+1) square, in two running passes. */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (a: Float32Array, n: number, lines: number, step: number, line: number) => {
    const out = new Float32Array(a.length);
    for (let l = 0; l < lines; l++) {
      const o = l * line;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[o + Math.min(n - 1, Math.max(0, k)) * step];
      for (let i = 0; i < n; i++) {
        out[o + i * step] = sum / (2 * r + 1);
        sum += a[o + Math.min(n - 1, i + r + 1) * step] - a[o + Math.max(0, i - r) * step];
      }
    }
    return out;
  };
  return pass(pass(src, w, h, 1, w), h, w, w, 1);
}

/** Keep the largest connected blob, and fill the small holes inside it. */
function mainBlob(mask: Uint8Array, w: number, h: number, fill = true): Uint8Array {
  const label = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  const spread = (start: number, id: number, value: number) => {
    let tail = 0;
    const add = (i: number) => {
      if (label[i] || mask[i] !== value) return;
      label[i] = id;
      queue[tail++] = i;
    };
    add(start);
    let edge = false;
    for (let head = 0; head < tail; head++) {
      const i = queue[head];
      const x = i % w;
      edge ||= x === 0 || x === w - 1 || i < w || i >= w * (h - 1);
      if (x > 0) add(i - 1);
      if (x < w - 1) add(i + 1);
      if (i >= w) add(i - w);
      if (i < w * (h - 1)) add(i + w);
    }
    return { size: tail, edge };
  };
  let best = 0;
  let bestSize = 0;
  let id = 0;
  const outside = new Set<number>();
  for (let i = 0; i < mask.length; i++) {
    if (label[i]) continue;
    const { size, edge } = spread(i, ++id, mask[i]);
    if (mask[i] && size > bestSize) {
      bestSize = size;
      best = id;
    }
    // Small gaps are holes in the cloth; big ones (under an arm) are real.
    if (!mask[i] && (!fill || edge || size > mask.length * 0.004)) outside.add(id);
  }
  return mask.map((m, i) => (m ? +(label[i] === best) : +!outside.has(label[i])));
}

const cloudGap = (ycc: Float32Array, j: number, c: Vec) =>
  (ycc[j] - c[0]) ** 2 + (ycc[j + 1] - c[1]) ** 2 + (ycc[j + 2] - c[2]) ** 2;

function kmeans(ycc: Float32Array, k: number): Vec[] {
  const pts: number[] = [];
  for (let j = 0; j < ycc.length; j += 21) pts.push(j);
  const at = (j: number): Vec => [ycc[j], ycc[j + 1], ycc[j + 2]];
  const centers: Vec[] = [at(pts[0])];
  while (centers.length < k) {
    let far = pts[0];
    let farGap = -1;
    for (const j of pts) {
      const d = Math.min(...centers.map((c) => cloudGap(ycc, j, c)));
      if (d > farGap) {
        farGap = d;
        far = j;
      }
    }
    centers.push(at(far));
  }
  for (let round = 0; round < 10; round++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const j of pts) {
      const s = sums[nearest(ycc, j, centers)];
      s[0] += ycc[j];
      s[1] += ycc[j + 1];
      s[2] += ycc[j + 2];
      s[3]++;
    }
    sums.forEach((s, i) => s[3] && (centers[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]));
  }
  return centers;
}

function nearest(ycc: Float32Array, j: number, centers: Vec[]): number {
  let best = 0;
  let bestGap = Infinity;
  centers.forEach((c, i) => {
    const d = cloudGap(ycc, j, c);
    if (d < bestGap) {
      bestGap = d;
      best = i;
    }
  });
  return best;
}

/** Shrink a picture by averaging whole blocks of pixels. */
function shrink(p: Pixels, by: number): Pixels {
  const width = Math.floor(p.width / by);
  const height = Math.floor(p.height / by);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = 0; k < by * by; k++) {
          sum += p.data[((y * by + Math.floor(k / by)) * p.width + x * by + (k % by)) * 4 + c];
        }
        data[(y * width + x) * 4 + c] = sum / (by * by);
      }
    }
  }
  return { width, height, data };
}

/** Let each pixel's belief (0-1) flow to its neighbors, but not across an edge
 * in the picture, so the cut settles on real outlines. */
function settle(ycc: Float32Array, belief: Float32Array, w: number, h: number): Float32Array {
  const right = new Float32Array(w * h);
  const down = new Float32Array(w * h);
  let mean = 0;
  for (let i = 0; i < w * (h - 1) - 1; i++) mean += gap(ycc, i * 3, ycc, (i + 1) * 3) ** 2 / (w * h);
  const tie = (i: number, j: number) => 0.004 + Math.exp(-(gap(ycc, i * 3, ycc, j * 3) ** 2) / (mean * 1.5 + 1));
  for (let i = 0; i < right.length; i++) {
    if (i % w < w - 1) right[i] = tie(i, i + 1);
    if (i < w * (h - 1)) down[i] = tie(i, i + w);
  }
  const HOLD = 0.05; // how firmly a pixel keeps to its own color's belief
  // One pixel of margin all round, so the sweeps need no edge checks.
  const W = w + 2;
  const out = new Float32Array(W * (h + 2));
  for (let y = 0; y < h; y++) out.set(belief.subarray(y * w, (y + 1) * w), (y + 1) * W + 1);
  for (let round = 0; round < 70; round++) {
    // Over-relaxed sweeps, alternating direction, converge quickly.
    const back = round % 2 === 1;
    for (let k = 0; k < belief.length; k++) {
      const i = back ? belief.length - 1 - k : k;
      const x = i % w;
      const o = ((i - x) / w + 1) * W + x + 1;
      const l = x ? right[i - 1] : 0;
      const u = i >= w ? down[i - w] : 0;
      const r = right[i];
      const d = down[i];
      const sum = HOLD * belief[i] + l * out[o - 1] + r * out[o + 1] + u * out[o - W] + d * out[o + W];
      out[o] += 1.7 * (sum / (HOLD + l + r + u + d) - out[o]);
    }
  }
  return Float32Array.from(belief, (_, i) => out[(Math.floor(i / w) + 1) * W + (i % w) + 1]);
}

/** Trim what sticks out of a piece's side for only a short stretch: background
 * of much the same color. A sleeve is a long stretch, and stays. */
function trimBumps(mask: Uint8Array, w: number, h: number, share: number) {
  const box = boundsOf(mask, w, 0);
  const mid = Math.round(box.x + box.w / 2);
  const half = Math.round((box.h * share) / 2);
  const slide = (a: number[], pick: (...n: number[]) => number) =>
    a.map((_, i) => pick(...a.slice(Math.max(0, i - half), i + half + 1)));
  for (const side of [-1, 1]) {
    const reach = Array.from({ length: box.h }, (_, k) => {
      const row = mask.subarray((box.y + k) * w, (box.y + k + 1) * w);
      return Math.max(0, side < 0 ? mid - row.indexOf(1) : row.lastIndexOf(1) - mid);
    });
    const even = slide(slide(reach, Math.min), Math.max);
    even.forEach((far, k) => {
      const slack = far + box.w * 0.02;
      for (let d = Math.ceil(slack); d <= reach[k]; d++) mask[(box.y + k) * w + mid + side * d] = 0;
    });
  }
}

/** A skirt or a trouser leg falls in one smooth line, so on a busy background
 * whatever stands out from that line is not part of it. The line is a parabola
 * that leans to the inner side of the outline. In place. */
function smoothSides(mask: Uint8Array, w: number) {
  const box = boundsOf(mask, w, 0);
  const mid = box.x + box.w / 2;
  for (const side of [-1, 1]) {
    const reach = Array.from({ length: box.h }, (_, k) => {
      const [a, b] = span(mask, w, box.y + k);
      return Math.max(0, side < 0 ? mid - a : b - mid);
    });
    const at = (k: number) => k / box.h;
    let line = [0, 0, 0];
    let weight = reach.map(() => 1);
    for (let round = 0; round < 12; round++) {
      // Weighted least squares on 1, t, t2 (the rounded top and the hem left out).
      const m = [0, 1, 2].map(() => [0, 0, 0, 0]);
      for (let k = Math.round(box.h * 0.12); k < box.h * 0.96; k++) {
        const t = [1, at(k), at(k) ** 2];
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 3; j++) m[i][j] += weight[k] * t[i] * t[j];
          m[i][3] += weight[k] * t[i] * reach[k];
        }
      }
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          if (j === i) continue;
          const f = m[j][i] / m[i][i];
          for (let c = i; c < 4; c++) m[j][c] -= f * m[i][c];
        }
      }
      line = m.map((row, i) => row[3] / row[i]);
      weight = reach.map((v, k) => (v > line[0] + line[1] * at(k) + line[2] * at(k) ** 2 ? 0.25 : 1));
    }
    for (let k = 0; k < box.h; k++) {
      const edge = line[0] + line[1] * at(k) + line[2] * at(k) ** 2;
      for (let x = box.x; x < box.x + box.w; x++) if ((x - mid) * side > edge) mask[(box.y + k) * w + x] = 0;
    }
  }
}

/** On a busy background there is no backdrop to flood. The box was drawn around
 * one piece, so its colors are the ones common in the middle and rare along the
 * sides. Believe each pixel by its color, let the beliefs settle on the
 * picture's edges, then learn the colors again from that first cut. */
function busySubject(p: Pixels, bump: number): Uint8Array {
  const by = Math.max(1, Math.round(Math.max(p.width, p.height) / 200));
  const small = shrink(p, by);
  const { width: w, height: h } = small;
  const ycc = toYcc(small);
  const centers = kmeans(ycc, 14);
  const near = Uint8Array.from({ length: w * h }, (_, i) => nearest(ycc, i * 3, centers));
  const across = (i: number) => Math.abs((i % w) / w - 0.5) * 2;
  const along = (i: number) => Math.abs(Math.floor(i / w) / h - 0.5) * 2;
  const radius = Float32Array.from(near, (_, i) => Math.hypot(across(i), along(i)));
  let inside = (i: number) => +(radius[i] < 0.55);
  let outside = (i: number) => +(across(i) > 0.88 || Math.floor(i / w) < h * 0.04);
  let belief: Float32Array = new Float32Array(w * h);
  for (let round = 0; round < 3; round++) {
    const core = centers.map(() => 1);
    const rim = centers.map(() => 1);
    let cores = centers.length;
    let rims = centers.length;
    for (let i = 0; i < near.length; i++) {
      const a = inside(i);
      const b = outside(i);
      core[near[i]] += a;
      cores += a;
      rim[near[i]] += b;
      rims += b;
    }
    const odds = centers.map((_, c) => Math.log((core[c] / cores + 2e-3) / (rim[c] / rims + 2e-3)));
    const first = Float32Array.from(near, (c, i) => 1 / (1 + Math.exp(-(odds[c] + (0.85 - radius[i]) * 1.4))));
    belief = settle(ycc, first, w, h);
    const now = belief;
    inside = (i) => +(now[i] > 0.6);
    outside = (i) => +(now[i] < 0.4);
  }
  // Rub off thin spurs, keep the main blob, and go back to full size.
  const r = Math.max(2, Math.round(w / 45));
  const kept = mainBlob(Uint8Array.from(belief, (v) => +(v > 0.5)), w, h);
  const worn = Uint8Array.from(blur(Float32Array.from(kept), w, h, r), (v) => +(v > 0.72));
  const opened = blur(Float32Array.from(mainBlob(worn, w, h)), w, h, r);
  const rubbed = Uint8Array.from(opened, (v, i) => +(v > 0.16 && kept[i] === 1));
  trimBumps(rubbed, w, h, bump);
  const clean = mainBlob(rubbed, w, h);
  const full = new Float32Array(p.width * p.height);
  for (let i = 0; i < full.length; i++) {
    const x = Math.min(w - 1, Math.floor((i % p.width) / by));
    full[i] = clean[Math.min(h - 1, Math.floor(i / p.width / by)) * w + x];
  }
  const smooth = blur(blur(full, p.width, p.height, by + 1), p.width, p.height, by + 1);
  // Light spills round a piece's edge in a street photo: cut just inside it.
  const inset = blur(Float32Array.from(smooth, (v) => +(v > 0.5)), p.width, p.height, by + 2);
  return mainBlob(Uint8Array.from(inset, (v) => +(v > 0.85)), p.width, p.height);
}

/** Hair, shadow and glowing background leave patches of another color in a piece
 * cut from a street photo. Give those the color of the cloth around them, and
 * keep the weave. In place. */
function unstain(p: Pixels, mask: Uint8Array) {
  const { width: w, height: h, data } = p;
  const local = Math.round(w / 50) + 1;
  const inside = Float32Array.from(mask);
  const share = blur(inside, w, h, local);
  const tone = [0, 1, 2].map((c) => {
    const sum = blur(inside.map((v, i) => v * data[i * 4 + c]), w, h, local);
    return sum.map((v, i) => (mask[i] ? v / share[i] : 0));
  });
  // Hue alone, whatever the light: each channel's part of the whole.
  const hue = (i: number) => {
    const sum = tone[0][i] + tone[1][i] + tone[2][i] + 30;
    return [tone[0][i] / sum, tone[2][i] / sum];
  };
  const at: number[] = [];
  for (let i = 0; i < mask.length; i += 7) if (mask[i]) at.push(i);
  const mid = [0, 1].map((k) => median(at.map((i) => hue(i)[k])));
  const off = (i: number) => Math.hypot(hue(i)[0] - mid[0], hue(i)[1] - mid[1]);
  const usual = median(at.map(off));
  const limit = Math.min(0.05, Math.max(0.035, usual * 3));
  const good = Float32Array.from(mask, (v, i) => (v && off(i) < limit ? 1 : 0));
  const spread = [0, 1, 2].map(() => new Float32Array(w * h));
  const total = new Float32Array(w * h);
  for (const r of [Math.round(w / 25), Math.round(w / 8), w]) {
    const weight = blur(good, w, h, r);
    spread.forEach((into, c) => {
      const sum = blur(good.map((v, i) => v * tone[c][i]), w, h, r);
      for (let i = 0; i < sum.length; i++) into[i] += sum[i] / (r * r);
    });
    for (let i = 0; i < total.length; i++) total[i] += weight[i] / (r * r);
  }
  const amount = blur(good.map((v, i) => mask[i] - v), w, h, local);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || !amount[i]) continue;
    const mix = Math.min(1, (amount[i] / share[i]) * 1.8);
    for (let c = 0; c < 3; c++) {
      data[i * 4 + c] += mix * (spread[c][i] / total[i] - tone[c][i]);
    }
  }
}

/** On a person, hair, a bag or an arm hides part of a piece. Clothes are close
 * to symmetrical, so what is missing on one side is filled in from the other,
 * with its colors shifted to meet what is around it. In place. */
function mirrorGaps(p: Pixels, mask: Uint8Array) {
  const { width: w, height: h, data } = p;
  // The line the piece folds along best (twice its x, so it can sit between pixels).
  let fold = 0;
  let best = 0;
  for (let sum = Math.round(w * 0.7); sum < w * 1.3; sum++) {
    let both = 0;
    let either = 0;
    for (let i = 0; i < mask.length; i += 3) {
      const x = i % w;
      const m = sum - x;
      const twin = m >= 0 && m < w ? mask[i - x + m] : 0;
      both += mask[i] & twin;
      either += mask[i] | twin;
    }
    if (both / either > best) {
      best = both / either;
      fold = sum;
    }
  }
  if (best < 0.5) return;
  const twinOf = (i: number) => {
    const m = fold - (i % w);
    return m >= 0 && m < w ? i - (i % w) + m : -1;
  };
  unstain(p, mask);
  // Next to a gap or the edge, a shadow or some background shows in the cloth:
  // neither copy nor match that.
  const soft = Math.round(w / 60) + 2;
  const sure = Float32Array.from(blur(Float32Array.from(mask), w, h, soft), (v) => +(v > 0.98));
  const from = data.slice();
  const known = sure.map((v, i) => (v && twinOf(i) >= 0 && sure[twinOf(i)] ? 1 : 0));
  // How the two sides differ in color where both are there, carried smoothly
  // into the gap: from near it if possible, else from further off.
  const shift = [0, 1, 2].map((c) => known.map((k, i) => (k ? Math.max(-42, Math.min(42, from[i * 4 + c] - from[twinOf(i) * 4 + c])) : 0)));
  const carried = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)];
  const total = new Float32Array(w * h);
  for (const r of [Math.round(w / 40) + 1, Math.round(w / 14), Math.round(w / 5), w]) {
    const weight = blur(known, w, h, r);
    shift.forEach((s, c) => {
      const sum = blur(s, w, h, r);
      for (let i = 0; i < sum.length; i++) carried[c][i] += sum[i] / (r * r);
    });
    for (let i = 0; i < total.length; i++) total[i] += weight[i] / (r * r);
  }
  const tint = carried.map((sum) => blur(sum.map((v, i) => v / total[i]), w, h, soft));
  const fill = new Float32Array(w * h);
  for (let i = 0; i < fill.length; i++) {
    const m = twinOf(i);
    if (m >= 0 && !sure[i] && sure[m]) fill[i] = 1;
  }
  const feather = blur(fill, w, h, soft);
  // The cloth's own color around each pixel. A strap or a button is far from
  // it, and must not turn up a second time on the other side.
  const rough = Math.round(w / 10) + 1;
  const some = blur(sure, w, h, rough);
  const plainly = [0, 1, 2].map((c) => blur(sure.map((v, i) => v * from[i * 4 + c]), w, h, rough));
  // Only light and shade of the weave are copied, and only as much as cloth has.
  const light = Float32Array.from(mask, (v, i) => v * (0.3 * from[i * 4] + 0.59 * from[i * 4 + 1] + 0.11 * from[i * 4 + 2]));
  const [fine, wide] = [2, rough].map((r) => {
    const held = blur(Float32Array.from(mask), w, h, r);
    return blur(light, w, h, r).map((v, i) => v / Math.max(held[i], 1e-6));
  });
  const within = (v: number, most: number) => Math.max(-most, Math.min(most, v));
  // Where a strap or a button lies on the cloth, take the weave from further along.
  const odd = blur(fine.map((v, i) => (mask[i] && Math.abs(v - wide[i]) > 12 ? 1 : 0)), w, h, soft);
  const step = Math.round(rough / 2);
  const beside = (m: number) => [m, m - step, m + step, m - rough, m + rough].find((j) => sure[j] && !odd[j]) ?? m;
  const repaired = (i: number, m: number, c: number) => {
    const cloth = plainly[c][m] / Math.max(some[m], 1e-6);
    const j = beside(m);
    const weave = within(light[j] - fine[j], 12) + within(fine[j] - wide[j], 5);
    return cloth + weave + tint[c][i];
  };
  // Scraps of background left beside a gap belong to the gap (patches, not single stitches).
  const near = blur(fill, w, h, Math.round(w / 16));
  const strange = fill.map((f, i) => {
    const m = twinOf(i);
    if (f || !mask[i] || m < 0 || !sure[m] || near[i] < 0.12) return 0;
    return +([0, 1, 2].reduce((off, c) => off + Math.abs(from[i * 4 + c] - repaired(i, m, c)), 0) > 80);
  });
  const patch = blur(strange, w, h, 2);
  for (let i = 0; i < fill.length; i++) if (!fill[i] && patch[i] > 0.45) fill[i] = 2;
  for (let i = 0; i < fill.length; i++) {
    const m = twinOf(i);
    if (m < 0 || !mask[m] || (!fill[i] && !feather[i])) continue;
    const mix = fill[i] === 2 || !mask[i] ? 1 : Math.min(1, feather[i] * 2);
    for (let c = 0; c < 3; c++) {
      data[i * 4 + c] = from[i * 4 + c] * (1 - mix) + repaired(i, m, c) * mix;
    }
    mask[i] = 1;
  }
  // A wisp of hair standing up from one shoulder is not on the other: the lower
  // shoulder line is the true one. Then round off what is left of the corners.
  const top = Array.from({ length: w }, (_, x) => {
    let y = 0;
    while (y < h && !mask[y * w + x]) y++;
    return y;
  });
  const r = Math.round(w / 18);
  const round = blur(blur(Float32Array.from(mask), w, h, r), w, h, r);
  for (let i = 0; i < mask.length * 0.4; i++) {
    const x = i % w;
    const other = top[fold - x] ?? 0;
    const wisp = other - top[x] < h * 0.08 && Math.floor(i / w) < other;
    if (wisp || round[i] < 0.46) mask[i] = 0;
  }
}

/** Colors along a cut edge are part background, a pixel or two into the piece
 * as well: take them from further inside. In place. */
export function cleanRim(data: Uint8ClampedArray, alpha: Uint8ClampedArray, w: number, h: number) {
  const solid = Float32Array.from(blur(Float32Array.from(alpha), w, h, 2), (a) => +(a > 250));
  const weight = blur(solid, w, h, 4);
  const inner = [0, 1, 2].map((c) => blur(solid.map((s, i) => s * data[i * 4 + c]), w, h, 4));
  for (let i = 0; i < alpha.length; i++) {
    if (solid[i] || weight[i] < 0.01) continue;
    for (let c = 0; c < 3; c++) data[i * 4 + c] = inner[c][i] / weight[i];
  }
}

export interface Cutout {
  /** Cut from a plain backdrop (clean), or picked out of a busy one (rougher). */
  plain: boolean;
  /** 0-255 per pixel. */
  alpha: Uint8ClampedArray;
  /** The subject's bounding box, in pixels. */
  box: { x: number; y: number; w: number; h: number };
}

function boundsOf(mask: ArrayLike<number>, w: number, floor: number) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] <= floor) continue;
    const x = i % w;
    const y = (i - x) / w;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = y;
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Cut the garment out of its picture. `strength` (5-80, 30 is normal) is how
 * far a color may drift from the backdrop and still count as backdrop. Returns
 * null when no believable garment is left: a plain fill of the whole picture,
 * or nothing to remove. Softens the edge and takes the backdrop's color back
 * out of it, in place, so no pale outline is left around the piece.
 */
export function cutGarment(p: Pixels, strength: number, category?: Category): Cutout | null {
  const { width: w, height: h, data } = p;
  const plain = plainness(p) > 0.8;
  const ease = plain ? Math.min(1, 0.42 + roughness(toYcc(p), w, h) * 0.12) : 1;
  const mask = plain ? mainBlob(floodSubject(p, strength * 0.9 * ease, 8 + strength * 0.2 * ease), w, h, false) : busySubject(p, category === 'lower_body' ? 0.36 : 0.1);
  const share = mask.reduce((n, m) => n + m, 0) / mask.length;
  if (share < 0.04 || share > 0.94) return null;
  if (!plain) {
    mirrorGaps(p, mask);
    if (category === 'lower_body') smoothSides(mask, w);
  }

  const soft = blur(Float32Array.from(mask), w, h, plain ? 1 : 2);
  const alpha = new Uint8ClampedArray(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = Math.max(0, soft[i] * 2.4 - 1.4) * 255;
  cleanRim(data, alpha, w, h);
  return { plain, alpha, box: boundsOf(alpha, w, 20) };
}

/**
 * The inside of an open jacket or shirt, seen through its neck in a product
 * shot. Worn, that is where the wearer shows. It is the darker patch that runs
 * down from the collar, narrower than it is long. Null when the neck is closed.
 */
export function neckOpening(p: Pixels, cut: Cutout): Float32Array | null {
  const { width: w, height: h } = p;
  const { box, alpha } = cut;
  if (!cut.plain) return null; // hair or a bag strap would pass for one
  const ycc = toYcc(p);
  // The weave would leave the edge ragged: judge brightness over a small patch.
  const luma = blur(Float32Array.from(alpha, (_, i) => ycc[i * 3]), w, h, 3);
  const cx = box.x + box.w / 2;
  // The cloth itself, from the sides of the chest.
  const chest: number[] = [];
  for (let y = Math.round(box.y + box.h * 0.3); y < box.y + box.h * 0.6; y += 3) {
    for (const f of [0.22, 0.28, 0.72, 0.78]) chest.push(luma[y * w + Math.round(box.x + box.w * f)]);
  }
  const cloth = median(chest);
  const bottom = Math.min(h - 1, box.y + box.h * 0.62);
  const half = box.w * 0.24;
  const inside = (i: number) => alpha[i] > 128 && luma[i] < cloth * 0.76;
  const seen = new Uint8Array(w * h);
  const queue: number[] = [];
  const add = (x: number, y: number) => {
    const i = y * w + x;
    if (seen[i] || Math.abs(x - cx) > half || y < box.y || y > bottom || !inside(i)) return;
    seen[i] = 1;
    queue.push(i);
  };
  for (let y = Math.round(box.y + box.h * 0.05); y < box.y + box.h * 0.16; y++) {
    for (let x = Math.round(cx - box.w * 0.05); x < cx + box.w * 0.05; x++) add(x, y);
  }
  for (let head = 0; head < queue.length; head++) {
    const x = queue[head] % w;
    const y = (queue[head] - x) / w;
    add(x - 1, y);
    add(x + 1, y);
    add(x, y - 1);
    add(x, y + 1);
  }
  const area = queue.length / (box.w * box.h);
  if (area < 0.012 || area > 0.2) return null;
  const hole = boundsOf(seen, w, 0);
  if (hole.h < hole.w * 1.15) return null;
  // Above it only the back of the collar is left, which is behind the neck.
  for (let y = box.y; y < hole.y + hole.h * 0.5; y++) {
    const at = Math.max(y, Math.round(hole.y + hole.h * 0.12));
    const [a, b] = span(seen, w, at);
    for (let x = a; x <= b; x++) seen[y * w + x] = 1;
  }
  const even = Float32Array.from(blur(blur(Float32Array.from(seen), w, h, 5), w, h, 5), (v) => +(v > 0.45));
  return blur(even, w, h, 1);
}

/** Where the body is in the full-body photo, in fractions of the photo. */
export interface Body {
  centerX: number;
  /** Where a collar sits. */
  neckY: number;
  /** The top of the shoulders, part way out from the neck. */
  shoulderY: number;
  shoulderWidth: number;
  waistY: number;
  waistWidth: number;
  /** Head to feet. */
  height: number;
  /** 0-255 per pixel: the head, hair and neck, which go in front of a garment. */
  head: Uint8ClampedArray;
}

/** How far out from the middle, in shoulder widths, the slope is compared. */
export const SLOPE_AT = 0.36;

const span = (mask: Uint8Array, w: number, y: number): [number, number] => {
  const row = mask.subarray(y * w, (y + 1) * w);
  return [row.indexOf(1), row.lastIndexOf(1)];
};

/** Read the body's proportions off its silhouette. Null when the background is
 * too busy to tell, or the shape is not a person standing in full view. */
export function readBody(p: Pixels): Body | null {
  const { width: w, height: h } = p;
  if (plainness(p) < 0.8) return null;
  const mask = mainBlob(floodSubject(p, 24, 7), w, h);
  const box = boundsOf(mask, w, 0);
  const shape = box.w / box.h;
  if (box.h < h * 0.45 || shape < 0.14 || shape > 0.62) return null;

  const row = (f: number) => Math.min(h - 1, Math.round(box.y + box.h * f));
  const widthAt = (f: number) => {
    const [a, b] = span(mask, w, row(f));
    return b - a + 1;
  };
  const [headL, headR] = span(mask, w, row(0.08));
  const mid = (headL + headR) / 2;
  const headW = headR - headL + 1;
  const shoulder = Math.max(widthAt(0.22), widthAt(0.24), widthAt(0.26));
  if (shoulder < headW * 1.15) return null;

  // Head, hair and neck: colors seen in the head but not in the clothes below,
  // near the head. Hair that falls over the shoulders counts too.
  const ycc = toYcc(p);
  const collect = (f0: number, f1: number, half: number) => {
    const at: number[] = [];
    for (let y = row(f0); y < row(f1); y++) {
      for (let x = Math.round(mid - half); x <= mid + half; x++) {
        const i = y * w + x;
        if (mask[i]) at.push(ycc[i * 3], ycc[i * 3 + 1], ycc[i * 3 + 2]);
      }
    }
    return kmeans(Float32Array.from(at), 5);
  };
  const face = collect(0.01, 0.13, headW / 2);
  const cloth = collect(0.23, 0.34, headW / 2);
  const raw = new Float32Array(w * h);
  for (let y = box.y; y < row(0.25); y++) {
    const f = (y - box.y) / box.h;
    // Everything down to the chin; below it, only what looks like the head,
    // in a window that narrows as it goes down.
    const half = headW * (f < 0.13 ? 0.9 : 0.72);
    for (let x = Math.max(0, Math.round(mid - half)); x <= Math.min(w - 1, mid + half); x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      if (f < 0.13) raw[i] = 1;
      else {
        const near = (set: Vec[]) => Math.sqrt(cloudGap(ycc, i * 3, set[nearest(ycc, i * 3, set)]));
        raw[i] = +(near(face) < near(cloth));
      }
    }
  }
  const soft = blur(raw, w, h, 1);
  const top = (x: number) => {
    let y = row(0.12);
    while (y < h - 1 && !mask[y * w + Math.round(x)]) y++;
    return y;
  };
  const waist = widthAt(0.4);
  return {
    centerX: mid / w,
    neckY: (box.y + box.h * 0.168) / h,
    shoulderY: (top(mid - shoulder * SLOPE_AT) + top(mid + shoulder * SLOPE_AT)) / 2 / h,
    shoulderWidth: shoulder / w,
    waistY: (box.y + box.h * 0.385) / h,
    // Hanging arms are part of the silhouette at the waist.
    waistWidth: Math.min(waist, shoulder * 0.74) / w,
    height: box.h / h,
    head: Uint8ClampedArray.from(soft, (s) => Math.max(0, s * 1.6 - 0.6) * 255),
  };
}
