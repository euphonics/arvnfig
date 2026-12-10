// Insert a new layer: [= ] and [/=] around the selection (or at the cursor),
// with the cursor where the name goes.

import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

const OPEN = "[= ";

export function insertLayerTags(view: EditorView): void {
  const { from, to } = view.state.selection.main;
  view.dispatch({
    changes: [{ from, insert: OPEN + "]" }, { from: to, insert: "[/=]" }],
    selection: EditorSelection.cursor(from + OPEN.length),
    userEvent: "input.type",
    scrollIntoView: true,
  });
}
