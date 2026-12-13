// Find and replace across a folder, or the whole vault: a sidebar panel with
// the same options as the find bar (match case, whole word, regex, preserve
// case), results grouped by note with a checkbox for each match, and Replace
// all behind a box where you type "yes". Notes are read in batches in the
// background; nothing runs while you type in the editor.

import { Text } from "@codemirror/state";
import { ItemView, MarkdownView, Modal, Notice, TFile, TFolder, setIcon, type App, type Plugin, type WorkspaceLeaf } from "obsidian";
import { buildRegex, findMatches, replaceChosen as replaceInText, replacementFor, type FindOptions, type Match } from "./findText";

export const FIND_IN_FOLDER_VIEW = "arvnfig-find-in-folder";
const MAX_MATCHES = 5000;

interface Hit { from: number; to: number; text: string; match: Match; line: number; lineText: string; lineFrom: number; on: boolean }
interface NoteHits { file: TFile; mtime: number; hits: Hit[]; open: boolean }

/** The confirm box: Replace stays off until "yes" is typed. */
class TypeYesModal extends Modal {
  constructor(app: App, private files: number, private matches: number, private onYes: () => void) { super(app); }
  onOpen(): void {
    this.modalEl.addClass("arvnfig-find-confirm");
    this.titleEl.setText("Replace in other notes");
    this.contentEl.createEl("p", { text: `This is a destructive change impacting ${this.files} file${this.files === 1 ? "" : "s"}. Are you sure?` });
    this.contentEl.createEl("p", { cls: "setting-item-description", text: `${this.matches} match${this.matches === 1 ? "" : "es"} will be replaced. This can't be undone with Ctrl+Z. Type yes to go ahead.` });
    const input = this.contentEl.createEl("input", { type: "text", attr: { placeholder: "yes" } });
    input.addClass("arvnfig-find-confirm-input");
    const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
    const go = buttons.createEl("button", { text: "Replace", cls: "mod-warning" });
    go.disabled = true;
    buttons.createEl("button", { text: "Cancel", cls: "mod-cancel" }).addEventListener("click", () => this.close());
    const ready = () => input.value.trim().toLowerCase() === "yes";
    input.addEventListener("input", () => { go.disabled = !ready(); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && ready()) { this.close(); this.onYes(); } });
    go.addEventListener("click", () => { if (ready()) { this.close(); this.onYes(); } });
    window.setTimeout(() => input.focus(), 0);
  }
  onClose(): void { this.contentEl.empty(); }
}

export class FindInFolderView extends ItemView {
  query = "";
  replace = "";
  path = "";
  options: FindOptions = { matchCase: false, wholeWord: false, regex: false, preserveCase: false };
  results: NoteHits[] = [];
  status = "";
  /** The search running now; the tests wait on it. */
  searching: Promise<void> = Promise.resolve();
  private run = 0;
  private timer = 0;
  private resultsEl!: HTMLElement;
  private statusEl!: HTMLElement;
  private replaceBtn!: HTMLButtonElement;
  findInput!: HTMLInputElement;
  replaceInput!: HTMLInputElement;
  pathInput!: HTMLInputElement;

  constructor(leaf: WorkspaceLeaf) { super(leaf); }
  getViewType(): string { return FIND_IN_FOLDER_VIEW; }
  getDisplayText(): string { return "Find in folder"; }
  getIcon(): string { return "text-search"; }

