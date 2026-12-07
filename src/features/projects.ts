// Projects: folders you register in Arvnfig's settings. With the current
// note in a project, the quick switcher opens with the project's path typed
// in ("My/Project/") and search opens with path:"My/Project", so you look
// inside the project first. Delete the text to look everywhere.
// Runs only when one of those commands runs.

import { FuzzySuggestModal, Notice, TFile, TFolder, type App, type Plugin } from "obsidian";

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
  /** Also count project folders made with Brass, Longform and Projects. */
  fromPlugins: boolean;
}

export const DEFAULT_PROJECTS: ProjectSettings = { list: [], scopeSwitcher: true, scopeSearch: true, backgrounds: true, strength: 0.25, fromPlugins: true };

/** A project folder another plugin made, and which plugin. */
export interface FoundProject { folder: string; source: string }

/** Which plugin a note's properties make it a project note of, or null. */
export function projectNoteSource(fm: Record<string, unknown> | undefined): string | null {
  if (!fm) return null;
  // Brass (and its older names): a screenplay project note.
  if (["brass", "scribidian", "firstdraft"].some((k) => fm[k] === "screenplay-project")) return "Brass";
  // Longform: the project's index note has a longform property.
  if (fm.longform !== undefined && fm.longform !== null) return "Longform";
  return null;
}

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

export interface ProjectsApi {
  /** Your projects, then the ones other plugins made (when that's on), without repeats. */
  all(): Project[];
  /** The project folders other plugins made, whatever the setting. */
  found(): FoundProject[];
}

export function registerProjects(plugin: Plugin, settings: () => ProjectSettings, save: () => Promise<void>): ProjectsApi {
  const app = plugin.app;

  // Project notes of Brass and Longform, found once and then kept up to date
  // from the notes whose properties change. Nothing is read while you type.
  let notes: Map<string, string> | null = null;
  const scan = () => {
    const out = new Map<string, string>();
    for (const file of app.vault.getMarkdownFiles()) {
      const source = projectNoteSource(app.metadataCache.getFileCache(file)?.frontmatter);
      if (source) out.set(file.path, source);
    }
    return out;
  };
  plugin.registerEvent(app.metadataCache.on("changed", (file, _data, cache) => {
    if (!notes) return;
    const source = projectNoteSource(cache.frontmatter);
    if (source) notes.set(file.path, source);
    else notes.delete(file.path);
  }));
  plugin.registerEvent(app.vault.on("rename", (file, oldPath) => {
    if (!notes) return;
    const source = notes.get(oldPath);
    if (source !== undefined) { notes.delete(oldPath); notes.set(file.path, source); }
    else if (!(file instanceof TFile)) notes = null; // A folder moved: look again next time.
  }));
  plugin.registerEvent(app.vault.on("delete", (file) => { notes?.delete(file.path); }));

  const found = (): FoundProject[] => {
    // Before Obsidian has finished starting, look without keeping the result.
    const current = notes ?? scan();
    if (!notes && app.workspace.layoutReady) notes = current;
    const out = new Map<string, string>();
    for (const [path, source] of current) {
      const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (folder && !out.has(folder)) out.set(folder, source);
    }
    // The Projects plugin keeps its projects in its settings; a folder project names its folder.
    const other = (app as unknown as { plugins?: { plugins?: Record<string, { settings?: { projects?: unknown } } | undefined> } }).plugins?.plugins?.["obsidian-projects"];
    const list = other?.settings?.projects;
    if (Array.isArray(list)) {
      for (const p of list as { dataSource?: { kind?: string; config?: { path?: string } } }[]) {
        const folder = p?.dataSource?.kind === "folder" ? cleanFolder(p.dataSource.config?.path ?? "") : "";
        if (folder && !out.has(folder)) out.set(folder, "Projects");
      }
    }
    return [...out].map(([folder, source]) => ({ folder, source })).sort((a, b) => a.folder.localeCompare(b.folder));
  };

  const all = (): Project[] => {
    const s = settings();
    const mine = s.list.filter((p) => cleanFolder(p.folder));
    if (!s.fromPlugins) return mine;
    const have = new Set(mine.map((p) => cleanFolder(p.folder)));
    return [...mine, ...found().filter((f) => !have.has(f.folder)).map((f) => ({ folder: f.folder, background: "" }))];
  };

  // Commands to set projects.
  const addFolder = async (folder: string) => {
    const s = settings();
    folder = cleanFolder(folder);
    if (!folder) return;
    if (s.list.some((p) => cleanFolder(p.folder) === folder)) { new Notice(`${folder} is already a project.`); return; }
    s.list.push({ folder, background: "" });
    await save();
    new Notice(`${folder} is now a project.`);
  };
  plugin.addCommand({
    id: "project-from-note-folder",
    name: "Make this note's folder a project",
    checkCallback: (checking) => {
      const folder = app.workspace.getActiveFile()?.parent;
      if (!folder || folder.isRoot() || settings().list.some((p) => cleanFolder(p.folder) === folder.path)) return false;
      if (!checking) void addFolder(folder.path);
      return true;
    },
  });
  plugin.addCommand({
    id: "project-from-folder",
    name: "Make a folder a project…",
    callback: () => new FolderPicker(app, (folder) => void addFolder(folder.path)).open(),
  });
  plugin.addCommand({
    id: "project-remove",
    name: "Stop using this note's project",
    checkCallback: (checking) => {
      const s = settings();
      const project = projectFor(s.list, app.workspace.getActiveFile()?.path);
      if (!project) return false;
      if (!checking) {
        s.list.splice(s.list.indexOf(project), 1);
        void save().then(() => {
          const still = projectFor(all(), app.workspace.getActiveFile()?.path);
          new Notice(still ? `${project.folder} is no longer one of your projects. This note is still in ${still.folder}, from another plugin.` : `${project.folder} is no longer a project.`);
        });
      }
      return true;
    },
  });

  const commands = (app as unknown as { commands: { executeCommand: (command: { id: string }, ...rest: unknown[]) => boolean } }).commands;
  const original = commands.executeCommand;

  const wrapped = function (this: unknown, command: { id: string }, ...rest: unknown[]) {
    const s = settings();
    const id = command?.id ?? "";
    const wants = (SWITCHERS.has(id) && s.scopeSwitcher) || (id === "global-search:open" && s.scopeSearch);
    const project = wants ? projectFor(all(), app.workspace.getActiveFile()?.path) : null;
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
  return { all, found };
}

/** Pick a folder of the vault. */
class FolderPicker extends FuzzySuggestModal<TFolder> {
  constructor(app: App, private pick: (folder: TFolder) => void) {
    super(app);
    this.setPlaceholder("Folder to make a project");
  }
  getItems(): TFolder[] {
    return this.app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder && !f.isRoot());
  }
  getItemText(folder: TFolder): string { return folder.path; }
  onChooseItem(folder: TFolder): void { this.pick(folder); }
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
