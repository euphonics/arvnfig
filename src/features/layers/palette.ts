// Layer colors: Arvnfig's own set, minus any too close to colors the theme
// or Arvnfig already use (accent, links, tags, highlight, thread color) and
// colors you list. Pure, so the tests can run it without Obsidian.

/** Colors that read well on a dark background. */
export const DARK_COLORS = ["#e5786d", "#f0a35e", "#e8c95d", "#9bcf6a", "#5fc9a0", "#5bbfd6", "#6f9fe8", "#a98be8", "#d987d9", "#e88aa8", "#c4ad7f", "#8fb8a4"];
/** The same hues, darker, for a light background. */
export const LIGHT_COLORS = ["#c0392b", "#c25400", "#93770a", "#4d8a1f", "#16876a", "#1f7a99", "#2e5fb8", "#6c46b8", "#a33ea3", "#b8456b", "#7d6b3d", "#4f7a66"];

type Rgb = [number, number, number];

/** "#abc", "#aabbcc", "rgb(1, 2, 3)" or "rgba(…)" as red, green, blue; null for anything else. */
export function parseColor(text: string): Rgb | null {
  const t = text.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(t);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16)) as Rgb;
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(t);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as Rgb;
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(t);
  if (m) {
    // Nearly see-through (a highlight's background) doesn't count.
    const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    if (a < 0.15) return null;
    return [m[1], m[2], m[3]].map((v) => Math.round(parseFloat(v))) as Rgb;
  }
  return null;
}

function toLab([r, g, b]: Rgb): [number, number, number] {
  const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** How different two colors look (CIE76; under about 20 reads as the same color in running text). */
export function colorDistance(a: Rgb, b: Rgb): number {
  const [l1, a1, b1] = toLab(a);
  const [l2, a2, b2] = toLab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/** The colors in a list typed in settings: separated by commas or spaces. */
export function listedColors(text: string): string[] {
  return text.split(/[\s,;]+(?![^(]*\))/).map((s) => s.trim()).filter((s) => parseColor(s));
}

/**
 * The candidates far enough from every color to avoid, in order. When fewer
 * than `keep` are left, the ones farthest from the avoided colors fill in,
 * so layers still differ from each other.
 */
export function layerPalette(candidates: readonly string[], avoid: readonly string[], minDistance = 22, keep = 6): string[] {
  const bad = avoid.map(parseColor).filter((c): c is Rgb => c !== null);
  const scored = candidates.map((c) => {
    const rgb = parseColor(c);
    const d = rgb && bad.length ? Math.min(...bad.map((b) => colorDistance(rgb, b))) : Infinity;
    return { c, d };
  });
  const far = scored.filter((s) => s.d >= minDistance).map((s) => s.c);
  if (far.length >= keep) return far;
  const rest = scored.filter((s) => s.d < minDistance).sort((x, y) => y.d - x.d).map((s) => s.c);
  const fill = new Set(rest.slice(0, keep - far.length));
  return candidates.filter((c) => far.includes(c) || fill.has(c));
}
