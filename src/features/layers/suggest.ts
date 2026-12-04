// Layer suggestions: typing [l lists the note's layers, so an existing one can
// be picked instead of typed. Picking inserts [l name]; the closing [/l] is
// left to you, since you're usually wrapping text that's already there.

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

interface LayerSuggestion { name: string; isNew: boolean }

/** "[l", or "[l " and the start of a name, just before the cursor. */
const TRIGGER = /\[[lL](?: ([^\]\n]*))?$/;

export class LayerSuggest extends EditorSuggest<LayerSuggestion> {
  constructor(app: App, private enabled: () => boolean) {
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
    return { start: { line: cursor.line, ch: m.index }, end: cursor, query: m[1] ?? "" };
  }

  getSuggestions(ctx: EditorSuggestContext): LayerSuggestion[] {
    const cm = (ctx.editor as unknown as { cm?: EditorView }).cm;
    const parsed = cm?.state.field(layerState, false);
    const query = ctx.query.trim();
    const q = query.toLowerCase();
    const names = parsed ? layerNames(parsed) : [];
    const found = names.filter((n) => n.toLowerCase().includes(q))
      // Names that start with what's typed come first.
      .sort((a, b) => Number(!a.toLowerCase().startsWith(q)) - Number(!b.toLowerCase().startsWith(q)));
    const exact = names.some((n) => n.toLowerCase() === q);
    return query && !exact ? [...found.map((name) => ({ name, isNew: false })), { name: query, isNew: true }] : found.map((name) => ({ name, isNew: false }));
  }

  renderSuggestion(s: LayerSuggestion, el: HTMLElement): void {
    el.addClass("mod-complex");
    const content = el.createDiv({ cls: "suggestion-content" });
    content.createDiv({ cls: "suggestion-title", text: s.name });
    if (s.isNew) content.createDiv({ cls: "suggestion-note", text: "New layer" });
  }

  selectSuggestion(s: LayerSuggestion): void {
    const ctx = this.context;
    if (!ctx) return;
    const { editor, start, end } = ctx;
    const tag = `[l ${s.name}]`;
    // Obsidian may have already closed the bracket: "[l|]".
    const closed = editor.getRange(end, { line: end.line, ch: end.ch + 1 }) === "]";
    editor.replaceRange(tag, start, closed ? { line: end.line, ch: end.ch + 1 } : end);
    editor.setCursor({ line: start.line, ch: start.ch + tag.length });
  }
}
