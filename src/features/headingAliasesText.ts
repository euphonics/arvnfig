// Headings to aliases, the text part: no `obsidian` imports, tested outside
// Obsidian (test/heading-aliases.mjs). See headingAliases.ts.

/** A heading as a link writes it: characters links can't hold become spaces. */
export const linkSafe = (s: string): string => s.replace(/[#|^:%[\]]/g, " ").replace(/\s+/g, " ").trim();

/** The alias for a heading: its text without Markdown marks, made link-safe. */
export function aliasForHeading(heading: string): string {
  const plain = heading
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2") // [[note|text]] → text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // [text](url) → text
    .replace(/(\*\*|__|==|~~|\*|_|`)/g, "");
  return linkSafe(plain);
}

/** The aliases for some headings (level ≤ maxLevel), once each, not the note's own name. */
export function aliasesFor(headings: readonly { heading: string; level: number }[], maxLevel: number, noteName: string): string[] {
  const seen = new Set<string>([noteName.toLowerCase()]);
  const out: string[] = [];
  for (const h of headings) {
    if (h.level > maxLevel) continue;
    const a = aliasForHeading(h.heading);
    if (!a || seen.has(a.toLowerCase())) continue;
    seen.add(a.toLowerCase());
    out.push(a);
  }
  return out;
}

/** A note's aliases property as a list, whatever form it's in. */
export function aliasList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string" && v.trim() !== "");
  if (typeof value === "string") return value.split(",").map((v) => v.trim()).filter(Boolean);
  return [];
}

/**
 * The aliases after a sync: the ones Arvnfig added before and that are no
 * longer headings go, new heading aliases are added after the others.
 * `added` is what Arvnfig added this time (aliases you had already aren't
 * claimed, so they're never removed). Null when nothing changes.
 */
export function syncAliases(current: readonly string[], previous: readonly string[], wanted: readonly string[]): { aliases: string[]; added: string[] } | null {
  const lower = (s: string) => s.toLowerCase();
  const wantedSet = new Set(wanted.map(lower));
  const prevSet = new Set(previous.map(lower));
  const kept = current.filter((a) => !prevSet.has(lower(a)) || wantedSet.has(lower(a)));
  const have = new Set(kept.map(lower));
  const ours = new Set(current.filter((a) => prevSet.has(lower(a))).map(lower));
  const fresh = wanted.filter((a) => !have.has(lower(a)));
  const aliases = [...kept, ...fresh];
  const added = wanted.filter((a) => ours.has(lower(a)) || fresh.some((f) => lower(f) === lower(a)));
  const same = aliases.length === current.length && aliases.every((a, i) => a === current[i]);
  const sameAdded = added.length === previous.length && added.every((a, i) => lower(a) === lower(previous[i]));
  if (same && sameAdded) return null;
  return { aliases, added };
}

/** The wikilinks [[target|alias]] (no #) on a line that overlap from..to (line offsets). */
export function aliasLinksIn(line: string, from: number, to: number): { target: string; alias: string; targetEnd: number }[] {
  const out: { target: string; alias: string; targetEnd: number }[] = [];
  const re = /\[\[([^\]|#\n]+)\|([^\]\n]+)\]\]/g;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const end = m.index + m[0].length;
    if (end < from || m.index > to) continue;
    out.push({ target: m[1], alias: m[2], targetEnd: m.index + 2 + m[1].length });
  }
  return out;
}
