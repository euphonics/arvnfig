// Layers in the editor: hidden layers fold away, and the tags of shown layers
// are hidden in Live Preview until the cursor is in the layer. Putting the
// cursor on a hidden layer shows it (faded), as Live Preview shows ## when the
// cursor is in a heading. Shown layers can have their own color and style,
// and a marker where their hidden tags are.
// Costs nothing as you type in notes without layers.

import { editorInfoField, editorLivePreviewField } from "obsidian";
import { EditorSelection, Prec, StateEffect, StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { inCodeOrFrontmatter } from "../regions";
import { layerNames, layerState } from "./parse";
import { layerColors, type NoteLayers } from "./store";

export interface LayerOptions {
  /** Each layer's text in its own color. */
  colors: boolean;
  /** A marker at the end of each layer whose tags are hidden. */
  marker: boolean;
  /** What the marker shows. */
  markerText: string;
  /** Typing the ] of an opening tag adds the closing tag. */
  autoClose: boolean;
  /** More colors new layers stay away from, besides the theme's and the thread color. */
  avoidColors: string;
}

/** 📑 (bookmark tabs): in emoji fonts since 2010, so nearly every device has it. */
export const DEFAULT_LAYER_OPTIONS: LayerOptions = { colors: true, marker: true, markerText: "📑", autoClose: true, avoidColors: "" };

/** Tells the editor that layers were shown or hidden, or their look changed. */
export const layersChanged = StateEffect.define<null>();

const hiddenLayer = Decoration.replace({});
const hiddenTag = Decoration.replace({});
const revealed = Decoration.mark({ class: "arvnfig-layer-revealed" });
const sourceTag = Decoration.mark({ class: "arvnfig-layer-tag" });
const strayTag = Decoration.mark({ class: "arvnfig-layer-stray", attributes: { title: "This layer tag has no partner" } });

/** The marker where a layer's hidden tags are. Clicking it puts the cursor in the layer, which shows the tags. */
class MarkerWidget extends WidgetType {
  constructor(readonly name: string, readonly text: string, readonly at: number, readonly empty: boolean) { super(); }
  eq(other: MarkerWidget): boolean { return other.name === this.name && other.text === this.text && other.at === this.at && other.empty === this.empty; }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement("span");
    el.className = "arvnfig-layer-marker" + (this.empty ? " is-empty" : "");
    el.textContent = this.text || "📑";
    el.title = `Layer: ${this.name}${this.empty ? " (only spaces or line breaks)" : ""}`;
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      view.dispatch({ selection: EditorSelection.cursor(this.at), scrollIntoView: true });
      view.focus();
    });
    return el;
  }
  ignoreEvent(): boolean { return false; }
}

/** Is a layer's text only spaces and line breaks? Looks at no more than 256 characters. */
function looksEmpty(state: EditorState, from: number, to: number): boolean {
  if (to - from > 256) return false;
  return !/\S/.test(state.doc.sliceString(from, to));
}

const styleCache = new Map<string, Decoration>();
function styleMark(color: string | null, look: { bold?: boolean; italic?: boolean; underline?: boolean } | undefined): Decoration | null {
  const css = [
    color ? `color: ${color}` : "",
    look?.bold ? "font-weight: var(--bold-weight, 700)" : "",
    look?.italic ? "font-style: italic" : "",
    look?.underline ? "text-decoration: underline" : "",
  ].filter(Boolean).join("; ");
  if (!css) return null;
  let d = styleCache.get(css);
  if (!d) { d = Decoration.mark({ class: "arvnfig-layer-text", attributes: { style: css } }); styleCache.set(css, d); }
  return d;
}

