// Next mention: go from a wikilink to the next link to the same note, in
// this note and then in other notes, like stepping through a thread. With
// the cursor on no link, it steps through the links to the current note.
// Works for links to notes that don't exist yet, too.
// Runs only when you call a command or click a link with the chosen
// modifier. Other notes are found from Obsidian's own link index, so no
// notes are read. It can reach the whole vault, or only the project the
// current note is in.

import { MarkdownView, Notice, Platform, TFile, editorInfoField, type App, type Plugin } from "obsidian";
import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { findWikiLinks, linkAt, orderMentions, stepMention, type Mention } from "./mentionsText";
import { cleanFolder, projectFor, type Project } from "./projects";

export interface MentionOptions {
  /** A click on a link that goes to its next mention (Shift: the previous one). */
  click: "off" | "alt" | "ctrl-alt" | "middle";
  /** Which notes it looks in: all of them, or the current note's project. */
  reach: "vault" | "project";
}

export const DEFAULT_MENTIONS: MentionOptions = { click: "alt", reach: "project" };

/** Whether a mouse event is the click chosen in `click`. */
export function isMentionClick(event: MouseEvent, click: MentionOptions["click"]): boolean {
  const ctrl = Platform.isMacOS ? event.metaKey : event.ctrlKey;
  if (click === "alt") return event.button === 0 && event.altKey && !ctrl;
  if (click === "ctrl-alt") return event.button === 0 && event.altKey && ctrl;
  if (click === "middle") return event.button === 1 && !event.altKey && !ctrl;
  return false;
}

/** What a link points to: a note's path, or "?name" for a note that doesn't exist. */
function targetOf(app: App, linkpath: string, sourcePath: string): string {
  return app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath)?.path ?? "?" + linkpath.toLowerCase();
}

/** The note part of a cached link's target: "Note" in "Note#Part". */
function notePart(link: string): string {
  return link.split("|")[0].split("#")[0].trim();
}

/** Every link to `target`, in every note, with `text` (unsaved) used for `currentPath`. */
export function mentionsOf(app: App, target: string, currentPath: string, text: string, keep: (path: string) => boolean = () => true): Mention[] {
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
    if (!keep(source)) continue;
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

export function registerMentions(plugin: Plugin, enabled: () => boolean, options: () => MentionOptions, projects: () => readonly Project[]): void {
  const { app } = plugin;

  const go = async (cm: EditorView, file: TFile, step: 1 | -1, pos?: number) => {
    const text = cm.state.doc.toString();
    const head = pos ?? cm.state.selection.main.head;
    const link = linkAt(findWikiLinks(text), head);
    // On a link: its note. On no link: links to this note.
    const target = link ? targetOf(app, link.linkpath, file.path) : file.path;
    const label = link ? link.linkpath : file.basename;
    const project = options().reach === "project" ? projectFor(projects(), file.path) : null;
    const folder = project ? cleanFolder(project.folder) : "";
    const keep = project ? (path: string) => path.startsWith(folder + "/") : undefined;
    const ordered = orderMentions(mentionsOf(app, target, file.path, text, keep), file.path);
    const at: Mention = { path: file.path, from: link ? link.from : head };
    const next = stepMention(ordered, at, step);
    const inProject = project ? ` in ${folder.split("/").pop()}` : "";
    if (!next) {
      new Notice(link ? `No other links to ${label}${inProject}.` : `No links to ${label}${inProject}. Put the cursor on a link to step through the links to its note.`);
      return;
    }
    const { mention, index } = next;
    const where = mention.path === file.path ? "this note" : (app.vault.getAbstractFileByPath(mention.path) as TFile | null)?.basename ?? mention.path;
    new Notice(`${label}: ${index + 1} of ${ordered.length}${inProject}, in ${where}`, 2500);
    await goTo(app, mention.path, mention.from + 2);
  };

  const editorOf = (view: MarkdownView) => {
    const cm = (view.editor as unknown as { cm?: unknown }).cm;
    return cm instanceof EditorView ? cm : null;
  };

  for (const [id, name, step] of [["next-mention", "Next mention of this link", 1], ["previous-mention", "Previous mention of this link", -1]] as const) {
    plugin.addCommand({
      id, name,
      checkCallback: (checking) => {
        const view = app.workspace.getActiveViewOfType(MarkdownView);
        const cm = view && editorOf(view);
        if (!view?.file || !cm || !enabled()) return false;
        if (!checking) void go(cm, view.file, step);
        return true;
      },
    });
  }

  // A click on a link with the chosen modifier. The click is taken (no extra
  // cursor, link not opened) only when it lands on a link.
  let taken = false;
  const swallow = (event: MouseEvent) => {
    if (!taken) return false;
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "click" || event.type === "auxclick") taken = false;
    return true;
  };
  plugin.registerEditorExtension(Prec.highest(EditorView.domEventHandlers({
    mousedown(event, cm) {
      taken = false;
      if (!enabled() || !isMentionClick(event, options().click)) return false;
      const file = cm.state.field(editorInfoField, false)?.file;
      const pos = cm.posAtCoords({ x: event.clientX, y: event.clientY });
      if (!file || pos === null) return false;
      const line = cm.state.doc.lineAt(pos);
      if (!linkAt(findWikiLinks(line.text), pos - line.from)) return false;
      taken = true;
      event.preventDefault();
      event.stopPropagation();
      void go(cm, file, event.shiftKey ? -1 : 1, pos);
      return true;
    },
    mouseup: swallow,
    click: swallow,
    auxclick: swallow,
  })));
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
