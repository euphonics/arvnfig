// Layers in the editor: hidden layers fold away, and the tags of shown layers
// are hidden in Live Preview until the cursor is in the layer. Putting the
// cursor on a hidden layer shows it (faded), as Live Preview shows ## when the
// cursor is in a heading.
// Costs nothing as you type in notes without layers.

import { editorInfoField, editorLivePreviewField } from "obsidian";
import { StateEffect, StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { layerState } from "./parse";

/** Tells the editor that layers were shown or hidden. */
export const layersChanged = StateEffect.define<null>();

const hiddenLayer = Decoration.replace({});
const hiddenTag = Decoration.replace({});
const revealed = Decoration.mark({ class: "arvnfig-layer-revealed" });
const sourceTag = Decoration.mark({ class: "arvnfig-layer-tag" });
const strayTag = Decoration.mark({ class: "arvnfig-layer-stray", attributes: { title: "This layer tag has no partner" } });

export function layersEditor(isHidden: (path: string, name: string) => boolean, enabled: () => boolean): Extension {
  const build = (state: EditorState): DecorationSet => {
    const parsed = state.field(layerState, false);
    if (!enabled() || !parsed || parsed.tokens.length === 0) return Decoration.none;
    const live = state.field(editorLivePreviewField, false) ?? false;
    const path = state.field(editorInfoField, false)?.file?.path ?? "";
    const doc = state.doc;
    const ranges = state.selection.ranges;
    const touches = (a: number, b: number) => ranges.some((r) => r.from <= b && r.to >= a);
    const out: Range<Decoration>[] = [];
    let skipUntil = -1;
    for (const s of parsed.spans) {
      if (s.from < skipUntil) continue;
      const hidden = isHidden(path, s.name);
      if (hidden && !touches(s.from, s.to)) {
        // A layer on lines of its own takes its line break too, so no blank line is left.
        const ownLines = s.from === doc.lineAt(s.from).from && s.to === doc.lineAt(s.to).to && s.to < doc.length;
        out.push(hiddenLayer.range(s.from, ownLines ? s.to + 1 : s.to));
        skipUntil = s.to;
        continue;
      }
      if (hidden) out.push(revealed.range(s.from, s.to));
      // With the cursor anywhere in a layer, both of its tags show, so you can
      // see where it starts and ends. A hidden layer the cursor shows has them too.
      const showTags = !live || hidden || touches(s.from, s.to);
      for (const [a, b] of [[s.from, s.openTo], [s.closeFrom, s.to]]) {
        out.push((showTags ? sourceTag : hiddenTag).range(a, b));
      }
    }
    for (const t of parsed.stray) if (t.from >= skipUntil) out.push(strayTag.range(t.from, t.to));
    return Decoration.set(out, true);
  };

  const field = StateField.define<DecorationSet>({
    create: build,
    update(value, tr) {
      const changed = tr.docChanged || tr.selection !== undefined || tr.effects.some((e) => e.is(layersChanged))
        || tr.startState.field(editorLivePreviewField, false) !== tr.state.field(editorLivePreviewField, false);
      if (!changed) return value;
      // The usual case in a note without layers: nothing to build.
      if (value.size === 0 && tr.state.field(layerState).tokens.length === 0) return value;
      return build(tr.state);
    },
    provide: (f) => EditorView.decorations.from(f),
  });

  return [
    layerState,
    field,
    EditorView.baseTheme({
      ".arvnfig-layer-revealed": { opacity: "0.6", backgroundColor: "color-mix(in srgb, var(--text-faint) 15%, transparent)" },
      ".arvnfig-layer-tag": { color: "var(--text-faint)" },
      ".arvnfig-layer-stray": { textDecoration: "underline wavy var(--text-error)" },
    }),
  ];
}
