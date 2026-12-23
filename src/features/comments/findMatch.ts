// Where Obsidian's find bar's current match is, per editor, so a hidden
// comment holding the match is shown while the bar is on it.
//
// Obsidian draws the match with its find bar's `highlight` and takes it away
// with `clear` (it doesn't move the cursor until you click in the note). They
// are on a class Obsidian doesn't export, so it's taken from the first find
// bar found, as Find bar options does. Escape closes the bar without going
// through anything that can be wrapped, so closing is watched on the page.
// Runs only when the bar moves to a match, never while you type in the note.

import { StateEffect, StateField } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { EditorPosition, Plugin } from "obsidian";

export interface FindMatch { from: number; to: number }

export const setFindMatch = StateEffect.define<FindMatch | null>();

export const findMatchField = StateField.define<FindMatch | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFindMatch)) return e.value;
    if (value && tr.docChanged) return { from: tr.changes.mapPos(value.from, 1), to: tr.changes.mapPos(value.to, -1) };
    return value;
  },
});

interface BarEditor { cm?: EditorView; posToOffset(p: EditorPosition): number }
interface Bar { editor?: BarEditor; containerEl?: HTMLElement; searchContainerEl?: HTMLElement; highlight(ranges: { from: EditorPosition; to: EditorPosition }[]): unknown; clear(): unknown; hide(): unknown }

function isBar(x: unknown): x is Bar {
  const b = x as Partial<Bar> | null | undefined;
  return !!b && typeof b.highlight === "function" && typeof b.clear === "function" && typeof b.hide === "function" && typeof b.editor?.posToOffset === "function";
}

/** Bars already watched for closing. */
const watched = new WeakSet<Bar>();

/** When the bar leaves the page, its match goes too. */
function watchClose(bar: Bar): void {
  if (watched.has(bar) || !bar.containerEl || !bar.searchContainerEl) return;
  watched.add(bar);
  const search = bar.searchContainerEl;
  new MutationObserver((_records, observer) => {
    if (search.isConnected) return;
    tell(bar, null);
    observer.disconnect();
    watched.delete(bar);
  }).observe(bar.containerEl, { childList: true });
}

function tell(bar: Bar, match: FindMatch | null): void {
  if (match) watchClose(bar);
  const cm = bar.editor?.cm;
  if (!cm || cm.state.field(findMatchField, false) === undefined) return;
  const now = cm.state.field(findMatchField);
  if (now === match || (now && match && now.from === match.from && now.to === match.to)) return;
  cm.dispatch({ effects: setFindMatch.of(match) });
}

export function registerFindMatch(plugin: Plugin): void {
  const { workspace } = plugin.app;
  plugin.registerEditorExtension(findMatchField);
  let restore: (() => void) | null = null;
  const patch = () => {
    if (restore) return;
    workspace.iterateAllLeaves((leaf) => {
      const bar = (leaf.view as unknown as { editMode?: { search?: unknown } }).editMode?.search;
      if (restore || !isBar(bar)) return;
      const proto = Object.getPrototypeOf(bar) as Bar;
      const highlight = proto.highlight;
      const clear = proto.clear;
      const hide = proto.hide;
      // Before Obsidian draws and scrolls to the match, so its line is shown by then.
      const newHighlight = function (this: Bar, ranges: { from: EditorPosition; to: EditorPosition }[]) {
        try {
          const r = ranges?.[0];
          if (r && this.editor) tell(this, { from: this.editor.posToOffset(r.from), to: this.editor.posToOffset(r.to) });
        } catch { /* never get in the way of the find bar */ }
        return highlight.call(this, ranges);
      };
      const newClear = function (this: Bar) {
        try { tell(this, null); } catch { /* as above */ }
        return clear.call(this);
      };
      // Closing the bar: the comment hides again, unless the cursor is on its line.
      const newHide = function (this: Bar) {
        try { tell(this, null); } catch { /* as above */ }
        return hide.call(this);
      };
      proto.highlight = newHighlight;
      proto.clear = newClear;
      proto.hide = newHide;
      restore = () => {
        if (proto.highlight === newHighlight) proto.highlight = highlight;
        if (proto.clear === newClear) proto.clear = clear;
        if (proto.hide === newHide) proto.hide = hide;
      };
    });
  };
  workspace.onLayoutReady(patch);
  plugin.registerEvent(workspace.on("active-leaf-change", patch));
  plugin.registerEvent(workspace.on("layout-change", patch));
  plugin.register(() => restore?.());
}
