/*
 * Copyright 2026 Christian Grobmeier
 * Modifications copyright 2026 arvn
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// The Threads panel: every thread the current note can reach, as a tree
// like Obsidian's search results. Each thread opens to its notes, each note
// to its lines; click a line to go there. Ported from Brass
// (threadsView.ts, deleteThreadModal.ts) as a sidebar view of its own.

import { ItemView, MarkdownView, Modal, Notice, Setting, TFile, setIcon, type App, type WorkspaceLeaf } from "obsidian";
import { orderedPlaces, removeThread, stripThreads, type ThreadDeleteLeaves, type ThreadPlace } from "./parse";
import type { ThreadNavigator } from "./navigate";

export const THREADS_VIEW = "arvnfig-threads";

interface ThreadSummary {
  key: string;
  name: string;
  places: ThreadPlace[];
}

/** The text of the line holding `offset`, without its threads. */
function lineAround(text: string, offset: number): string {
  const start = text.lastIndexOf("\n", offset - 1) + 1;
  const endAt = text.indexOf("\n", offset);
  return stripThreads(text.slice(start, endAt === -1 ? text.length : endAt)).trim();
}

/** Places of one thread, grouped by note in order. */
function groupByNote(places: readonly ThreadPlace[]): { path: string; places: ThreadPlace[] }[] {
  const groups: { path: string; places: ThreadPlace[] }[] = [];
  for (const place of places) {
    const last = groups[groups.length - 1];
    if (last && last.path === place.path) last.places.push(place);
    else groups.push({ path: place.path, places: [place] });
  }
  return groups;
}

export const THREADS_CSS = `
.arvnfig-thread { cursor: pointer; color: var(--arvnfig-thread-color, var(--color-orange)); white-space: nowrap; }
.arvnfig-thread:hover { text-decoration: underline; }
.arvnfig-thread-italic { font-style: italic; }
.arvnfig-thread-bold { font-weight: var(--bold-weight, bold); }
.arvnfig-thread-with-text.arvnfig-thread-right .arvnfig-thread-spool { margin-left: 0.15em; }
.arvnfig-thread-with-text.arvnfig-thread-left .arvnfig-thread-spool { margin-right: 0.15em; }
.markdown-source-view.mod-cm6 .arvnfig-thread-source, .markdown-source-view.mod-cm6 .arvnfig-thread-source * { color: var(--arvnfig-thread-color, var(--color-orange)); }
.arvnfig-thread-count { color: var(--text-faint); font-size: var(--font-ui-smaller); }
.arvnfig-threads { padding: 0 4px; }
.arvnfig-threads-header { display: flex; align-items: center; justify-content: space-between; padding: 6px 4px; }
.arvnfig-threads-title { font-weight: var(--font-semibold); }
.arvnfig-threads-buttons { display: flex; gap: 2px; }
.arvnfig-threads-empty { color: var(--text-muted); padding: 8px 4px; font-size: var(--font-ui-small); }
.arvnfig-threads-self, .arvnfig-threads-place { display: flex; align-items: center; gap: 4px; padding: 2px 4px; border-radius: var(--radius-s); cursor: pointer; font-size: var(--font-ui-small); }
.arvnfig-threads-self:hover, .arvnfig-threads-place:hover { background: var(--background-modifier-hover); }
.arvnfig-threads-self.is-active { background: var(--background-modifier-active-hover); }
.arvnfig-threads-chevron { display: flex; color: var(--text-faint); transition: transform 100ms; }
.arvnfig-threads-chevron svg { width: 12px; height: 12px; }
.arvnfig-threads-item.is-collapsed > .arvnfig-threads-self > .arvnfig-threads-chevron { transform: rotate(-90deg); }
.arvnfig-threads-item.is-collapsed > .arvnfig-threads-children { display: none; }
.arvnfig-threads-children { padding-left: 14px; }
.arvnfig-threads-name, .arvnfig-threads-note-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.arvnfig-threads-note-name { color: var(--text-muted); }
.arvnfig-threads-once { color: var(--text-faint); font-size: var(--font-ui-smaller); }
.arvnfig-threads-place { color: var(--text-normal); padding-left: 18px; }
.arvnfig-threads-delete { opacity: 0; }
.arvnfig-threads-self:hover .arvnfig-threads-delete, .arvnfig-threads-delete:focus { opacity: 1; }
.arvnfig-delete-thread-warning { color: var(--text-error); }
`;

