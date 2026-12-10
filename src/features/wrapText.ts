// Wrap text, the text part: no `obsidian` imports, tested outside Obsidian
// (test/wrap-text.mjs). See wrap.ts for the commands.

/** What goes before and after the wrapped text. */
export interface Wrapper {
  open: string;
  close: string;
}

/** The built-in Wrap in quotes. */
export const QUOTES: Wrapper = { open: "\"", close: "\"" };

/** A line's leading Markdown: indent, quote marks, bullet or number, checkbox, heading marks. */
const MARKER = /^[ \t]*(?:>[ \t]?)*(?:(?:[-*+]|\d+[.)])[ \t]+(?:\[.\][ \t]+)?|#{1,6}[ \t]+)?/;

/**
 * Where a line's text starts and ends: after its indent and Markdown
 * markers (bullet, number, checkbox, > quote, # heading), before trailing
 * spaces. Null for a line with no text.
 */
export function lineBody(line: string): [number, number] | null {
  const start = line.match(MARKER)?.[0].length ?? 0;
  const end = line.replace(/[ \t]+$/, "").length;
  return end > start ? [start, end] : null;
}

const PAIRS: Record<string, string> = { "(": ")", "[": "]", "{": "}", "<": ">", "“": "”", "‘": "’", "«": "»", "‹": "›", "「": "」", "『": "』" };

/** The closing text for an opening text: brackets mirrored ( [[ → ]] ), anything else the same ( ** → ** ). */
export function closingFor(open: string): string {
  const chars = Array.from(open);
  if (chars.length > 0 && chars.every((c) => c in PAIRS)) return chars.reverse().map((c) => PAIRS[c]).join("");
  return open;
}

/** How a wrapper shows in its command name: `*` or `(…)`. */
export function wrapperName(w: Wrapper): string {
  return w.close === w.open ? w.open : `${w.open}…${w.close}`;
}

/** A command id that stays the same as long as the wrapper does, so its hotkey stays. */
export function wrapperId(w: Wrapper): string {
  const hex = (s: string) => Array.from(s).map((c) => c.codePointAt(0)!.toString(16)).join(".");
  return `wrap-custom-${hex(w.open)}-${hex(w.close)}`;
}

/** Saved wrappers, cleaned: no empty opening text, no repeats. */
export function cleanWrappers(list: unknown): Wrapper[] {
  if (!Array.isArray(list)) return [];
  const out: Wrapper[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const open = typeof item?.open === "string" ? item.open : "";
    if (open === "") continue;
    const close = typeof item?.close === "string" && item.close !== "" ? item.close : closingFor(open);
    const w = { open, close };
    const id = wrapperId(w);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(w);
  }
  return out;
}
