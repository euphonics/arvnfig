import { App, Notice, Plugin, PluginSettingTab, Setting, TFile } from "obsidian";
import {
  DEFAULT_LOCKED_HEADINGS,
  lockedHeadingsExtension,
  type DeleteMode,
  type MassEditMode,
  type LockedHeadingsSettings,
} from "./features/lockedHeadings";
import { registerRenameLinks } from "./features/renameLinks";
import { registerHeadingPathSuggest } from "./features/headingPathSuggest";
import { registerAliasHash } from "./features/aliasHash";
import { registerMentions } from "./features/mentions";
import { registerRenameSuggest } from "./features/renameSuggest";
import { DEFAULT_PROJECTS, cleanFolder, registerProjects, type ProjectSettings } from "./features/projects";
import { registerProjectBackgrounds } from "./features/projectBackgrounds";
import { registerCloseTabs } from "./features/closeTabs";
import { registerSyncPanes } from "./features/syncPanes";
import { registerPushText } from "./features/pushText";
import { registerEvenPanes } from "./features/evenPanes";
import { DEFAULT_RICH, registerCopyText, type RichOptions } from "./features/copyText";
import { DEFAULT_CLEAN, type CleanOptions } from "./features/cleanText";
import { DEFAULT_FIND_OPTIONS, registerFindOptions } from "./features/findOptions";
import { registerLayers, type LayerData } from "./features/layers/index";
import { DEFAULT_THREADS, brassHasThreads, registerThreads, threadsTesting, type ThreadSettings } from "./features/threads/index";
import type { FindOptions } from "./features/findText";

interface ArvnfigSettings {
  lockedHeadings: LockedHeadingsSettings;
  /** List the links to a heading in Obsidian's Rename heading box. */
  renameLinks: boolean;
  /** [[ link suggestions in the Rename heading box. */
  renameSuggest: boolean;
  /** Suggest headings by their parent headings after [[# or [[Note#. */
  headingPathSuggest: boolean;
  /** Update links to headings pushed from a strict-headings note to another note. */
  updatePushedLinks: boolean;
  /** Typing # on an alias in the [[link suggestions links the note, without the alias. */
  aliasHash: boolean;
  /** Next / previous mention of a link: step through the links to one note. */
  mentions: boolean;
  /** Layers: [l name]…[/l] text that can be shown or hidden. */
  layers: boolean;
  /** Each note's hidden layers, groups and rules. */
  layerNotes: LayerData;
  /** Threads: [&name] ties places together across notes. */
  threads: ThreadSettings;
  /** Project folders: scoped switcher and search, backgrounds. */
  projects: ProjectSettings;
  /** Add options to Obsidian's find bar. */
  findBarOptions: boolean;
  /** Opening the find bar with several lines selected finds in them. */
  findInSelectionAuto: boolean;
  /** Which of those options are on. */
  findOptions: FindOptions;
  /** What Copy as clean text removes. */
  copyClean: CleanOptions;
  /** What Copy as rich text converts. */
  copyRich: RichOptions;
}

const DEFAULT_SETTINGS: ArvnfigSettings = {
  lockedHeadings: DEFAULT_LOCKED_HEADINGS,
  renameLinks: true,
  renameSuggest: true,
  headingPathSuggest: true,
  updatePushedLinks: true,
  aliasHash: true,
  mentions: true,
  layers: true,
  layerNotes: {},
  threads: DEFAULT_THREADS,
  projects: DEFAULT_PROJECTS,
  findBarOptions: true,
  findInSelectionAuto: true,
  findOptions: DEFAULT_FIND_OPTIONS,
  copyClean: DEFAULT_CLEAN,
  copyRich: DEFAULT_RICH,
};

export default class ArvnfigPlugin extends Plugin {
  settings!: ArvnfigSettings;
  redrawThreads: () => void = () => {};
  repaintBackgrounds: () => void = () => {};
  /** For the test suite. */
  threadsApi: unknown = null;

