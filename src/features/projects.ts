// Projects: folders you register in Arvnfig's settings. With the current
// note in a project, the quick switcher opens with the project's path typed
// in ("My/Project/") and search opens with path:"My/Project", so you look
// inside the project first. Delete the text to look everywhere.
// Runs only when one of those commands runs.

import { type App, type Plugin } from "obsidian";

export interface Project {
  /** Vault path of the project's folder, no slash at either end. */
  folder: string;
  /** Vault path of a background image for its notes; "" for none. */
  background: string;
}

export interface ProjectSettings {
  list: Project[];
  scopeSwitcher: boolean;
  scopeSearch: boolean;
  backgrounds: boolean;
  /** How strongly backgrounds show, 0–1. */
  strength: number;
}

export const DEFAULT_PROJECTS: ProjectSettings = { list: [], scopeSwitcher: true, scopeSearch: true, backgrounds: true, strength: 0.25 };

/** "/My/Project/" → "My/Project". */
export function cleanFolder(folder: string): string {
  return folder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

/** The project a note's path belongs to (the deepest one, if they nest), or null. */
export function projectFor(list: readonly Project[], path: string | undefined | null): Project | null {
  if (!path) return null;
  let best: Project | null = null;
  for (const p of list) {
    const f = cleanFolder(p.folder);
    if (!f) continue;
    if ((path === f || path.startsWith(f + "/")) && (!best || f.length > cleanFolder(best.folder).length)) best = p;
  }
  return best;
}

/** Commands that open a quick switcher for notes (core, and Quick Switcher++ in its notes mode). */
const SWITCHERS = new Set(["switcher:open", "darlal-switcher-plus:switcher-plus:open"]);

export function registerProjects(plugin: Plugin, settings: () => ProjectSettings): void {
  const app = plugin.app;
  const commands = (app as unknown as { commands: { executeCommand: (command: { id: string }, ...rest: unknown[]) => boolean } }).commands;
  const original = commands.executeCommand;

  const wrapped = function (this: unknown, command: { id: string }, ...rest: unknown[]) {
    const s = settings();
    const id = command?.id ?? "";
    const wants = (SWITCHERS.has(id) && s.scopeSwitcher) || (id === "global-search:open" && s.scopeSearch);
    const project = wants ? projectFor(s.list, app.workspace.getActiveFile()?.path) : null;
    const before = project && SWITCHERS.has(id) ? new Set(Array.from(document.querySelectorAll(".prompt-input"))) : null;
    const result = original.call(this, command, ...rest);
    if (project) {
      const folder = cleanFolder(project.folder);
      if (before) fillSwitcher(before, folder + "/");
      else fillSearch(app, folder);
    }
    return result;
  };
  commands.executeCommand = wrapped;
  plugin.register(() => {
    if (commands.executeCommand === wrapped) commands.executeCommand = original;
  });
}

/** Type `text` into the switcher that just opened (not one that was open already), if it's empty. */
function fillSwitcher(before: Set<Element>, text: string): void {
  const started = Date.now();
  const tick = () => {
    const input = Array.from(document.querySelectorAll<HTMLInputElement>(".prompt-input")).find((e) => !before.has(e));
    if (!input) {
      if (Date.now() - started < 1000) window.requestAnimationFrame(tick);
      return;
    }
    if (input.value !== "") return;
    input.value = text;
    input.setSelectionRange(text.length, text.length);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  tick();
}

/** Put path:"folder" at the start of the search box, unless the query already names a path. */
function fillSearch(app: App, folder: string): void {
  const started = Date.now();
  const tick = () => {
    const view = app.workspace.getLeavesOfType("search")[0]?.view as unknown as { searchComponent?: { inputEl: HTMLInputElement }; setQuery?: (q: string) => void } | undefined;
    const input = view?.searchComponent?.inputEl;
    if (!view || !input) {
      if (Date.now() - started < 1000) window.requestAnimationFrame(tick);
      return;
    }
    if (/\bpath:/.test(input.value)) return;
    const query = `path:"${folder}" ${input.value}`.replace(/\s+$/, " ");
    if (view.setQuery) view.setQuery(query);
    else {
      input.value = query;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };
  // Search fills in a selection after it opens: wait a frame for that.
  window.requestAnimationFrame(tick);
}
