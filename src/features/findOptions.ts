// Find bar options: match case, whole word, regex and preserve case, added to
// Obsidian's own find and replace bar.
//
// The bar stays Obsidian's. It gets its matches from editor.searchCursor(), so
// each bar is given its own version of that one method; the count, highlights,
// buttons, keys and filling in the selected text all work as before. With every
// option off, Obsidian's own search is used.
// Nothing here runs while typing in a note, only while using the find bar.

import { Platform, setIcon, setTooltip } from "obsidian";
import type { Editor, EditorPosition, KeymapEventHandler, Modifier, Plugin, Scope } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { findMatches, replacementFor, type FindOptions, type Match } from "./findText";

export const DEFAULT_FIND_OPTIONS: FindOptions = {
  matchCase: false,
  wholeWord: false,
  regex: false,
  preserveCase: false,
};

interface Range { from: EditorPosition; to: EditorPosition }

/** What Obsidian's find bar needs from a search (not in its public types). */
interface SearchCursor {
  /** Which match is current, counting from 1, and how many there are. */
  getIndexAndCount(): [number, number];
  current(): Range | null;
  findNext(): Range | null;
  findPrevious(): Range | null;
  findAll(): Range[];
  replace(text: string, userEvent: string): void;
  replaceAll(text: string, userEvent: string): void;
}

type SearchEditor = Editor & { cm: EditorView; searchCursor(query: string): SearchCursor };

/** The parts of Obsidian's find bar used here (not in its public types). */
interface FindBar {
  editor: SearchEditor;
  cursor: SearchCursor | null;
  isActive: boolean;
  scope: Scope;
  searchContainerEl: HTMLElement;
  searchButtonContainerEl: HTMLElement;
  replaceInputEl: HTMLInputElement;
  show(replace?: boolean): void;
  onSearchInput(): void;
  requestUpdateCount(): void;
}

function isFindBar(x: unknown): x is FindBar {
  const bar = x as Partial<FindBar> | null | undefined;
  return !!bar && typeof bar.show === "function" && typeof bar.onSearchInput === "function"
    && typeof bar.requestUpdateCount === "function" && typeof bar.editor?.searchCursor === "function"
    && !!bar.scope && !!bar.searchContainerEl && !!bar.searchButtonContainerEl
    && !!bar.replaceInputEl?.nextElementSibling;
}

const BUTTONS: { option: keyof FindOptions; name: string; icon: string; key: string }[] = [
  { option: "matchCase", name: "Match case", icon: "lucide-case-sensitive", key: "C" },
  { option: "wholeWord", name: "Match whole word", icon: "lucide-whole-word", key: "W" },
  { option: "regex", name: "Use regular expression", icon: "lucide-regex", key: "R" },
  { option: "preserveCase", name: "Preserve case", icon: "lucide-case-upper", key: "P" },
];

/** As in VS Code. Option + a letter types a symbol on a Mac, so it adds Command. */
const modifiers = (): Modifier[] => (Platform.isMacOS ? ["Mod", "Alt"] : ["Alt"]);

/** A search with options. `start` is where the first findNext looks from. */
function optionsCursor(
  editor: SearchEditor,
  query: string,
  options: FindOptions,
  start: { from: number; to: number },
  matchesChanged: () => void,
): SearchCursor {
  const cm = editor.cm;
  let { from, to } = start;
  let current: Match | null = null;
  let range: Range | null = null;

  // Found again only when the note has changed.
  let doc: unknown = null;
  let matches: Match[] = [];
  const all = (): Match[] => {
    if (doc !== cm.state.doc) {
      matches = findMatches(cm.state.doc, query, options);
      doc = cm.state.doc;
    }
    return matches;
  };
  /** Index of the first match that starts at or after `pos`. */
  const indexAt = (pos: number): number => {
    const list = all();
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].from < pos) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const toRange = (m: Match): Range => ({ from: editor.offsetToPos(m.from), to: editor.offsetToPos(m.to) });
  const isCurrent = (m: Match | undefined): boolean => !!m && !!current && m.from === current.from && m.to === current.to;
  const select = (m: Match | undefined): Range | null => {
    current = m ?? null;
    range = m ? toRange(m) : null;
    if (m) ({ from, to } = m);
    return range;
  };

  return {
    getIndexAndCount() {
      const count = all().length;
      if (!current) return [0, count];
      const i = indexAt(current.from);
      return [isCurrent(all()[i]) ? i + 1 : i, count];
    },
    current: () => range,
    findNext() {
      let i = indexAt(to);
      if (isCurrent(all()[i])) i++; // an empty match: don't stay on it
      return select(all()[i] ?? all()[0]);
    },
    findPrevious() {
      let i = indexAt(from) - 1;
      while (i >= 0 && all()[i].to > from) i--;
      return select(all()[i] ?? all()[all().length - 1]);
    },
    findAll: () => all().map(toRange),
    replace(text, userEvent) {
      if (!current) return;
      // Only replace what still matches: the note may have changed since.
      const m = all()[indexAt(current.from)];
      if (!isCurrent(m)) return;
      const insert = replacementFor(m, text, options);
      if (insert === "" && m.from === m.to) return;
      const tr = cm.state.update({ changes: { from: m.from, to: m.to, insert }, userEvent });
      if (tr.changes.empty) return; // held back, e.g. by a locked heading
      cm.dispatch(tr);
      // Carry on after the new text, so it isn't matched again.
      to = tr.changes.mapPos(m.to, 1);
      current = null;
      range = null;
    },
    replaceAll(text, userEvent) {
      const changes = all().map((m) => ({ from: m.from, to: m.to, insert: replacementFor(m, text, options) }));
      if (changes.length === 0) return;
      const tr = cm.state.update({ changes, userEvent });
      if (tr.changes.empty) return;
      cm.dispatch(tr);
      current = null;
      range = null;
      matchesChanged();
    },
  };
}

