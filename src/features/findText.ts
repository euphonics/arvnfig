// Matching and replacing text for the find bar options (see findOptions.ts).
// Pure: no Obsidian imports, so it can be tested on its own.

import type { Text } from "@codemirror/state";

export interface FindOptions {
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
  preserveCase: boolean;
}

export interface Match {
  from: number;
  to: number;
  /** The whole match, then its groups. */
  groups: readonly (string | undefined)[];
  named?: Readonly<Record<string, string | undefined>>;
}

const escapeRegex = (s: string) => s.replace(/[\\^$.*+?()[\]{}|\/]/g, "\\$&");

/**
 * Whole word, as in VS Code: each end of the match is at a word boundary,
 * except where the match itself starts or ends with a symbol (e.g. "#tag").
 */
function wholeWords(source: string, word: string): string {
  return `(?:(?<!${word})|(?!${word}))(?:${source})(?:(?!${word})|(?<!${word}))`;
}

/** The search as a regular expression. Throws if the user's regex is invalid. */
export function buildRegex(query: string, o: FindOptions): RegExp {
  const source = o.regex ? query : escapeRegex(query);
  const flags = o.matchCase ? "gm" : "gim";
  // Checked on its own first, so errors quote what was typed, and so a stray
  // ")" can't pair up with the brackets added for whole words.
  let unicode = true;
  try {
    new RegExp(source, flags + "u");
  } catch {
    // Unicode mode rejects harmless escapes such as \- or \'. Allow them.
    new RegExp(source, flags);
    unicode = false;
  }
  const word = unicode ? "[\\p{L}\\p{M}\\p{N}_]" : "[\\w\\u00C0-\\u024F\\u0370-\\u1FFF]";
  return new RegExp(o.wholeWord ? wholeWords(source, word) : source, flags + (unicode ? "u" : ""));
}

/** True if a regex names a line break (\n or \r), so it has to see more than one line. */
export function spansLines(query: string): boolean {
  return /(?:^|[^\\])(?:\\\\)*\\[nr]/.test(query);
}

/**
 * Every match, in order, without overlaps. As in VS Code, a regex only matches
 * across lines if it names a line break. An empty match (e.g. ^) counts unless
 * it's right at the end of the match before it.
 */
export function findMatches(doc: Text, query: string, o: FindOptions): Match[] {
  const re = buildRegex(query, o);
  const out: Match[] = [];
  const scan = (text: string, offset: number) => {
    re.lastIndex = 0;
    let lastEnd = -1;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const from = m.index;
      const to = from + m[0].length;
      if (to === from) {
        re.lastIndex = from + ((text.codePointAt(from) ?? 0) > 0xffff ? 2 : 1);
        if (from === lastEnd) continue;
      }
      lastEnd = to;
      out.push({ from: offset + from, to: offset + to, groups: Array.from(m), named: m.groups });
    }
  };
  if (o.regex && spansLines(query)) {
    scan(doc.toString(), 0);
  } else {
    let offset = 0;
    for (const line of doc.iterLines()) {
      scan(line, offset);
      offset += line.length + 1;
    }
  }
  return out;
}

/** Apply \u \l \U \L to a group: \u and \l change one character each, \U and \L the rest. */
function applyCase(text: string, ops: string): string {
  const chars = Array.from(text);
  let out = "";
  for (const op of ops) {
    if (chars.length === 0) break;
    if (op === "U" || op === "L") {
      const rest = chars.join("");
      return out + (op === "U" ? rest.toUpperCase() : rest.toLowerCase());
    }
    const c = chars.shift() as string;
    out += op === "u" ? c.toUpperCase() : c.toLowerCase();
  }
  return out + chars.join("");
}

/**
 * Fill in a regex replacement: $1, $<name>, $& or $0 (the whole match), $$,
 * \n, \t, \\, and \u \l \U \L, which change the case of the next group.
 */
export function expandReplacement(template: string, m: Match): { text: string; changesCase: boolean } {
  let text = "";
  let ops = "";
  let changesCase = false;
  const addGroup = (s: string | undefined) => {
    text += applyCase(s ?? "", ops);
    ops = "";
  };
  for (let i = 0; i < template.length; i++) {
    const rest = template.slice(i, i + 3);
    if (rest[0] === "\\" && rest.length > 1) {
      i++;
      if (rest[1] === "n") text += "\n";
      else if (rest[1] === "t") text += "\t";
      else if (rest[1] === "\\") text += "\\";
      else if ("ulUL".includes(rest[1])) { ops += rest[1]; changesCase = true; }
      else text += rest.slice(0, 2);
      continue;
    }
    if (rest[0] !== "$") { text += template[i]; continue; }
    if (rest[1] === "$") { text += "$"; i++; continue; }
    if (rest[1] === "&") { addGroup(m.groups[0]); i++; continue; }
    const digits = /^\$(\d\d?)/.exec(rest)?.[1];
    if (digits) {
      // $12 is group 12 if there is one, otherwise group 1 and then a 2.
      const n = [digits, digits[0]].find((d) => Number(d) < m.groups.length);
      if (n !== undefined) { addGroup(m.groups[Number(n)]); i += n.length; continue; }
    }
    if (rest[1] === "<" && m.named) {
      const end = template.indexOf(">", i);
      const name = template.slice(i + 2, end);
      if (end > 0 && name in m.named) { addGroup(m.named[name]); i = end; continue; }
    }
    text += "$";
  }
  return { text, changesCase };
}

/**
 * Give `text` the capitalization of `match`: ALL CAPS, all lowercase, or a
 * capital or lowercase first letter. If both have the same number of words (or
 * parts split by - or _), each part follows its own.
 */
export function preserveCase(match: string, text: string): string {
  const letters = Array.from(match).filter((c) => c.toLowerCase() !== c.toUpperCase());
  if (letters.length === 0 || text === "") return text;
  const upper = match === match.toUpperCase();
  // A single capital, such as "A", is a capitalized word, not ALL CAPS.
  if (upper && letters.length > 1) return text.toUpperCase();
  if (match === match.toLowerCase()) return text.toLowerCase();
  for (const separator of [" ", "-", "_"]) {
    const from = match.split(separator);
    const to = text.split(separator);
    if (from.length > 1 && from.length === to.length) {
      return to.map((part, i) => preserveCase(from[i], part)).join(separator);
    }
  }
  const first = letters[0];
  const capital = first === first.toUpperCase();
  return text.replace(/\p{L}/u, (c) => (capital ? c.toUpperCase() : c.toLowerCase()));
}

/** What this match is replaced with. */
export function replacementFor(m: Match, template: string, o: FindOptions): string {
  const { text, changesCase } = o.regex ? expandReplacement(template, m) : { text: template, changesCase: false };
  // \U and the like are more specific, so they win.
  return o.preserveCase && !changesCase ? preserveCase(m.groups[0] ?? "", text) : text;
}

/**
 * Replace the chosen matches in some text, for find and replace across
 * notes. `chosen` gets each match (with its text) and its index; matches it
 * turns down stay. Returns the new text and how many were replaced.
 */
export function replaceChosen(doc: Text, query: string, template: string, o: FindOptions, chosen: (m: Match, i: number) => boolean): { text: string; count: number } {
  const text = doc.toString();
  let out = "";
  let at = 0;
  let count = 0;
  findMatches(doc, query, o).forEach((m, i) => {
    if (!chosen(m, i)) return;
    out += text.slice(at, m.from) + replacementFor(m, template, o);
    at = m.to;
    count++;
  });
  return { text: out + text.slice(at), count };
}
