// Turn Markdown into clean text: what it says, without the markup. Keeps the
// note's own lines, blank lines and indents. Used by the copy commands (see
// copyText.ts).
// Pure: no Obsidian imports, so it can be tested on its own.

/**
 * What clean text removes. Each switch is on (true) to remove that markup, off
 * to keep it as typed.
 */
export interface CleanOptions {
  /** **bold** and __bold__ markers */
  bold: boolean;
  /** *italic* and _italic_ markers */
  italic: boolean;
  /** ~~strikethrough~~ markers */
  strikethrough: boolean;
  /** ==highlight== markers */
  highlight: boolean;
  /** `code` backticks */
  inlineCode: boolean;
  /** ``` fences around code blocks (the code itself always stays) */
  codeFences: boolean;
  /** # heading markers */
  headings: boolean;
  /** [[wikilinks]] and ![[embeds]]: keep the alias or note name */
  wikilinks: boolean;
  /** [text](url): "text", "text (url)", or keep as written */
  links: "text" | "text-url" | "keep";
  /** - * + bullets */
  bullets: boolean;
  /** 1. 2. numbers */
  numbers: boolean;
  /** [ ] [x] checkboxes */
  checkboxes: boolean;
  /** > quote marks */
  quotes: boolean;
  /** [!note] callout types (the title stays) */
  callouts: boolean;
  /** Tables: cells separated by tabs (off: keep the | pipes) */
  tables: boolean;
  /** --- horizontal rules */
  rules: boolean;
  /** %%comments%% and <!-- comments --> (removed with their text) */
  comments: boolean;
  /** [^1] footnote numbers and markers */
  footnotes: boolean;
  /** $ and $$ around math */
  math: boolean;
  /** #tags: keep, remove the #, or remove the whole tag */
  tags: "keep" | "hash" | "remove";
}

export const DEFAULT_CLEAN: CleanOptions = {
  bold: true, italic: true, strikethrough: true, highlight: true, inlineCode: true, codeFences: true,
  headings: true, wikilinks: true, links: "text", bullets: true, numbers: false, checkboxes: true,
  quotes: true, callouts: true, tables: true, rules: true, comments: true, footnotes: true, math: true,
  tags: "keep",
};

/**
 * Stands for a removed comment or image, so a line that held nothing else goes
 * too. Not a real character, so notes don't have it.
 */
const REMOVED = "\uFDD0";

