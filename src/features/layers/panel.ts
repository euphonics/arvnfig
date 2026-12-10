// The Layers panel: the current note's layers with checkboxes, groups made by
// dragging layers, and if/then rules.

import { ItemView, MarkdownView, Menu, Notice, setIcon, type App, type TFile, type WorkspaceLeaf } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { layerNames, layerState, parseText, scanText, type LayerToken } from "./parse";
import { insertLayerTags } from "./insert";
import { folderKeys, folderLabel, layerColors, renameInConfig, type LayerRule, type LayerStore, type LayerStyle, type NoteLayers } from "./store";

export const LAYERS_VIEW = "arvnfig-layers";

/** The panel's look, added while Arvnfig is loaded. */
export const PANEL_CSS = `
.arvnfig-layers-panel { padding: 8px 12px; font-size: var(--font-ui-small); }
.arvnfig-layers-header { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.arvnfig-layers-title { font-weight: var(--font-semibold); color: var(--text-normal); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.arvnfig-layers-buttons { display: flex; gap: 6px; flex-wrap: wrap; }
.arvnfig-layers-button { display: inline-flex; align-items: center; gap: 4px; font-size: var(--font-ui-smaller); padding: 2px 8px; height: auto; }
.arvnfig-layers-button .svg-icon { width: 14px; height: 14px; }
.arvnfig-layers-group { border: 1px solid var(--background-modifier-border); border-radius: var(--radius-m); padding: 4px 6px; margin-bottom: 8px; }
.arvnfig-layers-group.is-ungrouped { border-style: dashed; }
.arvnfig-layers-group-head { display: flex; align-items: center; gap: 6px; padding-bottom: 4px; margin-bottom: 4px; border-bottom: 1px solid var(--background-modifier-border); font-weight: var(--font-semibold); }
.arvnfig-layers-group-name { flex: 1; cursor: text; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.arvnfig-layers-rename { flex: 1; height: auto; padding: 1px 4px; font-size: inherit; }
.arvnfig-layers-row { display: flex; align-items: center; gap: 4px; padding: 2px 0; border-radius: var(--radius-s); }
.arvnfig-layers-row:hover { background: var(--background-modifier-hover); }
.arvnfig-layers-row label { display: flex; align-items: center; gap: 6px; flex: 1; cursor: pointer; overflow: hidden; }
.arvnfig-layers-row label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.arvnfig-layers-grip { color: var(--text-faint); cursor: grab; display: flex; }
.arvnfig-layers-grip .svg-icon, .arvnfig-layers-remove .svg-icon { width: 14px; height: 14px; }
.arvnfig-layers-remove { padding: 2px; }
.arvnfig-layers-drop.is-drop-target { background: var(--background-modifier-hover); border-color: var(--interactive-accent); }
.arvnfig-layers-new-group { border: 1px dashed var(--background-modifier-border); border-radius: var(--radius-m); padding: 6px; text-align: center; color: var(--text-faint); margin-bottom: 14px; }
.arvnfig-layers-hint, .arvnfig-layers-empty { color: var(--text-faint); font-size: var(--font-ui-smaller); padding: 2px 0; }
.arvnfig-layers-section { font-weight: var(--font-semibold); margin-bottom: 6px; }
.arvnfig-layers-rule { border: 1px solid var(--background-modifier-border); border-radius: var(--radius-m); padding: 4px 6px; margin-bottom: 6px; }
.arvnfig-layers-rule-line { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; padding: 2px 0; }
.arvnfig-layers-rule-line.is-action { padding-left: 12px; }
.arvnfig-layers-rule-line .dropdown { font-size: var(--font-ui-smaller); height: auto; padding: 1px 22px 1px 6px; max-width: 150px; }
.arvnfig-layers-swatch { width: 14px; height: 14px; padding: 0; border: none; border-radius: 50%; cursor: pointer; flex: none; background: none; }
.arvnfig-layers-swatch::-webkit-color-swatch-wrapper { padding: 0; }
.arvnfig-layers-swatch::-webkit-color-swatch { border: 1px solid var(--background-modifier-border); border-radius: 50%; }
.arvnfig-layers-name.is-bold { font-weight: var(--font-bold); }
.arvnfig-layers-name.is-italic { font-style: italic; }
.arvnfig-layers-name.is-underline { text-decoration: underline; }
.arvnfig-layers-scope { display: flex; align-items: center; gap: 6px; font-size: var(--font-ui-smaller); color: var(--text-muted); margin-bottom: 8px; }
.arvnfig-layers-scope .dropdown { font-size: var(--font-ui-smaller); height: auto; padding: 1px 22px 1px 6px; }
.arvnfig-layers-both { display: flex; align-items: center; gap: 4px; font-size: var(--font-ui-smaller); color: var(--text-muted); padding: 2px 0 0 12px; cursor: pointer; }
.arvnfig-layers-fold { display: flex; padding: 0; color: var(--text-muted); }
.arvnfig-layers-fold .svg-icon { width: 14px; height: 14px; }
.arvnfig-layers-count { color: var(--text-faint); font-weight: normal; font-size: var(--font-ui-smaller); }
.arvnfig-layers-group.is-collapsed .arvnfig-layers-group-head { border-bottom: none; padding-bottom: 0; margin-bottom: 0; }
.arvnfig-layers-link { font-size: var(--font-ui-smaller); padding: 0 6px; height: auto; background: none; box-shadow: none; color: var(--text-accent); }
`;
const DRAG_TYPE = "text/arvnfig-layer";

