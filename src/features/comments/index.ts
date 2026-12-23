// Line comments: from a marker ("//" by default) to the end of the line.
// Shown, they're faded; hidden (per note, by a property), they're left out
// of the editor, reading view and the copy commands, and an edit that would
// remove hidden comments asks first.
//
// While you type: the comment list is kept per editor and an edit rescans
// only the lines it touches (an edit to a code fence or the properties
// rescans the note, as layers do). The note's property is read only when an
// edit reaches the properties.

import { Annotation, EditorState, StateEffect, StateField, Transaction, type Extension, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet } from "@codemirror/view";
import { MarkdownView, Modal, Notice, type App, type Plugin, type TFile } from "obsidian";
import { inCodeOrFrontmatter, noteEdit } from "../regions";
import { findMatchField, registerFindMatch, setFindMatch } from "./findMatch";
import { DEFAULT_COMMENT_MARKER, DEFAULT_COMMENT_PROPERTY, lineComment, propertyFlag, readShowProperty, stripComments } from "./text";

export type CommentGuard = "ask" | "block" | "allow";

export interface CommentSettings {
  enabled: boolean;
  /** What starts a comment. */
  marker: string;
  /** How faded comments are: 0.1 (faint) to 1 (not faded). */
  opacity: number;
  /** The property that shows (true) or hides (false) a note's comments. */
  property: string;
  /** Notes without the property show their comments. */
  showByDefault: boolean;
  /** Leave a small mark where a comment after text is hidden. */
  hiddenMark: boolean;
  /** One icon between the lines where comment lines are hidden. */
  hiddenLineIcon: boolean;
  hiddenMarkText: string;
  /** An edit that would remove hidden comments. */
  guard: CommentGuard;
}

export const DEFAULT_COMMENTS: CommentSettings = {
  enabled: true,
  marker: DEFAULT_COMMENT_MARKER,
  opacity: 0.5,
  property: DEFAULT_COMMENT_PROPERTY,
  showByDefault: true,
  hiddenMark: false,
  hiddenLineIcon: true,
  hiddenMarkText: "💬",
  guard: "ask",
};

/** One comment, as offsets in the note. */
export interface CommentRange {
  /** Where hiding starts (the spaces before the marker, or the line's start). */
  from: number;
  /** The marker. */
  at: number;
  /** The line's end. */
  to: number;
  /** Nothing but spaces before the marker. */
  whole: boolean;
}

interface CommentData {
  list: CommentRange[];
  marker: string;
  /** The note's property: true, false, or null when it has none. */
  flag: boolean | null;
  /** Where the properties end (0 when the note has none). */
  frontEnd: number;
}

/** Tells the editors that the comment settings changed. */
export const commentsChanged = StateEffect.define<null>();
/** Marks an edit the user confirmed, so the guard lets it through. */
const confirmed = Annotation.define<boolean>();

const CSS = `
.arvnfig-comment { opacity: var(--arvnfig-comment-opacity, 0.5); }
.arvnfig-comment-hidden-mark { font-size: 0.75em; opacity: 0.6; vertical-align: super; cursor: pointer; padding: 0 1px; }
.arvnfig-comment-lines { height: 0; position: relative; overflow: visible; }
.arvnfig-comment-lines-icon { position: absolute; left: -1.6em; top: -0.6em; font-size: 0.7em; line-height: 1; opacity: 0.55; cursor: pointer; user-select: none; }
.arvnfig-comment-lines-icon:hover { opacity: 1; }
`;

const fade = Decoration.mark({ class: "arvnfig-comment" });
const hide = Decoration.replace({});

class HiddenMark extends WidgetType {
  constructor(readonly text: string, readonly at: number) { super(); }
  eq(o: HiddenMark): boolean { return o.text === this.text && o.at === this.at; }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement("span");
    el.className = "arvnfig-comment-hidden-mark";
    el.textContent = this.text;
    el.title = "Hidden comment: click to see it";
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.at } });
      view.focus();
    });
    return el;
  }
  ignoreEvent(): boolean { return false; }
}