  async onOpen(): Promise<void> {
    const el = this.contentEl;
    el.empty();
    el.addClass("arvnfig-find-panel");
    const row = (cls: string) => el.createDiv({ cls: `arvnfig-find-row ${cls}` });

    const find = row("is-find");
    this.findInput = find.createEl("input", { type: "text", attr: { placeholder: "Find", spellcheck: "false" } });
    const toggles: [keyof FindOptions, string, string][] = [["matchCase", "case-sensitive", "Match case"], ["wholeWord", "whole-word", "Match whole word"], ["regex", "regex", "Use regular expression"]];
    for (const [key, icon, label] of toggles) this.optionButton(find, key, icon, label);

    const rep = row("is-replace");
    this.replaceInput = rep.createEl("input", { type: "text", attr: { placeholder: "Replace", spellcheck: "false" } });
    this.optionButton(rep, "preserveCase", "case-upper", "Preserve case");

    const where = row("is-path");
    where.createSpan({ cls: "arvnfig-find-label", text: "In" });
    this.pathInput = where.createEl("input", { type: "text", attr: { placeholder: "Folder (empty: the whole vault)", spellcheck: "false" } });
    this.pathInput.value = this.path;

    const act = row("is-actions");
    this.statusEl = act.createSpan({ cls: "arvnfig-find-status" });
    this.replaceBtn = act.createEl("button", { text: "Replace all", cls: "mod-warning" });
    this.replaceBtn.addEventListener("click", () => this.confirmReplace());

    this.resultsEl = el.createDiv({ cls: "arvnfig-find-results" });

    this.findInput.addEventListener("input", () => { this.query = this.findInput.value; this.later(); });
    this.replaceInput.addEventListener("input", () => { this.replace = this.replaceInput.value; this.drawResults(); });
    this.pathInput.addEventListener("input", () => { this.path = this.pathInput.value; this.later(); });
    for (const input of [this.findInput, this.pathInput]) input.addEventListener("keydown", (e) => { if (e.key === "Enter") this.searchNow(); });
    this.drawResults();
  }

  private optionButton(parent: HTMLElement, key: keyof FindOptions, icon: string, label: string): void {
    const b = parent.createDiv({ cls: "clickable-icon arvnfig-find-option", attr: { "aria-label": label, "data-option": key } });
    setIcon(b, icon);
    b.toggleClass("is-active", this.options[key]);
    b.addEventListener("click", () => {
      this.options[key] = !this.options[key];
      b.toggleClass("is-active", this.options[key]);
      if (key === "preserveCase") this.drawResults(); else this.searchNow();
    });
  }

  /** Start in a folder (when the panel is opened for a note). */
  setPath(path: string): void {
    this.path = path;
    if (this.pathInput) this.pathInput.value = path;
    if (this.query) this.searchNow();
  }

