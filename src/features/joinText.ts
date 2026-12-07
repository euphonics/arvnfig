// Join lines, the text part: no `obsidian` imports, tested outside Obsidian
// (test/join-lines.mjs). See joinLines.ts for the command.

export interface JoinOptions {
  /** What goes between joined lines: a space, or nothing (for languages written without spaces). */
  joiner: " " | "";
  /** Take list bullets, numbers, checkboxes, quote marks and heading marks off the lines joined onto the first. */
  stripMarkers: boolean;
}

export const DEFAULT_JOIN: JoinOptions = { joiner: " ", stripMarkers: true };

/** A line's leading Markdown: indent, quote marks, bullet or number, checkbox, heading marks. */
const MARKER = /^[ \t]*(?:>[ \t]?)*(?:(?:[-*+]|\d+[.)])[ \t]+(?:\[.\][ \t]+)?|#{1,6}[ \t]+)?/;

/**
 * `lines` as one line. Blank lines go; each line break, with the spaces
 * around it, becomes the joiner. The first line keeps its indent and
 * markers; the others lose theirs if `stripMarkers`.
 */
export function joinText(lines: readonly string[], opts: JoinOptions = DEFAULT_JOIN): string {
  const kept = lines.filter((l) => l.trim() !== "");
  if (kept.length === 0) return "";
  const [first, ...rest] = kept;
  const parts = [first.replace(/[ \t]+$/, "")];
  for (const line of rest) {
    const body = (opts.stripMarkers ? line.replace(MARKER, "") : line).trim();
    if (body !== "") parts.push(body);
  }
  return parts.join(opts.joiner);
}

/** The line range [first, last] (0-based) of the paragraph around `line`: the non-blank lines next to it. */
export function paragraphAround(lines: readonly string[], line: number): [number, number] | null {
  if (lines[line] === undefined || lines[line].trim() === "") return null;
  let a = line;
  let b = line;
  while (a > 0 && lines[a - 1].trim() !== "") a--;
  while (b < lines.length - 1 && lines[b + 1].trim() !== "") b++;
  return [a, b];
}

/**
 * The lines to join for a cursor with nothing selected: its paragraph, or,
 * if that's one line, the line and the next non-blank line.
 */
export function linesForCursor(lines: readonly string[], line: number): [number, number] | null {
  const para = paragraphAround(lines, line);
  if (!para) return null;
  if (para[0] !== para[1]) return para;
  let next = line + 1;
  while (next < lines.length && lines[next].trim() === "") next++;
  return next < lines.length ? [line, next] : null;
}
