// The wikilinks in a note's text, for Next mention (mentions.ts). Pure: no
// `obsidian` imports, tested outside Obsidian (test/mentions.mjs).

import { codeRanges } from "./threads/parse";

export interface WikiLink {
  /** Offsets of the whole `[[…]]`. */
  from: number;
  to: number;
  /** The note part, without #heading or |alias: "Note" in [[Note#Part|text]]. */
  linkpath: string;
}

const LINK = /!?\[\[([^\]\n]+?)\]\]/g;

/** Every wikilink in `text` (not embeds), skipping code and the properties. Links to a heading in this note ([[#x]]) are left out. */
export function findWikiLinks(text: string): WikiLink[] {
  if (!text.includes("[[")) return [];
  const code = codeRanges(text);
  const out: WikiLink[] = [];
  for (const m of text.matchAll(LINK)) {
    if (m[0].startsWith("!")) continue;
    const from = m.index;
    const to = from + m[0].length;
    if (code.some(([a, b]) => from < b && to > a)) continue;
    const linkpath = m[1].split("|")[0].split("#")[0].trim();
    if (linkpath === "") continue;
    out.push({ from, to, linkpath });
  }
  return out;
}

/** The link at `pos` (the cursor anywhere in it, or right after it), or null. */
export function linkAt(links: readonly WikiLink[], pos: number): WikiLink | null {
  return links.find((l) => pos >= l.from && pos <= l.to) ?? null;
}

/** One mention: a note and where the link is in it. */
export interface Mention {
  path: string;
  from: number;
}

/**
 * All mentions in order: the current note first, by position, then other
 * notes by path, each by position.
 */
export function orderMentions(mentions: readonly Mention[], currentPath: string): Mention[] {
  return [...mentions].sort((a, b) => {
    if (a.path !== b.path) {
      if (a.path === currentPath) return -1;
      if (b.path === currentPath) return 1;
      return a.path < b.path ? -1 : 1;
    }
    return a.from - b.from;
  });
}

/**
 * The mention `step` away from where you are (wrapping). `at` is the
 * mention you're on, or, if you're not on one, a place in the current note:
 * next is then the first mention after it, previous the last one before it.
 */
export function stepMention(ordered: readonly Mention[], at: Mention, step: 1 | -1): { mention: Mention; index: number } | null {
  if (ordered.length === 0) return null;
  const on = ordered.findIndex((m) => m.path === at.path && m.from === at.from);
  let index: number;
  if (on !== -1) {
    if (ordered.length < 2) return null;
    index = (on + step + ordered.length) % ordered.length;
  } else {
    const here = ordered.map((m, i) => ({ m, i })).filter(({ m }) => m.path === at.path);
    if (step === 1) {
      const after = here.find(({ m }) => m.from > at.from);
      index = after ? after.i : here.length ? (here[here.length - 1].i + 1) % ordered.length : 0;
    } else {
      const before = [...here].reverse().find(({ m }) => m.from < at.from);
      index = before ? before.i : here.length ? (here[0].i - 1 + ordered.length) % ordered.length : ordered.length - 1;
    }
  }
  return { mention: ordered[index], index };
}