  private later(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.searchNow(), 350);
  }

  searchNow(): Promise<void> {
    window.clearTimeout(this.timer);
    this.searching = this.search();
    return this.searching;
  }

  private files(): TFile[] | string {
    const path = this.path.trim().replace(/^\/+|\/+$/g, "");
    if (!path) return this.app.vault.getMarkdownFiles();
    const folder = this.app.vault.getAbstractFileByPath(path);
    if (!(folder instanceof TFolder)) return `No folder "${path}".`;
    return this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(path + "/"));
  }

  private async search(): Promise<void> {
    const run = ++this.run;
    this.results = [];
    if (!this.query) { this.status = ""; this.drawResults(); return; }
    try { buildRegex(this.query, this.options); } catch (e) { this.status = `Not a valid regular expression: ${(e as Error).message}`; this.drawResults(); return; }
    const files = this.files();
    if (typeof files === "string") { this.status = files; this.drawResults(); return; }
    files.sort((a, b) => a.path.localeCompare(b.path));
    this.status = "Searching…";
    this.drawResults();
    let total = 0;
    for (let i = 0; i < files.length; i++) {
      if (run !== this.run) return;
      const file = files[i];
      const data = await this.app.vault.cachedRead(file);
      const doc = Text.of(data.split("\n"));
      const matches = findMatches(doc, this.query, this.options);
      if (matches.length) {
        const hits = matches.slice(0, MAX_MATCHES - total).map((m) => {
          const line = doc.lineAt(m.from);
          return { from: m.from, to: m.to, text: data.slice(m.from, m.to), match: m, line: line.number, lineText: line.text, lineFrom: line.from, on: true };
        });
        this.results.push({ file, mtime: file.stat.mtime, hits, open: true });
        total += hits.length;
        if (total >= MAX_MATCHES) break;
      }
      if (i % 40 === 39) { this.drawResults(); await sleep(0); }
    }
    if (run !== this.run) return;
    const notes = this.results.length;
    this.status = total === 0 ? "No results." : `${total}${total >= MAX_MATCHES ? "+" : ""} result${total === 1 ? "" : "s"} in ${notes} note${notes === 1 ? "" : "s"}`;
    this.drawResults();
  }

  chosen(): { notes: number; matches: number } {
    const notes = this.results.filter((n) => n.hits.some((h) => h.on));
    return { notes: notes.length, matches: notes.reduce((a, n) => a + n.hits.filter((h) => h.on).length, 0) };
  }

  drawResults(): void {
    if (!this.resultsEl) return;
    this.statusEl.setText(this.status);
    const { notes, matches } = this.chosen();
    this.replaceBtn.disabled = matches === 0;
    this.replaceBtn.setText(matches ? `Replace ${matches} in ${notes} note${notes === 1 ? "" : "s"}` : "Replace all");
    const el = this.resultsEl;
    el.empty();
    for (const note of this.results) {
      const head = el.createDiv({ cls: "arvnfig-find-note" });
      const fold = head.createSpan({ cls: "arvnfig-find-fold" });
      setIcon(fold, note.open ? "chevron-down" : "chevron-right");
      fold.addEventListener("click", () => { note.open = !note.open; this.drawResults(); });
      const box = head.createEl("input", { type: "checkbox" });
      box.checked = note.hits.every((h) => h.on);
      box.indeterminate = !box.checked && note.hits.some((h) => h.on);
      box.addEventListener("change", () => { note.hits.forEach((h) => (h.on = box.checked)); this.drawResults(); });
      head.createSpan({ cls: "arvnfig-find-note-name", text: note.file.path.replace(/\.md$/, "") });
      head.createSpan({ cls: "arvnfig-find-count", text: String(note.hits.length) });
      if (!note.open) continue;
      for (const hit of note.hits) {
        const r = el.createDiv({ cls: "arvnfig-find-hit" });
        const hb = r.createEl("input", { type: "checkbox" });
        hb.checked = hit.on;
        hb.addEventListener("change", () => { hit.on = hb.checked; this.drawResults(); });
        const t = r.createSpan({ cls: "arvnfig-find-line" });
        const start = hit.from - hit.lineFrom;
        const end = Math.min(hit.lineText.length, hit.to - hit.lineFrom);
        const lead = Math.max(0, start - 30);
        t.appendText((lead > 0 ? "…" : "") + hit.lineText.slice(lead, start));
        t.createEl("mark", { cls: this.replace ? "is-replaced" : "", text: hit.lineText.slice(start, end) || "⏎" });
        if (this.replace || this.options.preserveCase) t.createEl("ins", { text: replacementFor(hit.match, this.replace, this.options) });
        t.appendText(hit.lineText.slice(end, end + 80));
        t.addEventListener("click", () => void this.openHit(note.file, hit));
      }
    }
  }

  private async openHit(file: TFile, hit: Hit): Promise<void> {
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file, { active: true });
    const v = leaf.view;
    if (v instanceof MarkdownView) {
      const ed = v.editor;
      ed.setSelection(ed.offsetToPos(hit.from), ed.offsetToPos(hit.to));
      ed.scrollIntoView({ from: ed.offsetToPos(hit.from), to: ed.offsetToPos(hit.to) }, true);
    }
  }

  private confirmReplace(): void {
    const { notes, matches } = this.chosen();
    if (!matches) return;
    new TypeYesModal(this.app, notes, matches, () => void this.replaceChosen()).open();
  }

  /** Replace the checked matches. A note that changed since the search keeps the matches that moved. */
  async replaceChosen(): Promise<{ replaced: number; notes: number; skipped: number }> {
    let replaced = 0;
    let notes = 0;
    let skipped = 0;
    const query = this.query;
    const template = this.replace;
    const o = { ...this.options };
    for (const note of this.results) {
      const want = note.hits.filter((h) => h.on);
      if (!want.length) continue;
      const wanted = new Map(want.map((h) => [h.from, h.text]));
      let count = 0;
      await this.app.vault.process(note.file, (data) => {
        const r = replaceInText(Text.of(data.split("\n")), query, template, o, (m) => wanted.get(m.from) === data.slice(m.from, m.to));
        count = r.count;
        return r.text;
      });
      replaced += count;
      skipped += want.length - count;
      if (count) notes++;
    }
    new Notice(`Replaced ${replaced} match${replaced === 1 ? "" : "es"} in ${notes} note${notes === 1 ? "" : "s"}.` + (skipped ? ` ${skipped} skipped: their notes changed since the search.` : ""), 5000);
    await this.searchNow();
    return { replaced, notes, skipped };
  }
}

