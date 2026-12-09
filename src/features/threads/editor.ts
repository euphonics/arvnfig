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

// Threads in the editor: each `[&name]` shows as its name and a small 🧵.
// Click: the next place in this note (Shift+click: the previous one).
// Alt+click: the next place in other notes. Ctrl/Cmd+click: the thread in
// the Threads panel. With the cursor in it or right next to it, the source
// shows (in the thread color) so the name can be read and edited.
// Ported from Brass (src/editor/threads.ts). Only the visible part of the
// note is looked at, so typing costs the same in a long note.

import { Prec, RangeSetBuilder, type EditorState, type Extension } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { Decoration, ViewPlugin, WidgetType, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";
import { emphasisRuns, findThreads, type ThreadMark } from "./parse";

/** How a thread shows: its text after or before the spool, the text alone, or the spool alone. */
export type ThreadDisplay = "right" | "left" | "text" | "icon";

export interface ThreadOptions {
  enabled: boolean;
  display: ThreadDisplay;
  /** Another plugin (Brass) hides this note's threads: draw none. */
  hiddenIn?: (state: EditorState) => boolean;
}

/** What a click on a thread asks for. */
export type OpenThread = (view: EditorView, mark: ThreadMark, step: 1 | -1, panel: boolean, across: boolean) => void;

const MOD = navigator.platform.toUpperCase().includes("MAC") ? "Cmd" : "Ctrl";

/** A thread drawn as the 🧵 and its text: in the editor and in rendered Markdown. */
export function threadElement(mark: Pick<ThreadMark, "name" | "alias" | "hidden">, display: ThreadDisplay): HTMLElement {
  const textShown = !mark.hidden && display !== "icon";
  // Text only: no spool, unless there's no text to show.
  const spoolShown = !textShown || display !== "text";
  const el = createSpan({ cls: textShown ? `arvnfig-thread arvnfig-thread-with-text arvnfig-thread-${display}` : "arvnfig-thread" });
  const spool = () => el.createSpan({ cls: "arvnfig-thread-spool", text: "🧵" });
  if (spoolShown && (!textShown || display === "left")) spool();
  if (textShown) {
    const text = el.createSpan({ cls: mark.alias !== undefined ? "arvnfig-thread-alias" : "arvnfig-thread-name" });
    // *italic* and **bold** in the thread's text show as styles, marks hidden.
    for (const run of emphasisRuns(mark.alias ?? mark.name)) {
      const span = text.createSpan({ text: run.text });
      span.toggleClass("arvnfig-thread-italic", run.italic);
      span.toggleClass("arvnfig-thread-bold", run.bold);
    }
  }
  if (textShown && display === "right") spool();
  el.setAttribute("aria-label", `Thread: ${mark.name}`);
  el.setAttribute("title", `${mark.name}
Click: next · Shift: back · Alt: other notes · ${MOD}: panel`);
  return el;
}

class ThreadWidget extends WidgetType {
  constructor(private readonly mark: ThreadMark, private readonly open: OpenThread, private readonly display: ThreadDisplay) {
    super();
  }

  eq(other: ThreadWidget): boolean {
    return other.mark.from === this.mark.from && other.mark.to === this.mark.to && other.mark.name === this.mark.name
      && other.mark.alias === this.mark.alias && other.mark.hidden === this.mark.hidden && other.display === this.display;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = threadElement(this.mark, this.display);
    el.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      // The mark's place now, in case the text moved since it was drawn.
      const at = view.posAtDOM(el);
      const line = view.state.doc.lineAt(at);
      const mark = findThreads(line.text)
        .map((m) => ({ ...m, from: m.from + line.from, to: m.to + line.from }))
        .find((m) => m.from === at) ?? this.mark;
      this.open(view, mark, event.shiftKey ? -1 : 1, event.ctrlKey || event.metaKey, event.altKey);
    });
    return el;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** Whether `pos` is in code, math or the properties, where `[&x]` is just text. */
export function inCode(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state);
  for (let node: SyntaxNode | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (/code|frontmatter|math|comment/i.test(node.name)) return true;
  }
  // Inside a fenced block the line itself carries the mark.
  for (let node: SyntaxNode | null = tree.resolveInner(state.doc.lineAt(pos).from, 1); node; node = node.parent) {
    if (/codeblock|frontmatter/i.test(node.name)) return true;
  }
  return false;
}

/** Every thread in the visible part of the note, as offsets in the note. */
function visibleThreads(view: EditorView): ThreadMark[] {
  const marks: ThreadMark[] = [];
  const { doc } = view.state;
  for (const { from, to } of view.visibleRanges) {
    const start = doc.lineAt(from);
    const end = doc.lineAt(to);
    const text = doc.sliceString(start.from, end.to);
    for (const mark of findThreads(text)) {
      const m = { ...mark, from: mark.from + start.from, to: mark.to + start.from };
      if (!inCode(view.state, m.from + 1)) marks.push(m);
    }
  }
  return marks;
}

export function threadsEditor(open: OpenThread, options: () => ThreadOptions): Extension {
  const raw = Decoration.mark({ class: "arvnfig-thread-source" });
  const threadLine = Decoration.line({ class: "arvnfig-thread-line" });
  const build = (view: EditorView): DecorationSet => {
    const builder = new RangeSetBuilder<Decoration>();
    const { enabled, display, hiddenIn } = options();
    if (!enabled || hiddenIn?.(view.state)) return builder.finish();
    // Like links: the source shows only while this editor has the focus.
    const ranges = view.hasFocus ? view.state.selection.ranges : [];
    let last = -1;
    for (const mark of visibleThreads(view)) {
      if (mark.from < last) continue;
      last = mark.to;
      // The cursor in it or right next to it (or a selection over it): show the source.
      const editing = ranges.some((r) => r.from <= mark.to && r.to >= mark.from);
      // "[&name]: text" at a line's start reads to Markdown as a link
      // reference, which Obsidian draws small: keep the line full size.
      const line = view.state.doc.lineAt(mark.from);
      if (mark.from === line.from && view.state.doc.sliceString(mark.to, mark.to + 1) === ":") builder.add(line.from, line.from, threadLine);
      builder.add(mark.from, mark.to, editing ? raw : Decoration.replace({ widget: new ThreadWidget(mark, open, display) }));
    }
    return builder.finish();
  };
  const optionsKey = (state: EditorState) => {
    const { enabled, display, hiddenIn } = options();
    return `${enabled}:${display}:${hiddenIn?.(state) ?? false}`;
  };
  // Highest precedence: "[&name]" can read as a link, so the thread's mark
  // wraps Obsidian's own and its color wins.
  return Prec.highest(ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    private shown: string;
    constructor(view: EditorView) {
      this.shown = optionsKey(view.state);
      this.decorations = build(view);
    }
    update(update: ViewUpdate): void {
      // Moving the cursor only matters when a thread is on screen.
      const shown = optionsKey(update.state);
      if (update.docChanged || update.viewportChanged || shown !== this.shown || ((update.selectionSet || update.focusChanged) && this.decorations.size > 0)
        || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.shown = shown;
        this.decorations = build(update.view);
      }
    }
  }, { decorations: (v) => v.decorations }));
}

/** Tells every editor to redraw its threads (after a settings change). */
export function redrawThreads(view: EditorView): void {
  view.dispatch({});
}
