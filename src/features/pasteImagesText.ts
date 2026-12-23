// Finding images written out as text (base64) in something pasted. No
// Obsidian imports, so it can be tested in Node.

export interface EncodedImage {
  extension: string;
  base64: string;
  /** The text it came from, put back if the image can't be saved. */
  raw: string;
}

const EXTENSIONS: Record<string, string> = {
  png: "png", "x-png": "png", jpeg: "jpg", jpg: "jpg", pjpeg: "jpg", gif: "gif", webp: "webp", bmp: "bmp", "svg+xml": "svg", avif: "avif",
};

/** How each kind of image starts in base64, for text without the data: part. */
const STARTS: [RegExp, string][] = [
  [/^iVBORw0KGgo/, "png"], [/^\/9j\//, "jpg"], [/^R0lGOD/, "gif"], [/^UklGR[\s\S]{5}XRUJQ/, "webp"],
];

const DATA = "data:image\\/[a-z0-9.+-]+(?:;[a-z0-9=_-]+)*;base64,[A-Za-z0-9+/=\\s%]+";
const MARKDOWN_OR_TAG = new RegExp(`!\\[[^\\]\\n]*\\]\\(\\s*<?(${DATA})>?(?:\\s*"[^"\\n]*")?\\s*\\)|<img\\b[^>]*?\\ssrc\\s*=\\s*(?:"(${DATA})"|'(${DATA})')[^>]*>`, "gi");

/** Where image n goes until its file is saved. .invalid is never a real site. */
export const placeholder = (n: number): string => `https://arvnfig.invalid/image-${n}`;
const PLACED = /!\[[^\]\n]*\]\(<?https:\/\/arvnfig\.invalid\/image-(\d+)>?(?:\s+"[^"\n]*")?\)/g;

/** A data: address as an image, or null if it isn't one Obsidian can show. */
export function parseDataUri(uri: string): EncodedImage | null {
  const m = /^\s*data:image\/([a-z0-9.+-]+)(?:;[a-z0-9=_-]+)*;base64,/i.exec(uri);
  if (!m) return null;
  const extension = EXTENSIONS[m[1].toLowerCase()];
  if (!extension) return null;
  let base64 = uri.slice(m[0].length);
  if (base64.includes("%")) { try { base64 = decodeURIComponent(base64); } catch { return null; } }
  base64 = base64.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  return { extension, base64, raw: uri };
}

/** Images in pasted plain text: Markdown or HTML images anywhere, or text that is nothing but one image. */
export function takeImages(text: string): { text: string; images: EncodedImage[] } {
  const images: EncodedImage[] = [];
  const add = (img: EncodedImage) => `![](${placeholder(images.push(img) - 1)})`;
  const whole = text.trim();
  if (/^data:image\//i.test(whole)) {
    const img = parseDataUri(whole);
    return img ? { text: add(img), images } : { text, images };
  }
  const start = STARTS.find(([re]) => re.test(whole));
  if (start && whole.length >= 80) {
    const base64 = whole.replace(/\s+/g, "");
    if (base64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return { text: add({ extension: start[1], base64, raw: text }), images };
  }
  // Text with code blocks may show such an image on purpose.
  if (!/data:image\//i.test(text) || /^\s*(?:```|~~~)/m.test(text)) return { text, images };
  const out = text.replace(MARKDOWN_OR_TAG, (all: string, a?: string, b?: string, c?: string) => {
    const img = parseDataUri(a ?? b ?? c ?? "");
    return img ? add({ ...img, raw: all }) : all;
  });
  return { text: out, images };
}

/** The text with each placeholder image replaced by the embed of its file. */
export function placeImages(text: string, embeds: string[]): string {
  return text.replace(PLACED, (all: string, n: string) => embeds[Number(n)] ?? all);
}