/** Where hidden comment lines are: a line of no height with an icon in the margin. Click it to see the first one. */
class HiddenLines extends WidgetType {
  constructor(readonly text: string, readonly at: number, readonly count: number) { super(); }
  eq(o: HiddenLines): boolean { return o.text === this.text && o.at === this.at && o.count === this.count; }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement("div");
    el.className = "arvnfig-comment-lines";
    const icon = el.createSpan({ cls: "arvnfig-comment-lines-icon", text: this.text });
    icon.setAttr("aria-label", `${this.count} hidden comment line${this.count === 1 ? "" : "s"}: click to see ${this.count === 1 ? "it" : "the first"}`);
    icon.addEventListener("mousedown", (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.at } });
      view.focus();
    });
    return el;
  }
  get estimatedHeight(): number { return 0; }
  ignoreEvent(): boolean { return false; }
}

/** Lines that change which lines are code or properties. */
const STRUCTURAL = (line: string, n: number) => n === 1 || /^ {0,3}(`{3,}|~{3,})/.test(line) || line === "---" || line === "...";

function linesFrom(doc: Text): Iterable<string> {
  return { [Symbol.iterator]: () => doc.iterLines()[Symbol.iterator]() };
}

function readFlag(doc: Text, property: string): { flag: boolean | null; frontEnd: number } {
  const { flag, lines } = readShowProperty(linesFrom(doc), property);
  return { flag, frontEnd: lines > 0 && lines <= doc.lines ? doc.line(lines).to : 0 };
}

function commentsIn(doc: Text, marker: string, from: number, to: number, out: CommentRange[]): void {
  for (let pos = from; pos <= to;) {
    const line = doc.lineAt(pos);
    if (line.text.includes(marker) && !inCodeOrFrontmatter(doc, line.number)) {
      const c = lineComment(line.text, marker);
      if (c) out.push({ from: line.from + c.hideFrom, at: line.from + c.at, to: line.to, whole: c.whole });
    }
    pos = line.to + 1;
  }
}

function scanAll(state: EditorState, s: CommentSettings): CommentData {
  const list: CommentRange[] = [];
  if (s.enabled && s.marker) commentsIn(state.doc, s.marker, 0, state.doc.length, list);
  return { list, marker: s.marker, ...readFlag(state.doc, s.property) };
}

export function commentsExtension(settings: () => CommentSettings, onUpdate: (view: EditorView) => void, guard: (tr: Transaction) => boolean): { extension: Extension; field: StateField<CommentData> } {
  const field = StateField.define<CommentData>({
    create: (state) => scanAll(state, settings()),
    update(value, tr) {
      const s = settings();
      if (tr.effects.some((e) => e.is(commentsChanged))) return scanAll(tr.state, s);
      if (!tr.docChanged) return value;
      noteEdit(tr);
      const oldDoc = tr.startState.doc;
      const doc = tr.state.doc;
      const touched: [number, number][] = [];
      let full = false;
      let front = false;
      tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
        if (fromA <= value.frontEnd + 1) front = true;
        if (full) return;
        for (let n = oldDoc.lineAt(fromA).number, last = oldDoc.lineAt(toA).number; n <= last; n++) {
          if (STRUCTURAL(oldDoc.line(n).text, n)) { full = true; return; }
        }
        const first = doc.lineAt(fromB);
        const last = doc.lineAt(toB);
        for (let n = first.number; n <= last.number; n++) {
          if (STRUCTURAL(doc.line(n).text, n)) { full = true; return; }
        }
        touched.push([first.from, last.to]);
      });
      if (full) return scanAll(tr.state, s);
      const flagged = front ? readFlag(doc, s.property) : { flag: value.flag, frontEnd: tr.changes.mapPos(value.frontEnd, 1) };
      const marker = value.marker;
      if (!s.enabled || !marker) return { list: [], marker, ...flagged };
      // No comments before, and no marker typed: nothing to do (the usual keystroke).
      if (value.list.length === 0 && touched.every(([a, b]) => !doc.sliceString(a, b).includes(marker))) return { ...value, ...flagged };
      const inTouched = (p: number) => touched.some(([a, b]) => p >= a && p <= b);
      const kept: CommentRange[] = [];
      for (const c of value.list) {
        const at = tr.changes.mapPos(c.at, 1);
        if (inTouched(at)) continue;
        kept.push({ from: tr.changes.mapPos(c.from, 1), at, to: tr.changes.mapPos(c.to, -1), whole: c.whole });
      }
      for (const [a, b] of touched) commentsIn(doc, marker, a, b, kept);
      kept.sort((x, y) => x.at - y.at);
      const list = kept.filter((c, i) => i === 0 || c.at !== kept[i - 1].at);
      return { list, marker, ...flagged };
    },
  });

  const build = (state: EditorState): DecorationSet => {
    const data = state.field(field);
    if (data.list.length === 0) return Decoration.none;
    const s = settings();
    const hidden = isHiddenData(data, s);
    const out: Range<Decoration>[] = [];
    const doc = state.doc;
    // A run of whole-line comments on lines next to each other, all hidden: one icon for the run.
    let run: { first: CommentRange; last: CommentRange; lastLine: number; count: number } | null = null;
    const endRun = () => {
      if (!run) return;
      const from = doc.lineAt(run.first.at).from;
      out.push(Decoration.replace({ widget: new HiddenLines(s.hiddenMarkText || "💬", run.first.at, run.count), block: true }).range(from, run.last.to));
      run = null;
    };
    for (const c of data.list) {
      const lineHidden = hidden && c.whole && s.hiddenLineIcon && !revealed(state, c);
      if (lineHidden) {
        const n = doc.lineAt(c.at).number;
        if (run && n === run.lastLine + 1) { run.last = c; run.lastLine = n; run.count++; continue; }
        endRun();
        run = { first: c, last: c, lastLine: n, count: 1 };
        continue;
      }
      endRun();
      if (hidden && !revealed(state, c)) {
        const [a, b] = hiddenRange(state.doc, c);
        if (b <= a) continue;
        out.push((s.hiddenMark ? Decoration.replace({ widget: new HiddenMark(s.hiddenMarkText || "💬", c.at) }) : hide).range(a, b));
      } else if (c.to > c.at) out.push(fade.range(c.at, c.to));
    }
    endRun();
    return Decoration.set(out, true);
  };

  const decorations = StateField.define<DecorationSet>({
    create: build,
    update(value, tr) {
      if (!tr.docChanged && !tr.selection && !tr.effects.some((e) => e.is(commentsChanged) || e.is(setFindMatch))) return value;
      if (value.size === 0 && tr.state.field(field).list.length === 0) return value;
      return build(tr.state);
    },
    provide: (f) => EditorView.decorations.from(f),
  });

  const watcher = ViewPlugin.define((view) => {
    onUpdate(view);
    return { update: (u) => { if (u.docChanged || u.focusChanged || u.transactions.some((t) => t.effects.some((e) => e.is(commentsChanged)))) onUpdate(u.view); } };
  });

  return { extension: [field, decorations, watcher, EditorState.changeFilter.of(guard)], field };
}

export function isHiddenData(data: CommentData, s: CommentSettings): boolean {
  return s.enabled && !(data.flag ?? s.showByDefault);
}

/** The cursor, either end of a selection, or the find bar's current match is on the comment's line. */
function revealed(state: EditorState, c: CommentRange): boolean {
  const start = state.doc.lineAt(c.at).from;
  const match = state.field(findMatchField, false);
  if (match && match.from <= c.to && match.to >= start) return true;
  return state.selection.ranges.some((r) => (r.head >= start && r.head <= c.to) || (r.anchor >= start && r.anchor <= c.to));
}

/** What hiding a comment takes away. A whole-line comment takes its line break too, so no blank line is left. */
function hiddenRange(doc: Text, c: CommentRange): [number, number] {
  if (!c.whole) return [c.from, c.to];
  if (c.to < doc.length) return [c.from, c.to + 1];
  return [Math.max(0, c.from - 1), c.to];
}

/** Confirm box for an edit that removes hidden comments. */
class ConfirmCommentsModal extends Modal {
  constructor(app: App, private comments: string[], private onConfirm: () => void) { super(app); }
  onOpen(): void {
    const n = this.comments.length;
    this.modalEl.addClass("arvnfig-confirm-delete");
    this.titleEl.setText(`This edit changes ${n} hidden comment${n === 1 ? "" : "s"}`);
    this.contentEl.createEl("p", { text: "Comments are hidden in this note, so you can't see what will be removed:" });
    const list = this.contentEl.createEl("ul");
    for (const c of this.comments.slice(0, 10)) list.createEl("li", { text: c.length > 120 ? c.slice(0, 117) + "…" : c });
    if (n > 10) list.createEl("li", { text: `…and ${n - 10} more` });
    const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
    buttons.createEl("button", { text: "Change anyway", cls: "mod-warning" }).addEventListener("click", () => { this.close(); this.onConfirm(); });
    const cancel = buttons.createEl("button", { text: "Cancel", cls: "mod-cancel" });
    cancel.addEventListener("click", () => this.close());
    window.setTimeout(() => cancel.focus(), 0);
  }
  onClose(): void { this.contentEl.empty(); }
}

const GUARDED_EVENTS = ["input", "delete", "move", "searchReplace"];

/** Fades, or hides, comments in a rendered block (reading view, and callouts and tables in Live Preview). */
export function renderComments(el: HTMLElement, marker: string, hideThem: boolean): void {
  if (!marker || !el.textContent?.includes(marker)) return;
  const doc = el.ownerDocument;
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest("code, pre, .arvnfig-comment, .math, .frontmatter") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const texts: Text_[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text_);
  for (const text of texts) {
    if (!el.contains(text) || text.parentElement?.closest(".arvnfig-comment")) continue;
    // A text node can hold several source lines (soft line breaks): look at each.
    let found: { at: number; whole: boolean; lineStart: boolean; hideFrom: number } | null = null;
    let offset = 0;
    for (const [i, seg] of text.data.split("\n").entries()) {
      const c = lineComment(seg, marker);
      const lineStart = i > 0 || startsLine(text, el);
      if (c && (c.at > 0 || lineStart)) { found = { at: offset + c.at, whole: c.whole, lineStart, hideFrom: offset + c.hideFrom }; break; }
      offset += seg.length + 1;
    }
    if (!found) continue;
    const rest = text.splitText(found.at);
    const nl = rest.data.indexOf("\n");
    let spans: HTMLElement[];
    if (nl >= 0) {
      rest.splitText(nl);
      const span = el.ownerDocument.createElement("span");
      span.className = "arvnfig-comment";
      rest.parentNode!.insertBefore(span, rest);
      span.appendChild(rest);
      spans = [span];
    } else spans = wrapToLineEnd(rest, el);
    if (!hideThem) continue;
    const outer = spans[spans.length - 1];
    const block = outer.parentElement;
    if (found.whole && found.lineStart) {
      // Take the line break too: the one after, or else the one before.
      const lineFrom = text.data.lastIndexOf("\n") + 1;
      const after = outer.nextSibling;
      if (nl >= 0 && after?.nodeType === 3) { after.textContent = (after.textContent ?? "").slice(1); text.data = text.data.slice(0, lineFrom); }
      else if (after?.nodeName === "BR") { after.remove(); text.data = text.data.slice(0, lineFrom); }
      else {
        text.data = text.data.slice(0, Math.max(0, lineFrom - 1));
        let prev: Node | null = text.data === "" ? text.previousSibling : null;
        while (prev && prev.nodeType === 3 && !(prev.textContent ?? "").trim()) prev = prev.previousSibling;
        if (prev?.nodeName === "BR") (prev as ChildNode).remove();
      }
    } else text.data = text.data.slice(0, found.hideFrom);
    for (const s of spans) s.remove();
    // A paragraph or list item that was only a comment goes too.
    if (block && block !== el && /^(P|LI)$/.test(block.nodeName) && !block.textContent?.trim() && !block.querySelector("img, .internal-embed, input")) block.remove();
    else if (block === el && !el.textContent?.trim()) el.empty();
  }
}
type Text_ = globalThis.Text;

/** Whether nothing but a line break, or whitespace, comes before `node` on its line within `root`. */
function startsLine(node: Node, root: HTMLElement): boolean {
  for (let n: Node | null = node; n && n !== root; n = n.parentNode) {
    let prev = n.previousSibling;
    while (prev && prev.nodeType === 3 && prev.textContent === "") prev = prev.previousSibling;
    if (prev) return prev.nodeName === "BR" || /\n[ \t]*$/.test(prev.textContent ?? "") || /^(UL|OL|P|DIV)$/.test(prev.nodeName) || prev instanceof HTMLElement && prev.hasClass("list-bullet");
    if (n.parentNode && /^(P|LI|TD|TH|DIV|BLOCKQUOTE|H[1-6])$/.test(n.parentNode.nodeName)) return true;
  }
  return true;
}

/** Wraps `start` and what follows it up to the next line break (or the block's end) in comment spans, innermost first. */
function wrapToLineEnd(start: Node, root: HTMLElement): HTMLElement[] {
  const doc = root.ownerDocument;
  const spans: HTMLElement[] = [];
  let node: Node = start;
  while (node !== root && node.parentNode) {
    const parent = node.parentNode;
    const run: Node[] = [node];
    let stop = false;
    for (let sib = node.nextSibling; sib; sib = sib.nextSibling) {
      if (/^(BR|DIV|P|UL|OL|LI|TABLE|BLOCKQUOTE|PRE)$/.test(sib.nodeName)) { stop = true; break; }
      run.push(sib);
    }
    const span = doc.createElement("span");
    span.className = "arvnfig-comment";
    parent.insertBefore(span, node);
    for (const n of run) span.appendChild(n);
    spans.push(span);
    if (stop || parent === root || /^(P|LI|TD|TH|DIV|BLOCKQUOTE|H[1-6])$/.test(parent.nodeName)) break;
    node = parent;
  }
  return spans;
}

/** For Copy as clean / rich text: hidden comments aren't copied. */
export const commentFilter: { apply: ((state: EditorState, text: string) => string) | null } = { apply: null };

export interface CommentsApi {
  /** After a settings change. */
  restyle: () => void;
  /** Whether the note in this editor hides its comments. */
  hiddenIn: (state: EditorState) => boolean;
  /** A note's comments: shown or not, and how many (null when no editor has it open). */
  stateOf: (file: TFile) => { shown: boolean; count: number | null };
  /** Switch a note's property. */
  toggle: (file: TFile) => Promise<void>;
}

export function registerComments(plugin: Plugin, settings: () => CommentSettings): CommentsApi {
  const { app } = plugin;
  const style = document.head.createEl("style", { attr: { id: "arvnfig-comments-css" } });
  style.textContent = CSS;
  plugin.register(() => style.remove());
  const opacity = () => document.body.style.setProperty("--arvnfig-comment-opacity", String(settings().opacity));
  opacity();
  plugin.register(() => document.body.style.removeProperty("--arvnfig-comment-opacity"));

  const views = new Set<EditorView>();
  let lastNotice = 0;
  let asking = false;

  /** Hidden comments the edit would remove or change: their text, or [] when none. */
  const hiddenHits = (tr: Transaction): string[] => {
    const data = tr.startState.field(built.field, false);
    if (!data || data.list.length === 0 || !isHiddenData(data, settings())) return [];
    const ranges: [number, number][] = [];
    tr.changes.iterChangedRanges((fromA, toA) => { if (toA > fromA) ranges.push([fromA, toA]); });
    if (ranges.length === 0) return [];
    const doc = tr.startState.doc;
    const hits: string[] = [];
    for (const c of data.list) {
      if (revealed(tr.startState, c)) continue;
      const [a, b] = hiddenRange(doc, c);
      if (ranges.some(([x, y]) => x < b && y > a)) hits.push(doc.sliceString(c.at, c.to));
    }
    return hits;
  };

  const guard = (tr: Transaction): boolean => {
    if (!tr.docChanged || tr.annotation(confirmed)) return true;
    const s = settings();
    if (s.guard === "allow" || !GUARDED_EVENTS.some((e) => tr.isUserEvent(e))) return true;
    const hits = hiddenHits(tr);
    if (hits.length === 0) return true;
    const what = `${hits.length} hidden comment${hits.length === 1 ? "" : "s"}`;
    if (s.guard === "block") {
      if (Date.now() - lastNotice > 3000) { lastNotice = Date.now(); new Notice(`That edit would change ${what}, so it was blocked. Show comments to edit them.`, 3000); }
      return false;
    }
    if (asking) return false;
    const view = [...views].find((v) => v.state === tr.startState);
    if (!view) return false;
    asking = true;
    window.setTimeout(() => {
      const modal = new ConfirmCommentsModal(app, hits, () => {
        if (view.state.doc !== tr.startState.doc) { new Notice("The note changed, so nothing was changed."); return; }
        view.dispatch({ changes: tr.changes, selection: tr.newSelection, userEvent: tr.annotation(Transaction.userEvent), annotations: confirmed.of(true), scrollIntoView: true });
        view.focus();
      });
      const close = modal.onClose.bind(modal);
      modal.onClose = () => { close(); asking = false; };
      modal.open();
    }, 0);
    return false;
  };

  // The status bar: how many comments this note has, and whether they're hidden. Click to switch.
  const status = plugin.addStatusBarItem();
  status.addClass("mod-clickable", "arvnfig-comments-status");
  status.hide();
  let statusTimer = 0;
  const activeView = (): MarkdownView | null => app.workspace.getActiveViewOfType(MarkdownView);
  const activeCm = (): EditorView | null => ((activeView()?.editor as unknown as { cm?: EditorView } | undefined)?.cm ?? null);
  const drawStatus = () => {
    const cm = activeCm();
    const data = cm?.state.field(built.field, false);
    const s = settings();
    if (!cm || !data || !s.enabled || (data.list.length === 0 && data.flag === null)) { status.hide(); return; }
    const hidden = isHiddenData(data, s);
    const n = data.list.length;
    status.setText(hidden ? `💬 ${n} hidden` : `💬 ${n}`);
    status.setAttr("aria-label", `${n} line comment${n === 1 ? "" : "s"} in this note, ${hidden ? "hidden" : "shown"}. Click to ${hidden ? "show" : "hide"} them.`);
    status.setAttr("data-tooltip-position", "top");
    status.show();
  };
  const scheduleStatus = () => { window.clearTimeout(statusTimer); statusTimer = window.setTimeout(drawStatus, 150); };
  plugin.register(() => window.clearTimeout(statusTimer));

  const built = commentsExtension(settings, (view) => {
    views.add(view);
    if (view === activeCm()) scheduleStatus();
  }, guard);
  plugin.registerEditorExtension(built.extension);
  registerFindMatch(plugin);
  // Views are added as they update; dropped when their editor goes away.
  plugin.registerEvent(app.workspace.on("layout-change", () => { for (const v of views) if (!v.dom.isConnected) views.delete(v); scheduleStatus(); }));
  plugin.registerEvent(app.workspace.on("active-leaf-change", scheduleStatus));
  plugin.registerEvent(app.workspace.on("file-open", scheduleStatus));

  const hiddenIn = (state: EditorState): boolean => {
    const data = state.field(built.field, false);
    return !!data && isHiddenData(data, settings());
  };
  const hiddenForFlag = (flag: boolean | null) => settings().enabled && !(flag ?? settings().showByDefault);

  commentFilter.apply = (state, text) => (hiddenIn(state) ? stripComments(text, settings().marker) : text);
  plugin.register(() => { commentFilter.apply = null; });

  // Reading view.
  plugin.registerMarkdownPostProcessor((el, ctx) => {
    const s = settings();
    if (!s.enabled) return;
    renderComments(el, s.marker, hiddenForFlag(propertyFlag(ctx.frontmatter?.[s.property])));
  });
  const rerender = (file?: TFile) => {
    app.workspace.getLeavesOfType("markdown").forEach((leaf) => {
      const v = leaf.view as MarkdownView;
      if (file && v.file !== file) return;
      (v as unknown as { previewMode?: { rerender(full: boolean): void } }).previewMode?.rerender(true);
    });
  };
  // Switching a note's property: redraw its reading view.
  const flags = new Map<string, boolean | null>();
  plugin.registerEvent(app.metadataCache.on("changed", (file) => {
    const flag = propertyFlag(app.metadataCache.getFileCache(file)?.frontmatter?.[settings().property]);
    const before = flags.has(file.path) ? flags.get(file.path) : undefined;
    flags.set(file.path, flag ?? null);
    if (before !== undefined && before !== (flag ?? null)) rerender(file);
  }));

  const toggle = async (file: TFile) => {
    const s = settings();
    const shownNow = stateOf(file).shown;
    await app.fileManager.processFrontMatter(file, (fm) => { fm[s.property] = !shownNow; });
    new Notice(shownNow ? "Comments hidden in this note." : "Comments shown in this note.", 1500);
  };
  status.addEventListener("click", () => { const f = activeView()?.file; if (f) void toggle(f); });
  plugin.addCommand({
    id: "toggle-comments",
    name: "Show or hide comments in this note",
    checkCallback: (checking) => {
      const file = app.workspace.getActiveFile();
      if (!file || file.extension !== "md" || !settings().enabled) return false;
      if (!checking) void toggle(file);
      return true;
    },
  });

  const restyle = () => {
    opacity();
    for (const v of views) if (v.dom.isConnected) v.dispatch({ effects: commentsChanged.of(null) });
    rerender();
    scheduleStatus();
  };
  const stateOf = (file: TFile) => {
    let cm: EditorView | null = null;
    app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (!cm && v instanceof MarkdownView && v.file === file) cm = (v.editor as unknown as { cm?: EditorView }).cm ?? null;
    });
    const data = (cm as EditorView | null)?.state.field(built.field, false);
    if (data) return { shown: !isHiddenData(data, settings()), count: data.list.length };
    return { shown: !hiddenForFlag(propertyFlag(app.metadataCache.getFileCache(file)?.frontmatter?.[settings().property])), count: null };
  };
  return { restyle, hiddenIn, stateOf, toggle };
}