/** Stands in for a search whose regex isn't valid (yet). */
const NO_MATCHES: SearchCursor = {
  getIndexAndCount: () => [0, 0],
  current: () => null,
  findNext: () => null,
  findPrevious: () => null,
  findAll: () => [],
  replace: () => undefined,
  replaceAll: () => undefined,
};

/** The options on one find bar. */
class BarOptions {
  private buttons = new Map<keyof FindOptions, HTMLElement>();
  private keys: KeymapEventHandler[] = [];
  private editor: SearchEditor;
  /** Set while searching again after an option changes, to stay on the same match. */
  private resumeAt: number | null = null;

  constructor(private bar: FindBar, private getOptions: () => FindOptions, private toggle: (o: keyof FindOptions) => void) {
    const editor = (this.editor = bar.editor);
    // Everything else on the editor is inherited.
    bar.editor = Object.create(editor, {
      searchCursor: { value: (query: string) => this.search(query) },
    }) as SearchEditor;

    const findButtons = bar.searchButtonContainerEl;
    const replaceButtons = bar.replaceInputEl.nextElementSibling as HTMLElement;
    const before = new Map([findButtons, replaceButtons].map((el) => [el, el.firstChild]));
    for (const { option, name, icon, key } of BUTTONS) {
      const parent = option === "preserveCase" ? replaceButtons : findButtons;
      const el = parent.createEl("button", { cls: "clickable-icon document-search-button arvnfig-find-option" });
      parent.insertBefore(el, before.get(parent) ?? null);
      el.dataset.option = option;
      setIcon(el, icon);
      setTooltip(el, `${name}\n${Platform.isMacOS ? "⌘ ⌥ " : "Alt + "}${key}`, { placement: "top" });
      // Keep the focus in the text box, as Obsidian's own buttons do.
      el.addEventListener("mousedown", (e) => e.preventDefault());
      el.addEventListener("click", (e) => { e.preventDefault(); this.toggle(option); });
      this.buttons.set(option, el);
    }
    this.setWrap(true);

    bar.searchContainerEl.addEventListener("focusin", this.addKeys);
    bar.searchContainerEl.addEventListener("focusout", this.removeKeys);
    this.showState();
  }

  /** In a narrow pane, let the buttons move to a new row instead of squeezing the text boxes. */
  private setWrap(on: boolean): void {
    const findBox = this.bar.searchButtonContainerEl.parentElement?.querySelector<HTMLElement>(".document-search-input");
    for (const box of [findBox, this.bar.replaceInputEl]) {
      if (!box) continue;
      // The rest of the row's width still goes to the box.
      box.style.flexBasis = box.style.minWidth = on ? "160px" : "";
      if (box.parentElement) box.parentElement.style.flexWrap = on ? "wrap" : "";
    }
  }

  // Only while the bar has the focus: a find bar's keys also work in the note,
  // where they would take over the user's own hotkeys.
  private addKeys = () => {
    if (this.keys.length > 0) return;
    this.keys = BUTTONS.map(({ option, key }) =>
      this.bar.scope.register(modifiers(), key, () => { this.toggle(option); return false; }));
  };

  private removeKeys = () => {
    for (const k of this.keys) this.bar.scope.unregister(k);
    this.keys = [];
  };

