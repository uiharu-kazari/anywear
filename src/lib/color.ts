// Color match: plain color rules, no AI. Compares a garment's main colors with
// the user's skin tone (picked with the eyedropper) and, when there is one,
// today's palette from the skin brief.

export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  // Every hex here comes from toHex() or a brief swatch that was checked on parse.
  /* istanbul ignore if -- @preserve */
  if (!m) return [128, 128, 128];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

/** HSL: hue 0-360, saturation and lightness 0-1. */
export function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

/** CIE Lab (D65), for distances that match how different colors look. */
export function rgbToLab([r, g, b]: Rgb): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = rgbToLab(hexToRgb(a));
  const [l2, a2, b2] = rgbToLab(hexToRgb(b));
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

export type Undertone = 'warm' | 'cool' | 'neutral';

/** A rough undertone from one skin sample: the hue angle in Lab space. Skin
 * leaning yellow reads warm, leaning pink reads cool. */
export function undertoneOf(skinHex: string): Undertone {
  const [, a, b] = rgbToLab(hexToRgb(skinHex));
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  if (hue >= 60) return 'warm';
  if (hue <= 45) return 'cool';
  return 'neutral';
}

export type ColorFamily = 'neutral' | 'warm' | 'cool';

export function familyOf(hex: string): ColorFamily {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  if (s < 0.18 || l < 0.12 || l > 0.92) return 'neutral';
  if (h < 75 || h >= 330) return 'warm';
  if (h >= 150 && h < 300) return 'cool';
  // Yellow-greens and magentas sit between; call them by their nearer side.
  return h < 150 ? 'warm' : 'cool';
}

export interface PaletteColor {
  hex: string;
  name: string;
}

export interface ColorMatch {
  verdict: 'good' | 'okay' | 'tricky';
  notes: string[];
}

/**
 * Judge a garment's colors against a skin tone and (optionally) today's
 * palette. `colors` are the garment's main colors with their share of it.
 */
export function matchColors(opts: {
  colors: { hex: string; share: number }[];
  skinHex: string | null;
  nearFace: boolean;
  palette?: { wear: PaletteColor[]; avoid: PaletteColor[] } | null;
}): ColorMatch {
  const { colors, skinHex, nearFace, palette } = opts;
  const notes: string[] = [];
  let score = 0;
  const main = colors[0];
  // dominantColors() always finds at least one color.
  /* istanbul ignore if -- @preserve */
  if (!main) return { verdict: 'okay', notes: ['No clear colors found in this piece.'] };

  if (skinHex) {
    const tone = undertoneOf(skinHex);
    for (const c of colors) {
      const fam = familyOf(c.hex);
      if (fam === 'neutral') score += 0.5 * c.share;
      else if (tone === 'neutral' || fam === tone) score += c.share;
      else score -= c.share;
    }
    const fam = familyOf(main.hex);
    if (fam === 'neutral') notes.push('Its main color is a neutral, which suits almost any skin tone.');
    else if (tone === 'neutral') notes.push(`Your skin reads neutral, so ${fam} colors like this one work for you.`);
    else if (fam === tone) notes.push(`Its main color is ${fam}, in line with your ${tone} undertone.`);
    else notes.push(`Its main color is ${fam}, while your skin reads ${tone}; keep it away from your face or add a ${tone} accent.`);

    if (nearFace) {
      const [ls] = rgbToLab(hexToRgb(skinHex));
      const [lc] = rgbToLab(hexToRgb(main.hex));
      if (Math.abs(ls - lc) < 10) {
        score -= 0.3;
        notes.push('It is very close to your skin’s lightness, which can wash you out near the face.');
      } else if (Math.abs(ls - lc) > 45) {
        notes.push('It contrasts strongly with your skin, so it will stand out.');
      }
    }
  } else {
    notes.push('Pick your skin tone with the eyedropper for a personal match.');
  }

  if (palette) {
    const near = (list: PaletteColor[]) => list.find((p) => deltaE(p.hex, main.hex) < 20);
    const wear = near(palette.wear);
    const avoid = near(palette.avoid);
    if (avoid) {
      score -= 0.6;
      notes.push(`Close to ${avoid.name}, which today’s brief says to avoid.`);
    } else if (wear) {
      score += 0.4;
      notes.push(`Close to ${wear.name} from today’s palette.`);
    }
  }

  const verdict = score >= 0.45 ? 'good' : score >= -0.1 ? 'okay' : 'tricky';
  return { verdict, notes };
}
