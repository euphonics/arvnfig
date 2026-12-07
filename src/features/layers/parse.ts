// Layers: finding [= name]…[/=] (or the older [l name]…[/l]) in text. Pure (no Obsidian imports), so it can
// be tested on its own and used by the editor, reading view and copy.

import { StateField, type EditorState, type Text } from "@codemirror/state";
import { inCodeOrFrontmatter, noteEdit } from "../regions";

/** An opening [= name] or a closing [/=] tag. `name` is "" for a closing tag. */
export interface LayerToken { from: number; to: number; name: string }

/** A layer: from its opening tag to its closing tag. */
export interface LayerSpan {
  name: string;
  /** Start of the opening tag. */
  from: number;
  /** End of the opening tag. */
  openTo: number;
  /** Start of the closing tag. */
  closeFrom: number;
  /** End of the closing tag. */
  to: number;
}

export interface ParsedLayers {
  tokens: readonly LayerToken[];
  /** Sorted by start; a layer inside another comes after it. */
  spans: readonly LayerSpan[];
  /** Tags without a partner. They're shown as they are. */
  stray: readonly LayerToken[];
}

/**
 * A layer tag: [= name] and [/=]. The older [l name] and [/l] still count, so
 * notes written before the change keep working. Both have 3 characters before
 * the name, so an opening tag's name runs from `from + 3` to `to - 1`.
 */
export const TAG_SOURCE = String.raw`\[(?:[lL]|=) ([^\]\n]*[^\]\s][^\]\n]*)\]|\[\/(?:[lL]|=)\]`;
const TAG = new RegExp(TAG_SOURCE, "g");

/** Where the `code` spans of a line are, so tags inside them don't count. */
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

/** The tags on one line of text that starts at `offset`. */
export function scanLine(line: string, offset: number): LayerToken[] {
  if (!line.includes("[")) return [];
  const code = line.includes("`") ? codeSpans(line) : [];
  const out: LayerToken[] = [];
  TAG.lastIndex = 0;
  for (let m = TAG.exec(line); m; m = TAG.exec(line)) {
    const at = m.index;
    if (code.some(([a, b]) => at >= a && at < b)) continue;
    out.push({ from: offset + at, to: offset + at + m[0].length, name: m[1]?.trim() ?? "" });
  }
  return out;
}

/** Pair opening and closing tags. A closing tag ends the innermost open layer. */
export function pairTokens(tokens: readonly LayerToken[]): ParsedLayers {
  const spans: LayerSpan[] = [];
  const stray: LayerToken[] = [];
  const stack: LayerToken[] = [];
  for (const t of tokens) {
    if (t.name !== "") { stack.push(t); continue; }
    const open = stack.pop();
    if (!open) { stray.push(t); continue; }
    spans.push({ name: open.name, from: open.from, openTo: open.to, closeFrom: t.from, to: t.to });
  }
  stray.push(...stack);
  spans.sort((a, b) => a.from - b.from || b.to - a.to);
  stray.sort((a, b) => a.from - b.from);
  return { tokens, spans, stray };
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Every tag in some text, outside code blocks and properties. */
export function scanText(text: string): LayerToken[] {
  const out: LayerToken[] = [];
  let pos = 0;
  let fence: string | null = null;
  let inFront = false;
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (i === 0 && line === "---") inFront = true;
    else if (inFront) { if (line === "---" || line === "...") inFront = false; }
    else {
      const m = FENCE.exec(line);
      if (m && fence === null) fence = m[1][0];
      else if (m && fence !== null && m[1][0] === fence) fence = null;
      else if (fence === null) out.push(...scanLine(line, pos));
    }
    pos += line.length + 1;
  });
  return out;
}

export const parseText = (text: string): ParsedLayers => pairTokens(scanText(text));

/** The names of the layers in some text, in the order they first appear. */
export function layerNames(parsed: ParsedLayers): string[] {
  const seen = new Set<string>();
  for (const s of parsed.spans) seen.add(s.name);
  // A layer that's only half written still shows in the panel.
  for (const t of parsed.stray) if (t.name) seen.add(t.name);
  const first = new Map<string, number>();
  for (const t of parsed.tokens) if (t.name && !first.has(t.name)) first.set(t.name, t.from);
  return [...seen].sort((a, b) => (first.get(a) ?? 0) - (first.get(b) ?? 0));
}

