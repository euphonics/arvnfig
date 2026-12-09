// Threads: `[&name]` ties places together across notes. Each shows as a 🧵
// you can click to go to the next place; typing [& lists the threads used;
// the Threads panel lists them all. They started in Brass as a screenwriting
// feature and moved here (2026-12-07); Brass now only keeps [&…] out of
// scripts (exports, page count, preview).

import { MarkdownView, editorInfoField, type Command, type Plugin, type TFile } from "obsidian";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { threadsEditor, type ThreadDisplay } from "./editor";
import { ThreadNavigator, ThreadSuggest, putSuggestFirst, renderThreads, type ThreadReach } from "./navigate";
import { THREADS_CSS, THREADS_VIEW, ThreadsView } from "./panel";
import type { ThreadDeleteLeaves } from "./parse";

export type { ThreadDisplay } from "./editor";
export type { ThreadReach } from "./navigate";
export type { ThreadDeleteLeaves } from "./parse";

export interface ThreadSettings {
  enabled: boolean;
  display: ThreadDisplay;
  reach: ThreadReach;
  deleteLeaves: ThreadDeleteLeaves;
  /** Color of thread text and the raw tag; "" = the theme's orange. */
  color: string;
  /** Typing "&&" becomes "[&]" with the cursor inside, and the thread list opens. */
  ampersands: boolean;
  /** Brass's own thread settings have been brought over (once). */
  fromBrass?: boolean;
}

export const DEFAULT_THREADS: ThreadSettings = { enabled: true, display: "right", reach: "vault", deleteLeaves: "text", color: "", ampersands: true };

/** Put the thread color on the window as a CSS variable, or take it off. */
export function applyThreadColor(color: string): void {
  const body = activeDocument.body;
  if (/^#[0-9a-f]{3,8}$/iu.test(color)) body.style.setProperty("--arvnfig-thread-color", color);
  else body.style.removeProperty("--arvnfig-thread-color");
}

/**
 * Brass's thread settings from before threads moved to Arvnfig, read from
 * its data.json, so the color and look stay the same. Null when there are none.
 */
export function brassThreadSettings(data: unknown): Partial<ThreadSettings> | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const out: Partial<ThreadSettings> = {};
  if (typeof d.threadsEnabled === "boolean") out.enabled = d.threadsEnabled;
  if (d.threadDisplay === "left" || d.threadDisplay === "right" || d.threadDisplay === "icon" || d.threadDisplay === "text") out.display = d.threadDisplay;
  if (typeof d.threadColor === "string") out.color = d.threadColor;
  if (d.threadDeleteLeaves === "text" || d.threadDeleteLeaves === "nothing") out.deleteLeaves = d.threadDeleteLeaves;
  if (typeof d.threadAmpersands === "boolean") out.ampersands = d.threadAmpersands;
  return Object.keys(out).length ? out : null;
}

/** The `[&` before the cursor that isn't closed yet, so a typed "]" steps over the thread's own. */
export const threadOpenBefore = (before: string): boolean => /\[&[^\]\n]*$/u.test(before);

/** What typing "&" after "&" becomes: "[&]" (or "[&" when a "]" follows), or null to type it as is. */
export function ampersandThread(before2: string, after1: string): { insert: string } | null {
  if (!before2.endsWith("&")) return null;
  // Not "[&&" or "&&&": something else is being typed.
  const prev = before2.length > 1 ? before2[before2.length - 2] : "";
  if (prev === "[" || prev === "&") return null;
  return { insert: after1 === "]" ? "[&" : "[&]" };
}

