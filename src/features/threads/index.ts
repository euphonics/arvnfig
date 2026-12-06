// Threads: `[&name]` ties places together across notes. Each shows as a 🧵
// you can click to go to the next place; typing [& lists the threads used;
// the Threads panel lists them all. Ported from Brass, where they started
// as a screenwriting feature; same syntax, so notes work with either.
// While Brass is on with its own threads on, Arvnfig leaves threads to it,
// so nothing is drawn twice.

import { MarkdownView, type App, type Plugin } from "obsidian";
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
}

export const DEFAULT_THREADS: ThreadSettings = { enabled: true, display: "right", reach: "vault", deleteLeaves: "text" };

/** Tests set this to try Arvnfig's threads in a vault where Brass has its own on. Not saved. */
export const threadsTesting = { ignoreBrass: false };

/** Whether Brass is on and drawing threads itself. */
export function brassHasThreads(app: App): boolean {
  const plugins = (app as unknown as { plugins?: { enabledPlugins?: Set<string>; plugins?: Record<string, { settings?: { threadsEnabled?: boolean } }> } }).plugins;
  if (!plugins?.enabledPlugins?.has("brass")) return false;
  const brass = plugins.plugins?.brass;
  // Brass not loaded yet: assume its default (on).
  return brass?.settings?.threadsEnabled !== false;
}

export function registerThreads(plugin: Plugin, settings: () => ThreadSettings): { navigator: ThreadNavigator; suggest: ThreadSuggest; redraw: () => void } {
  const { app } = plugin;
  const on = () => settings().enabled && (threadsTesting.ignoreBrass || !brassHasThreads(app));
  const navigator = new ThreadNavigator(app, () => settings().reach);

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
    () => ({ enabled: on(), display: settings().display }),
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
  app.workspace.onLayoutReady(() => putSuggestFirst(app, suggest));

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