/** Quote marks, indent and list markers that can come before a code fence. */
const CONTAINER = /^(?:[ \t]*>)*[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*/;
const FENCE = /^(`{3,}(?!.*`)|~{3,})/;
const QUOTE = /^ {0,3}>[ \t]?/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const HEADING = /^ {0,3}#{1,6}(?:[ \t]+|$)/;
const LIST = /^([ \t]*)([-*+]|\d+[.)])(?:[ \t]+|$)(?:(\[.\])(?:[ \t]+|$))?/;
const TABLE_RULE = /^[ \t]*(?:\|[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?|:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?)[ \t]*$/;
const TABLE_ROW = /^[ \t]*\|.*\|[ \t]*$/;
const LINK_TARGET = /^ {0,3}\[([^\]^][^\]]*)\]:[ \t]*(?:<[^>]*>|\S+)(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/;
const BLOCK_ID = /(?:^|[ \t]+)\^[A-Za-z0-9-]+[ \t]*$/;

/** The fence that opens a code block on this line, if any. */
export function openingFence(line: string): { fence: string; prefix: string } | null {
  const prefix = CONTAINER.exec(line)?.[0] ?? "";
  const fence = FENCE.exec(line.slice(prefix.length))?.[1];
  return fence ? { fence, prefix } : null;
}

/** True if this line closes the code block that `fence` opened. */
export function closesFence(line: string, fence: string): boolean {
  const text = line.replace(/^(?:[ \t]*>)*/, "").trim();
  return text.length >= fence.length && text === fence[0].repeat(text.length);
}

interface Line { text: string; code: boolean }

/** Split into lines, take out code fences and comments, and mark the code. */
function splitLines(md: string, opts: CleanOptions): Line[] {
  const out: Line[] = [];
  let text = "";
  let i = 0;
  let lineStart = true;
  const lineAt = (pos: number) => {
    const end = md.indexOf("\n", pos);
    return md.slice(pos, end < 0 ? md.length : end);
  };
  while (i < md.length) {
    if (lineStart) {
      lineStart = false;
      const open = openingFence(lineAt(i));
      if (open) {
        const quotes = (open.prefix.match(/>/g) ?? []).length;
        const indent = open.prefix.replace(/^.*>[ \t]?/, "").length;
        const inner = new RegExp(`^(?:[ \\t]*>[ \\t]?){0,${quotes}}[ \\t]{0,${indent}}`);
        if (!opts.codeFences) out.push({ text: lineAt(i), code: true });
        i += lineAt(i).length + 1;
        let closing: string | null = null;
        while (i < md.length) {
          const line = lineAt(i);
          i += line.length + 1;
          if (closesFence(line, open.fence)) { closing = line; break; }
          out.push({ text: opts.codeFences ? line.replace(inner, "") : line, code: true });
        }
        out.push(!opts.codeFences && closing !== null ? { text: closing, code: true } : { text: REMOVED, code: false });
        // A line break after the closing fence starts one more line.
        if (i > md.length) return out;
        lineStart = true;
        continue;
      }
    }
    const c = md[i];
    if (c === "\n") {
      out.push({ text, code: false });
      text = "";
      lineStart = true;
      i++;
      continue;
    }
    if (c === "\\") { text += md.slice(i, i + 2 - (md[i + 1] === "\n" ? 1 : 0)); i += md[i + 1] === "\n" ? 1 : 2; continue; }
    if (c === "`") {
      const run = /^`+/.exec(md.slice(i, i + 100))?.[0] ?? "`";
      const span = codeSpan(lineAt(i), 0, run);
      const taken = span ? span.end : run.length;
      text += md.slice(i, i + taken);
      i += taken;
      continue;
    }
    // Comments can run over several lines. Unclosed ones stay, so no text is lost.
    const [open, close] = md.startsWith("%%", i) ? ["%%", "%%"] : md.startsWith("<!--", i) ? ["<!--", "-->"] : ["", ""];
    const end = open && opts.comments ? md.indexOf(close, i + open.length) : -1;
    if (end >= 0) {
      text += REMOVED;
      i = end + close.length;
      continue;
    }
    text += c;
    i++;
  }
  out.push({ text, code: false });
  return out;
}

/** The code span that `run` (its backticks) starts at `i`, if it's closed. */
function codeSpan(s: string, i: number, run: string): { text: string; end: number } | null {
  const ticks = /`+/g;
  ticks.lastIndex = i + run.length;
  for (let m = ticks.exec(s); m; m = ticks.exec(s)) {
    if (m[0].length !== run.length) continue;
    const text = s.slice(i + run.length, m.index).replace(/\n/g, " ");
    const padded = text.startsWith(" ") && text.endsWith(" ") && text.trim() !== "";
    return { text: padded ? text.slice(1, -1) : text, end: m.index + run.length };
  }
  return null;
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00A0", mdash: "—", ndash: "–", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", copy: "©", trade: "™", times: "×", bull: "•",
};

/** How Obsidian shows a link without an alias: "Note#Heading" is "Note > Heading". */
export function linkText(target: string): string {
  return target.split("#").map((s) => s.trim()).filter(Boolean).join(" > ");
}

const ATTACHMENT = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp|3gp|flac|m4a|mp3|ogg|opus|wav|webm|mkv|mov|mp4|ogv|pdf)$/i;
const IMAGE_SIZE = /^\d+(?:x\d+)?$/;

/** What's left of an image or other attachment: its alt text, without a size. */
const altText = (alt: string) => alt.split("|").filter((s) => !IMAGE_SIZE.test(s.trim())).join("|").trim();

/** End of the bracketed text that starts at `i`, just after its "]", or -1. */
function closeBracket(s: string, i: number): number {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "`") {
      const run = /^`+/.exec(s.slice(j))?.[0] ?? "`";
      j = (codeSpan(s, j, run)?.end ?? j + run.length) - 1;
      continue;
    }
    if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return j + 1;
  }
  return -1;
}