/**
 * The text as it reads with some layers hidden: hidden layers taken out, and
 * the tags of the others removed. Tags without a partner are removed too.
 */
export function applyLayers(text: string, isHidden: (name: string) => boolean): string {
  const parsed = parseText(text);
  if (parsed.tokens.length === 0) return text;
  const cuts: [number, number][] = [];
  let skipUntil = -1;
  for (const s of parsed.spans) {
    if (s.from < skipUntil) continue;
    if (isHidden(s.name)) { cuts.push([s.from, s.to]); skipUntil = s.to; continue; }
    cuts.push([s.from, s.openTo], [s.closeFrom, s.to]);
  }
  for (const t of parsed.stray) if (t.from >= skipUntil || !cuts.some(([a, b]) => t.from >= a && t.to <= b)) cuts.push([t.from, t.to]);
  cuts.sort((a, b) => a[0] - b[0]);
  let out = "";
  let at = 0;
  for (const [a, b] of cuts) {
    if (b <= at) continue;
    out += text.slice(at, Math.max(at, a));
    at = Math.max(at, b);
  }
  return out + text.slice(at);
}

/** Lines that change which lines are code or properties. */
const STRUCTURAL = (line: string, n: number) => n === 1 || FENCE.test(line) || line === "---" || line === "...";

function scanDoc(doc: Text): LayerToken[] {
  const out: LayerToken[] = [];
  let n = 0;
  let pos = 0;
  for (const line of doc.iterLines()) {
    n++;
    if (line.includes("[") && !inCodeOrFrontmatter(doc, n)) out.push(...scanLine(line, pos));
    pos += line.length + 1;
  }
  return out;
}

/**
 * The layers in an editor. An edit only rescans the lines it touches; an
 * edit to a code fence or the properties rescans the note.
 */
export const layerState = StateField.define<ParsedLayers>({
  create: (state: EditorState) => pairTokens(scanDoc(state.doc)),
  update(value, tr) {
    if (!tr.docChanged) return value;
    noteEdit(tr);
    const oldDoc = tr.startState.doc;
    const doc = tr.state.doc;
    // Lines touched by the edit, in the new note.
    const touched: [number, number][] = [];
    let full = false;
    tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      if (full) return;
      for (let n = oldDoc.lineAt(fromA).number, last = oldDoc.lineAt(toA).number; n <= last; n++) {
        if (STRUCTURAL(oldDoc.line(n).text, n)) { full = true; return; }
      }
      const first = doc.lineAt(fromB);
      const last = doc.lineAt(toB);
      for (let n = first.number; n <= last.number; n++) {
        if (STRUCTURAL(doc.line(n).text, n)) { full = true; return; }
      }
      touched.push([first.from, last.to]);
    });
    if (full) return pairTokens(scanDoc(doc));
    // No tags before, and none typed: nothing to do (the usual keystroke).
    if (value.tokens.length === 0 && touched.every(([a, b]) => !doc.sliceString(a, b).includes("["))) return value;
    const inTouched = (p: number) => touched.some(([a, b]) => p >= a && p <= b);
    const kept: LayerToken[] = [];
    for (const t of value.tokens) {
      const from = tr.changes.mapPos(t.from, 1);
      if (inTouched(from)) continue;
      kept.push({ from, to: tr.changes.mapPos(t.to, -1), name: t.name });
    }
    for (const [a, b] of touched) {
      let pos = a;
      while (pos <= b) {
        const line = doc.lineAt(pos);
        if (!inCodeOrFrontmatter(doc, line.number)) kept.push(...scanLine(line.text, line.from));
        pos = line.to + 1;
      }
    }
    kept.sort((x, y) => x.from - y.from);
    // A touched range can be listed twice (several changes on one line).
    const tokens = kept.filter((t, i) => i === 0 || t.from !== kept[i - 1].from);
    return pairTokens(tokens);
  },
});
