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

// Going along a thread, the notes it reaches, the [& suggestions, and
// threads in rendered Markdown. Ported from Brass (threadNavigator.ts,
// threadRender.ts). Changed for Arvnfig: a thread reaches the whole vault,
// or (setting) linked notes and the note's folder, instead of a screenplay
// project. Nothing here runs while you type, except the [& list while it's open.

import {
  EditorSuggest,
  MarkdownView,
  Notice,
  Platform,
  TFile,
  editorInfoField,
  type App,
  type Editor,
  type EditorPosition,
  type EditorSuggestContext,
  type EditorSuggestTriggerInfo,
} from "obsidian";
import { EditorView } from "@codemirror/view";
import { filterThreadNames, findNoteThreads, findThreads, orderedPlaces, stepPlace, type ThreadMark } from "./parse";
import { threadElement, type ThreadDisplay } from "./editor";

/** How far Alt+click, the panel and the [& list reach. */
export type ThreadReach = "vault" | "project" | "linked";

/**
 * The notes a thread can reach from `file`. Project: the note's project
 * folder (Arvnfig's projects, and Brass's, Longform's and Projects' when that
 * setting is on), plus linked notes; a note outside any project reaches as
 * Nearby notes does.
 */
export function threadScope(app: App, file: TFile, reach: ThreadReach, projectFolder: (path: string) => string | null = () => null): TFile[] {
  if (reach === "vault") return app.vault.getMarkdownFiles();
  const files = new Map<string, TFile>([[file.path, file]]);
  const byPath = (path: string) => {
    const f = app.vault.getAbstractFileByPath(path);
    return f instanceof TFile && f.extension === "md" ? f : null;
  };
  const links = app.metadataCache.resolvedLinks;
  for (const target of Object.keys(links[file.path] ?? {})) {
    const f = byPath(target);
    if (f) files.set(f.path, f);
  }
  for (const [source, targets] of Object.entries(links)) {
    if (file.path in targets) {
      const f = byPath(source);
      if (f) files.set(f.path, f);
    }
  }
  // The project folder, or the note's folder, and its subfolders; never the whole vault for a note at its top.
  const home = reach === "project" ? projectFolder(file.path) : null;
  const folder = home ? app.vault.getFolderByPath(home) : file.parent;
  if (folder && !folder.isRoot()) {
    const prefix = folder.path + "/";
    for (const f of app.vault.getMarkdownFiles()) if (f.path.startsWith(prefix)) files.set(f.path, f);
  }
  return [...files.values()];
}

/** The notice when a thread has nowhere else to go. */
export function onlyPlaceNotice(name: string, across: boolean): string {
  const panel = `${Platform.isMacOS ? "Cmd" : "Ctrl"}+click to show the Threads panel.`;
  return across
    ? `🧵 ${name}: this is the only place in this thread. ${panel}`
    : `🧵 ${name}: the only place in this note. Alt+click to look in other notes. ${panel}`;
}

/** The threads in each reachable note, read when asked and kept until the note changes. */
export class ThreadIndex {
  private cache = new Map<string, { mtime: number; marks: ThreadMark[]; text: string }>();
  /** Reads under way, so asking twice for a note reads it once. */
  private pending = new Map<string, Promise<{ marks: ThreadMark[]; text: string }>>();
  private warming: Promise<void> | null = null;

  constructor(private readonly app: App, private readonly reach: () => ThreadReach, private readonly projectFolder: (path: string) => string | null = () => null) {}

  private fresh(file: TFile): { marks: ThreadMark[]; text: string } | null {
    const cached = this.cache.get(file.path);
    return cached && cached.mtime === file.stat.mtime ? cached : null;
  }

  private read(file: TFile): Promise<{ marks: ThreadMark[]; text: string }> {
    const cached = this.fresh(file);
    if (cached) return Promise.resolve(cached);
    const running = this.pending.get(file.path);
    if (running) return running;
    const mtime = file.stat.mtime;
    const job = this.app.vault.cachedRead(file).then((text) => {
      const marks = findNoteThreads(text);
      // Only notes with threads keep their text (the panel shows their lines).
      const entry = { mtime, marks, text: marks.length > 0 ? text : "" };
      this.cache.set(file.path, entry);
      return entry;
    }).finally(() => this.pending.delete(file.path));
    this.pending.set(file.path, job);
    return job;
  }