/** End of a link's "(target "title")" that starts at `i`, or -1. */
function closeTarget(s: string, i: number): number {
  const m = /^\([ \t\n]*(?:<[^<>\n]*>|((?:\\.|[^\s\\()]|\((?:\\.|[^\s\\()]|\([^\s()]*\))*\))*))(?:[ \t\n]+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\)))?[ \t\n]*\)/.exec(s.slice(i));
  return m ? i + m[0].length : -1;
}

/** The URL in a link's "(url "title")", without its title or <>. */
function linkUrl(target: string): string {
  const t = target.trim();
  const url = t.startsWith("<") ? t.slice(1, t.indexOf(">")) : t.split(/[ \t\n]+/)[0];
  try { return decodeURI(url); } catch { return url; }
}

type Token =
  | { text: string }
  | { mark: string; left: number; size: number; open: boolean; close: boolean; kept?: number; pos: number };

/** A pair of inline marks, such as == and ==, as [start, end) offsets. */
export interface MarkPair { open: [number, number]; close: [number, number] }

/**
 * Take the markup out of a paragraph, heading or table cell. `targets` are the
 * labels of reference links ([label]: url) in lower case. `found` collects
 * where the pairs of marks are (not those inside link text).
 */
export function cleanInline(
  s: string,
  targets: ReadonlySet<string> = new Set(),
  opts: CleanOptions = DEFAULT_CLEAN,
  found?: MarkPair[],
): string {
  const tokens: Token[] = [];
  const add = (text: string) => {
    const last = tokens[tokens.length - 1];
    if (last && "text" in last) last.text += text;
    else tokens.push({ text });
  };
  const inner = (text: string) => cleanInline(text, targets, opts);
  let i = 0;
  /** Match at the current position, and move past it. */
  const eat = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = i;
    const m = re.exec(s);
    if (m) i += m[0].length;
    return m;
  };

  while (i < s.length) {
    const c = s[i];
    let m: RegExpExecArray | null;

    if (c === "\\") {
      if ((m = eat(/\\([!-/:-@[-`{-~])/y))) add(m[1]);
      else if (eat(/\\(?=\n)/y)) continue; // a line break
      else { add(c); i++; }
      continue;
    }
    if (c === "`") {
      const run = (eat(/`+/y) as RegExpExecArray)[0];
      const span = codeSpan(s, i - run.length, run);
      if (span) {
        found?.push({ open: [i - run.length, i], close: [span.end - run.length, span.end] });
        add(opts.inlineCode ? span.text : s.slice(i - run.length, span.end));
        i = span.end;
      }
      else add(run);
      continue;
    }
    if (c === "$" && (m = eat(/\$\$([^$]+)\$\$|\$(?![\s$])((?:\\.|[^$\\\n])*?(?:\\.|[^\s$\\]))\$(?!\d)/y))) {
      add(opts.math ? m[1] ?? m[2] : m[0]);
      continue;
    }
    if (c === "!" && (m = eat(/!\[\[([^[\]\n|]*)(?:\|([^[\]\n]*))?\]\]/y))) {
      const alias = altText(m[2] ?? "");
      const file = m[1].split("#")[0].trim();
      if (!opts.wikilinks) add(m[0]);
      else add(alias ? inner(alias) : ATTACHMENT.test(file) ? REMOVED : linkText(m[1]));
      continue;
    }
    if (c === "[" && (m = eat(/\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/y))) {
      const alias = (m[2] ?? "").trim();
      if (!opts.wikilinks) add(m[0]);
      else add(alias ? inner(alias) : linkText(m[1]));
      continue;
    }
    if (c === "[" && (m = eat(/\[\^[^\]\s]+\]/y))) { if (!opts.footnotes) add(m[0]); continue; } // a footnote number
    if (c === "^" && s[i + 1] === "[" && opts.footnotes) {
      const end = closeBracket(s, i + 1);
      if (end > 0) {
        add(`${i > 0 && !/\s/.test(s[i - 1]) ? " " : ""}(${inner(s.slice(i + 2, end - 1))})`);
        i = end;
        continue;
      }
    }
    if (c === "[" || (c === "!" && s[i + 1] === "[")) {
      const start = c === "!" ? i + 1 : i;
      const end = closeBracket(s, start);
      if (end > 0) {
        const label = s.slice(start + 1, end - 1);
        let after = s[end] === "(" ? closeTarget(s, end) : -1;
        if (after < 0) {
          const ref = /^\[([^\]]*)\]/.exec(s.slice(end));
          if (ref && targets.has((ref[1] || label).toLowerCase())) after = end + ref[0].length;
          else if (targets.has(label.toLowerCase())) after = end;
        }
        if (after > 0) {
          if (opts.links === "keep") add(s.slice(i, after));
          else if (c === "!") add(inner(altText(label)) || REMOVED);
          else {
            const url = opts.links === "text-url" && s[end] === "(" ? linkUrl(s.slice(end + 1, after - 1)) : "";
            add(url ? `${inner(label)} (${url})` : inner(label));
          }
          i = after;
          continue;
        }
      }
    }
    if (c === "<") {
      if ((m = eat(/<([a-z][a-z0-9+.-]+:[^\s<>]*|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/iy))) { add(m[1]); continue; }
      if (eat(/<br[ \t]*\/?>\n?/iy)) { add("\n"); continue; }
      if (eat(/<\/?[a-z][a-z0-9-]*(?:\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/iy)) continue;
    }
    if (c === "&" && (m = eat(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/iy))) {
      const code = m[1] ? Number(m[1]) : m[2] ? parseInt(m[2], 16) : 0;
      if (m[3]) add(ENTITIES[m[3]] ?? m[0]);
      else add(code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m[0]);
      continue;
    }
    // A bare URL is kept whole, so its _ and * aren't taken for markup.
    if (c === "h" && (i === 0 || !/\w/.test(s[i - 1])) && (m = eat(/https?:\/\/[^\s<>[\]|]*[^\s<>[\]|*_~=.,;:!?'")]/y))) {
      add(m[0]);
      continue;
    }
    if (c === "#" && opts.tags !== "keep" && (i === 0 || /\s/.test(s[i - 1]))
      && (m = eat(/#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/uy))) {
      if (opts.tags === "hash") add(m[1]);
      else {
        // A tag at the end of a line takes the space before it too.
        const last = tokens[tokens.length - 1];
        if ((i >= s.length || s[i] === "\n") && last && "text" in last) last.text = last.text.replace(/[ \t]+$/, "");
        add(REMOVED);
      }
      continue;
    }
    if ((m = eat(/\*+|_+|~~(?!~)|==(?!=)/y))) {
      const before = i === m[0].length ? "" : (/.$/su.exec(s.slice(0, i - m[0].length))?.[0] ?? "");
      const after = /^./su.exec(s.slice(i))?.[0] ?? "";
      const space = (x: string) => x === "" || /\s/.test(x);
      const punctuation = (x: string) => /[\p{P}\p{S}]/u.test(x);
      // The CommonMark rules for what can open and close emphasis.
      const left = !space(after) && (!punctuation(after) || space(before) || punctuation(before));
      const right = !space(before) && (!punctuation(before) || space(after) || punctuation(after));
      // Except that Obsidian lets * be next to anything but a space, e.g. **Note:**text.
      const mark = c;
      tokens.push({
        mark,
        pos: i - m[0].length,
        left: m[0].length,
        size: m[0].length,
        open: mark === "_" ? left && (!right || punctuation(before)) : !space(after),
        close: mark === "_" ? right && (!left || punctuation(after)) : !space(before),
      });
      continue;
    }
    add(c);
    i++;
  }

  // Pair up the marks, as CommonMark does. What isn't paired stays as text.
  for (let k = 0; k < tokens.length; k++) {
    const closer = tokens[k];
    if (!("mark" in closer) || !closer.close) continue;
    for (let j = k - 1; j >= 0 && closer.left > 0; j--) {
      const opener = tokens[j];
      if (!("mark" in opener) || opener.mark !== closer.mark || !opener.open || opener.left === 0) continue;
      const pair = closer.mark === "~" || closer.mark === "=";
      const oddMatch = !pair && (opener.close || closer.open) && (opener.size + closer.size) % 3 === 0
        && (opener.size % 3 !== 0 || closer.size % 3 !== 0);
      if (oddMatch) continue;
      const used = opener.left >= 2 && closer.left >= 2 ? 2 : 1;
      // An opener gives up its innermost marks, a closer its first.
      const closeAt = closer.pos + closer.size - closer.left;
      opener.left -= used;
      closer.left -= used;
      const openAt = opener.pos + opener.left;
      found?.push({ open: [openAt, openAt + used], close: [closeAt, closeAt + used] });
      // Kinds of markup the options keep are put back as typed.
      const keep = closer.mark === "~" ? !opts.strikethrough : closer.mark === "=" ? !opts.highlight
        : used === 2 ? !opts.bold : !opts.italic;
      if (keep) {
        opener.kept = (opener.kept ?? 0) + used;
        closer.kept = (closer.kept ?? 0) + used;
      }
      // Marks in between can't pair with anything outside.
      for (const t of tokens.slice(j + 1, k)) if ("mark" in t) t.open = t.close = false;
      j++; // the same opener may have marks left
    }
  }
  return tokens.map((t) => ("text" in t ? t.text : t.mark.repeat(t.left + (t.kept ?? 0)))).join("");
}

/**
 * A selection of part of one line, with the marks it needs to keep its look:
 * selecting the words of a ==highlight== (Live Preview hides the ==) gets
 * them back. `from` and `to` are offsets in the line. A selection that starts
 * or ends inside a mark is widened to take all of it.
 */
export function withMarks(line: string, from: number, to: number): { from: number; to: number; before: string; after: string } {
  const pairs: MarkPair[] = [];
  cleanInline(line, new Set(), DEFAULT_CLEAN, pairs);
  let a = from;
  let b = to;
  const inside = (p: number, [x, y]: [number, number]) => x < p && p < y;
  for (const { open, close } of pairs) {
    if (inside(a, open)) a = open[0];
    if (inside(a, close)) a = close[1];
    if (inside(b, open)) b = open[0];
    if (inside(b, close)) b = close[1];
  }
  const text = ([x, y]: [number, number]) => line.slice(x, y);
  // Outer marks first at the start, inner ones first at the end.
  const before = pairs
    .filter(({ open, close }) => open[1] <= a && a < close[0] && b > a)
    .sort((p, q) => p.open[0] - q.open[0])
    .map((p) => text(p.open)).join("");
  const after = pairs
    .filter(({ open, close }) => open[1] < b && b <= close[0] && b > a)
    .sort((p, q) => p.close[0] - q.close[0])
    .map((p) => text(p.close)).join("");
  return { from: a, to: b, before, after };
}

/** A table row's cells. In a table, a | inside a link is written \|. */
function tableCells(row: string): string[] {
  const text = row.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1");
  return text.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
}

/**
 * The clean text of some Markdown (without properties). Table cells are
 * separated by tabs. Numbers in numbered lists stay; bullets, checkboxes,
 * comments and link targets don't.
 */
export function cleanText(md: string, options: Partial<CleanOptions> = {}): string {
  const opts: CleanOptions = { ...DEFAULT_CLEAN, ...options };
  const lines = splitLines(md.replace(/\r\n?/g, "\n"), opts);
  // Link targets can't be in the middle of a paragraph.
  const targets = new Set<string>();
  const targetLines = new Set<number>();
  lines.forEach(({ text, code }, n) => {
    const label = code ? undefined : LINK_TARGET.exec(text)?.[1];
    if (label === undefined) return;
    const before = lines[n - 1];
    if (before && !before.code && before.text.trim() !== "" && !HEADING.test(before.text) && !targetLines.has(n - 1)) return;
    targets.add(label.toLowerCase());
    targetLines.add(n);
  });

  const tidy = (text: string) =>
    text.replace(new RegExp(`(^|[ \\t])${REMOVED}+[ \\t]`, "g"), "$1").replace(new RegExp(REMOVED, "g"), "");
  const out: string[] = [];
  let dropped = false;
  const push = (line: string) => {
    const text = tidy(line);
    // Don't leave two gaps where a line between them was dropped.
    const blank = text.trim() === "";
    if (blank && dropped && (out.length === 0 || out[out.length - 1].trim() === "")) { dropped = false; return; }
    dropped = false;
    out.push(text);
  };
  // Emphasis and links can run over several lines of a paragraph.
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length === 0) return;
    const text = cleanInline(paragraph.join("\n"), targets, opts).replace(/[ \t]{2,}\n/g, "\n");
    paragraph = [];
    for (const line of text.split("\n")) {
      if (line.includes(REMOVED) && tidy(line).trim() === "") dropped = true;
      else push(line);
    }
  };
  const drop = () => { flush(); dropped = true; };

  let inTable = false;
  let inList = false;
  let afterBlank = false;
  let afterIndented = false;
  let inMath = false;
  for (let n = 0; n < lines.length; n++) {
    const { text: raw, code } = lines[n];
    if (code) { flush(); push(raw); inTable = afterBlank = afterIndented = false; continue; }
    if (raw.includes(REMOVED) && raw.replace(new RegExp(REMOVED, "g"), "").trim() === "") { drop(); continue; }

    let text = raw;
    let quoted = false;
    while (QUOTE.test(text)) { text = text.replace(QUOTE, ""); quoted = true; }
    // Quote marks the options keep go back in front of each line.
    const lead = opts.quotes ? "" : raw.slice(0, raw.length - text.length);
    if (quoted && opts.callouts) {
      const callout = /^\[![^\]]+\][-+]?[ \t]*(.*)$/.exec(text);
      if (callout) {
        flush();
        if (callout[1] === "" && lead === "") drop();
        else if (callout[1] === "") push(lead.trimEnd());
        else { paragraph = [lead + callout[1]]; flush(); }
        continue;
      }
    }

    if (text.trim() === "") {
      flush();
      push(lead + text);
      inTable = false;
      afterBlank = true;
      continue;
    }
    const wasBlank = afterBlank;
    afterBlank = false;

    if (/^[ \t]*\$\$[ \t]*$/.test(text)) {
      if (opts.math) drop();
      else { flush(); push(lead + text); }
      inMath = !inMath;
      continue;
    }
    if (inMath) { push(lead + text); continue; }

    const list = LIST.exec(text);
    if (!list && !inList && /^(?: {4}| {0,3}\t)/.test(text) && (wasBlank || afterIndented)) {
      flush();
      push(lead + text); // an indented code block
      afterIndented = true;
      continue;
    }
    afterIndented = false;

    if (RULE.test(text) && !opts.rules) { flush(); push(lead + text); inList = false; continue; }
    if (RULE.test(text) || (paragraph.length > 0 && /^ {0,3}=+[ \t]*$/.test(text))) { drop(); inList = false; continue; }
    if (targetLines.has(n)) { drop(); continue; }

    const next = lines[n + 1];
    if (TABLE_RULE.test(text) && inTable) { if (opts.tables) drop(); else push(lead + text.trim()); continue; }
    if (inTable || TABLE_ROW.test(text) || (text.includes("|") && next && !next.code && TABLE_RULE.test(next.text.replace(/^(?: {0,3}>[ \t]?)+/, "")))) {
      flush();
      inTable = true;
      if (TABLE_RULE.test(text)) { if (opts.tables) drop(); else push(lead + text.trim()); }
      else {
        const cells = tableCells(text).map((c) => cleanInline(c, targets, opts).replace(/\n/g, " "));
        push(lead + (opts.tables ? cells.join("\t") : `| ${cells.join(" | ")} |`));
      }
      continue;
    }

    let indent = "";
    if (list) {
      flush();
      inList = true;
      const numbered = /\d/.test(list[2]);
      const keepMarker = numbered ? !opts.numbers : !opts.bullets;
      indent = list[1] + (keepMarker ? `${list[2]} ` : "") + (list[3] && !opts.checkboxes ? `${list[3]} ` : "");
      text = text.slice(list[0].length);
    } else if (/^\S/.test(text) && wasBlank) {
      inList = false;
    }
    if (BLOCK_ID.test(text)) {
      text = text.replace(BLOCK_ID, "");
      if (text.trim() === "" && !list) { drop(); continue; }
    }
    if (HEADING.test(text)) {
      flush();
      paragraph = [lead + indent + (opts.headings ? text.replace(HEADING, "").replace(/(?:^|[ \t]+)#+[ \t]*$/, "") : text)];
      flush();
      continue;
    }
    const footnote = /^\[\^[^\]\s]+\]:[ \t]*/.exec(text);
    if (footnote) {
      flush();
      if (opts.footnotes) text = text.slice(footnote[0].length);
    }
    paragraph.push(lead + indent + text);
  }
  flush();
  return out.join("\n");
}