const CSS = `
.arvnfig-find-panel { display: flex; flex-direction: column; gap: 6px; }
.arvnfig-find-row { display: flex; align-items: center; gap: 4px; }
.arvnfig-find-row input[type=text] { flex: 1; min-width: 0; }
.arvnfig-find-option.is-active { color: var(--text-on-accent); background: var(--interactive-accent); }
.arvnfig-find-label { color: var(--text-muted); font-size: var(--font-ui-small); }
.arvnfig-find-row.is-actions { justify-content: space-between; }
.arvnfig-find-status { color: var(--text-muted); font-size: var(--font-ui-small); }
.arvnfig-find-results { overflow-y: auto; font-size: var(--font-ui-small); }
.arvnfig-find-note { display: flex; align-items: center; gap: 4px; margin-top: 6px; font-weight: var(--font-semibold); }
.arvnfig-find-note-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.arvnfig-find-count { color: var(--text-muted); font-weight: normal; }
.arvnfig-find-fold { cursor: pointer; display: inline-flex; color: var(--text-muted); }
.arvnfig-find-hit { display: flex; align-items: flex-start; gap: 4px; padding-left: 18px; }
.arvnfig-find-line { cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arvnfig-find-line:hover { color: var(--text-normal); background: var(--background-modifier-hover); }
.arvnfig-find-line mark.is-replaced { text-decoration: line-through; }
.arvnfig-find-line ins { text-decoration: none; background: color-mix(in srgb, var(--color-green) 25%, transparent); }
.arvnfig-find-confirm-input { width: 100%; }
`;

export function registerFindInFolder(plugin: Plugin): void {
  const { app } = plugin;
  plugin.registerView(FIND_IN_FOLDER_VIEW, (leaf) => new FindInFolderView(leaf));
  const style = document.head.createEl("style", { attr: { id: "arvnfig-find-folder-css" } });
  style.textContent = CSS;
  plugin.register(() => style.remove());
  const open = async () => {
    // The current note's folder, taken before the panel takes the focus.
    const file = app.workspace.getActiveFile();
    const folder = file?.parent && !file.parent.isRoot() ? file.parent.path : "";
    let leaf = app.workspace.getLeavesOfType(FIND_IN_FOLDER_VIEW)[0];
    if (!leaf) {
      const left = app.workspace.getLeftLeaf(false);
      if (!left) return;
      await left.setViewState({ type: FIND_IN_FOLDER_VIEW, active: true });
      leaf = left;
    }
    await app.workspace.revealLeaf(leaf);
    const view = leaf.view as FindInFolderView;
    view.setPath(folder);
    // Selected text on one line starts the search.
    const sel = app.workspace.getActiveViewOfType(MarkdownView)?.editor.getSelection() ?? "";
    if (sel && !sel.includes("\n")) { view.findInput.value = sel; view.query = sel; void view.searchNow(); }
    view.findInput.focus();
    view.findInput.select();
  };
  plugin.addCommand({ id: "find-in-folder", name: "Find and replace in this folder", callback: () => void open() });
  plugin.addRibbonIcon("text-search", "Find and replace in this folder", () => void open());
}
