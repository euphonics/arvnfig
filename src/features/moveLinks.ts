// Links to headings that a push moves to another note. Plans the link edits
// before anything moves, and only includes a link if its new target is sure to
// be the moved heading (e.g. not a heading of the same name already there).
// Covers links, embeds and links in properties, in Markdown notes.

import {
  MarkdownView, parseLinktext, resolveSubpath,
  type App, type CachedMetadata, type HeadingCache, type TFile,
} from "obsidian";
import type { Text } from "@codemirror/state";

export interface Span { from: number; to: number }
/** Replace `original` at from..to with `insert`. */
export interface LinkEdit extends Span { original: string; insert: string }

export interface LinkPlan {
  /** Where whole headings start that move with all their links intact. */
  safe: Set<number>;
  /** Heading start -> how many links to it would break. */
  broken: Map<number, number>;
  /** Edits in the note the text is pushed from. */
  here: LinkEdit[];
  /** Edits in other notes (including the one the text is pushed to). */
  elsewhere: Map<TFile, LinkEdit[]>;
}

/** Save open notes, then wait until Obsidian's link index has caught up. */
async function settleIndex(app: App): Promise<boolean> {
  const files = new Set<TFile>();
  for (const leaf of app.workspace.getLeavesOfType("markdown")) {
    if (!(leaf.view instanceof MarkdownView) || !leaf.view.file) continue;
    await leaf.view.save();
    files.add(leaf.view.file);
  }
  const index = app.metadataCache as unknown as {
    fileCache?: Record<string, { mtime: number } | undefined>;
    isCacheClean?: () => boolean;
  };
  if (!index.fileCache || !index.isCacheClean) return false;
  const started = Date.now();
  for (;;) {
    const current = [...files].every((f) => index.fileCache?.[f.path]?.mtime === f.stat.mtime);
    if (current && index.isCacheClean()) return true;
    if (Date.now() - started > 3000) return false;
    await new Promise((r) => window.setTimeout(r, 30));
  }
}

