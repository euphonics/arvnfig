// Headings to aliases: a note's headings become aliases of the note, so
// typing [[office room lists it, and picking that alias links the heading:
// [[Tighter Locations#office room|office room]]. Runs as a command on the
// current note, or by itself when a note with the property opens or changes.
// The link part looks only at text a change inserts, never the whole note.

import { Notice, TFile, editorInfoField, type CachedMetadata, type Plugin, type TAbstractFile } from "obsidian";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { aliasList, aliasLinksIn, aliasesFor, aliasForHeading, syncAliases } from "./headingAliasesText";

export interface HeadingAliasSettings {
  /** Picking a heading alias in the [[ suggestions links to the heading. */
  linkToHeading: boolean;
  /** Headings at this level and above become aliases (1 = H1 only). */
  maxLevel: number;
  /** When notes with the property get their aliases updated by themselves. */
  auto: "off" | "open" | "change" | "both";
  /** The property (true) that marks a note for automatic updates. */
  property: string;
  /** The aliases Arvnfig added to each note, so it can take them away again. */
  added: Record<string, string[]>;
}

export const DEFAULT_HEADING_ALIASES: HeadingAliasSettings = {
  linkToHeading: true,
  maxLevel: 6,
  auto: "both",
  property: "heading aliases",
  added: {},
};

export function registerHeadingAliases(plugin: Plugin, settings: () => HeadingAliasSettings, save: () => void): void {
  const { app } = plugin;

  const marked = (cache: CachedMetadata | null): boolean => {
    const value = cache?.frontmatter?.[settings().property.trim()];
    return value === true || value === "true" || value === "yes";
  };

  /** Bring a note's heading aliases up to date. Writes only when something changes. */
  const sync = async (file: TFile, wantedOverride?: string[]): Promise<number | null> => {
    const s = settings();
    const cache = app.metadataCache.getFileCache(file);
    const wanted = wantedOverride ?? aliasesFor(cache?.headings ?? [], s.maxLevel, file.basename);
    const previous = s.added[file.path] ?? [];
    const current = aliasList(cache?.frontmatter?.aliases);
    const next = syncAliases(current, previous, wanted);
    if (!next) return null;
    const aliasesChanged = next.aliases.length !== current.length || next.aliases.some((a, i) => a !== current[i]);
    if (aliasesChanged) {
      await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        if (next.aliases.length) fm.aliases = next.aliases;
        else delete fm.aliases;
      });
    }
    if (next.added.length) s.added[file.path] = next.added;
    else delete s.added[file.path];
    save();
    return next.added.length;
  };

  plugin.addCommand({
    id: "headings-to-aliases",
    name: "Add this note's headings as aliases",
    checkCallback: (checking) => {
      const file = app.workspace.getActiveFile();
      if (!file || file.extension !== "md") return false;
      if (!checking) {
        void sync(file).then((n) => new Notice(n === null ? "The heading aliases are already up to date." : `This note has ${n} heading alias${n === 1 ? "" : "es"}.`));
      }
      return true;
    },
  });
  plugin.addCommand({
    id: "remove-heading-aliases",
    name: "Remove this note's heading aliases",
    checkCallback: (checking) => {
      const file = app.workspace.getActiveFile();
      if (!file || !settings().added[file.path]) return false;
      if (!checking) void sync(file, []).then(() => new Notice("Heading aliases removed. Aliases you added yourself stay."));
      return true;
    },
  });

  // Automatic updates, for notes with the property.
  const timers = new Map<string, number>();
  const later = (file: TFile) => {
    window.clearTimeout(timers.get(file.path));
    timers.set(file.path, window.setTimeout(() => { timers.delete(file.path); void sync(file); }, 1000));
  };
  plugin.registerEvent(app.workspace.on("file-open", (file) => {
    const auto = settings().auto;
    if (!file || (auto !== "open" && auto !== "both")) return;
    if (marked(app.metadataCache.getFileCache(file))) later(file);
  }));
  plugin.registerEvent(app.metadataCache.on("changed", (file, _data, cache) => {
    const auto = settings().auto;
    if (auto !== "change" && auto !== "both") return;
    // A note that had heading aliases and lost the property keeps them until the command removes them.
    if (marked(cache)) later(file);
  }));
  plugin.register(() => { for (const t of timers.values()) window.clearTimeout(t); });

  plugin.registerEvent(app.vault.on("rename", (file: TAbstractFile, oldPath: string) => {
    const added = settings().added;
    if (!added[oldPath]) return;
    added[file.path] = added[oldPath];
    delete added[oldPath];
    save();
  }));
  plugin.registerEvent(app.vault.on("delete", (file: TAbstractFile) => {
    const added = settings().added;
    if (!added[file.path]) return;
    delete added[file.path];
    save();
  }));

  // [[Note|heading alias]] just inserted (by the suggestions) gets the heading: [[Note#heading|heading alias]].
  plugin.registerEditorExtension(EditorState.transactionFilter.of((tr) => {
    const s = settings();
    if (!tr.docChanged || !s.linkToHeading || tr.isUserEvent("undo") || tr.isUserEvent("redo") || tr.isUserEvent("input.paste") || tr.isUserEvent("input.drop")) return tr;
    let inserted = false;
    tr.changes.iterChanges((_fa, _ta, _fb, _tb, text) => { if (text.length < 500 && text.toString().includes("|")) inserted = true; });
    if (!inserted || Object.keys(s.added).length === 0) return tr;
    const source = tr.startState.field(editorInfoField, false)?.file?.path ?? "";
    const doc = tr.newDoc;
    const extra: { from: number; insert: string }[] = [];
    tr.changes.iterChanges((_fa, _ta, fromB, toB, text) => {
      if (text.length >= 500 || !text.toString().includes("|")) return;
      const line = doc.lineAt(fromB);
      if (toB > line.to) return;
      for (const link of aliasLinksIn(line.text, fromB - line.from, toB - line.from)) {
        const file = app.metadataCache.getFirstLinkpathDest(link.target.trim(), source);
        if (!(file instanceof TFile)) continue;
        const alias = link.alias.trim().toLowerCase();
        if (!(s.added[file.path] ?? []).some((a) => a.toLowerCase() === alias)) continue;
        const heading = (app.metadataCache.getFileCache(file)?.headings ?? []).find((h) => aliasForHeading(h.heading).toLowerCase() === alias);
        if (!heading) continue;
        const at = line.from + link.targetEnd;
        if (!extra.some((e) => e.from === at)) extra.push({ from: at, insert: `#${aliasForHeading(heading.heading)}` });
      }
    });
    if (extra.length === 0) return tr;
    return [tr, { changes: extra, sequential: true } as TransactionSpec];
  }));
}
