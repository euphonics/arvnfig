// Wrap text: Wrap in quotes, plus one command per wrapper added in settings
// ("Wrap in *", "Wrap in (…)"). Each wraps the selection, or with nothing
// selected the current line's text (its indent and Markdown markers stay
// outside). Goes through the editor, so strict headings decide about any
// heading it would change. Runs only when called.

import { MarkdownView, Notice, type Plugin } from "obsidian";
import { EditorSelection, type ChangeSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { QUOTES, lineBody, wrapperId, wrapperName, type Wrapper } from "./wrapText";

/** Registers the commands; call the returned function after the wrappers in settings change. */
export function registerWrap(plugin: Plugin, wrappers: () => Wrapper[]): () => void {
  const add = (id: string, name: string, w: Wrapper) => plugin.addCommand({
    id,
    name,
    checkCallback: (checking) => {
      const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
      const cm = (view?.editor as unknown as { cm?: unknown } | undefined)?.cm;
      if (!view || view.getMode() !== "source" || !(cm instanceof EditorView)) return false;
      if (!checking) wrap(cm, w);
      return true;
    },
  });
  add("wrap-in-quotes", "Wrap in quotes", QUOTES);
  let added = new Set<string>();
  const sync = () => {
    const now = new Map(wrappers().map((w) => [wrapperId(w), w] as const));
    for (const id of added) if (!now.has(id)) plugin.removeCommand(id);
    for (const [id, w] of now) if (!added.has(id)) add(id, `Wrap in ${wrapperName(w)}`, w);
    added = new Set(now.keys());
  };
  sync();
  return sync;
}

/** Wrap each selection, or the text of the line at each cursor, in one undoable edit. */
export function wrap(view: EditorView, w: Wrapper): void {
  const { state } = view;
  const doc = state.doc;
  const spans: { from: number; to: number; empty: boolean }[] = [];
  for (const r of state.selection.ranges) {
    let from = r.from;
    let to = r.to;
    if (r.empty) {
      const line = doc.lineAt(r.head);
      const body = lineBody(line.text);
      if (!body) continue;
      [from, to] = [line.from + body[0], line.from + body[1]];
    }
    if (spans.some((s) => from < s.to && to > s.from || from === s.from && to === s.to)) continue;
    spans.push({ from, to, empty: r.empty });
  }
  if (spans.length === 0) {
    new Notice("Nothing to wrap: select some text, or put the cursor on a line with text.");
    return;
  }
  const specs: ChangeSpec[] = spans.flatMap((s) => [{ from: s.from, insert: w.open }, { from: s.to, insert: w.close }]);
  const changes = state.changes(specs);
  // The wrapped text stays selected, inside the marks; a cursor stays on its character.
  const ranges = state.selection.ranges.map((r) => {
    if (r.empty) {
      const span = spans.find((s) => s.empty && r.head >= s.from && r.head <= s.to);
      const assoc = span && r.head === span.to ? -1 : 1;
      return EditorSelection.cursor(changes.mapPos(r.head, assoc));
    }
    const forward = r.anchor <= r.head;
    const from = changes.mapPos(r.from, 1);
    const to = changes.mapPos(r.to, -1);
    return forward ? EditorSelection.range(from, to) : EditorSelection.range(to, from);
  });
  view.dispatch({
    changes,
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
    userEvent: "input.wrap",
    scrollIntoView: true,
  });
}