  private search(query: string): SearchCursor {
    const { editor, bar } = this;
    const options = { ...this.getOptions() };
    this.showError(null);
    const plain = !Object.values(options).some(Boolean);
    if (query === "" || (plain && this.resumeAt === null)) return editor.searchCursor(query);
    const { from, to } = editor.cm.state.selection.main;
    const start = this.resumeAt === null ? { from, to } : { from: this.resumeAt, to: this.resumeAt };
    const cursor = optionsCursor(editor, query, options, start, () => bar.requestUpdateCount());
    try {
      cursor.getIndexAndCount();
      return cursor;
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      this.showError(e.message);
      return NO_MATCHES;
    }
  }

  /** An invalid regex: the regex button turns red and its tooltip says why. */
  private showError(message: string | null): void {
    const el = this.buttons.get("regex");
    const b = BUTTONS.find((x) => x.option === "regex");
    if (!el || !b) return;
    el.style.color = message ? "var(--text-error)" : "";
    const keys = `${Platform.isMacOS ? "⌘ ⌥ " : "Alt + "}${b.key}`;
    setTooltip(el, message ?? `${b.name}\n${keys}`, { placement: "top" });
  }

  private showState(): void {
    const options = this.getOptions();
    for (const [option, el] of this.buttons) {
      el.toggleClass("is-active", options[option]);
      el.setAttribute("aria-pressed", String(options[option]));
    }
  }

  /** An option changed: show it and, if the bar is open, search again. */
  refresh(): void {
    this.showState();
    if (!this.bar.isActive) return;
    const at = this.bar.cursor?.current();
    this.resumeAt = at ? this.editor.posToOffset(at.from) : null;
    try { this.bar.onSearchInput(); }
    finally { this.resumeAt = null; }
  }

  /** Put the bar back as it was. */
  remove(): void {
    const { bar } = this;
    this.removeKeys();
    bar.searchContainerEl.removeEventListener("focusin", this.addKeys);
    bar.searchContainerEl.removeEventListener("focusout", this.removeKeys);
    for (const el of this.buttons.values()) el.remove();
    this.setWrap(false);
    bar.editor = this.editor;
    if (bar.isActive) bar.onSearchInput();
  }
}

export function registerFindOptions(
  plugin: Plugin,
  enabled: () => boolean,
  getOptions: () => FindOptions,
  save: () => void,
): void {
  const { workspace } = plugin.app;
  const added = new WeakMap<FindBar, BarOptions>();
  // Weak, so closed notes can be freed.
  let bars: WeakRef<FindBar>[] = [];
  const eachBar = (run: (options: BarOptions, bar: FindBar) => void) => {
    bars = bars.filter((ref) => ref.deref());
    for (const ref of [...bars]) {
      const bar = ref.deref();
      const options = bar && added.get(bar);
      if (bar && options) run(options, bar);
    }
  };

  const toggle = (option: keyof FindOptions) => {
    const options = getOptions();
    options[option] = !options[option];
    save();
    eachBar((o) => o.refresh());
  };
  const remove = (bar: FindBar) => {
    added.get(bar)?.remove();
    added.delete(bar);
    bars = bars.filter((ref) => ref.deref() !== bar);
  };
  /** Add the options to a bar, or take them off if the setting is off. */
  const update = (bar: FindBar) => {
    if (!enabled()) { remove(bar); return; }
    const existing = added.get(bar);
    if (existing) { existing.refresh(); return; }
    if (!isFindBar(bar)) return; // a different Obsidian version: leave it alone
    added.set(bar, new BarOptions(bar, getOptions, toggle));
    bars.push(new WeakRef(bar));
  };

  // Every find bar shares one class. Obsidian doesn't export it, so it's taken
  // from the first note that's open for editing.
  let loaded = true;
  let restore: (() => void) | null = null;
  const patch = () => {
    if (restore) return;
    workspace.iterateAllLeaves((leaf) => {
      const bar = (leaf.view as unknown as { editMode?: { search?: unknown } }).editMode?.search;
      if (restore || !isFindBar(bar)) return;
      const proto = Object.getPrototypeOf(bar) as FindBar;
      const original = proto.show;
      const show = function (this: FindBar, replace?: boolean) {
        if (loaded) update(this);
        return original.call(this, replace);
      };
      proto.show = show;
      restore = () => { if (proto.show === show) proto.show = original; };
    });
    if (!restore) return;
    // Bars that are already open.
    workspace.iterateAllLeaves((leaf) => {
      const bar = (leaf.view as unknown as { editMode?: { search?: unknown } }).editMode?.search;
      if (isFindBar(bar) && bar.isActive && enabled()) {
        update(bar);
        added.get(bar)?.refresh();
      }
    });
  };
  workspace.onLayoutReady(() => { if (loaded) patch(); });
  plugin.registerEvent(workspace.on("active-leaf-change", patch));
  plugin.registerEvent(workspace.on("layout-change", patch));

  plugin.register(() => {
    loaded = false;
    restore?.();
    eachBar((_options, bar) => remove(bar));
  });
}
