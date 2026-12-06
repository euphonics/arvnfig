// Next mention: go from a wikilink to the next link to the same note, in
// this note and then in other notes, like stepping through a thread. With
// the cursor on no link, it steps through the links to the current note.
// Works for links to notes that don't exist yet, too.
// Runs only when you call a command. Other notes are found from Obsidian's
// own link index, so no notes are read.

import { MarkdownView, Notice, TFile, type App, type Plugin } from "obsidian";
import { EditorView } from "@codemirror/view";
import { findWikiLinks, linkAt, orderMentions, stepMention, type Mention } from "./mentionsText";

/** What a link points to: a note's path, or "?name" for a note that doesn't exist. */
function targetOf(app: App, linkpath: string, sourcePath: string): string {
  return app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath)?.path ?? "?" + linkpath.toLowerCase();
}

/** The note part of a cached link's target: "Note" in "Note#Part". */
function notePart(link: string): string {
  return link.split("|")[0].split("#")[0].trim();
}

/** Every link to `target`, in every note, with `text` (unsaved) used for `currentPath`. */
export function mentionsOf(app: App, target: string, currentPath: string, text: string): Mention[] {
  const out: Mention[] = [];
  for (const l of findWikiLinks(text)) {
    if (targetOf(app, l.linkpath, currentPath) === target) out.push({ path: currentPath, from: l.from });
  }
  // Which notes link there, from Obsidian's index.
  const sources = new Set<string>();
  if (target.startsWith("?")) {
    const name = target.slice(1);
    for (const [source, targets] of Object.entries(app.metadataCache.unresolvedLinks)) {
      if (Object.keys(targets).some((t) => t.toLowerCase() === name)) sources.add(source);
    }
  } else {
    for (const [source, targets] of Object.entries(app.metadataCache.resolvedLinks)) {
      if (target in targets) sources.add(source);
    }
  }
  sources.delete(currentPath);
  for (const source of sources) {
    const file = app.vault.getAbstractFileByPath(source);
    if (!(file instanceof TFile)) continue;
    for (const l of app.metadataCache.getFileCache(file)?.links ?? []) {
      if (!l.original.startsWith("[[")) continue;
      const linkpath = notePart(l.link);
      if (linkpath && targetOf(app, linkpath, source) === target) out.push({ path: source, from: l.position.start.offset });
    }
  }
  return out;
}

export function registerMentions(plugin: Plugin, enabled: () => boolean): void {
  const { app } = plugin;

  const go = async (view: MarkdownView, step: 1 | -1) => {
    const file = view.file;
    const cm = (view.editor as unknown as { cm?: unknown }).cm;
    if (!file || !(cm instanceof EditorView)) return;
    const text = cm.state.doc.toString();
    const head = cm.state.selection.main.head;
    const link = linkAt(findWikiLinks(text), head);
    // On a link: its note. On no link: links to this note.
    const target = link ? targetOf(app, link.linkpath, file.path) : file.path;
    const label = link ? link.linkpath : file.basename;
    const ordered = orderMentions(mentionsOf(app, target, file.path, text), file.path);
    const at: Mention = { path: file.path, from: link ? link.from : head };
    const next = stepMention(ordered, at, step);
    if (!next) {
      new Notice(link ? `No other links to ${label}.` : `No links to ${label}. Put the cursor on a link to step through the links to its note.`);
      return;
    }
    const { mention, index } = next;
    const where = mention.path === file.path ? "this note" : (app.vault.getAbstractFileByPath(mention.path) as TFile | null)?.basename ?? mention.path;
    new Notice(`${label}: ${index + 1} of ${ordered.length}, in ${where}`, 2500);
    await goTo(app, mention.path, mention.from + 2);
  };

  for (const [id, name, step] of [["next-mention", "Next mention of this link", 1], ["previous-mention", "Previous mention of this link", -1]] as const) {
    plugin.addCommand({
      id, name,
      checkCallback: (checking) => {
        const view = app.workspace.getActiveViewOfType(MarkdownView);
        if (!view || !enabled()) return false;
        if (!checking) void go(view, step);
        return true;
      },
    });
  }
}

/** Open `path` (in its open tab if it has one, else this tab) with the cursor at `offset`, centered. */
async function goTo(app: App, path: string, offset: number): Promise<void> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return;
  const open = app.workspace.getLeavesOfType("markdown").find((l) => l.view instanceof MarkdownView && l.view.file?.path === path);
  const leaf = open ?? app.workspace.getLeaf(false);
  if (open) app.workspace.setActiveLeaf(open, { focus: true });
  else await leaf.openFile(file);
  const view = leaf.view;
  if (!(view instanceof MarkdownView)) return;
  const cm = (view.editor as unknown as { cm?: unknown }).cm;
  if (cm instanceof EditorView) {
    const pos = Math.min(offset, cm.state.doc.length);
    cm.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
  }
  view.editor.focus();
}