/** The layers in a note: from its open editor if there is one, or its file. */
export async function layersInNote(app: App, file: TFile): Promise<string[]> {
  let names: string[] | null = null;
  app.workspace.iterateAllLeaves((leaf) => {
    const v = leaf.view;
    if (names || !(v instanceof MarkdownView) || v.file !== file) return;
    const parsed = (v.editor as unknown as { cm?: EditorView }).cm?.state.field(layerState, false);
    if (parsed) names = layerNames(parsed);
  });
  return names ?? layerNames(parseText(await app.vault.cachedRead(file)));
}

export class LayersView extends ItemView {
  private file: TFile | null = null;
  private names: string[] = [];
  private stopListening: (() => void) | null = null;
  private renameTarget: string | null = null;
  private layerRenameTarget: string | null = null;

  constructor(leaf: WorkspaceLeaf, private store: LayerStore) {
    super(leaf);
  }

  getViewType(): string { return LAYERS_VIEW; }
  getDisplayText(): string { return "Layers"; }
  getIcon(): string { return "layers"; }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("arvnfig-layers-panel");
    this.stopListening = this.store.onChange((key) => { if (this.file && this.store.covers(key, this.file.path)) this.draw(); });
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => void this.refresh()));
    this.registerEvent(this.app.workspace.on("file-open", () => void this.refresh()));
    // Layers added or removed while typing: look again once typing pauses.
    let timer = 0;
    this.registerEvent(this.app.workspace.on("editor-change", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void this.refresh(), 400);
    }));
    await this.refresh();
  }

  async onClose(): Promise<void> {
    this.stopListening?.();
  }

  /** Find the current note's layers and draw the panel. */
  async refresh(): Promise<void> {
    const active = this.app.workspace.getActiveFile();
    // The panel itself or another sidebar having focus keeps the last note.
    if (active && active.extension === "md") this.file = active;
    const names = this.file ? await layersInNote(this.app, this.file) : [];
    if ((this.renameTarget === null && this.layerRenameTarget === null) || names.join("\n") !== this.names.join("\n")) {
      this.names = names;
      this.draw();
    }
  }

  private cfg(): NoteLayers {
    return this.file ? this.store.get(this.file.path) : { hidden: [], groups: [], rules: [] };
  }

  private save(cfg: NoteLayers): void {
    if (this.file) this.store.set(this.file.path, cfg);
  }

  private setShown(names: readonly string[], shown: boolean): void {
    if (this.file) this.store.setShown(this.file.path, names, shown, this.names);
  }

  draw(): void {
    const el = this.contentEl;
    el.empty();
    if (!this.file) { el.createDiv({ cls: "arvnfig-layers-empty", text: "Open a note to see its layers." }); return; }
    const cfg = this.cfg();
    const header = el.createDiv({ cls: "arvnfig-layers-header" });
    header.createDiv({ cls: "arvnfig-layers-title", text: this.file.basename });
    this.drawScope(el);
    const buttons = header.createDiv({ cls: "arvnfig-layers-buttons" });
    const button = (text: string, icon: string, run: () => void, tip = text) => {
      const b = buttons.createEl("button", { cls: "arvnfig-layers-button", attr: { "aria-label": tip } });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text });
      b.addEventListener("click", run);
    };
    button("New layer", "plus", () => this.insertLayer(), "Insert [= ] and [/=] at the cursor (around the selection), ready for the name");
    if (this.names.length === 0) {
      el.createDiv({ cls: "arvnfig-layers-empty", text: "No layers in this note. Wrap text in [= name] and [/=] to make one." });
      return;
    }
    button("Show all", "eye", () => this.setShown(this.names, true));
    button("Hide all", "eye-off", () => this.setShown(this.names, false));
    if (cfg.groups.length > 0) {
      const open = cfg.groups.some((g) => !g.collapsed);
      button(open ? "Collapse groups" : "Expand groups", open ? "chevrons-down-up" : "chevrons-up-down", () => {
        const c = this.cfg();
        for (const g of c.groups) g.collapsed = open;
        this.save(c);
      });
    }

    const grouped = new Set(cfg.groups.flatMap((g) => g.layers));
    for (const group of cfg.groups) {
      const layers = group.layers.filter((l) => this.names.includes(l));
      this.drawGroup(el, cfg, group.name, layers);
    }
    this.drawGroup(el, cfg, null, this.names.filter((n) => !grouped.has(n)));

    const add = el.createDiv({ cls: "arvnfig-layers-drop arvnfig-layers-new-group", text: "Drop a layer here to start a group" });
    this.dropTarget(add, (name) => {
      const c = this.cfg();
      let n = c.groups.length + 1;
      while (c.groups.some((g) => g.name === `Group ${n}`)) n++;
      for (const g of c.groups) g.layers = g.layers.filter((l) => l !== name);
      c.groups.push({ name: `Group ${n}`, layers: [name] });
      this.save(c);
    });

    this.drawRules(el, cfg);
  }

  /** Whether this note's layers are its own or shared with its folder. */
  private drawScope(parent: HTMLElement): void {
    if (!this.file) return;
    const path = this.file.path;
    const shared = this.store.sharedFolder(path);
    const folder = shared ?? folderKeys(path)[0];
    const row = parent.createDiv({ cls: "arvnfig-layers-scope", attr: { "aria-label": "Shared: what's hidden, groups, rules, colors and styles are the same in every note in the folder and its subfolders, so layers with the same names follow from note to note." } });
    row.createSpan({ text: "Layers for" });
    const s = row.createEl("select", { cls: "dropdown" });
    s.createEl("option", { value: "note", text: "this note only" });
    s.createEl("option", { value: "folder", text: `every note in ${folderLabel(folder)}` });
    s.value = shared ? "folder" : "note";
    s.addEventListener("change", () => {
      const result = this.store.setScope(path, s.value === "folder");
      if (result === "joined") new Notice(`This note now uses the layers shared in ${folderLabel(folder)}. Its own settings were dropped.`);
      this.draw();
    });
  }

  /** A group with its checkbox and layers, or the ungrouped layers (`name` null). */
  private drawGroup(parent: HTMLElement, cfg: NoteLayers, name: string | null, layers: string[]): void {
    if (name === null && layers.length === 0 && cfg.groups.length > 0) {
      const box = parent.createDiv({ cls: "arvnfig-layers-group arvnfig-layers-drop is-ungrouped" });
      box.createDiv({ cls: "arvnfig-layers-hint", text: "Drop a layer here to take it out of its group" });
      this.dropTarget(box, (layer) => this.moveTo(null, layer));
      return;
    }
    const collapsed = name !== null && !!cfg.groups.find((g) => g.name === name)?.collapsed;
    const box = parent.createDiv({ cls: `arvnfig-layers-group arvnfig-layers-drop${name === null ? " is-ungrouped" : ""}${collapsed ? " is-collapsed" : ""}` });
    box.dataset.group = name ?? "";
    if (name !== null) {
      const head = box.createDiv({ cls: "arvnfig-layers-group-head" });
      const fold = head.createSpan({ cls: "clickable-icon arvnfig-layers-fold", attr: { "aria-label": collapsed ? "Expand group" : "Collapse group" } });
      setIcon(fold, collapsed ? "chevron-right" : "chevron-down");
      fold.addEventListener("click", () => {
        const c = this.cfg();
        const g = c.groups.find((x) => x.name === name);
        if (g) g.collapsed = !g.collapsed;
        this.save(c);
      });
      const check = head.createEl("input", { type: "checkbox" });
      const shown = layers.filter((l) => !cfg.hidden.includes(l)).length;
      check.checked = layers.length > 0 && shown === layers.length;
      check.indeterminate = shown > 0 && shown < layers.length;
      check.disabled = layers.length === 0;
      check.addEventListener("change", () => this.setShown(layers, check.checked));
      if (this.renameTarget === name) {
        const input = head.createEl("input", { type: "text", cls: "arvnfig-layers-rename", value: name });
        window.setTimeout(() => { input.focus(); input.select(); }, 0);
        const done = (keep: boolean) => {
          if (this.renameTarget !== name) return;
          this.renameTarget = null;
          const next = input.value.trim();
          if (keep && next && next !== name) this.renameGroup(name, next);
          else this.draw();
        };
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
        input.addEventListener("blur", () => done(true));
      } else {
        const title = head.createSpan({ cls: "arvnfig-layers-group-name", text: name, attr: { "aria-label": "Double-click to rename" } });
        title.addEventListener("dblclick", () => { this.renameTarget = name; this.draw(); });
        if (collapsed) head.createSpan({ cls: "arvnfig-layers-count", text: `${layers.length}` , attr: { "aria-label": `${layers.length} ${layers.length === 1 ? "layer" : "layers"}` } });
      }
      const remove = head.createSpan({ cls: "clickable-icon arvnfig-layers-remove", attr: { "aria-label": "Delete group (its layers stay)" } });
      setIcon(remove, "x");
      remove.addEventListener("click", () => this.deleteGroup(name));
      if (layers.length === 0 && !collapsed) box.createDiv({ cls: "arvnfig-layers-hint", text: "Drop layers here" });
    }
    const colors = layerColors(cfg, this.names);
    for (const layer of collapsed ? [] : layers) {
      const row = box.createDiv({ cls: "arvnfig-layers-row", attr: { draggable: "true" } });
      row.dataset.layer = layer;
      if (this.layerRenameTarget === layer) {
        const input = row.createEl("input", { type: "text", cls: "arvnfig-layers-rename", value: layer });
        window.setTimeout(() => { input.focus(); input.select(); }, 0);
        const done = (keep: boolean) => {
          if (this.layerRenameTarget !== layer) return;
          this.layerRenameTarget = null;
          const next = input.value.trim();
          if (keep && next && next !== layer) void this.renameLayer(layer, next);
          else this.draw();
        };
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); });
        input.addEventListener("blur", () => done(true));
      } else {
        const label = row.createEl("label");
        const check = label.createEl("input", { type: "checkbox" });
        check.checked = !cfg.hidden.includes(layer);
        check.addEventListener("change", () => this.setShown([layer], check.checked));
        const look = cfg.styles?.[layer];
        const name = label.createSpan({ cls: "arvnfig-layers-name", text: layer, attr: { "aria-label": "Double-click to rename" } });
        name.toggleClass("is-bold", !!look?.bold);
        name.toggleClass("is-italic", !!look?.italic);
        name.toggleClass("is-underline", !!look?.underline);
        name.addEventListener("dblclick", (e) => { e.preventDefault(); this.layerRenameTarget = layer; this.draw(); });
      }
      // The color sits on the right, so the checkbox is the only control left of the name.
      const swatch = row.createEl("input", { type: "color", cls: "arvnfig-layers-swatch", attr: { "aria-label": "Color of this layer's text" } });
      swatch.value = toHex(colors.get(layer) ?? "", this.contentEl);
      swatch.addEventListener("change", () => {
        const c = this.cfg();
        c.colors = { ...(c.colors ?? {}), [layer]: swatch.value };
        this.save(c);
      });
      const more = row.createSpan({ cls: "clickable-icon arvnfig-layers-remove", attr: { "aria-label": "Rename, style" } });
      setIcon(more, "more-horizontal");
      more.addEventListener("click", (e) => this.layerMenu(layer, e));
      const grip = row.createSpan({ cls: "arvnfig-layers-grip", attr: { "aria-label": "Drag to a group" } });
      setIcon(grip, "grip-vertical");
      row.addEventListener("dragstart", (e) => {
        e.dataTransfer?.setData(DRAG_TYPE, layer);
        e.dataTransfer?.setData("text/plain", layer);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      });
    }
    this.dropTarget(box, (layer) => this.moveTo(name, layer));
  }

  private dropTarget(el: HTMLElement, onDrop: (layer: string) => void): void {
    el.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.stopPropagation();
      el.addClass("is-drop-target");
    });
    el.addEventListener("dragleave", () => el.removeClass("is-drop-target"));
    el.addEventListener("drop", (e) => {
      const layer = e.dataTransfer?.getData(DRAG_TYPE);
      el.removeClass("is-drop-target");
      if (!layer) return;
      e.preventDefault();
      e.stopPropagation();
      onDrop(layer);
    });
  }

  /** The editor showing the panel's note: the one used last, or any. */
  private noteLeaf(): WorkspaceLeaf | null {
    const isIt = (l: WorkspaceLeaf | null): l is WorkspaceLeaf => !!l && l.view instanceof MarkdownView && l.view.file === this.file;
    const recent = this.app.workspace.getMostRecentLeaf();
    if (isIt(recent)) return recent;
    let found: WorkspaceLeaf | null = null;
    this.app.workspace.iterateAllLeaves((l) => { if (!found && isIt(l)) found = l; });
    return found;
  }

  /** New layer: [= ] and [/=] at the cursor in the note, ready for the name. */
  insertLayer(): void {
    const leaf = this.noteLeaf();
    const view = leaf?.view;
    if (!leaf || !(view instanceof MarkdownView)) { new Notice("Open the note in an editor to add a layer."); return; }
    if (view.getMode() === "preview") { new Notice("Switch to editing to add a layer."); return; }
    const cm = (view.editor as unknown as { cm?: EditorView }).cm;
    if (!cm) return;
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    view.editor.focus();
    insertLayerTags(cm);
  }

  /** Put a layer in a group, or in none (null). */
  moveTo(group: string | null, layer: string): void {
    const cfg = this.cfg();
    for (const g of cfg.groups) g.layers = g.layers.filter((l) => l !== layer);
    if (group !== null) cfg.groups.find((g) => g.name === group)?.layers.push(layer);
    this.save(cfg);
  }

  /** Rename, bold, italic, underline, reset color. */
  private layerMenu(layer: string, e: MouseEvent): void {
    const cfg = this.cfg();
    const look = cfg.styles?.[layer] ?? {};
    const menu = new Menu();
    menu.addItem((i) => i.setTitle("Rename…").setIcon("pencil").onClick(() => { this.layerRenameTarget = layer; this.draw(); }));
    menu.addSeparator();
    const toggle = (title: string, icon: string, key: keyof LayerStyle) => menu.addItem((i) => i.setTitle(title).setIcon(icon).setChecked(!!look[key]).onClick(() => {
      const c = this.cfg();
      const styles = c.styles ?? {};
      styles[layer] = { ...(styles[layer] ?? {}), [key]: !look[key] };
      c.styles = styles;
      this.save(c);
    }));
    toggle("Bold", "bold", "bold");
    toggle("Italic", "italic", "italic");
    toggle("Underline", "underline", "underline");
    if (cfg.colors?.[layer]) {
      menu.addSeparator();
      menu.addItem((i) => i.setTitle("Reset color").setIcon("rotate-ccw").onClick(() => {
        const c = this.cfg();
        if (c.colors) delete c.colors[layer];
        this.save(c);
      }));
    }
    menu.showAtMouseEvent(e);
  }

  /** Rename a layer: every tag in the note, and its settings. Through the editor when it's open, so it can be undone. */
  async renameLayer(from: string, to: string): Promise<void> {
    const file = this.file;
    if (!file) return;
    if (/[\]\n]/.test(to)) { new Notice("A layer name can't have ] in it."); this.draw(); return; }
    const pick = (tokens: readonly LayerToken[]) => tokens.filter((t) => t.name === from);
    let cm: EditorView | null = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (!cm && v instanceof MarkdownView && v.file === file) cm = (v.editor as unknown as { cm?: EditorView }).cm ?? null;
    });
    const view = cm as EditorView | null;
    let count = 0;
    if (view) {
      const tokens = pick(view.state.field(layerState).tokens);
      count = tokens.length;
      if (count) view.dispatch({ changes: tokens.map((t) => ({ from: t.from + 3, to: t.to - 1, insert: to })), userEvent: "input.rename" });
    } else {
      await this.app.vault.process(file, (text) => {
        const tokens = pick(scanText(text));
        count = tokens.length;
        let out = text;
        for (const t of [...tokens].reverse()) out = out.slice(0, t.from + 3) + to + out.slice(t.to - 1);
        return out;
      });
    }
    this.save(renameInConfig(this.cfg(), from, to));
    new Notice(`Renamed layer "${from}" to "${to}" (${count} tag${count === 1 ? "" : "s"}).`);
    await this.refresh();
  }

  private renameGroup(from: string, to: string): void {
    const cfg = this.cfg();
    if (cfg.groups.some((g) => g.name === to)) { this.draw(); return; }
    const group = cfg.groups.find((g) => g.name === from);
    if (group) group.name = to;
    for (const r of cfg.rules) {
      if (r.when.kind === "group" && r.when.name === from) r.when.name = to;
      for (const a of r.then) if (a.kind === "group" && a.name === from) a.name = to;
    }
    this.save(cfg);
  }

  private deleteGroup(name: string): void {
    const cfg = this.cfg();
    cfg.groups = cfg.groups.filter((g) => g.name !== name);
    // Rules about the group go too.
    cfg.rules = cfg.rules
      .filter((r) => !(r.when.kind === "group" && r.when.name === name))
      .map((r) => ({ ...r, then: r.then.filter((a) => !(a.kind === "group" && a.name === name)) }))
      .filter((r) => r.then.length > 0);
    this.save(cfg);
  }

  private drawRules(parent: HTMLElement, cfg: NoteLayers): void {
    const box = parent.createDiv({ cls: "arvnfig-layers-rules" });
    box.createDiv({ cls: "arvnfig-layers-section", text: "Rules" });
    const subjects = [
      ...this.names.map((n) => ({ value: `layer:${n}`, text: n })),
      ...cfg.groups.map((g) => ({ value: `group:${g.name}`, text: `${g.name} (group)` })),
    ];
    const select = (parentEl: HTMLElement, options: { value: string; text: string }[], value: string, onChange: (v: string) => void) => {
      const s = parentEl.createEl("select", { cls: "dropdown" });
      for (const o of options) s.createEl("option", { value: o.value, text: o.text });
      s.value = value;
      s.addEventListener("change", () => onChange(s.value));
      return s;
    };
    const split = (v: string) => {
      const i = v.indexOf(":");
      return { kind: v.slice(0, i) as "layer" | "group", name: v.slice(i + 1) };
    };
    // A rule made or changed runs at once if its "if" is already true.
    const saveRule = (c: NoteLayers, rule: LayerRule | undefined) => {
      if (this.file) this.store.setWithRule(this.file.path, c, rule, this.names);
    };
    const update = (i: number, change: (r: LayerRule) => void) => {
      const c = this.cfg();
      change(c.rules[i]);
      saveRule(c, c.rules[i]);
    };
    cfg.rules.forEach((rule, i) => {
      const row = box.createDiv({ cls: "arvnfig-layers-rule" });
      const when = row.createDiv({ cls: "arvnfig-layers-rule-line" });
      when.createSpan({ text: "If" });
      select(when, subjects, `${rule.when.kind}:${rule.when.name}`, (v) => update(i, (r) => { r.when = { ...r.when, ...split(v) }; }));
      when.createSpan({ text: "is" });
      select(when, [{ value: "1", text: "shown" }, { value: "0", text: "hidden" }], rule.when.shown ? "1" : "0", (v) => update(i, (r) => { r.when.shown = v === "1"; }));
      const del = when.createSpan({ cls: "clickable-icon arvnfig-layers-remove", attr: { "aria-label": "Delete rule" } });
      setIcon(del, "x");
      del.addEventListener("click", () => { const c = this.cfg(); c.rules.splice(i, 1); this.save(c); });
      rule.then.forEach((action, j) => {
        const line = row.createDiv({ cls: "arvnfig-layers-rule-line is-action" });
        line.createSpan({ text: j === 0 ? "then" : "and" });
        select(line, [{ value: "1", text: "show" }, { value: "0", text: "hide" }], action.show ? "1" : "0", (v) => update(i, (r) => { r.then[j].show = v === "1"; }));
        select(line, subjects, `${action.kind}:${action.name}`, (v) => update(i, (r) => { r.then[j] = { ...r.then[j], ...split(v) }; }));
        if (rule.then.length > 1) {
          const x = line.createSpan({ cls: "clickable-icon arvnfig-layers-remove", attr: { "aria-label": "Remove this action" } });
          setIcon(x, "x");
          x.addEventListener("click", () => update(i, (r) => { r.then.splice(j, 1); }));
        }
      });
      const both = row.createEl("label", { cls: "arvnfig-layers-both", attr: { "aria-label": "Each action also runs the other way round: \"if A is shown, then hide B\" also hides A when B is shown. Use it to make layers exclusive." } });
      const bothBox = both.createEl("input", { type: "checkbox" });
      bothBox.checked = !!rule.both;
      bothBox.addEventListener("change", () => update(i, (r) => { if (bothBox.checked) r.both = true; else delete r.both; }));
      both.createSpan({ text: "and vice versa" });
      const more = row.createEl("button", { cls: "arvnfig-layers-link", text: "+ and…" });
      more.addEventListener("click", () => update(i, (r) => { r.then.push({ show: false, ...split(subjects[0].value) }); }));
    });
    const addRule = box.createEl("button", { cls: "arvnfig-layers-button", text: "Add rule" });
    addRule.addEventListener("click", () => {
      const c = this.cfg();
      const first = split(subjects[0].value);
      const second = split((subjects[1] ?? subjects[0]).value);
      c.rules.push({ when: { ...first, shown: true }, then: [{ show: false, ...second }] });
      saveRule(c, c.rules[c.rules.length - 1]);
    });
    box.createDiv({ cls: "arvnfig-layers-hint", text: "A rule runs when its \"if\" becomes true: when you show or hide a layer or group, or another rule does, and when you make or change the rule. A group counts as shown when all of its layers are." });
  }
}

/** A CSS color (a theme variable too) as #rrggbb, for the color picker. */
function toHex(color: string, near: HTMLElement): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  const probe = near.createSpan();
  probe.style.color = color;
  const rgb = getComputedStyle(probe).color;
  probe.remove();
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  if (!m) return "#888888";
  return "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("");
}