export class ThreadsView extends ItemView {
  /** The thread last picked in the editor (highlighted, kept open). */
  private selected: string | null = null;
  private readonly expanded = new Set<string>();
  /** Note groups shown closed, as "threadKey\npath". */
  private readonly closedNotes = new Set<string>();
  private generation = 0;
  private shown = "";
  private keys: string[] = [];
  private file: TFile | null = null;

  constructor(leaf: WorkspaceLeaf, private readonly navigator: ThreadNavigator, private readonly deleteLeaves: () => ThreadDeleteLeaves) {
    super(leaf);
  }

  getViewType(): string { return THREADS_VIEW; }
  getDisplayText(): string { return "Threads"; }
  getIcon(): string { return "spool"; }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("arvnfig-threads");
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.refresh()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.refresh()));
    // Threads added or removed while typing: look again once typing pauses.
    let timer = 0;
    this.registerEvent(this.app.workspace.on("editor-change", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => this.refresh(), 600);
    }));
    this.registerEvent(this.app.vault.on("modify", (f) => this.navigator.index.forget(f.path)));
    this.refresh();
  }

  /** Open one thread (by its key) and scroll to it, or with null clear the highlight. */
  select(key: string | null): void {
    this.selected = key;
    if (key !== null) this.expanded.add(key);
    this.shown = "";
    this.refresh();
  }

  refresh(): void {
    const generation = ++this.generation;
    void this.render(() => generation === this.generation);
  }

  private activeView(): MarkdownView | null {
    const active = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (active?.file) return active;
    // The panel itself having focus keeps the last note.
    if (!this.file) return null;
    return this.app.workspace.getLeavesOfType("markdown").map((l) => l.view)
      .find((v): v is MarkdownView => v instanceof MarkdownView && v.file?.path === this.file?.path) ?? null;
  }

  private async render(current: () => boolean): Promise<void> {
    const view = this.activeView();
    const file = view?.file ?? null;
    if (!view || !(file instanceof TFile)) {
      if (this.shown !== "none") this.show("none", (el) => el.createDiv({ cls: "arvnfig-threads-empty", text: "Open a note to see its threads." }));
      return;
    }
    this.file = file;
    const { places, firstPaths, texts } = await this.navigator.index.places(file, view.editor.getValue());
    if (!current()) return;
    const keys = new Map<string, string>();
    for (const marks of places.values()) for (const mark of marks) if (!keys.has(mark.key)) keys.set(mark.key, mark.name);
    const threads: ThreadSummary[] = [...keys].map(([key, name]) => ({ key, name, places: orderedPlaces(places, key, firstPaths) }));
    threads.sort((a, b) => b.places.length - a.places.length || a.name.localeCompare(b.name));
    const lines = threads.map((t) => t.places.map((p) => lineAround(texts.get(p.path) ?? "", p.from)));
    // Only redraw when something changed, so the list doesn't flicker while you type.
    const signature = JSON.stringify([file.path, this.selected, threads.map((t, at) => [t.key, t.places.map((p, i) => [p.path, p.from, lines[at]?.[i]])])]);
    if (signature === this.shown) return;
    this.keys = threads.map((t) => t.key);
    this.show(signature, (el) => this.renderTree(el, threads, lines, file));
  }

  private show(signature: string, draw: (el: HTMLElement) => void): void {
    this.shown = signature;
    this.contentEl.empty();
    draw(this.contentEl);
  }

  /** A row that opens and closes `item`, with a chevron, like search. */
  private toggleRow(item: HTMLElement, row: HTMLElement, isOpen: boolean, onToggle: (open: boolean) => void): void {
    const chevron = createDiv({ cls: "arvnfig-threads-chevron" });
    setIcon(chevron, "right-triangle");
    row.prepend(chevron);
    item.toggleClass("is-collapsed", !isOpen);
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.setAttribute("aria-expanded", String(isOpen));
    const set = (open: boolean) => {
      item.toggleClass("is-collapsed", !open);
      row.setAttribute("aria-expanded", String(open));
      onToggle(open);
    };
    row.addEventListener("click", () => set(item.hasClass("is-collapsed")));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); set(item.hasClass("is-collapsed")); }
      else if (event.key === "ArrowRight") set(true);
      else if (event.key === "ArrowLeft") set(false);
    });
  }

  /** Ask, then take the thread out of every note it's in. */
  private askDelete(thread: ThreadSummary): void {
    const paths = [...new Set(thread.places.map((p) => p.path))];
    new DeleteThreadModal(this.app, thread.name, thread.places.length, paths.length, this.deleteLeaves(), () => void this.deleteThread(thread.key, thread.name, paths)).open();
  }

  /** A note open in an editor changes there, so unsaved typing isn't lost; the rest change on disk. */
  async deleteThread(key: string, name: string, paths: readonly string[]): Promise<void> {
    const keepText = this.deleteLeaves() === "text";
    const open = new Map<string, MarkdownView>();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const v = leaf.view;
      if (v instanceof MarkdownView && v.file) open.set(v.file.path, v);
    }
    let notes = 0;
    let failed = 0;
    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      try {
        const view = open.get(path);
        if (view) {
          const editor = view.editor;
          const before = editor.getValue();
          const after = removeThread(before, key, keepText);
          if (after === before) continue;
          // Replace only the part that changed, so the cursor stays put.
          let start = 0;
          while (start < before.length && before[start] === after[start]) start += 1;
          let end = 0;
          while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
          editor.replaceRange(after.slice(start, after.length - end), editor.offsetToPos(start), editor.offsetToPos(before.length - end));
        } else {
          let changed = false;
          await this.app.vault.process(file, (text) => {
            const next = removeThread(text, key, keepText);
            changed = next !== text;
            return next;
          });
          if (!changed) continue;
        }
        this.navigator.index.forget(path);
        notes += 1;
      } catch (error) {
        failed += 1;
        console.error(`Arvnfig: couldn't delete thread in ${path}`, error);
      }
    }
    const what = `${notes} ${notes === 1 ? "note" : "notes"}`;
    new Notice(failed > 0 ? `Deleted the thread ${name} from ${what}; ${failed} couldn't be changed.` : `Deleted the thread ${name} from ${what}.`);
    if (this.selected === key) this.selected = null;
    this.expanded.delete(key);
    this.shown = "";
    this.refresh();
  }

  private renderTree(el: HTMLElement, threads: ThreadSummary[], lines: string[][], file: TFile): void {
    const header = el.createDiv({ cls: "arvnfig-threads-header" });
    header.createDiv({ cls: "arvnfig-threads-title", text: "Threads" });
    if (threads.length === 0) {
      el.createDiv({ cls: "arvnfig-threads-empty", text: `No threads reach ${file.basename}. Add one with [&name].` });
      return;
    }
    const buttons = header.createDiv({ cls: "arvnfig-threads-buttons" });
    const button = (icon: string, label: string, open: boolean) => {
      const control = buttons.createDiv({ cls: "clickable-icon", attr: { "aria-label": label, role: "button", tabindex: "0" } });
      setIcon(control, icon);
      const run = () => {
        if (open) for (const key of this.keys) this.expanded.add(key);
        else this.expanded.clear();
        this.closedNotes.clear();
        for (const item of Array.from(el.querySelectorAll<HTMLElement>(".arvnfig-threads-item"))) {
          item.toggleClass("is-collapsed", !open);
          item.querySelector(":scope > .arvnfig-threads-self")?.setAttribute("aria-expanded", String(open));
        }
      };
      control.addEventListener("click", run);
      control.addEventListener("keydown", (event) => { if (event.key === "Enter") run(); });
    };
    button("chevrons-up-down", "Expand all", true);
    button("chevrons-down-up", "Collapse all", false);

    const list = el.createDiv({ cls: "arvnfig-threads-list" });
    let selectedRow: HTMLElement | null = null;
    threads.forEach((thread, at) => {
      const item = list.createDiv({ cls: "arvnfig-threads-item arvnfig-threads-thread" });
      const row = item.createDiv({ cls: "arvnfig-threads-self" });
      if (thread.key === this.selected) { row.addClass("is-active"); selectedRow = row; }
      row.createSpan({ cls: "arvnfig-threads-name", text: `🧵 ${thread.name}` });
      if (thread.places.length === 1) row.createSpan({ cls: "arvnfig-threads-once", text: "Used once" });
      row.createSpan({ cls: "arvnfig-thread-count", text: String(thread.places.length) });
      const remove = row.createDiv({ cls: "clickable-icon arvnfig-threads-delete", attr: { "aria-label": `Delete the thread ${thread.name} everywhere`, role: "button", tabindex: "0" } });
      setIcon(remove, "trash-2");
      const askDelete = (event: Event) => { event.preventDefault(); event.stopPropagation(); this.askDelete(thread); };
      remove.addEventListener("click", askDelete);
      remove.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") askDelete(event); });
      this.toggleRow(item, row, this.expanded.has(thread.key), (open) => { if (open) this.expanded.add(thread.key); else this.expanded.delete(thread.key); });
      const children = item.createDiv({ cls: "arvnfig-threads-children" });
      let index = 0;
      for (const group of groupByNote(thread.places)) {
        const noteKey = `${thread.key}\n${group.path}`;
        const noteItem = children.createDiv({ cls: "arvnfig-threads-item arvnfig-threads-group" });
        const noteRow = noteItem.createDiv({ cls: "arvnfig-threads-self arvnfig-threads-note" });
        const note = this.app.vault.getAbstractFileByPath(group.path);
        noteRow.createSpan({ cls: "arvnfig-threads-note-name", text: note instanceof TFile ? note.basename : group.path });
        noteRow.createSpan({ cls: "arvnfig-thread-count", text: String(group.places.length) });
        this.toggleRow(noteItem, noteRow, !this.closedNotes.has(noteKey), (open) => { if (open) this.closedNotes.delete(noteKey); else this.closedNotes.add(noteKey); });
        const placesEl = noteItem.createDiv({ cls: "arvnfig-threads-children" });
        for (const place of group.places) {
          const line = lines[at]?.[index] ?? "";
          index += 1;
          const placeEl = placesEl.createDiv({ cls: "arvnfig-threads-place", text: line === "" ? "(on its own line)" : line });
          placeEl.setAttribute("role", "button");
          placeEl.setAttribute("tabindex", "0");
          const go = (newTab: boolean) => void this.navigator.goTo(place.path, place.to, newTab);
          placeEl.addEventListener("click", (event) => go(event.ctrlKey || event.metaKey));
          placeEl.addEventListener("keydown", (event) => { if (event.key === "Enter") go(false); });
        }
      }
    });
    (selectedRow as HTMLElement | null)?.scrollIntoView({ block: "nearest" });
  }
}