export function layersEditor(
  isHidden: (path: string, name: string) => boolean,
  enabled: () => boolean,
  noteLayers: (path: string) => NoteLayers | undefined,
  options: () => LayerOptions,
): Extension {
  const build = (state: EditorState): DecorationSet => {
    const parsed = state.field(layerState, false);
    if (!enabled() || !parsed || parsed.tokens.length === 0) return Decoration.none;
    const opts = options();
    const live = state.field(editorLivePreviewField, false) ?? false;
    const path = state.field(editorInfoField, false)?.file?.path ?? "";
    const cfg = noteLayers(path);
    const colors = opts.colors ? layerColors(cfg, layerNames(parsed)) : null;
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
      else if (s.closeFrom > s.openTo) {
        const mark = styleMark(colors?.get(s.name) ?? null, cfg?.styles?.[s.name]);
        if (mark) out.push(mark.range(s.openTo, s.closeFrom));
      }
      // With the cursor anywhere in a layer, both of its tags show, so you can
      // see where it starts and ends. A hidden layer the cursor shows has them too.
      const showTags = !live || hidden || touches(s.from, s.to);
      for (const [a, b] of [[s.from, s.openTo], [s.closeFrom, s.to]]) {
        out.push((showTags ? sourceTag : hiddenTag).range(a, b));
      }
      if (!showTags) {
        // A layer of only spaces would be invisible: it always gets the marker.
        const empty = looksEmpty(state, s.openTo, s.closeFrom);
        if (opts.marker || empty) {
          out.push(Decoration.widget({ widget: new MarkerWidget(s.name, opts.markerText, s.openTo, empty), side: -1 }).range(s.closeFrom));
        }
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
    Prec.highest(autoClose(enabled, options)),
    EditorView.baseTheme({
      ".arvnfig-layer-revealed": { opacity: "0.6", backgroundColor: "color-mix(in srgb, var(--text-faint) 15%, transparent)" },
      ".arvnfig-layer-tag": { color: "var(--text-faint)" },
      ".arvnfig-layer-stray": { textDecoration: "underline wavy var(--text-error)" },
      ".arvnfig-layer-marker": { fontSize: "0.75em", opacity: "0.7", cursor: "pointer", padding: "0 1px", verticalAlign: "super" },
      ".arvnfig-layer-marker:hover": { opacity: "1" },
      ".arvnfig-layer-marker.is-empty": { opacity: "1" },
    }),
  ];
}

/** "[= name" or "[l name" just before the cursor: an opening tag waiting for its ]. */
const OPENING = /\[([lL]|=) ([^\]\n]*[^\]\s][^\]\n]*)$/;

/** The closing tag for an opening tag's symbol: = gets [/=], l gets [/l]. */
export const closingFor = (symbol: string): string => `[/${symbol}]`;

/**
 * Typing the ] of an opening tag adds the closing tag after it, with the
 * cursor between them. Obsidian's own ] (from typing [) is typed over.
 */
function autoClose(enabled: () => boolean, options: () => LayerOptions): Extension {
  return EditorView.inputHandler.of((view, from, to, text) => {
    if (text !== "]" || from !== to || !enabled() || !options().autoClose) return false;
    const state = view.state;
    if (state.selection.ranges.length !== 1) return false;
    const line = state.doc.lineAt(from);
    const before = line.text.slice(0, from - line.from);
    const m = OPENING.exec(before);
    if (!m || before[m.index - 1] === "[" || before[m.index - 1] === "\\") return false;
    if (inCodeOrFrontmatter(state.doc, line.number)) return false;
    // Inside `code` on the line: an odd number of backticks before the tag.
    if ((before.slice(0, m.index).match(/`/g)?.length ?? 0) % 2 === 1) return false;
    const after = line.text.slice(from - line.from);
    const skip = after.startsWith("]") ? 1 : 0;
    // Already closed right after: step over a ] that's there, or just type it.
    if (after.slice(skip).startsWith("[/")) {
      if (!skip) return false;
      view.dispatch({ selection: EditorSelection.cursor(from + 1), userEvent: "select" });
      return true;
    }
    view.dispatch({
      changes: { from, to: to + skip, insert: "]" + closingFor(m[1]) },
      selection: EditorSelection.cursor(from + 1),
      userEvent: "input.type",
    });
    return true;
  });
}
