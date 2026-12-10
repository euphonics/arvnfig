// Layer suggestions: typing [= (or [l) lists the note's layers, so an existing
// one can be picked instead of typed. When the note shares its layers with a
// folder, the layers of the folder's other notes follow. Picking inserts [= name], and the
// closing [/=] after it unless that's turned off in the settings.

import {
  EditorSuggest,
  type App,
  type Editor,
  type EditorPosition,
  type EditorSuggestContext,
  type EditorSuggestTriggerInfo,
  type TFile,
} from "obsidian";
import type { EditorView } from "@codemirror/view";
import { layerNames, layerState } from "./parse";
import type { FolderLayers } from "./folderNames";

interface LayerSuggestion { name: string; isNew: boolean; elsewhere?: boolean }

/** "[=" or "[l", or that and a space and the start of a name, just before the cursor. */
const TRIGGER = /\[([lL]|=)(?: ([^\]\n]*))?$/;

export class LayerSuggest extends EditorSuggest<LayerSuggestion> {
  constructor(
    app: App,
    private enabled: () => boolean,
    private autoClose: () => boolean,
    private folders: FolderLayers,
    /** The folder a note shares its layers with ("a/b/" or "/"), or null. */
    private sharedFolder: (path: string) => string | null,
  ) {
    super(app);
    this.limit = 50;
    this.setInstructions([
      { command: "↑↓", purpose: "to choose" },
      { command: "↵", purpose: "to insert the layer tag" },
      { command: "esc", purpose: "to dismiss" },
    ]);
  }

  onTrigger(cursor: EditorPosition, editor: Editor, _file: TFile | null): EditorSuggestTriggerInfo | null {
    if (!this.enabled()) return null;
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const m = TRIGGER.exec(before);
    // "[[l" is a link, and "\[l" is plain text.
    if (!m || before[m.index - 1] === "[" || before[m.index - 1] === "\\") return null;
    return { start: { line: cursor.line, ch: m.index }, end: cursor, query: m[2] ?? "" };
  }

  getSuggestions(ctx: EditorSuggestContext): LayerSuggestion[] {
    const cm = (ctx.editor as unknown as { cm?: EditorView }).cm;
    const parsed = cm?.state.field(layerState, false);
    const query = ctx.query.trim();
    const q = query.toLowerCase();
    const own = parsed ? layerNames(parsed) : [];
    const names = [...own, ...this.folderNames(ctx).filter((n) => !own.includes(n))];
    const found = names.filter((n) => n.toLowerCase().includes(q))
      // Names that start with what's typed come first.
      .sort((a, b) => Number(!a.toLowerCase().startsWith(q)) - Number(!b.toLowerCase().startsWith(q)));
    const exact = names.some((n) => n.toLowerCase() === q);
    const listed = found.map((name) => ({ name, isNew: false, elsewhere: !own.includes(name) }));
    return query && !exact ? [...listed, { name: query, isNew: true }] : listed;
  }

  /** The layers of the other notes in the folder this note shares its layers with. */
  private folderNames(ctx: EditorSuggestContext): string[] {
    const path = ctx.file?.path;
    const folder = path ? this.sharedFolder(path) : null;
    if (!path || folder === null) return [];
    // Not all read yet: list what's known now, and again once they are.
    if (!this.folders.ready(folder, path)) void this.folders.warm(folder, path).then(() => this.refresh());
    return this.folders.namesNow(folder, path);
  }

  /** Ask again with the same text, if the list is still open (Obsidian's internal trigger). */
  private refresh(): void {
    const ctx = this.context;
    if (!ctx?.file) return;
    (this as unknown as { trigger?: (editor: Editor, file: TFile, force: boolean) => void }).trigger?.(ctx.editor, ctx.file, true);
  }

  renderSuggestion(s: LayerSuggestion, el: HTMLElement): void {
    el.addClass("mod-complex");
    const content = el.createDiv({ cls: "suggestion-content" });
    content.createDiv({ cls: "suggestion-title", text: s.name });
    if (s.isNew) content.createDiv({ cls: "suggestion-note", text: "New layer" });
    else if (s.elsewhere) content.createDiv({ cls: "suggestion-note", text: "In other notes in the folder" });
  }

  selectSuggestion(s: LayerSuggestion): void {
    const ctx = this.context;
    if (!ctx) return;
    const { editor, start, end } = ctx;
    // Keep the symbol typed: [l gets [l name][/l], [= gets [= name][/=].
    const symbol = editor.getRange({ line: start.line, ch: start.ch + 1 }, { line: start.line, ch: start.ch + 2 });
    const tag = `[${symbol} ${s.name}]`;
    // Obsidian may have already closed the bracket: "[=|]".
    const closed = editor.getRange(end, { line: end.line, ch: end.ch + 1 }) === "]";
    const rest = editor.getLine(end.line).slice(end.ch + (closed ? 1 : 0));
    const close = this.autoClose() && !rest.startsWith("[/") ? `[/${symbol}]` : "";
    editor.replaceRange(tag + close, start, closed ? { line: end.line, ch: end.ch + 1 } : end);
    editor.setCursor({ line: start.line, ch: start.ch + tag.length });
  }
}
