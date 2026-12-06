// Link suggestions in the Rename heading box: typing [[ there lists notes
// and their aliases, as in the editor. Obsidian's own link suggester only
// runs in the editor, so this one uses its ready-made list of notes and
// aliases (getLinkSuggestions). Pick with ↑↓ and Enter or Tab; Esc closes
// the list without closing the box.

import { Scope, prepareFuzzySearch, type App, type Plugin, type TFile } from "obsidian";

interface LinkSuggestion { file: TFile | null; path: string; alias?: string }

const TRIGGER = /\[\[([^[\]|#\n]*)$/;

export function registerRenameSuggest(plugin: Plugin, enabled: () => boolean): void {
  const app = plugin.app;
  const commands = (app as unknown as { commands: { executeCommand: (command: { id: string }, ...rest: unknown[]) => boolean } }).commands;
  const original = commands.executeCommand;
  const wrapped = function (this: unknown, command: { id: string }, ...rest: unknown[]) {
    const result = original.call(this, command, ...rest);
    if (command?.id === "editor:rename-heading" && enabled()) attachWhenOpen(app);
    return result;
  };
  commands.executeCommand = wrapped;
  plugin.register(() => {
    if (commands.executeCommand === wrapped) commands.executeCommand = original;
  });
}

/** Wait (up to 1 s) for the box, then add suggestions to its text box. */
function attachWhenOpen(app: App): void {
  const started = Date.now();
  const tick = () => {
    const box = document.querySelector<HTMLTextAreaElement>(".modal.mod-file-rename textarea.rename-textarea, .modal.mod-file-rename input");
    if (!box) {
      if (Date.now() - started < 1000) window.requestAnimationFrame(tick);
      return;
    }
    if (box.dataset.arvnfigSuggest) return;
    box.dataset.arvnfigSuggest = "1";
    attach(app, box);
  };
  tick();
}

export function attach(app: App, box: HTMLTextAreaElement | HTMLInputElement): void {
  const source = app.workspace.getActiveFile()?.path ?? "";
  let list: HTMLElement | null = null;
  let items: { s: LinkSuggestion; el: HTMLElement }[] = [];
  let selected = 0;
  let start = -1;

  // While the list is open, its keys come first: Obsidian's own handlers
  // (Enter saves, Esc closes the box) only see keys the list doesn't use.
  let scope: Scope | null = null;
  const close = () => {
    list?.remove();
    list = null;
    items = [];
    if (scope) { app.keymap.popScope(scope); scope = null; }
  };
  const select = (i: number) => {
    if (items.length === 0) return;
    selected = (i + items.length) % items.length;
    items.forEach((it, n) => it.el.toggleClass("is-selected", n === selected));
    items[selected].el.scrollIntoView({ block: "nearest" });
  };
  const pick = (s: LinkSuggestion) => {
    const caret = box.selectionStart ?? box.value.length;
    const target = s.file ? app.metadataCache.fileToLinktext(s.file, source) : s.path.replace(/\.md$/, "");
    const link = `[[${target}${s.alias ? "|" + s.alias : ""}]]`;
    const after = box.value.slice(caret).startsWith("]]") ? caret + 2 : caret;
    box.value = box.value.slice(0, start) + link + box.value.slice(after);
    const at = start + link.length;
    box.setSelectionRange(at, at);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    close();
  };

  const update = () => {
    const caret = box.selectionStart ?? box.value.length;
    const m = TRIGGER.exec(box.value.slice(0, caret));
    if (!m) { close(); return; }
    start = m.index;
    const query = m[1].trim();
    const all = (app.metadataCache as unknown as { getLinkSuggestions(): LinkSuggestion[] }).getLinkSuggestions();
    const fuzzy = query ? prepareFuzzySearch(query) : null;
    const found = all
      .map((s) => ({ s, score: fuzzy ? fuzzy(s.alias ?? s.path.replace(/\.md$/, ""))?.score ?? null : 0 }))
      .filter((x): x is { s: LinkSuggestion; score: number } => x.score !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);
    if (found.length === 0) { close(); return; }
    if (!scope) {
      scope = new Scope(app.scope);
      const on = (k: string, run: () => void) => scope!.register([], k, (e) => { if (e.isComposing) return true; run(); return false; });
      on("ArrowDown", () => select(selected + 1));
      on("ArrowUp", () => select(selected - 1));
      on("Enter", () => pick(items[selected].s));
      on("Tab", () => pick(items[selected].s));
      on("Escape", close);
      app.keymap.pushScope(scope);
    }
    if (!list) {
      list = box.ownerDocument.body.createDiv({ cls: "suggestion-container arvnfig-rename-suggest" });
      list.style.position = "fixed";
      list.style.zIndex = "var(--layer-popover)";
    }
    const r = box.getBoundingClientRect();
    list.style.left = `${r.left}px`;
    list.style.top = `${r.bottom + 4}px`;
    list.style.width = `${r.width}px`;
    list.empty();
    const inner = list.createDiv({ cls: "suggestion" });
    items = found.map(({ s }) => {
      const el = inner.createDiv({ cls: "suggestion-item mod-complex" });
      const content = el.createDiv({ cls: "suggestion-content" });
      content.createDiv({ cls: "suggestion-title", text: s.alias ?? (s.file?.basename ?? s.path) });
      if (s.alias || (s.file && s.file.parent && !s.file.parent.isRoot())) {
        content.createDiv({ cls: "suggestion-note", text: s.file?.path ?? s.path });
      }
      el.addEventListener("mousedown", (e) => { e.preventDefault(); pick(s); });
      return { s, el };
    });
    select(0);
  };

  box.addEventListener("input", update);
  box.addEventListener("click", update);
  box.addEventListener("blur", () => window.setTimeout(close, 100));
  // The box closing takes the list with it.
  const watch = new MutationObserver(() => {
    if (!box.isConnected) {
      close();
      watch.disconnect();
    }
  });
  watch.observe(box.ownerDocument.body, { childList: true });
}