/** The word to type before the delete button works. */
const DELETE_WORD = "YES";

/** "3 places in 2 notes", "1 place in 1 note". */
export function placesLabel(places: number, notes: number): string {
  return `${places} ${places === 1 ? "place" : "places"} in ${notes} ${notes === 1 ? "note" : "notes"}`;
}

/**
 * Asks before deleting a thread everywhere: says what will go and what
 * stays, warns that it can't be undone, and only lets Delete work after
 * YES is typed.
 */
export class DeleteThreadModal extends Modal {
  constructor(app: App, private readonly name: string, private readonly places: number, private readonly notes: number,
    private readonly leaves: ThreadDeleteLeaves, private readonly onDelete: () => void) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(`Delete the thread 🧵 ${this.name}?`);
    this.contentEl.createEl("p", { text: `This removes [&${this.name}] from ${placesLabel(this.places, this.notes)}.` });
    this.contentEl.createEl("p", {
      text: this.leaves === "text"
        ? `A thread with its own text leaves the text: [&${this.name}|the pistol] becomes "the pistol". Change this in Settings → Arvnfig → Threads.`
        : `A thread with its own text loses the text too: [&${this.name}|the pistol] goes, words and all. Change this in Settings → Arvnfig → Threads.`,
    });
    this.contentEl.createEl("p", { cls: "arvnfig-delete-thread-warning", text: "This can't be undone." });
    let typed = "";
    let input: HTMLInputElement | null = null;
    let deleteButton: HTMLButtonElement | null = null;
    const unlocked = () => typed.trim().toUpperCase() === DELETE_WORD;
    const run = () => {
      if (!unlocked()) return;
      this.close();
      this.onDelete();
    };
    new Setting(this.contentEl).setName(`Type ${DELETE_WORD} to delete`).addText((text) => {
      text.inputEl.setAttribute("autocomplete", "off");
      text.inputEl.setAttribute("spellcheck", "false");
      text.onChange((value) => {
        const upper = value.toUpperCase();
        if (upper !== value) text.setValue(upper);
        typed = upper;
        if (deleteButton) deleteButton.disabled = !unlocked();
      });
      text.inputEl.addEventListener("keydown", (event) => { if (event.key === "Enter") run(); });
      input = text.inputEl;
    });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) => {
        b.setButtonText("Delete").setWarning().onClick(run);
        deleteButton = b.buttonEl;
        deleteButton.disabled = true;
      });
    (input as HTMLInputElement | null)?.focus();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