  async onload() {
    await this.loadSettings();
    this.registerEditorExtension(lockedHeadingsExtension(this.app, () => this.settings.lockedHeadings));
    this.addSettingTab(new ArvnfigSettingTab(this.app, this));
    registerRenameLinks(this, () => this.settings.renameLinks);
    registerRenameSuggest(this, () => this.settings.renameSuggest);
    registerHeadingPathSuggest(this, () => this.settings.headingPathSuggest);
    registerAliasHash(this, () => this.settings.aliasHash);
    registerMentions(this, () => this.settings.mentions);
    registerProjects(this, () => this.settings.projects);
    this.repaintBackgrounds = registerProjectBackgrounds(this, () => this.settings.projects);
    registerLayers(this, () => this.settings.layerNotes, () => void this.saveSettings(), () => this.settings.layers);
    const threads = registerThreads(this, () => this.settings.threads);
    this.redrawThreads = threads.redraw;
    this.threadsApi = { ...threads, testing: threadsTesting };
    registerCloseTabs(this);
    registerSyncPanes(this);
    registerPushText(this, () => this.settings.lockedHeadings, () => this.settings.updatePushedLinks);
    registerEvenPanes(this);
    registerCopyText(this, () => this.settings.copyClean, () => this.settings.copyRich);
    registerFindOptions(
      this,
      () => this.settings.findBarOptions,
      () => this.settings.findOptions,
      () => void this.saveSettings(),
      () => this.settings.findInSelectionAuto,
    );

    this.addCommand({
      id: "toggle-strict-headings",
      name: "Toggle strict headings in current note",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) void this.toggleStrictHeadings(file);
        return true;
      },
    });
  }

  /** Adds `<property>: true` to the note, or removes it if it's already true. */
  async toggleStrictHeadings(file: TFile) {
    const prop = this.settings.lockedHeadings.property;
    let nowOn = false;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const on = fm[prop] === true || fm[prop] === "true";
      if (on) delete fm[prop];
      else fm[prop] = true;
      nowOn = !on;
    });
    const vaultWide = this.settings.lockedHeadings.vaultWide;
    new Notice(
      nowOn
        ? `Strict headings on for "${file.basename}".`
        : `Strict headings off for "${file.basename}".` + (vaultWide ? " (Still on: the vault-wide setting is on.)" : ""),
    );
  }

  async loadSettings() {
    const data = (await this.loadData()) ?? {};
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...data,
      lockedHeadings: { ...DEFAULT_LOCKED_HEADINGS, ...(data.lockedHeadings ?? {}) },
      findOptions: { ...DEFAULT_FIND_OPTIONS, ...(data.findOptions ?? {}) },
      copyClean: { ...DEFAULT_CLEAN, ...(data.copyClean ?? {}) },
      copyRich: { ...DEFAULT_RICH, ...(data.copyRich ?? {}) },
      layerNotes: data.layerNotes ?? {},
      threads: { ...DEFAULT_THREADS, ...(data.threads ?? {}) },
      projects: { ...DEFAULT_PROJECTS, ...(data.projects ?? {}), list: (data.projects?.list ?? []).map((p: { folder?: string; background?: string }) => ({ folder: p.folder ?? "", background: p.background ?? "" })) },
    };
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}

