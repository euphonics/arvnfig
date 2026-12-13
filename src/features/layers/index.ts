// Layers: wrap text in [= name] … [/=] to put it on a layer, and show or hide
// layers from the Layers panel. Hidden layers fold away in the editor and
// are left out of reading view and of Copy as rich text / clean text.

import { MarkdownView, Notice, type Plugin, type TAbstractFile, type TFile } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { layersChanged, layersEditor, type LayerOptions } from "./editor";
import { LAYERS_VIEW, LayersView, PANEL_CSS, layersInNote } from "./panel";
import { TAG_SOURCE, applyLayers, parseText, type ParsedLayers } from "./parse";
import { LayerSuggest } from "./suggest";
import { FolderLayers } from "./folderNames";
import { insertLayerTags } from "./insert";
import { LayerStore, setLayerPalette, type LayerData } from "./store";
import { DARK_COLORS, LIGHT_COLORS, layerPalette, listedColors } from "./palette";

export type { LayerData } from "./store";
export { DEFAULT_LAYER_OPTIONS, type LayerOptions } from "./editor";

/** Set while layers are on: used by the copy commands. */
export const layerFilter: { apply: ((path: string, text: string) => string) | null } = { apply: null };

const TAG = new RegExp(TAG_SOURCE, "g");

export function registerLayers(plugin: Plugin, data: () => LayerData, save: () => void, enabled: () => boolean, options: () => LayerOptions): { store: LayerStore; redraw: () => void } {
  const { app } = plugin;
  const store = new LayerStore(data, save);
  const isHidden = (path: string, name: string) => enabled() && store.isHidden(path, name);

  plugin.registerEditorExtension(layersEditor(isHidden, enabled, (path) => store.peek(path), options));
  plugin.registerEditorSuggest(new LayerSuggest(app, enabled, () => options().autoClose, new FolderLayers(app), (path) => store.sharedFolder(path)));
  plugin.registerView(LAYERS_VIEW, (leaf) => new LayersView(leaf, store));
  const style = document.head.createEl("style", { attr: { id: "arvnfig-layers-css" } });
  style.textContent = PANEL_CSS;
  plugin.register(() => style.remove());
  layerFilter.apply = (path, text) => (enabled() ? applyLayers(text, (n) => store.isHidden(path, n)) : text);
  plugin.register(() => { layerFilter.apply = null; });

  // Show the change in every open view of the note.
  store.onChange((key) => refreshViews(plugin, (path) => store.covers(key, path)));

  plugin.registerEvent(app.vault.on("rename", (file: TAbstractFile, oldPath: string) => store.renamed(oldPath, file.path)));
  plugin.registerEvent(app.vault.on("delete", (file: TAbstractFile) => store.renamed(file.path, null)));

  const activeNote = (): TFile | null => {
    const f = app.workspace.getActiveFile();
    return f && f.extension === "md" ? f : null;
  };
  const openPanel = async () => {
    let leaf = app.workspace.getLeavesOfType(LAYERS_VIEW)[0];
    if (!leaf) {
      const right = app.workspace.getRightLeaf(false);
      if (!right) return;
      await right.setViewState({ type: LAYERS_VIEW, active: true });
      leaf = right;
    }
    await app.workspace.revealLeaf(leaf);
  };
  plugin.addCommand({ id: "open-layers-panel", name: "Open layers panel", callback: () => void openPanel() });
  plugin.addRibbonIcon("layers", "Open layers panel", () => void openPanel());
  plugin.addCommand({
    id: "insert-new-layer",
    name: "Insert a new layer",
    editorCheckCallback: (checking, editor, ctx) => {
      const cm = (editor as unknown as { cm?: EditorView }).cm;
      if (!enabled() || !cm || (ctx instanceof MarkdownView && ctx.getMode() === "preview")) return false;
      if (!checking) insertLayerTags(cm);
      return true;
    },
  });
  for (const shown of [true, false]) {
    plugin.addCommand({
      id: shown ? "show-all-layers" : "hide-all-layers",
      name: shown ? "Show all layers in this note" : "Hide all layers in this note",
      checkCallback: (checking) => {
        const file = activeNote();
        if (!file || !enabled()) return false;
        if (!checking) {
          void (async () => {
            const names = await layersInNote(app, file);
            if (names.length === 0) { new Notice("This note has no layers."); return; }
            store.setShown(file.path, names, shown, names);
          })();
        }
        return true;
      },
    });
  }

  // Reading view: leave out hidden layers and the tags.
  let lastText = "";
  let lastParsed: ParsedLayers | null = null;
  plugin.registerMarkdownPostProcessor((el, ctx) => {
    if (!enabled() || !el.textContent?.includes("[")) return;
    const info = ctx.getSectionInfo(el);
    if (!info) return;
    if (info.text !== lastText || !lastParsed) { lastText = info.text; lastParsed = parseText(info.text); }
    if (lastParsed.tokens.length === 0) return;
    const lines = info.text.split("\n");
    let start = 0;
    for (let i = 0; i < info.lineStart; i++) start += lines[i].length + 1;
    // Layers that are already open where this section starts.
    const open = lastParsed.spans.filter((s) => s.openTo <= start && s.closeFrom >= start).map((s) => isHidden(ctx.sourcePath, s.name));
    hideInElement(el, open, (name) => isHidden(ctx.sourcePath, name));
  });

  const redrawViews = () => plugin.app.workspace.iterateAllLeaves((leaf) => {
    const v = leaf.view;
    if (v instanceof MarkdownView) (v.editor as unknown as { cm?: EditorView }).cm?.dispatch({ effects: layersChanged.of(null) });
  });
  // Layer colors stay away from the theme's accent, link, tag and highlight
  // colors, the thread color and colors listed in settings. Worked out again
  // when the theme changes or the settings do.
  const updatePalette = () => {
    setLayerPalette(layerPalette(document.body.hasClass("theme-light") ? LIGHT_COLORS : DARK_COLORS, [...themeColors(), ...listedColors(options().avoidColors)]));
  };
  updatePalette();
  plugin.registerEvent(plugin.app.workspace.on("css-change", () => { updatePalette(); redrawViews(); refreshPanels(plugin); }));
  const redraw = () => { updatePalette(); redrawViews(); refreshPanels(plugin); };
  return { store, redraw };
}

