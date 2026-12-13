// The Arvnfig pane: the per-note switches for the note you're in, in one
// place in the sidebar. Each switch writes the note's own property, so it
// saves with the note. Redraws when you change notes or the note's
// properties change; nothing runs while you type.

import { ItemView, MarkdownView, Setting, TFile, type Plugin, type WorkspaceLeaf } from "obsidian";

export const NOTE_PANE_VIEW = "arvnfig-note";

export interface NotePaneSources {
  comments: { enabled: () => boolean; stateOf: (file: TFile) => { shown: boolean; count: number | null }; toggle: (file: TFile) => Promise<void> };
  /** The property that turns on heading aliases for a note. */
  aliasProperty: () => string;
  /** The note's project folder, or null. */
  projectOf: (path: string) => string | null;
}

class NotePaneView extends ItemView {
  file: TFile | null = null;
  constructor(leaf: WorkspaceLeaf, private sources: NotePaneSources) { super(leaf); }
  getViewType(): string { return NOTE_PANE_VIEW; }
  getDisplayText(): string { return "Arvnfig: this note"; }
  getIcon(): string { return "sliders-horizontal"; }
  async onOpen(): Promise<void> { this.follow(); }

  /** Follow the note you're in (the pane itself taking the focus doesn't count). */
  follow(): void {
    const v = this.app.workspace.getActiveViewOfType(MarkdownView);
    const f = v?.file ?? this.app.workspace.getActiveFile();
    if (f && f.extension === "md") this.file = f;
    else if (f) this.file = null;
    this.draw();
  }

  draw(): void {
    const el = this.contentEl;
    el.empty();
    el.addClass("arvnfig-note-pane");
    const file = this.file;
    if (!file) { el.createEl("p", { cls: "arvnfig-note-pane-empty", text: "Open a note to see its settings." }); return; }
    el.createEl("h4", { text: file.basename });
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    const s = this.sources;

    if (s.comments.enabled()) {
      const c = s.comments.stateOf(file);
      new Setting(el)
        .setName("Show comments")
        .setDesc(c.count === null ? "Line comments in this note." : `${c.count} line comment${c.count === 1 ? "" : "s"} in this note.`)
        .addToggle((t) => t.setValue(c.shown).onChange(async () => { await s.comments.toggle(file); }));
    }

    const prop = s.aliasProperty();
    const aliasesOn = fm[prop] === true || fm[prop] === "true";
    new Setting(el)
      .setName("Heading aliases")
      .setDesc("The note's headings become its aliases, kept up to date.")
      .addToggle((t) => t.setValue(aliasesOn).onChange(async (v) => {
        await this.app.fileManager.processFrontMatter(file, (f) => { if (v) f[prop] = true; else delete f[prop]; });
      }));

    const project = s.projectOf(file.path);
    const row = new Setting(el).setName("Project").setDesc(project ?? "None");
    const run = (id: string) => (this.app as unknown as { commands: { executeCommandById(id: string): boolean } }).commands.executeCommandById(`arvnfig:${id}`);
    if (project) row.addButton((b) => b.setButtonText("Stop using it").onClick(() => { run("project-remove"); window.setTimeout(() => this.draw(), 300); }));
    else {
      if (file.parent && !file.parent.isRoot()) row.addButton((b) => b.setButtonText("Use this folder").onClick(() => { run("project-from-note-folder"); window.setTimeout(() => this.draw(), 300); }));
      row.addButton((b) => b.setButtonText("Choose…").onClick(() => run("project-from-folder")));
    }
  }
}

export function registerNotePane(plugin: Plugin, sources: NotePaneSources): { redraw: () => void } {
  const { app } = plugin;
  plugin.registerView(NOTE_PANE_VIEW, (leaf) => new NotePaneView(leaf, sources));
  const panes = () => app.workspace.getLeavesOfType(NOTE_PANE_VIEW).map((l) => l.view).filter((v): v is NotePaneView => v instanceof NotePaneView);
  const open = async () => {
    let leaf = app.workspace.getLeavesOfType(NOTE_PANE_VIEW)[0];
    if (!leaf) {
      const right = app.workspace.getRightLeaf(false);
      if (!right) return;
      await right.setViewState({ type: NOTE_PANE_VIEW, active: true });
      leaf = right;
    }
    await app.workspace.revealLeaf(leaf);
  };
  plugin.addCommand({ id: "open-note-pane", name: "Open the Arvnfig pane for this note", callback: () => void open() });
  plugin.addRibbonIcon("sliders-horizontal", "Open the Arvnfig pane for this note", () => void open());
  plugin.registerEvent(app.workspace.on("active-leaf-change", () => panes().forEach((p) => p.follow())));
  plugin.registerEvent(app.workspace.on("file-open", () => panes().forEach((p) => p.follow())));
  plugin.registerEvent(app.metadataCache.on("changed", (file) => panes().forEach((p) => { if (p.file === file) p.draw(); })));
  plugin.registerEvent(app.vault.on("rename", () => panes().forEach((p) => p.draw())));
  return { redraw: () => panes().forEach((p) => p.draw()) };
}