export function registerThreads(plugin: Plugin, settings: () => ThreadSettings, projectFolder: (path: string) => string | null = () => null): { navigator: ThreadNavigator; suggest: ThreadSuggest; redraw: () => void } {
  const { app } = plugin;
  const on = () => settings().enabled;
  const navigator = new ThreadNavigator(app, () => settings().reach, projectFolder);

  // Brass can hide threads in a script's editor (its Show and hide
  // setting): then Brass hides them and Arvnfig draws none.
  const brassHidesThreads = (state: EditorState): boolean => {
    const brass = (app as unknown as { plugins?: { plugins?: Record<string, { threadWay?: (file: TFile | null) => string }> } }).plugins?.plugins?.brass;
    if (typeof brass?.threadWay !== "function") return false;
    try {
      return brass.threadWay(state.field(editorInfoField, false)?.file ?? null) !== "show";
    } catch {
      return false;
    }
  };

  const openPanel = async (key: string | null) => {
    let leaf = app.workspace.getLeavesOfType(THREADS_VIEW)[0];
    if (!leaf) {
      const right = app.workspace.getRightLeaf(false);
      if (!right) return;
      await right.setViewState({ type: THREADS_VIEW, active: true });
      leaf = right;
    }
    await app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof ThreadsView) leaf.view.select(key);
  };

  plugin.registerEditorExtension(threadsEditor(
    (view, mark, step, panel, across) => {
      if (panel) void openPanel(mark.key);
      else void navigator.open(view, mark, step, across);
    },
    () => ({ enabled: on(), display: settings().display, hiddenIn: brassHidesThreads }),
  ));
  plugin.registerView(THREADS_VIEW, (leaf) => new ThreadsView(leaf, navigator, () => settings().deleteLeaves));
  const style = document.head.createEl("style", { attr: { id: "arvnfig-threads-css" } });
  style.textContent = THREADS_CSS;
  plugin.register(() => style.remove());

  // Reading view, and callouts and tables in Live Preview.
  plugin.registerMarkdownPostProcessor((el, ctx) => {
    if (!on() || !el.textContent?.includes("[&")) return;
    renderThreads(el, settings().display, (mark, nth, event) => {
      if (event.ctrlKey || event.metaKey) { void openPanel(mark.key); return; }
      const line = ctx.getSectionInfo(el)?.lineStart ?? 0;
      void navigator.openRendered(ctx.sourcePath, line, mark.key, nth, event.shiftKey ? -1 : 1, event.altKey);
    });
  });

  const suggest = new ThreadSuggest(app, navigator, on);
  plugin.registerEditorSuggest(suggest);
  app.workspace.onLayoutReady(() => {
    putSuggestFirst(app, suggest);
    // Read the vault's threads once, a few seconds after startup, so the first [& list is complete.
    const timer = window.setTimeout(() => { if (on()) void navigator.index.warm(); }, 3000);
    plugin.register(() => window.clearTimeout(timer));
  });

  // "&&" starts a thread; "]" steps over a thread's own "]". Only the typed character and the two before it are looked at.
  plugin.registerEditorExtension(EditorView.inputHandler.of((view, from, to, text) => {
    if (from !== to || !on() || view.state.selection.ranges.length > 1) return false;
    const { doc } = view.state;
    if (text === "&") {
      if (!settings().ampersands || from === 0) return false;
      const change = ampersandThread(doc.sliceString(Math.max(0, from - 2), from), doc.sliceString(to, to + 1));
      if (!change) return false;
      view.dispatch({ changes: { from: from - 1, to, insert: change.insert }, selection: { anchor: from + 1 }, userEvent: "input.type" });
      return true;
    }
    if (text === "]") {
      if (doc.sliceString(from, from + 1) !== "]") return false;
      const line = doc.lineAt(from);
      if (!threadOpenBefore(line.text.slice(0, from - line.from))) return false;
      view.dispatch({ selection: { anchor: from + 1 }, userEvent: "select" });
      return true;
    }
    return false;
  }));

  // Obsidian's "Follow link" (Alt+Enter, or your own hotkey) with the cursor in a thread goes to its next place.
  app.workspace.onLayoutReady(() => {
    const command = (app as unknown as { commands?: { commands?: Record<string, Command | undefined> } }).commands?.commands?.["editor:follow-link"];
    if (!command) return;
    const original = { checkCallback: command.checkCallback, editorCheckCallback: command.editorCheckCallback, editorCallback: command.editorCallback };
    const onThread = (checking: boolean): boolean => {
      if (!on()) return false;
      const cm = (app.workspace.getActiveViewOfType(MarkdownView)?.editor as unknown as { cm?: unknown } | undefined)?.cm;
      if (!(cm instanceof EditorView)) return false;
      const mark = navigator.markAtCursor(cm);
      if (!mark) return false;
      if (!checking) void navigator.open(cm, mark, 1);
      return true;
    };
    if (original.checkCallback) { const call = original.checkCallback; command.checkCallback = (c) => onThread(c) || call(c); }
    if (original.editorCheckCallback) { const call = original.editorCheckCallback; command.editorCheckCallback = (c, e, x) => onThread(c) || call(c, e, x); }
    if (original.editorCallback) { const call = original.editorCallback; command.editorCallback = (e, x) => { if (!onThread(false)) void call(e, x); }; }
    plugin.register(() => Object.assign(command, original));
  });

  applyThreadColor(settings().color);
  plugin.register(() => applyThreadColor(""));

  plugin.registerEvent(app.vault.on("modify", (f) => navigator.index.forget(f.path)));
  plugin.registerEvent(app.vault.on("delete", (f) => navigator.index.forget(f.path)));
  plugin.registerEvent(app.vault.on("rename", (_f, old) => navigator.index.forget(old)));

  const editorCommand = (id: string, name: string, run: (view: MarkdownView) => void) => plugin.addCommand({
    id, name,
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(MarkdownView);
      if (!view || !on()) return false;
      if (!checking) run(view);
      return true;
    },
  });
  editorCommand("thread-next", "Next in thread", (v) => navigator.openFromCursor(v.editor, 1));
  editorCommand("thread-previous", "Previous in thread", (v) => navigator.openFromCursor(v.editor, -1));
  editorCommand("thread-next-across", "Next in thread, in other notes", (v) => navigator.openFromCursor(v.editor, 1, true));
  plugin.addCommand({
    id: "open-threads-panel",
    name: "Open threads panel",
    checkCallback: (checking) => {
      if (!on()) return false;
      if (!checking) {
        const view = app.workspace.getActiveViewOfType(MarkdownView);
        const cm = (view?.editor as unknown as { cm?: unknown } | undefined)?.cm;
        void openPanel(cm instanceof EditorView ? navigator.nearest(cm)?.key ?? null : null);
      }
      return true;
    },
  });

  /** Redraw threads everywhere after a settings change. */
  const redraw = () => {
    applyThreadColor(settings().color);
    app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (!(v instanceof MarkdownView)) return;
      const cm = (v.editor as unknown as { cm?: unknown }).cm;
      if (cm instanceof EditorView) cm.dispatch({});
      (v as unknown as { previewMode?: { rerender(full?: boolean): void } }).previewMode?.rerender(true);
    });
    if (!on()) app.workspace.detachLeavesOfType(THREADS_VIEW);
  };
  return { navigator, suggest, redraw };
}
