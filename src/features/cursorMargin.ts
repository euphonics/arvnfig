// Keep the cursor clear of the bottom: when typing or moving the cursor
// scrolls the editor, it stops a few lines above the bottom edge, and above
// Obsidian's status bar where that sits over the note. Like VS Code's
// "cursor surrounding lines". Costs one measurement when the editor scrolls
// the cursor into view; nothing otherwise.

import { EditorView } from "@codemirror/view";
import type { Plugin } from "obsidian";

export interface CursorMarginSettings {
  enabled: boolean;
  /** Lines kept between the cursor and the bottom edge (or the status bar). */
  lines: number;
}

export const DEFAULT_CURSOR_MARGIN: CursorMarginSettings = { enabled: true, lines: 3 };

/** How much of the editor the status bar covers, in px (0 when it sits below it). */
function statusBarOverlap(view: EditorView): number {
  const bar = view.dom.ownerDocument.querySelector<HTMLElement>(".status-bar");
  if (!bar || bar.offsetParent === null) return 0;
  const b = bar.getBoundingClientRect();
  const s = view.scrollDOM.getBoundingClientRect();
  // Only when it's over this editor (not over another pane).
  if (b.left >= s.right || b.right <= s.left) return 0;
  return Math.max(0, s.bottom - b.top);
}

export function registerCursorMargin(plugin: Plugin, settings: () => CursorMarginSettings): void {
  plugin.registerEditorExtension(EditorView.scrollMargins.of((view) => {
    const s = settings();
    if (!s.enabled) return null;
    return { bottom: statusBarOverlap(view) + Math.max(0, s.lines) * view.defaultLineHeight };
  }));
}