/** Each feature in the index at the top of the settings. */
const FEATURES: { name: string; desc: string; setting?: string; hotkeys?: string }[] = [
  { name: "Strict headings", desc: "Headings can't be typed over. Renaming one updates the links to it, and deleting one asks first.", setting: "Strict headings", hotkeys: "Arvnfig: Toggle strict" },
  { name: "Links in the Rename heading box", desc: "The Rename heading box lists every link to the heading, and typing [[ in it suggests notes.", setting: "Rename heading" },
  { name: "Find headings by their parent headings", desc: "After [[#, type words from a heading's parent headings, then the heading.", setting: "Find headings by their parent headings" },
  { name: "Heading links without the alias", desc: "Typing # on an alias in the [[ suggestions links the note, so the heading shows.", setting: "Heading links don't keep an alias" },
  { name: "Next mention of a link", desc: "Step through every link to a note, in this note and then in other notes, from any link to it.", setting: "Next and previous mention of a link", hotkeys: "mention" },
  { name: "Projects", desc: "Register project folders: the quick switcher and search start inside the current note's project, and each project can have a background image.", setting: "Projects" },
  { name: "Close tabs to the right / left", desc: "Close the tabs beside the current one, in its pane only.", hotkeys: "Arvnfig: Close tabs" },
  { name: "Sync pane position", desc: "Other panes showing the same note jump to where the current pane is.", hotkeys: "Arvnfig: Sync pane" },
  { name: "Push to the bottom", desc: "Move the selection to the end of this note or another note.", setting: "Update links when you push a heading to another note", hotkeys: "Arvnfig: Push" },
  { name: "Even out panes", desc: "Snap the panes in a window to an even split.", hotkeys: "Arvnfig: Even out" },
  { name: "Find options", desc: "Match case, whole word, regex, find in selection and preserve case in Obsidian's find bar.", setting: "Find and replace" },
  { name: "Layers", desc: "Wrap text in [l name]…[/l], then show or hide layers and groups of them from the Layers panel.", setting: "Layers", hotkeys: "layers" },
  { name: "Threads", desc: "Tag places with [&name] to tie them together across notes; click the 🧵 to go to the next place, or see them all in the Threads panel.", setting: "Enable threads", hotkeys: "thread" },
  { name: "Copy as rich text / clean text", desc: "Copy with real formatting for other apps, or as plain text without Markdown.", setting: "Copy as clean text", hotkeys: "Arvnfig: Copy as" },
];

/** Open Settings → Hotkeys, searched for some commands. */
function openHotkeys(app: App, query: string): void {
  const setting = (app as unknown as { setting: { openTabById(id: string): void; activeTab?: { searchComponent?: { setValue(v: string): void; inputEl?: HTMLInputElement } } } }).setting;
  setting.openTabById("hotkeys");
  const search = setting.activeTab?.searchComponent;
  if (!search) return;
  search.setValue(query);
  // The tab lists what matches when the box reports a change.
  search.inputEl?.dispatchEvent(new Event("input"));
}

class ArvnfigSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: ArvnfigPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings.lockedHeadings;
    const save = () => this.plugin.saveSettings();
    // Filled in once the sections below exist, so it can jump to them.
    const index = containerEl.createDiv({ cls: "arvnfig-feature-index" });

    new Setting(containerEl).setName("Strict headings").setHeading();

    new Setting(containerEl)
      .setName("Enable strict headings")
      .setDesc("Typing can't change an existing heading directly. Rename it with the Rename heading box (updates links): double-click it, or just start typing in it.")
      .addToggle((t) => t.setValue(s.enabled).onChange(async (v) => { s.enabled = v; await save(); }));

    new Setting(containerEl)
      .setName("Apply to the whole vault")
      .setDesc("Off: only notes whose property below is true. On: every note.")
      .addToggle((t) => t.setValue(s.vaultWide).onChange(async (v) => { s.vaultWide = v; await save(); }));

    new Setting(containerEl)
      .setName("Property name")
      .setDesc("Notes with this property set to true get strict headings.")
      .addText((t) => t.setValue(s.property).onChange(async (v) => { s.property = v.trim() || "strict-headings"; await save(); }));

    new Setting(containerEl)
      .setName("Open Rename heading when you type in a heading")
      .setDesc("On: changing a heading's text opens the Rename heading box with your edit in it. Off: the edit is just blocked.")
      .addToggle((t) => t.setValue(s.openRenameOnEdit).onChange(async (v) => { s.openRenameOnEdit = v; await save(); }));

    new Setting(containerEl)
      .setName("When an edit deletes several lines with headings")
      .setDesc("For example, select all and press Delete, or paste over a selection. Ask first: shows the headings and how many links to them would break. Block: the edit doesn't happen. Allow: deletes without asking.")
      .addDropdown((d) => d
        .addOptions({ ask: "Ask first", block: "Block", allow: "Allow" })
        .setValue(s.deleteMode)
        .onChange(async (v) => { s.deleteMode = v as DeleteMode; await save(); }));

    new Setting(containerEl)
      .setName("Only flag deleted headings that links point to")
      .setDesc("On: a multi-line delete only asks or blocks (per the setting above) if a link points to one of the headings it removes. Headings with no links are deleted without asking.")
      .addToggle((t) => t.setValue(s.deleteLinkedOnly).onChange(async (v) => { s.deleteLinkedOnly = v; await save(); }));

    new Setting(containerEl)
      .setName("Only make headings strict when links point to them")
      .setDesc("On: headings with no links pointing to them can be typed in, deleted and double-clicked like normal text. Headings with links stay strict.")
      .addToggle((t) => t.setValue(s.linkedOnly).onChange(async (v) => { s.linkedOnly = v; await save(); }));

    new Setting(containerEl)
      .setName("When find and replace changes strict headings")
      .setDesc("Covers Obsidian's find and replace and the plugins listed below. Ask first: shows the headings and how many links to them would break. Block: nothing is replaced. Allow: replaces without asking.")
      .addDropdown((d) => d
        .addOptions({ ask: "Ask first", block: "Block", allow: "Allow" })
        .setValue(s.massEditMode)
        .onChange(async (v) => { s.massEditMode = v as MassEditMode; await save(); }));

    new Setting(containerEl)
      .setName("Find-and-replace plugins")
      .setDesc("Plugin ids whose edits count as find and replace, separated by commas. Find a plugin's id in its folder name under .obsidian/plugins.")
      .addText((t) => t.setValue(s.massEditPlugins).onChange(async (v) => { s.massEditPlugins = v; await save(); }));

    new Setting(containerEl)
      .setName("Show a notice when an edit is blocked")
      .addToggle((t) => t.setValue(s.showNotice).onChange(async (v) => { s.showNotice = v; await save(); }));

    new Setting(containerEl).setName("Rename heading").setHeading();

    new Setting(containerEl)
      .setName("Show links in the Rename heading box")
      .setDesc("Lists every link that points to the heading, with its note and line, below the text box. Rename heading updates them all. Click one to open it. Works in every note, with strict headings or not.")
      .addToggle((t) => t.setValue(this.plugin.settings.renameLinks).onChange(async (v) => { this.plugin.settings.renameLinks = v; await save(); }));

    new Setting(containerEl)
      .setName("Link suggestions in the Rename heading box")
      .setDesc("Typing [[ in the box lists notes and their aliases, as in the editor. ↑↓ to choose, Enter or Tab to insert, Esc to close the list (the box stays open).")
      .addToggle((t) => t.setValue(this.plugin.settings.renameSuggest).onChange(async (v) => { this.plugin.settings.renameSuggest = v; await save(); }));

    new Setting(containerEl).setName("Links").setHeading();

    new Setting(containerEl)
      .setName("Find headings by their parent headings")
      .setDesc("After [[# or [[Note#, type words from the parent headings and then the heading, in order. E.g. [[#act 1 part 2 heading 3 finds \"My heading 3\" under \"Act 1\" › \"Part 2\". Needs at least two words; otherwise Obsidian's own suggestions show.")
      .addToggle((t) => t.setValue(this.plugin.settings.headingPathSuggest).onChange(async (v) => { this.plugin.settings.headingPathSuggest = v; await save(); }));

    new Setting(containerEl)
      .setName("Heading links don't keep an alias")
      .setDesc("In Obsidian's [[ link suggestions, typing # takes the highlighted suggestion and starts a heading link. If it's an alias, Obsidian keeps the alias, so [[Jen gives [[Jen (character)#|Jen]] and the heading never shows. On: # links the note itself, [[Jen (character)#]]. Enter and Tab still keep the alias.")
      .addToggle((t) => t.setValue(this.plugin.settings.aliasHash).onChange(async (v) => { this.plugin.settings.aliasHash = v; await save(); }));

    new Setting(containerEl)
      .setName("Next and previous mention of a link")
      .setDesc("With the cursor on a wikilink, the commands Next mention of this link and Previous mention of this link go to the next or previous link to the same note: in this note first, then in other notes (by path). With the cursor on no link, they step through the links to the current note. Works for notes that don't exist yet. No hotkeys are set: assign them in Settings → Hotkeys.")
      .addToggle((t) => t.setValue(this.plugin.settings.mentions).onChange(async (v) => { this.plugin.settings.mentions = v; await save(); }));

    new Setting(containerEl)
      .setName("Update links when you push a heading to another note")
      .setDesc("In notes with strict headings, links to a whole heading you push to another note are changed to point there. If any link can't be updated, the delete setting above decides (ask first, block or allow). Off: links aren't changed.")
      .addToggle((t) => t.setValue(this.plugin.settings.updatePushedLinks).onChange(async (v) => { this.plugin.settings.updatePushedLinks = v; await save(); }));

    new Setting(containerEl).setName("Find and replace").setHeading();

    new Setting(containerEl)
      .setName("Add options to Obsidian's find bar")
      .setDesc("Adds match case, whole word, regular expression and find in selection, plus preserve case when replacing. Editing views only, not reading view. Takes effect the next time you open the bar.")
      .addToggle((t) => t.setValue(this.plugin.settings.findBarOptions).onChange(async (v) => { this.plugin.settings.findBarOptions = v; await save(); }));

    new Setting(containerEl)
      .setName("Find in selection when several lines are selected")
      .setDesc("On: opening the find bar with more than one line selected searches only those lines, which are shaded, instead of putting them in the search box. Off: turn on Find in selection yourself (Alt+L).")
      .addToggle((t) => t.setValue(this.plugin.settings.findInSelectionAuto).onChange(async (v) => { this.plugin.settings.findInSelectionAuto = v; await save(); }));

    new Setting(containerEl).setName("Layers").setHeading();

    new Setting(containerEl)
      .setName("Enable layers")
      .setDesc("Text between [l name] and [/l] is on a layer. Show or hide layers in the Layers panel (ribbon icon, or the Open layers panel command). Hidden layers fold away in the editor (put the cursor on one to see it) and are left out of reading view and the copy commands. Off: tags show as typed and nothing is hidden.")
      .addToggle((t) => t.setValue(this.plugin.settings.layers).onChange(async (v) => { this.plugin.settings.layers = v; await save(); }));

    this.threadSettings(containerEl, save);
    this.projectSettings(containerEl, save);
    this.copyTextSettings(containerEl, save);
    this.featureIndex(index);
  }

  private threadSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const t = this.plugin.settings.threads;
    const changed = async () => { await save(); this.plugin.redrawThreads(); };
    new Setting(containerEl).setName("Threads").setHeading();
    if (brassHasThreads(this.app)) {
      containerEl.createEl("p", {
        cls: "setting-item-description",
        text: "Brass is on and draws threads itself, so Arvnfig leaves them to it. To use Arvnfig's threads (they reach every note in the vault), turn off Use threads in Brass's settings.",
      });
    }
    new Setting(containerEl)
      .setName("Enable threads")
      .setDesc("[&name] ties places together across notes: a theme, a question, a person, a running joke. Each shows as its name and a 🧵. Click: next place in this note (Shift: previous). Alt+click: next place in other notes. Ctrl/Cmd+click: the Threads panel. Typing [& lists the threads you've used. [&name|text] shows the text instead of the name; [&name|] shows the 🧵 alone. Off: [&name] is plain text.")
      .addToggle((c) => c.setValue(t.enabled).onChange(async (v) => { t.enabled = v; await changed(); }));
    new Setting(containerEl)
      .setName("Thread text")
      .setDesc("How a thread shows. With the 🧵 alone, the name shows while the cursor is in the thread.")
      .addDropdown((d) => d
        .addOptions({ right: "Text, then 🧵", left: "🧵, then text", text: "Text only", icon: "🧵 only" })
        .setValue(t.display)
        .onChange(async (v) => { t.display = v as ThreadSettings["display"]; await changed(); }));
    new Setting(containerEl)
      .setName("Threads reach")
      .setDesc("Where Alt+click, the Threads panel and the [& list look. Whole vault: every note (the first time reads them all, then only changed notes). Nearby notes: the note, notes it links to or that link to it, and notes in its folder.")
      .addDropdown((d) => d
        .addOptions({ vault: "Whole vault", linked: "Nearby notes" })
        .setValue(t.reach)
        .onChange(async (v) => { t.reach = v as ThreadSettings["reach"]; await save(); }));
    new Setting(containerEl)
      .setName("Deleting a thread leaves")
      .setDesc("What the Threads panel's delete button leaves in your notes. Its text: [&gun|the pistol] becomes the pistol, and [&gun] goes. Nothing: both go, words and all.")
      .addDropdown((d) => d
        .addOptions({ text: "Its text", nothing: "Nothing" })
        .setValue(t.deleteLeaves)
        .onChange(async (v) => { t.deleteLeaves = v as ThreadSettings["deleteLeaves"]; await save(); }));
  }

  private projectSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const ps = this.plugin.settings.projects;
    const changed = async () => { await save(); this.plugin.repaintBackgrounds(); };
    new Setting(containerEl).setName("Projects").setHeading()
      .setDesc("Folders you work in as projects. A note is in a project when it's in the folder or one of its subfolders.");
    const listEl = containerEl.createDiv({ cls: "arvnfig-projects" });
    const draw = () => {
      listEl.empty();
      if (ps.list.length === 0) listEl.createEl("p", { cls: "setting-item-description", text: "No projects yet." });
      ps.list.forEach((project, i) => {
        const folderMissing = () => !this.app.vault.getFolderByPath(cleanFolder(project.folder));
        const imageMissing = () => project.background.trim() !== "" && !this.app.vault.getFileByPath(project.background.trim());
        const row = new Setting(listEl).setName(`Project ${i + 1}`);
        const warn = () => row.setDesc(folderMissing() ? "That folder isn't in the vault." : imageMissing() ? "That image isn't in the vault." : "");
        row.addText((t) => t.setPlaceholder("Folder, e.g. Active/TIGHTER Notes").setValue(project.folder)
          .onChange(async (v) => { project.folder = cleanFolder(v); warn(); await changed(); }));
        row.addText((t) => t.setPlaceholder("Background image (optional)").setValue(project.background)
          .onChange(async (v) => { project.background = v.trim(); warn(); await changed(); }));
        row.addExtraButton((b) => b.setIcon("trash-2").setTooltip("Remove this project").onClick(async () => {
          ps.list.splice(i, 1);
          await changed();
          draw();
        }));
        warn();
      });
      new Setting(listEl).addButton((b) => b.setButtonText("Add project").onClick(async () => {
        // Start with the current note's folder, if it isn't a project yet.
        const folder = this.app.workspace.getActiveFile()?.parent?.path ?? "";
        ps.list.push({ folder: folder && folder !== "/" && !ps.list.some((p) => p.folder === folder) ? folder : "", background: "" });
        await save();
        draw();
      }));
    };
    draw();
    new Setting(containerEl)
      .setName("Start the quick switcher in the project")
      .setDesc("With the current note in a project, the quick switcher (and Quick Switcher++'s notes mode) opens with the project's path typed in, e.g. Active/TIGHTER Notes/, so it lists the project's notes first. Delete the path to look everywhere.")
      .addToggle((t) => t.setValue(ps.scopeSwitcher).onChange(async (v) => { ps.scopeSwitcher = v; await save(); }));
    new Setting(containerEl)
      .setName("Start search in the project")
      .setDesc("With the current note in a project, Search in all files opens with path:\"Active/TIGHTER Notes\" in front of the query. Delete it to search everywhere.")
      .addToggle((t) => t.setValue(ps.scopeSearch).onChange(async (v) => { ps.scopeSearch = v; await save(); }));
    new Setting(containerEl)
      .setName("Project backgrounds")
      .setDesc("A project's image shows behind its notes. Each pane shows the image of its note's project; when every pane in the window shows the same project, the image spans the window.")
      .addToggle((t) => t.setValue(ps.backgrounds).onChange(async (v) => { ps.backgrounds = v; await changed(); }));
    new Setting(containerEl)
      .setName("Background strength")
      .setDesc("How strongly the image shows behind the text.")
      .addSlider((sl) => sl.setLimits(5, 100, 5).setValue(Math.round(ps.strength * 100)).setDynamicTooltip()
        .onChange(async (v) => { ps.strength = v / 100; await changed(); }));
  }

  /** What the plugin does, at the top, with a way to each feature's settings and hotkeys. */
  private featureIndex(el: HTMLElement): void {
    const settingNamed = (name: string) => Array.from(this.containerEl.querySelectorAll<HTMLElement>(".setting-item"))
      .find((item) => item.querySelector(".setting-item-name")?.textContent === name);
    new Setting(el).setName("Features").setHeading()
      .setDesc("What Arvnfig does. The arrow goes to a feature's settings; the keyboard opens Hotkeys for its commands.");
    for (const f of FEATURES) {
      const row = new Setting(el).setName(f.name).setDesc(f.desc);
      row.settingEl.addClass("arvnfig-feature");
      const target = f.setting ? settingNamed(f.setting) : undefined;
      if (target) {
        row.addExtraButton((b) => b.setIcon("arrow-down").setTooltip("Go to its settings").onClick(() => {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }));
      }
      if (f.hotkeys) {
        const query = f.hotkeys;
        row.addExtraButton((b) => b.setIcon("keyboard").setTooltip("Set hotkeys for its commands").onClick(() => openHotkeys(this.app, query)));
      }
    }
  }

  /** Settings for Copy as clean text and Copy as rich text. */
  private copyTextSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const clean = this.plugin.settings.copyClean;
    const rich = this.plugin.settings.copyRich;

    new Setting(containerEl).setName("Copy as clean text").setHeading();
    new Setting(containerEl)
      .setDesc("What Copy as clean text removes. On: removed. Off: kept as typed. Copy as rich text also uses these for apps that only take plain text.");

    const removeToggle = (key: keyof CleanOptions, name: string, desc?: string) => {
      const setting = new Setting(containerEl).setName(name);
      if (desc) setting.setDesc(desc);
      setting.addToggle((t) => t.setValue(clean[key] as boolean).onChange(async (v) => {
        (clean[key] as boolean) = v;
        await save();
      }));
    };
    removeToggle("bold", "Bold markers", "**bold** and __bold__ become bold.");
    removeToggle("italic", "Italic markers", "*italic* and _italic_ become italic.");
    removeToggle("strikethrough", "Strikethrough markers", "~~text~~ becomes text.");
    removeToggle("highlight", "Highlight markers", "==text== becomes text.");
    removeToggle("inlineCode", "Code backticks", "`code` becomes code.");
    removeToggle("codeFences", "Code block fences", "The ``` lines around a code block. The code itself is always kept.");
    removeToggle("headings", "Heading markers", "# Heading becomes Heading.");
    removeToggle("wikilinks", "Wikilinks and embeds", "[[Note|alias]] becomes alias, [[Note]] becomes Note, ![[image.png]] is removed.");
    new Setting(containerEl)
      .setName("Web links")
      .setDesc("What [text](https://…) becomes.")
      .addDropdown((d) => d
        .addOptions({ text: "text", "text-url": "text (https://…)", keep: "Keep as typed" })
        .setValue(clean.links)
        .onChange(async (v) => { clean.links = v as CleanOptions["links"]; await save(); }));
    removeToggle("bullets", "List bullets", "The - * + at the start of a list item.");
    removeToggle("numbers", "List numbers", "The 1. 2. at the start of a numbered item. Off by default, so numbers are kept.");
    removeToggle("checkboxes", "Checkboxes", "The [ ] and [x] of a task.");
    removeToggle("quotes", "Quote marks", "The > at the start of quoted lines and callouts.");
    removeToggle("callouts", "Callout types", "[!note] at the top of a callout. Its title is kept.");
    removeToggle("tables", "Table pipes", "On: cells are separated by tabs, for pasting into a spreadsheet. Off: | pipes are kept.");
    removeToggle("rules", "Horizontal rules", "--- lines.");
    removeToggle("comments", "Comments", "%%comments%% and <!-- comments -->, with their text.");
    removeToggle("footnotes", "Footnote markers", "[^1] numbers and the [^1]: in front of the notes. Inline notes ^[…] become (…).");
    removeToggle("math", "Math markers", "The $ and $$ around a formula. The formula is kept.");
    new Setting(containerEl)
      .setName("Tags")
      .addDropdown((d) => d
        .addOptions({ keep: "Keep #tag", hash: "Remove the # (tag)", remove: "Remove the whole tag" })
        .setValue(clean.tags)
        .onChange(async (v) => { clean.tags = v as CleanOptions["tags"]; await save(); }));

    new Setting(containerEl).setName("Copy as rich text").setHeading();
    new Setting(containerEl)
      .setName("Links to notes")
      .setDesc("Plain words: [[Note|alias]] becomes alias. Links: they open the note in Obsidian when clicked (obsidian://). Links to notes that don't exist stay plain.")
      .addDropdown((d) => d
        .addOptions({ text: "Plain words", obsidian: "Links that open Obsidian" })
        .setValue(rich.noteLinks)
        .onChange(async (v) => { rich.noteLinks = v as RichOptions["noteLinks"]; await save(); }));
    new Setting(containerEl)
      .setName("Checkboxes")
      .addDropdown((d) => d
        .addOptions({ symbols: "☐ ☑", brackets: "[ ] [x]", remove: "Remove" })
        .setValue(rich.checkboxes)
        .onChange(async (v) => { rich.checkboxes = v as RichOptions["checkboxes"]; await save(); }));
    new Setting(containerEl)
      .setName("Highlight color")
      .setDesc("On: ==highlights== get a yellow background. Off: plain text.")
      .addToggle((t) => t.setValue(rich.highlightColor).onChange(async (v) => { rich.highlightColor = v; await save(); }));
    new Setting(containerEl)
      .setName("Tags")
      .addDropdown((d) => d
        .addOptions({ keep: "Keep #tag", remove: "Remove" })
        .setValue(rich.tags)
        .onChange(async (v) => { rich.tags = v as RichOptions["tags"]; await save(); }));
    new Setting(containerEl)
      .setName("Images")
      .setDesc("On: images from the vault (up to 10 MB) and the web are copied in. Off: left out.")
      .addToggle((t) => t.setValue(rich.images).onChange(async (v) => { rich.images = v; await save(); }));
    const quotes = new Setting(containerEl)
      .setName("Quotes")
      .setDesc("How > quotes look. Any of these can be on; with none, a quote looks like other text. Callouts aren't changed.");
    for (const [key, label] of [["quoteItalic", "Italics"], ["quoteIndent", "Indent"], ["quoteBold", "Bold"]] as const) {
      const box = quotes.controlEl.createEl("label", { cls: "arvnfig-quote-option" });
      box.style.marginLeft = "12px";
      const input = box.createEl("input", { type: "checkbox" });
      input.checked = rich[key];
      input.dataset.option = key;
      input.addEventListener("change", async () => { rich[key] = input.checked; await save(); });
      box.appendText(` ${label}`);
    }

    new Setting(containerEl)
      .setName("Reset copy settings")
      .setDesc("Put every copy setting back to its default.")
      .addButton((b) => b.setButtonText("Reset").onClick(async () => {
        this.plugin.settings.copyClean = { ...DEFAULT_CLEAN };
        this.plugin.settings.copyRich = { ...DEFAULT_RICH };
        await save();
        this.display();
      }));
  }
}