  forget(path: string): void {
    this.cache.delete(path);
  }

  /**
   * Read every note in the background, a few at a time with pauses, so the
   * first [& list, Alt+click or panel doesn't wait for the whole vault.
   */
  warm(): Promise<void> {
    if (this.warming) return this.warming;
    this.warming = (async () => {
      const files = this.app.vault.getMarkdownFiles();
      for (let i = 0; i < files.length; i += 40) {
        await Promise.all(files.slice(i, i + 40).map((f) => this.read(f).catch(() => null)));
        await new Promise((r) => window.setTimeout(r, 5));
      }
    })().finally(() => { this.warming = null; });
    return this.warming;
  }

  /** True when every note `file` can reach has been read and is unchanged. */
  ready(file: TFile): boolean {
    return threadScope(this.app, file, this.reach(), this.projectFolder).every((f) => f.path === file.path || this.fresh(f) !== null);
  }

  /** Thread names from the notes already read, plus `liveText` for `file`: never waits. */
  namesNow(file: TFile, liveText: string): { name: string; count: number }[] {
    const places = new Map<string, ThreadMark[]>([[file.path, findNoteThreads(liveText)]]);
    for (const f of threadScope(this.app, file, this.reach(), this.projectFolder)) {
      if (f.path === file.path) continue;
      const cached = this.fresh(f);
      if (cached && cached.marks.length > 0) places.set(f.path, cached.marks);
    }
    return countNames(places);
  }

  /** The places in each note `file` can reach, using `liveText` (its unsaved text) for `file` itself. */
  async places(file: TFile, liveText: string): Promise<{ places: Map<string, ThreadMark[]>; firstPaths: string[]; texts: Map<string, string> }> {
    const files = threadScope(this.app, file, this.reach(), this.projectFolder);
    const places = new Map<string, ThreadMark[]>();
    const texts = new Map<string, string>();
    await Promise.all(files.map(async (other) => {
      const { marks, text } = other.path === file.path ? { marks: findNoteThreads(liveText), text: liveText } : await this.read(other);
      if (marks.length > 0) {
        places.set(other.path, marks);
        texts.set(other.path, text);
      }
    }));
    if (!places.has(file.path) && files.every((f) => f.path !== file.path)) {
      const marks = findNoteThreads(liveText);
      if (marks.length > 0) { places.set(file.path, marks); texts.set(file.path, liveText); }
    }
    return { places, firstPaths: [file.path], texts };
  }

  /** Every thread name `file` can reach, with how often it's used. */
  async names(file: TFile, liveText: string): Promise<{ name: string; count: number }[]> {
    const { places } = await this.places(file, liveText);
    return countNames(places);
  }
}

