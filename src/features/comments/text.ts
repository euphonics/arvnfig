// Line comments: the rules for where a comment starts, what hiding one
// removes, and the note's show/hide property. Pure, so the tests can run
// it without Obsidian.

export const DEFAULT_COMMENT_MARKER = "//";
export const DEFAULT_COMMENT_PROPERTY = "show_arvnfig_comments";

/** Where the `code` spans of a line are. */
function codeSpans(line: string): [number, number][] {
  const out: [number, number][] = [];
  const ticks = /`+/g;
  let open: RegExpExecArray | null = null;
  for (let m = ticks.exec(line); m; m = ticks.exec(line)) {
    if (!open) open = m;
    else if (m[0].length === open[0].length) {
      out.push([open.index, m.index + m[0].length]);
      open = null;
    }
  }
  return out;
}

/**
 * Where the comment starts in `line`, or -1. The marker counts at the
 * line's start or after a space or tab, so "https://" and "a//b" aren't
 * comments, and not inside `code`.
 */
export function commentStart(line: string, marker: string): number {
  if (!marker) return -1;
  let code: [number, number][] | null = null;
  for (let i = line.indexOf(marker); i >= 0; i = line.indexOf(marker, i + 1)) {
    if (i !== 0 && !/\s/.test(line[i - 1])) continue;
    if (line.includes("`")) {
      code ??= codeSpans(line);
      if (code.some(([a, b]) => i >= a && i < b)) continue;
    }
    return i;
  }
  return -1;
}

/** A comment on one line, as offsets in the line. */
export interface LineComment {
  /** Where the marker is. */
  at: number;
  /** Where hiding starts: the marker, or the spaces before it. */
  hideFrom: number;
  /** Only spaces come before the marker: hiding takes the whole line. */
  whole: boolean;
}

export function lineComment(line: string, marker: string): LineComment | null {
  const at = commentStart(line, marker);
  if (at < 0) return null;
  const before = line.slice(0, at);
  const whole = before.trim() === "";
  return { at, hideFrom: whole ? 0 : before.trimEnd().length, whole };
}

/** The marker as typed in settings: trimmed, or the default when empty. */
export function cleanMarker(text: unknown): string {
  return typeof text === "string" && text.trim() ? text.trim() : DEFAULT_COMMENT_MARKER;
}

/** A property's value as true, false, or null when it isn't a yes or no. */
export function propertyFlag(value: unknown): boolean | null {
  if (value === true || value === false) return value;
  if (typeof value !== "string") return null;
  const v = value.trim().replace(/^["']|["']$/g, "").toLowerCase();
  if (v === "true" || v === "yes" || v === "on") return true;
  if (v === "false" || v === "no" || v === "off") return false;
  return null;
}

/**
 * The property's value in a note's opening properties, read line by line
 * until the closing ---. `lines` yields the note's lines from the top.
 * Returns the flag and how many lines the properties take (0 when none).
 */
export function readShowProperty(lines: Iterable<string>, property: string, maxLines = 500): { flag: boolean | null; lines: number } {
  let n = 0;
  let flag: boolean | null = null;
  const key = property.trim();
  for (const line of lines) {
    n++;
    if (n === 1) { if (line !== "---") return { flag: null, lines: 0 }; continue; }
    if (line === "---" || line === "...") return { flag, lines: n };
    if (n > maxLines) break;
    const colon = line.indexOf(":");
    if (colon > 0 && line.slice(0, colon).trim().replace(/^["']|["']$/g, "") === key) flag = propertyFlag(line.slice(colon + 1));
  }
  // Never closed: not properties.
  return { flag: null, lines: 0 };
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Some text without its comments, outside code blocks and properties. A whole-line comment takes its line. */
export function stripComments(text: string, marker: string): string {
  if (!marker || !text.includes(marker)) return text;
  const out: string[] = [];
  let fence: string | null = null;
  let inFront = false;
  text.split("\n").forEach((line, i) => {
    if (i === 0 && line === "---") { inFront = true; out.push(line); return; }
    if (inFront) { if (line === "---" || line === "...") inFront = false; out.push(line); return; }
    const m = FENCE.exec(line);
    if (m && fence === null) fence = m[1][0];
    else if (m && fence !== null && m[1][0] === fence) fence = null;
    else if (fence === null) {
      const c = lineComment(line, marker);
      if (c?.whole) return;
      if (c) { out.push(line.slice(0, c.hideFrom)); return; }
    }
    out.push(line);
  });
  return out.join("\n");
}