/** Take hidden layers and tags out of rendered text. `stack`: open layers (hidden or not). */
function hideInElement(el: HTMLElement, stack: boolean[], isHidden: (name: string) => boolean): void {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const emptied = new Set<HTMLElement>();
  const doomed: Node[] = [];
  const hiding = () => stack.some(Boolean);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const e = node as HTMLElement;
      if (hiding() && e.matches("img, .internal-embed, input, br, .math, iframe, video, audio")) doomed.push(e);
      continue;
    }
    const text = node as Text;
    if (text.parentElement?.closest("code, pre")) continue;
    const s = text.data;
    TAG.lastIndex = 0;
    if (!TAG.test(s) && !hiding()) continue;
    TAG.lastIndex = 0;
    let out = "";
    let at = 0;
    for (let m = TAG.exec(s); m; m = TAG.exec(s)) {
      if (!hiding()) out += s.slice(at, m.index);
      if (m[1] !== undefined) stack.push(isHidden(m[1].trim()));
      else stack.pop();
      at = m.index + m[0].length;
    }
    if (!hiding()) out += s.slice(at);
    if (out !== s) {
      text.data = out;
      if (out.trim() === "" && text.parentElement) emptied.add(text.parentElement);
    }
  }
  for (const n of doomed) (n as HTMLElement).remove();
  // Paragraphs, list items and the like left with nothing in them.
  for (let e of emptied) {
    while (e !== el && e.textContent?.trim() === "" && !e.querySelector("img, .internal-embed, input, iframe, video, audio")) {
      const up = e.parentElement;
      e.remove();
      if (!up) break;
      e = up;
    }
  }
}

/** Redraw every open editor and reading view of a note. */
function refreshViews(plugin: Plugin, affects: (path: string) => boolean): void {
  plugin.app.workspace.iterateAllLeaves((leaf) => {
    const v = leaf.view;
    if (!(v instanceof MarkdownView) || !v.file || !affects(v.file.path)) return;
    (v.editor as unknown as { cm?: EditorView }).cm?.dispatch({ effects: layersChanged.of(null) });
    (v as unknown as { previewMode?: { rerender(full?: boolean): void } }).previewMode?.rerender(true);
  });
}

/** The colors the theme (and Arvnfig's thread color) use for text that stands out. */
function themeColors(): string[] {
  const vars = ["--interactive-accent", "--text-accent", "--link-color", "--link-external-color", "--link-unresolved-color", "--tag-color", "--text-highlight-bg", "--arvnfig-thread-color", "--color-accent"];
  const probe = document.body.createSpan();
  probe.style.display = "none";
  const out: string[] = [];
  for (const v of vars) {
    probe.style.color = "";
    probe.style.color = `var(${v})`;
    const c = getComputedStyle(probe).color;
    if (c) out.push(c);
  }
  probe.remove();
  return out;
}

/** Redraw the Layers panels, so their color dots follow. */
function refreshPanels(plugin: Plugin): void {
  for (const leaf of plugin.app.workspace.getLeavesOfType(LAYERS_VIEW)) (leaf.view as unknown as { draw?: () => void }).draw?.();
}