function countNames(places: Map<string, ThreadMark[]>): { name: string; count: number }[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const marks of places.values()) {
    for (const mark of marks) {
      const entry = counts.get(mark.key);
      if (entry) entry.count += 1;
      else counts.set(mark.key, { name: mark.name, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export class ThreadNavigator {
  readonly index: ThreadIndex;

  constructor(readonly app: App, reach: () => ThreadReach, projectFolder?: (path: string) => string | null) {
    this.index = new ThreadIndex(app, reach, projectFolder);
  }

  /** Go from the place `mark` (in `view`'s note) to the next one in its thread. */
  async open(view: EditorView, mark: ThreadMark, step: 1 | -1, across = false): Promise<void> {
    const file = view.state.field(editorInfoField, false)?.file ?? null;
    if (!file) return;
    const text = view.state.doc.toString();
    const { places, firstPaths } = across
      ? await this.index.places(file, text)
      : { places: new Map([[file.path, findNoteThreads(text)]]), firstPaths: [file.path] };
    const target = stepPlace(orderedPlaces(places, mark.key, firstPaths), { path: file.path, from: mark.from }, step);
    if (!target) {
      new Notice(onlyPlaceNotice(mark.name, across));
      return;
    }
    if (target.path === file.path) {
      view.dispatch({ selection: { anchor: target.to }, effects: EditorView.scrollIntoView(target.to, { y: "center" }) });
      view.focus();
      return;
    }
    await this.goTo(target.path, target.to);
  }

  /**
   * From a thread in rendered Markdown: the `nth` thread named `key` at or
   * after line `line` of the note at `path`, then the next place along it.
   */
  async openRendered(path: string, line: number, key: string, nth: number, step: 1 | -1, across: boolean): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const open = this.app.workspace.getLeavesOfType("markdown").map((l) => l.view)
      .find((v): v is MarkdownView => v instanceof MarkdownView && v.file?.path === path);
    const text = open?.editor.getValue() ?? (await this.app.vault.cachedRead(file));
    let start = 0;
    for (let i = 0; i < line; i++) {
      const next = text.indexOf("\n", start);
      if (next === -1) break;
      start = next + 1;
    }
    const all = findNoteThreads(text).filter((m) => m.key === key);
    const after = all.filter((m) => m.from >= start);
    const mark = after[nth] ?? after[0] ?? all[0];
    if (!mark) return;
    const { places, firstPaths } = across ? await this.index.places(file, text) : { places: new Map([[file.path, all]]), firstPaths: [file.path] };
    const target = stepPlace(orderedPlaces(places, key, firstPaths), { path: file.path, from: mark.from }, step);
    if (!target) {
      new Notice(onlyPlaceNotice(mark.name, across));
      return;
    }
    await this.goTo(target.path, target.to);
  }

  /** Open `path` (in the note's open tab if it has one, else this tab or a new one) with the cursor at `offset`. */
  async goTo(path: string, offset: number, newTab = false): Promise<void> {
    const { workspace, vault } = this.app;
    const file = vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const open = newTab ? undefined : workspace.getLeavesOfType("markdown").find((l) => l.view instanceof MarkdownView && l.view.file?.path === path);
    const leaf = open ?? workspace.getLeaf(newTab ? "tab" : false);
    if (open) workspace.setActiveLeaf(open, { focus: true });
    else await leaf.openFile(file);
    const opened = leaf.view;
    if (!(opened instanceof MarkdownView)) return;
    const editor = opened.editor;
    const pos = editor.offsetToPos(offset);
    editor.setCursor(pos);
    editor.scrollIntoView({ from: pos, to: pos }, true);
    editor.focus();
  }

  /** The thread on the cursor's line nearest the cursor, as offsets in the note. */
  nearest(view: EditorView): ThreadMark | null {
    const head = view.state.selection.main.head;
    const line = view.state.doc.lineAt(head);
    const marks = findThreads(line.text).map((m) => ({ ...m, from: m.from + line.from, to: m.to + line.from }));
    if (marks.length === 0) return null;
    return marks.reduce((best, m) => (Math.abs(m.from - head) < Math.abs(best.from - head) ? m : best));
  }

  /** The thread the cursor is in or right next to (no selection), as offsets in the note. */
  markAtCursor(view: EditorView): ThreadMark | null {
    const { selection, doc } = view.state;
    if (selection.ranges.length > 1 || !selection.main.empty) return null;
    const head = selection.main.head;
    const line = doc.lineAt(head);
    for (const m of findThreads(line.text)) {
      if (head >= line.from + m.from && head <= line.from + m.to) return { ...m, from: line.from + m.from, to: line.from + m.to };
    }
    return null;
  }

  /** The command: go along the thread nearest the cursor on its line. */
  openFromCursor(editor: Editor, step: 1 | -1, across = false): void {
    const view = (editor as unknown as { cm?: unknown }).cm;
    if (!(view instanceof EditorView)) return;
    const mark = this.nearest(view);
    if (!mark) {
      new Notice("No thread on this line. Threads look like [&name].");
      return;
    }
    void this.open(view, mark, step, across);
  }
}

/** Typing `[&` lists the thread names already used, most used first; typing more narrows it by word starts (see filterThreadNames). */
export class ThreadSuggest extends EditorSuggest<{ name: string; count: number }> {
  constructor(app: App, private readonly navigator: ThreadNavigator, private readonly enabled: () => boolean) {
    super(app);
  }

  onTrigger(cursor: EditorPosition, editor: Editor): EditorSuggestTriggerInfo | null {
    if (!this.enabled()) return null;
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const match = /\[&([^\]\n]*)$/u.exec(before);
    if (!match) return null;
    return { start: { line: cursor.line, ch: match.index + 2 }, end: cursor, query: match[1] ?? "" };
  }

  async getSuggestions(context: EditorSuggestContext): Promise<{ name: string; count: number }[]> {
    if (!context.file) return [];
    // Leave out the thread being typed, so "[&f" doesn't list "f" itself.
    const { editor, start, end } = context;
    const text = editor.getValue();
    const from = editor.posToOffset(start) - 2;
    let to = editor.posToOffset(end);
    if (text.charAt(to) === "]") to += 1;
    const live = text.slice(0, Math.max(0, from)) + text.slice(to);
    const index = this.navigator.index;
    // Before every note has been read, list what's known now rather than
    // wait for the vault; the full list comes once reading is done.
    if (!index.ready(context.file)) {
      void index.warm().then(() => this.refresh());
      return filterThreadNames(index.namesNow(context.file, live), context.query).slice(0, 20);
    }
    const names = await index.names(context.file, live);
    return filterThreadNames(names, context.query).slice(0, 20);
  }

  /** Ask again with the same text, if the list is still open (Obsidian's internal trigger). */
  private refresh(): void {
    const context = this.context;
    if (!context?.file) return;
    (this as unknown as { trigger?: (editor: Editor, file: TFile, force: boolean) => void }).trigger?.(context.editor, context.file, true);
  }

  renderSuggestion(value: { name: string; count: number }, el: HTMLElement): void {
    el.createSpan({ text: `🧵 ${value.name}` });
    el.createSpan({ cls: "arvnfig-thread-count", text: ` ${value.count}` });
  }

  selectSuggestion(value: { name: string; count: number }): void {
    const context = this.context;
    if (!context) return;
    const { editor, start, end } = context;
    // Replace a "]" already after the cursor rather than doubling it.
    const close = editor.getLine(end.line).slice(end.ch).startsWith("]") ? 1 : 0;
    editor.replaceRange(`${value.name}]`, start, { line: end.line, ch: end.ch + close });
    editor.setCursor({ line: start.line, ch: start.ch + value.name.length + 1 });
  }
}

/**
 * Put `suggest` first in Obsidian's list of editor suggesters: the first one
 * that claims a keystroke wins, and a word-completion plugin listed earlier
 * would take over after `[&`. The thread list only claims text right after
 * `[&`. Uses Obsidian's internal `workspace.editorSuggest.suggests`.
 */
export function putSuggestFirst(app: App, suggest: unknown): void {
  const list = (app.workspace as unknown as { editorSuggest?: { suggests?: unknown[] } }).editorSuggest?.suggests;
  if (!Array.isArray(list)) return;
  const at = list.indexOf(suggest);
  if (at > 0) {
    list.splice(at, 1);
    list.unshift(suggest);
  }
}

/**
 * Draw each `[&name]` in the text of `root` as a thread (reading view, and
 * callouts and tables in Live Preview). `onClick` gets the mark, how many
 * threads with the same name came before it in `root`, and the mouse event.
 */
export function renderThreads(root: HTMLElement, display: ThreadDisplay, onClick: (mark: ThreadMark, nth: number, event: MouseEvent) => void): void {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (!text.data.includes("[&")) continue;
    if (text.parentElement?.closest("code, pre, .arvnfig-thread, .brass-thread")) continue;
    nodes.push(text);
  }
  const seen = new Map<string, number>();
  for (const node of nodes) {
    const marks = findThreads(node.data);
    if (marks.length === 0) continue;
    const fragment = root.ownerDocument.createDocumentFragment();
    let at = 0;
    for (const mark of marks) {
      fragment.append(node.data.slice(at, mark.from));
      const nth = seen.get(mark.key) ?? 0;
      seen.set(mark.key, nth + 1);
      const el = threadElement(mark, display);
      el.addEventListener("mousedown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        onClick(mark, nth, event);
      });
      el.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      fragment.append(el);
      at = mark.to;
    }
    fragment.append(node.data.slice(at));
    node.replaceWith(fragment);
  }
}
