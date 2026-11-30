// Push text to the bottom: move the selection (or, with nothing selected, the
// current line) to the end of this note or of another note. Like Text
// Transporter's "Push line/selection to another file", without the second
// step of picking a place in the file. Runs only on the command, so it costs
// nothing while typing.

import { FuzzySuggestModal, MarkdownView, Notice, type App, type Editor, type Plugin, type TFile } from "obsidian";
import { invertedEffects, isolateHistory } from "@codemirror/commands";
import { ChangeSet, StateEffect, type EditorState, type Extension, type Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { guardHeadingEdit, isStrict, type LockedHeadingsSettings } from "./lockedHeadings";
import { applyLinkEdits, planLinkUpdates, type LinkEdit, type LinkPlan, type Span } from "./moveLinks";

interface Cut {
  text: string;
  /** What's copied. */
  spans: Span[];
  /** What's removed: the spans plus a line break for whole lines. */
  removed: Span[];
  deletes: ChangeSet;
  cursor: number;
}

/** A push to another note, kept with its step in the undo history. */
interface Pushed { target: TFile; linksElsewhere: number }
/** `back`: the pushed text is back in the note it came from (the push was undone). */
const pushed = StateEffect.define<{ push: Pushed; back: boolean }>();

/**
 * Undo and redo only change this note, so say what they leave as it is in
 * other notes. Costs nothing while typing: edits without effects are skipped.
 */
export function pushUndoNotice(app: App): Extension {
  return [
    invertedEffects.of((tr) => tr.effects
      .filter((e) => e.is(pushed))
      .map((e) => pushed.of({ push: e.value.push, back: !e.value.back }))),
    EditorView.updateListener.of((update) => {
      for (const tr of update.transactions) {
        if (tr.effects.length === 0 || !(tr.isUserEvent("undo") || tr.isUserEvent("redo"))) continue;
        for (const e of tr.effects) if (e.is(pushed)) showUndoNotice(app, e.value.push, e.value.back);
      }
    }),
  ];
}

function showUndoNotice(app: App, push: Pushed, back: boolean): void {
  const { target, linksElsewhere: n } = push;
  const name = target.basename;
  if (app.vault.getFileByPath(target.path) !== target) {
    new Notice(`${back ? "Undo" : "Redo"} only changed this note. ${name}, where the text was pushed, no longer exists.`, 10000);
    return;
  }
  if (!back) {
    new Notice(`Redo removed the text here again, but didn't add it to ${name}. Check that it's still there.`, 10000);
    return;
  }
  const links = n === 0 ? "" : ` ${n === 1 ? "1 link in another note still points" : `${n} links in other notes still point`} to ${name}.`;
  new Notice(`Undo brought the text back here, but didn't remove it from ${name}. Delete the copy there if you don't want both.${links}`, 10000);
}

/** Where the note's body starts (after the properties, which never move). */
export function bodyStart(doc: Text): number {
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
  const text = textOf(doc, spans);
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
  return { text, spans, removed: merged, deletes: ChangeSet.of(merged, doc.length), cursor: merged[0].from };
}

/** The spans' text, one per line, with these link edits made in it. */
function textOf(doc: Text, spans: readonly Span[], edits: readonly LinkEdit[] = []): string {
  return spans
    .map((r) => {
      let out = "";
      let at = r.from;
      for (const e of edits) {
        if (e.from < r.from || e.to > r.to) continue;
        out += doc.sliceString(at, e.from) + e.insert;
        at = e.to;
      }
      return (out + doc.sliceString(at, r.to)).replace(/^\n+|\n+$/g, "");
    })
    .filter((t) => t.trim() !== "")
    .join("\n");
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

async function moveToNote(
  app: App, view: EditorView, doc: Text, cut: Cut, target: TFile, plan: LinkPlan | null,
): Promise<void> {
  if (!view.state.doc.eq(doc)) { new Notice("The note changed, so nothing was pushed."); return; }
  const here = plan?.here ?? [];
  const staying = here.filter((e) => !cut.removed.some((r) => r.from <= e.from && r.to >= e.to));
  // Add first, remove second: if something goes wrong, the text is never lost.
  try {
    await appendToNote(app, target, textOf(doc, cut.spans, here));
  } catch (e) {
    console.error("[arvnfig] push failed", e);
    new Notice(`Couldn't write to ${target.basename}. Nothing was moved.`);
    return;
  }
  if (!view.state.doc.eq(doc)) {
    new Notice(`Copied to ${target.basename}, but this note changed, so the original text is still here.`);
    return;
  }
  const changes = ChangeSet.of([...cut.removed, ...staying], doc.length);
  const push: Pushed = { target, linksElsewhere: 0 };
  view.dispatch({
    changes,
    selection: { anchor: changes.mapPos(cut.cursor) },
    effects: pushed.of({ push, back: false }),
    // Its own undo step, so undoing it never takes nearby typing along.
    annotations: isolateHistory.of("full"),
  });
  // Links elsewhere last: by now the heading is where they'll point.
  const { updated, failed } = plan ? await applyLinkEdits(app, plan.elsewhere) : { updated: 0, failed: 0 };
  push.linksElsewhere = updated;
  const total = updated + here.length;
  const count = (n: number) => (n === 1 ? "1 link" : `${n} links`);
  new Notice(
    `Pushed to the bottom of ${target.basename}.`
      + (total > 0 ? ` Updated ${count(total)}.` : "")
      + (failed > 0 ? ` Couldn't update ${count(failed)}.` : ""),
    failed > 0 ? 10000 : undefined,
  );
}

export function registerPushText(
  plugin: Plugin,
  getHeadingSettings: () => LockedHeadingsSettings,
  updateLinks: () => boolean,
): void {
  const { app } = plugin;
  let lastTarget: string | null = null;
  plugin.registerEditorExtension(pushUndoNotice(app));

  const pushTo = async (view: EditorView, source: TFile | null, doc: Text, cut: Cut, target: TFile) => {
    const settings = getHeadingSettings();
    let plan: LinkPlan | null = null;
    if (source && updateLinks() && isStrict(app, settings, view.state)) {
      try {
        plan = await planLinkUpdates(app, source, doc, cut.spans, target);
      } catch (e) {
        console.error("[arvnfig] couldn't plan link updates", e); // the guard below still asks
      }
    }
    if (!view.state.doc.eq(doc)) { new Notice("The note changed, so nothing was pushed."); return; }
    guardHeadingEdit(app, settings, view, cut.deletes, "Push", () => {
      lastTarget = target.path;
      void moveToNote(app, view, doc, cut, target, plan);
    }, plan);
  };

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
        void pushTo(view, ctx.file, doc, cut, target);
      }).open();
    },
  });
}
