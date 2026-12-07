// Join lines: one command that joins the selected lines into one line.
// Every line break, with any blank lines and spaces around it, becomes a
// single space. With nothing selected, it joins the current paragraph, or
// the current line and the next one. Goes through the editor, so strict
// headings decide about any heading it would change. Runs only when called.

import { MarkdownView, Notice, type Plugin } from "obsidian";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { joinText, linesForCursor, type JoinOptions } from "./joinText";

export function registerJoinLines(plugin: Plugin, options: () => JoinOptions): void {
  const { app } = plugin;
  plugin.addCommand({
    id: "join-lines",
    name: "Join lines",
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(MarkdownView);
      const cm = (view?.editor as unknown as { cm?: unknown } | undefined)?.cm;
      if (!view || view.getMode() !== "source" || !(cm instanceof EditorView)) return false;
      if (!checking) join(cm, options());
      return true;
    },
  });
}

/** Join the lines of each selection (or around each cursor) in one undoable edit. */
export function join(view: EditorView, opts: JoinOptions): void {
  const { state } = view;
  const doc = state.doc;
  const all: string[] | null = state.selection.ranges.some((r) => r.empty) ? doc.toString().split("\n") : null;
  const changes: { from: number; to: number; insert: string }[] = [];
  for (const r of state.selection.ranges) {
    let first: number;
    let last: number;
    if (r.empty) {
      const lines = linesForCursor(all!, doc.lineAt(r.head).number - 1);
      if (!lines) continue;
      [first, last] = [lines[0] + 1, lines[1] + 1];
    } else {
      first = doc.lineAt(r.from).number;
      last = doc.lineAt(r.to).number;
      // A selection ending at the start of a line doesn't take that line.
      if (last > first && doc.line(last).from === r.to) last--;
    }
    if (last <= first) continue;
    const from = doc.line(first).from;
    const to = doc.line(last).to;
    if (changes.some((c) => from <= c.to && to >= c.from)) continue;
    const lines: string[] = [];
    for (let n = first; n <= last; n++) lines.push(doc.line(n).text);
    const insert = joinText(lines, opts);
    changes.push({ from, to, insert });
  }
  if (changes.length === 0) {
    new Notice("Nothing to join: select lines, or put the cursor in a paragraph with more than one line or a line with text after it.");
    return;
  }
  // Each cursor at the end of its joined line, in positions after the edit.
  const order = [...changes].sort((a, b) => a.from - b.from);
  let shift = 0;
  const heads = order.map((c) => {
    const head = c.from + shift + c.insert.length;
    shift += c.insert.length - (c.to - c.from);
    return head;
  });
  view.dispatch({
    changes: order,
    selection: EditorSelection.create(heads.map((h) => EditorSelection.cursor(h))),
    userEvent: "input.join",
    scrollIntoView: true,
  });
}
