// Push text to the bottom: move the selection (or, with nothing selected, the
// current line) to the end of this note or of another note. Like Text
// Transporter's "Push line/selection to another file", without the second
// step of picking a place in the file. Runs only on the command, so it costs
// nothing while typing.

import { FuzzySuggestModal, MarkdownView, Notice, type App, type Editor, type Plugin, type TFile } from "obsidian";
import { ChangeSet, type EditorState, type Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { guardHeadingEdit, type LockedHeadingsSettings } from "./lockedHeadings";

interface Span { from: number; to: number }
interface Cut { text: string; deletes: ChangeSet; cursor: number }

/** Where the note's body starts (after the properties, which never move). */
function bodyStart(doc: Text): number {
  if (doc.line(1).text !== "---") return 0;
  for (let n = 2; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (line.text === "---" || line.text === "...") return Math.min(doc.length, line.to + 1);
  }
  return 0;
}

/** The text to push and the edit that removes it, or null if there's none. */
export function cutForPush(state: EditorState): Cut | null {
  const doc = state.doc;
  const start = bodyStart(doc);
  const picked: Span[] = state.selection.ranges.filter((r) => !r.empty).map((r) => ({ from: r.from, to: r.to }));
  if (picked.length === 0) {
    const line = doc.lineAt(state.selection.main.head);
    picked.push({ from: line.from, to: line.to });
  }
  const spans = picked
    .map((r) => ({ from: Math.max(r.from, start), to: r.to }))
    .filter((r) => r.to > r.from);
  const text = spans
    .map((r) => doc.sliceString(r.from, r.to).replace(/^\n+|\n+$/g, ""))
    .filter((t) => t.trim() !== "")
    .join("\n");
  if (text === "") return null;

  // Whole lines take one line break with them, so no empty line stays behind.
  const merged: Span[] = [];
  for (const r of spans) {
    let { from, to } = r;
    const wholeLines = from === doc.lineAt(from).from && to === doc.lineAt(to).to;
    const endsWithBreak = doc.sliceString(to - 1, to) === "\n";
    if (wholeLines && !endsWithBreak) {
      if (to < doc.length) to++;
      else if (from > start) from--;
    }
    const last = merged[merged.length - 1];
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else merged.push({ from, to });
  }
  return { text, deletes: ChangeSet.of(merged, doc.length), cursor: merged[0].from };
}

/** What to add at the end of a note so `text` starts on its own line. */
export function bottomInsert(endsWithBreak: boolean, empty: boolean, text: string): string {
  if (empty) return text;
  return endsWithBreak ? `${text}\n` : `\n${text}`;
}

const cmOf = (editor: Editor): EditorView => (editor as unknown as { cm: EditorView }).cm;

function pushWithinNote(app: App, settings: LockedHeadingsSettings, view: EditorView): void {
  const doc = view.state.doc;
  const cut = cutForPush(view.state);
  if (!cut) { new Notice("Nothing to push."); return; }
  const rest = cut.deletes.apply(doc);
  const endsWithBreak = rest.sliceString(rest.length - 1) === "\n";
  const insert = bottomInsert(endsWithBreak, rest.length === 0, cut.text);
  const changes = cut.deletes.compose(ChangeSet.of({ from: rest.length, insert }, rest.length));
  if (changes.apply(doc).eq(doc)) { new Notice("Already at the bottom."); return; }
  guardHeadingEdit(app, settings, view, changes, "Push", () => {
    view.dispatch({ changes, selection: { anchor: Math.min(cut.cursor, rest.length) } });
    new Notice("Pushed to the bottom of this note.");
  });
}

/** Add `text` at the end of `file`, saving any open editor on it first. */
async function appendToNote(app: App, file: TFile, text: string): Promise<void> {
  for (const leaf of app.workspace.getLeavesOfType("markdown")) {
    if (leaf.view instanceof MarkdownView && leaf.view.file === file) await leaf.view.save();
  }
  await app.vault.process(file, (data) => data + bottomInsert(data.endsWith("\n"), data === "", text));
}

class PickNoteModal extends FuzzySuggestModal<TFile> {
  constructor(app: App, private files: TFile[], private onPick: (file: TFile) => void) {
    super(app);
    this.setPlaceholder("Push to the bottom of…");
  }
  getItems(): TFile[] { return this.files; }
  getItemText(file: TFile): string { return file.path.replace(/\.md$/, ""); }
  onChooseItem(file: TFile): void { this.onPick(file); }
}

/** Every other note: the last one pushed to, then recent notes, then the rest. */
function pickOrder(app: App, current: TFile | null, lastTarget: string | null): TFile[] {
  const recent = [lastTarget, ...app.workspace.getLastOpenFiles()].filter((p): p is string => !!p);
  const rank = new Map<string, number>();
  for (const p of recent) if (!rank.has(p)) rank.set(p, rank.size);
  const rankOf = (f: TFile) => rank.get(f.path) ?? Infinity;
  return app.vault.getMarkdownFiles()
    .filter((f) => f.path !== current?.path)
    .sort((a, b) => {
      const ra = rankOf(a), rb = rankOf(b);
      return ra === rb ? a.path.localeCompare(b.path) : ra - rb;
    });
}

async function moveToNote(app: App, view: EditorView, doc: Text, cut: Cut, target: TFile): Promise<void> {
  if (!view.state.doc.eq(doc)) { new Notice("The note changed, so nothing was pushed."); return; }
  // Add first, remove second: if something goes wrong, the text is never lost.
  try {
    await appendToNote(app, target, cut.text);
  } catch (e) {
    console.error("[arvnfig] push failed", e);
    new Notice(`Couldn't write to ${target.basename}. Nothing was moved.`);
    return;
  }
  if (!view.state.doc.eq(doc)) {
    new Notice(`Copied to ${target.basename}, but this note changed, so the original text is still here.`);
    return;
  }
  view.dispatch({ changes: cut.deletes, selection: { anchor: cut.cursor } });
  new Notice(`Pushed to the bottom of ${target.basename}.`);
}

export function registerPushText(plugin: Plugin, getHeadingSettings: () => LockedHeadingsSettings): void {
  const { app } = plugin;
  let lastTarget: string | null = null;

  plugin.addCommand({
    id: "push-to-bottom-of-this-note",
    name: "Push selection to bottom of this note",
    editorCallback: (editor) => pushWithinNote(app, getHeadingSettings(), cmOf(editor)),
  });

  plugin.addCommand({
    id: "push-to-bottom-of-another-note",
    name: "Push selection to bottom of another note",
    editorCallback: (editor, ctx) => {
      const view = cmOf(editor);
      const doc = view.state.doc;
      const cut = cutForPush(view.state);
      if (!cut) { new Notice("Nothing to push."); return; }
      new PickNoteModal(app, pickOrder(app, ctx.file, lastTarget), (target) => {
        guardHeadingEdit(app, getHeadingSettings(), view, cut.deletes, "Push", () => {
          lastTarget = target.path;
          void moveToNote(app, view, doc, cut, target);
        });
      }).open();
    },
  });
}