/** `original` pointing to `subpath` of `target`, or null if it can't be rewritten safely. */
export function rewriteLink(
  app: App, original: string, inNote: TFile, target: TFile, shorten: boolean,
): string | null {
  const own = inNote === target;
  const sub = (raw: string) => (shorten ? `#${raw.split("#").pop() ?? ""}` : raw);
  // [[Note#Heading|text]], also ![[...]] and the \| used in tables.
  const wiki = /^(!?\[\[)([^\]|#]*)(#[^\]|]*?)(\\?\|[^\]]*)?(\]\])$/.exec(original);
  if (wiki) {
    const path = own ? "" : app.metadataCache.fileToLinktext(target, inNote.path, true);
    return wiki[1] + path + sub(wiki[3]) + (wiki[4] ?? "") + wiki[5];
  }
  // [text](Note.md#Heading)
  const md = /^(!?\[[^\]]*\]\()([^#<>]*)(#[^<>()\s]*)(\))$/.exec(original);
  if (md) {
    const path = own ? "" : encodeURI(app.metadataCache.fileToLinktext(target, inNote.path, false))
      .replace(/[()#]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return md[1] + path + sub(md[3]) + md[4];
  }
  return null;
}

const subpathHeading = (cache: CachedMetadata, subpath: string): HeadingCache | null => {
  const found = resolveSubpath(cache, subpath);
  return found?.type === "heading" ? found.current : null;
};

/** Where `raw` appears in the properties block at the top of `text`. */
function inProperties(text: string, raw: string): Span[] {
  const end = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?=\r?\n|$)/.exec(text)?.[0].length ?? 0;
  const out: Span[] = [];
  for (let i = text.indexOf(raw); i >= 0 && i + raw.length <= end; i = text.indexOf(raw, i + raw.length)) {
    out.push({ from: i, to: i + raw.length });
  }
  return out;
}

/**
 * Plan the link edits for moving `spans` of `source` to the end of `target`.
 * Null if there are no whole headings to move, or if Obsidian's index can't be
 * trusted to match the notes right now (then nothing is updated).
 */
export async function planLinkUpdates(
  app: App, source: TFile, doc: Text, spans: readonly Span[], target: TFile,
): Promise<LinkPlan | null> {
  if (!(await settleIndex(app))) return null;
  const text = doc.toString();
  if ((await app.vault.read(source)) !== text) return null;
  const cache = app.metadataCache.getFileCache(source);
  const targetCache = app.metadataCache.getFileCache(target);
  if (!cache?.headings || !targetCache) return null;

  const startOf = (h: HeadingCache) => h.position.start.offset;
  const moved = cache.headings.filter((h) =>
    spans.some((s) => s.from <= startOf(h) && s.to >= h.position.end.offset));
  if (moved.length === 0) return null;
  const movedStarts = new Set(moved.map(startOf));

  // The target's headings as they'll be after the push, to see where a link would lead.
  const copies = moved.map((h): HeadingCache => ({ ...h }));
  const after: CachedMetadata = { headings: [...(targetCache.headings ?? []), ...copies] };

  const plan: LinkPlan = { safe: new Set(), broken: new Map(), here: [], elsewhere: new Map() };
  const breaks = (start: number) => plan.broken.set(start, (plan.broken.get(start) ?? 0) + 1);

  for (const [path, dests] of Object.entries(app.metadataCache.resolvedLinks)) {
    if (path !== source.path && !dests[source.path]) continue;
    const note = app.vault.getFileByPath(path);
    const noteCache = note && app.metadataCache.getFileCache(note);
    if (!note || !noteCache) continue;
    const here = note === source;

    /** The edit's new text, or null if this link isn't affected or can't be updated. */
    const plannedInsert = (link: string, original: string, spot: Span | null, inProps: boolean): string | null => {
      const { path: linkPath, subpath } = parseLinktext(link);
      if (!subpath) return null;
      const dest = linkPath === "" ? note : app.metadataCache.getFirstLinkpathDest(linkPath, path);
      const heading = dest === source ? subpathHeading(cache, subpath) : null;
      if (!heading) return null;
      const start = startOf(heading);
      if (!movedStarts.has(start)) { breaks(start); return null; } // matters only if this push cuts into it

      const inside = here && spot !== null && spans.some((s) => s.from <= spot.from && s.to >= spot.to);
      const cutThrough = here && spot !== null && !inside && spans.some((s) => s.from < spot.to && s.to > spot.from);
      const copy = copies[moved.indexOf(heading)];
      const last = `#${subpath.split("#").filter(Boolean).pop() ?? ""}`;
      const keeps = copy !== undefined && subpathHeading(after, subpath) === copy;
      const shortens = copy !== undefined && subpathHeading(after, last) === copy;
      const insert = cutThrough || (!keeps && !shortens)
        ? null
        // A link that moves along ends up in the target note.
        : rewriteLink(app, original, inside ? target : note, target, !keeps);
      // A quote mark in a note name could break the properties' YAML.
      if (insert === null || (inProps && /["'\\]/.test(insert))) { breaks(start); return null; }
      return insert;
    };

    const edits: LinkEdit[] = [];
    const noteText = here ? text : await app.vault.read(note);
    for (const ref of [...(noteCache.links ?? []), ...(noteCache.embeds ?? [])]) {
      const spot = { from: ref.position.start.offset, to: ref.position.end.offset };
      if (noteText.slice(spot.from, spot.to) !== ref.original) return null; // index out of step
      const insert = plannedInsert(ref.link, ref.original, spot, false);
      if (insert !== null && insert !== ref.original) edits.push({ ...spot, original: ref.original, insert });
    }
    const seen = new Set<string>();
    for (const ref of noteCache.frontmatterLinks ?? []) {
      if (seen.has(ref.original)) continue;
      seen.add(ref.original);
      const insert = plannedInsert(ref.link, ref.original, null, true);
      if (insert === null || insert === ref.original) continue;
      const spots = inProperties(noteText, ref.original);
      if (spots.length === 0) return null; // written in a way that can't be found again
      for (const spot of spots) edits.push({ ...spot, original: ref.original, insert });
    }
    if (edits.length === 0) continue;
    edits.sort((a, b) => a.from - b.from);
    if (edits.some((e, i) => i > 0 && e.from < edits[i - 1].to)) return null; // a link inside a link
    if (here) plan.here = edits;
    else plan.elsewhere.set(note, edits);
  }
  for (const start of movedStarts) if (!plan.broken.has(start)) plan.safe.add(start);
  return plan;
}

/** Apply planned edits to other notes. Skips any link that has changed since. */
export async function applyLinkEdits(
  app: App, elsewhere: ReadonlyMap<TFile, readonly LinkEdit[]>,
): Promise<{ updated: number; failed: number }> {
  let updated = 0;
  let failed = 0;
  for (const [note, edits] of elsewhere) {
    let done = 0;
    try {
      for (const leaf of app.workspace.getLeavesOfType("markdown")) {
        if (leaf.view instanceof MarkdownView && leaf.view.file === note) await leaf.view.save();
      }
      await app.vault.process(note, (data) => {
        done = 0;
        for (const e of [...edits].reverse()) {
          if (data.slice(e.from, e.to) !== e.original) continue;
          data = data.slice(0, e.from) + e.insert + data.slice(e.to);
          done++;
        }
        return data;
      });
    } catch (err) {
      console.error(`[arvnfig] couldn't update links in ${note.path}`, err);
      done = 0;
    }
    updated += done;
    failed += edits.length - done;
  }
  return { updated, failed };
}
