import { App, Notice, Platform, Plugin, PluginSettingTab, Setting, TFile } from "obsidian";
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
import { DEFAULT_MENTIONS, registerMentions, type MentionOptions } from "./features/mentions";
import { registerJoinLines } from "./features/joinLines";
import { DEFAULT_JOIN, type JoinOptions } from "./features/joinText";
import { registerWrap } from "./features/wrap";
import { QUOTES, cleanWrappers, closingFor, wrapperId, wrapperName, type Wrapper } from "./features/wrapText";
import { registerRenameSuggest } from "./features/renameSuggest";
import { DEFAULT_PROJECTS, cleanFolder, projectFor, registerProjects, type ProjectSettings, type ProjectsApi } from "./features/projects";
import { registerProjectBackgrounds } from "./features/projectBackgrounds";
import { registerCloseTabs } from "./features/closeTabs";
import { registerSyncPanes } from "./features/syncPanes";
import { registerPushText } from "./features/pushText";
import { registerEvenPanes } from "./features/evenPanes";
import { DEFAULT_RICH, registerCopyText, type RichOptions } from "./features/copyText";
import { DEFAULT_CLEAN, type CleanOptions } from "./features/cleanText";
import { DEFAULT_FIND_OPTIONS, registerFindOptions } from "./features/findOptions";
import { DEFAULT_LAYER_OPTIONS, registerLayers, type LayerData, type LayerOptions } from "./features/layers/index";
import { DEFAULT_HEADING_ALIASES, registerHeadingAliases, type HeadingAliasSettings } from "./features/headingAliases";
import { DEFAULT_THREADS, brassThreadSettings, registerThreads, type ThreadSettings } from "./features/threads/index";
import { DEFAULT_LEFT_OFF, DEFAULT_LEFT_OFF_TEXT, brassLeftOffSettings, leftOffProblem, registerLeftOff, type LeftOffSettings } from "./features/leftOff/index";
import { DEFAULT_COMMENTS, registerComments, type CommentGuard, type CommentSettings } from "./features/comments/index";
import { cleanMarker } from "./features/comments/text";
import { registerNotePane } from "./features/notePane";
import { registerFindInFolder } from "./features/findInFolder";
import { DEFAULT_CURSOR_MARGIN, registerCursorMargin, type CursorMarginSettings } from "./features/cursorMargin";
import { DEFAULT_PASTE_IMAGES, registerPasteImages, type PasteImagesSettings } from "./features/pasteImages";
import type { FindOptions } from "./features/findText";

/** Next mention is paused (user, 2026-12-07): threads do what it can't. Its code stays; true brings back its commands and settings. */
const SHOW_MENTIONS = false;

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
  /** Click to go to the next mention, and how far it looks. */
  mentionOptions: MentionOptions;
  /** Join lines: what goes between lines, and whether markers come off. */
  joinLines: JoinOptions;
  /** Wrap commands added in settings, besides Wrap in quotes. */
  wraps: Wrapper[];
  /** Layers: [= name]…[/=] text that can be shown or hidden. */
  layers: boolean;
  /** Layer colors, the marker, and closing tags typed for you. */
  layerOptions: LayerOptions;
  /** Headings to aliases. */
  headingAliases: HeadingAliasSettings;
  /** Each note's hidden layers, groups and rules. */
  layerNotes: LayerData;
  /** Threads: [&name] ties places together across notes. */
  threads: ThreadSettings;
  /** Where you left off: the marker and going to it. */
  leftOff: LeftOffSettings;
  /** Project folders: scoped switcher and search, backgrounds. */
  projects: ProjectSettings;
  /** Line comments: text after a marker is faded. */
  comments: CommentSettings;
  /** Keep the cursor clear of the bottom edge and the status bar. */
  cursorMargin: CursorMarginSettings;
  /** Images pasted as encoded text become image files. */
  pasteImages: PasteImagesSettings;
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
  mentionOptions: DEFAULT_MENTIONS,
  joinLines: DEFAULT_JOIN,
  wraps: [],
  layers: true,
  layerOptions: DEFAULT_LAYER_OPTIONS,
  headingAliases: DEFAULT_HEADING_ALIASES,
  layerNotes: {},
  threads: DEFAULT_THREADS,
  leftOff: DEFAULT_LEFT_OFF,
  projects: DEFAULT_PROJECTS,
  comments: DEFAULT_COMMENTS,
  cursorMargin: DEFAULT_CURSOR_MARGIN,
  pasteImages: DEFAULT_PASTE_IMAGES,
  findBarOptions: true,
  findInSelectionAuto: true,
  findOptions: DEFAULT_FIND_OPTIONS,
  copyClean: DEFAULT_CLEAN,
  copyRich: DEFAULT_RICH,
};

export default class ArvnfigPlugin extends Plugin {
  settings!: ArvnfigSettings;
  redrawThreads: () => void = () => {};
  redrawLayers: (() => void) | null = null;
  repaintBackgrounds: () => void = () => {};
  restyleComments: () => void = () => {};
  /** Adds and removes the wrap commands after the settings' list changes. */
  syncWraps: () => void = () => {};
  projects: ProjectsApi | null = null;
  /** For the test suite. */
  threadsApi: unknown = null;
  /** For the tests: the settings index, so they count from it. */
  features = FEATURES;
  /** For the tests. */
  leftOffApi = { fromBrass: (data: unknown) => brassLeftOffSettings(data) };

  async onload() {
    await this.loadSettings();
    this.registerEditorExtension(lockedHeadingsExtension(this.app, () => this.settings.lockedHeadings));
    this.addSettingTab(new ArvnfigSettingTab(this.app, this));
    registerRenameLinks(this, () => this.settings.renameLinks);
    registerRenameSuggest(this, () => this.settings.renameSuggest);
    registerHeadingPathSuggest(this, () => this.settings.headingPathSuggest);
    registerAliasHash(this, () => this.settings.aliasHash);
    if (SHOW_MENTIONS) registerMentions(this, () => this.settings.mentions, () => this.settings.mentionOptions, () => this.projects?.all() ?? this.settings.projects.list);
    registerJoinLines(this, () => this.settings.joinLines);
    this.syncWraps = registerWrap(this, () => this.settings.wraps);
    this.projects = registerProjects(this, () => this.settings.projects, async () => { await this.saveSettings(); this.repaintBackgrounds(); });
    this.repaintBackgrounds = registerProjectBackgrounds(this, () => this.settings.projects, () => this.projects?.all() ?? this.settings.projects.list);
    this.redrawLayers = registerLayers(this, () => this.settings.layerNotes, () => void this.saveSettings(), () => this.settings.layers, () => this.settings.layerOptions).redraw;
    registerHeadingAliases(this, () => this.settings.headingAliases, () => void this.saveSettings());
    const threads = registerThreads(this, () => this.settings.threads, (path) => {
      const project = projectFor(this.projects?.all() ?? this.settings.projects.list, path);
      return project ? cleanFolder(project.folder) || null : null;
    });
    this.redrawThreads = threads.redraw;
    this.threadsApi = { ...threads, fromBrass: (data: unknown) => brassThreadSettings(data) };
    void this.threadsFromBrass();
    registerLeftOff(this, () => this.settings.leftOff);
    const comments = registerComments(this, () => this.settings.comments);
    this.restyleComments = comments.restyle;
    registerNotePane(this, {
      comments: { enabled: () => this.settings.comments.enabled, stateOf: comments.stateOf, toggle: comments.toggle },
      aliasProperty: () => this.settings.headingAliases.property,
      projectOf: (path) => { const p = projectFor(this.projects?.all() ?? this.settings.projects.list, path); return p ? cleanFolder(p.folder) || null : null; },
    });
    void this.leftOffFromBrass();
    registerFindInFolder(this);
    registerCursorMargin(this, () => this.settings.cursorMargin);
    registerPasteImages(this, () => this.settings.pasteImages);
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

  /**
   * Threads moved here from Brass (2026-12-07). Once, bring over Brass's
   * thread settings from its data.json, so they look the same as before.
   */
  private async threadsFromBrass(): Promise<void> {
    const t = this.settings.threads;
    if (t.fromBrass) return;
    try {
      const path = `${this.app.vault.configDir}/plugins/brass/data.json`;
      if (await this.app.vault.adapter.exists(path)) {
        const found = brassThreadSettings(JSON.parse(await this.app.vault.adapter.read(path)));
        if (found) Object.assign(t, found);
      }
    } catch { /* unreadable: keep Arvnfig's own */ }
    t.fromBrass = true;
    await this.saveSettings();
    this.redrawThreads();
  }

  /** Where you left off moved here from Brass (2026-12-09): once, bring over Brass's settings for it. */
  private async leftOffFromBrass(): Promise<void> {
    const l = this.settings.leftOff;
    if (l.fromBrass) return;
    try {
      const path = `${this.app.vault.configDir}/plugins/brass/data.json`;
      if (await this.app.vault.adapter.exists(path)) {
        const found = brassLeftOffSettings(JSON.parse(await this.app.vault.adapter.read(path)));
        if (found) Object.assign(l, found);
      }
    } catch { /* unreadable: keep Arvnfig's own */ }
    l.fromBrass = true;
    await this.saveSettings();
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
      leftOff: { ...DEFAULT_LEFT_OFF, ...(data.leftOff ?? {}) },
      cursorMargin: { ...DEFAULT_CURSOR_MARGIN, ...(data.cursorMargin ?? {}) },
      pasteImages: { ...DEFAULT_PASTE_IMAGES, ...(data.pasteImages ?? {}) },
      comments: { ...DEFAULT_COMMENTS, ...(data.comments ?? {}), marker: cleanMarker(data.comments?.marker), property: (data.comments?.property ?? "").trim() || DEFAULT_COMMENTS.property },
      joinLines: { ...DEFAULT_JOIN, ...(data.joinLines ?? {}) },
      wraps: cleanWrappers(data.wraps),
      mentionOptions: { ...DEFAULT_MENTIONS, ...(data.mentionOptions ?? {}) },
      layerOptions: { ...DEFAULT_LAYER_OPTIONS, ...(data.layerOptions ?? {}) },
      headingAliases: { ...DEFAULT_HEADING_ALIASES, ...(data.headingAliases ?? {}), added: { ...(data.headingAliases?.added ?? {}) } },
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
  ...!SHOW_MENTIONS ? [] : [{ name: "Next mention of a link", desc: "Step through every link to a note, in this note and then in other notes, from any link to it.", setting: "Next and previous mention of a link", hotkeys: "mention" }],
  { name: "Projects", desc: "Register project folders: the quick switcher and search start inside the current note's project, and each project can have a background image.", setting: "Projects", hotkeys: "project" },
  { name: "Join lines", desc: "Join the selected lines (or the paragraph) into one line: line breaks and blank lines become single spaces.", setting: "Join lines", hotkeys: "Arvnfig: Join" },
  { name: "Wrap text", desc: "Wrap the selection, or the current line, in quotes or in characters you choose.", setting: "Wrap text", hotkeys: "Arvnfig: Wrap" },
  { name: "Headings to aliases", desc: "A note's headings become its aliases; picking one in the [[ suggestions links the heading.", setting: "Headings to aliases", hotkeys: "aliases" },
  { name: "Where you left off", desc: "Mark where you stopped with a dated marker line; opening the note goes back there.", setting: "Go to the marker when a note opens", hotkeys: "Anchor" },
  { name: "Line comments", desc: "Text after // (or a marker you choose) is faded, or hidden in notes that turn comments off, so notes (yours or an AI's) stay out of the way.", setting: "Line comments", hotkeys: "comments" },
  { name: "Arvnfig pane", desc: "A sidebar pane with the current note's own switches: show comments, heading aliases, and its project.", hotkeys: "Arvnfig pane" },
  { name: "Keep the cursor clear of the bottom", desc: "While you type, the line you're on stays a few lines above the bottom edge and the status bar.", setting: "Keep the cursor clear of the bottom" },
  { name: "Paste encoded images as pictures", desc: "An image that an app like Microsoft Teams copies as encoded text is saved and embedded like any pasted image.", setting: "Paste encoded images as pictures" },
  { name: "Close tabs to the right / left", desc: "Close the tabs beside the current one, in its pane only.", hotkeys: "Arvnfig: Close tabs" },
  { name: "Sync pane position", desc: "Other panes showing the same note jump to where the current pane is.", hotkeys: "Arvnfig: Sync pane" },
  { name: "Push to the bottom", desc: "Move the selection to the end of this note or another note.", setting: "Update links when you push a heading to another note", hotkeys: "Arvnfig: Push" },
  { name: "Even out panes", desc: "Snap the panes in a window to an even split.", hotkeys: "Arvnfig: Even out" },
  { name: "Find and replace in a folder", desc: "A panel to find and replace across a folder or the whole vault, with the find bar's options and a checkbox for each match.", hotkeys: "Find and replace in this folder" },
  { name: "Find options", desc: "Match case, whole word, regex, find in selection and preserve case in Obsidian's find bar.", setting: "Find and replace" },
  { name: "Layers", desc: "Wrap text in [= name]…[/=], then show or hide layers and groups of them from the Layers panel.", setting: "Layers", hotkeys: "layer" },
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
    const searchEl = containerEl.createDiv({ cls: "arvnfig-settings-search" });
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

    if (SHOW_MENTIONS) {
      new Setting(containerEl)
        .setName("Next and previous mention of a link")
        .setDesc("With the cursor on a wikilink, the commands Next mention of this link and Previous mention of this link go to the next or previous link to the same note: in this note first, then in other notes (by path). With the cursor on no link, they step through the links to the current note. Works for notes that don't exist yet. No hotkeys are set: assign them in Settings → Hotkeys, or use a click (below).")
        .addToggle((t) => t.setValue(this.plugin.settings.mentions).onChange(async (v) => { this.plugin.settings.mentions = v; await save(); }));

      const mo = this.plugin.settings.mentionOptions;
      const mod = Platform.isMacOS ? "Cmd" : "Ctrl";
      new Setting(containerEl)
        .setName("Click a link to go to its next mention")
        .setDesc("Shift with the same click goes to the previous mention. Middle click replaces Obsidian's open in a new tab, on wikilinks in the editor only. Alt+click replaces adding a cursor there.")
        .addDropdown((d) => d
          .addOption("off", "Off")
          .addOption("alt", "Alt+click")
          .addOption("ctrl-alt", `${mod}+Alt+click`)
          .addOption("middle", "Middle click")
          .setValue(mo.click)
          .onChange(async (v) => { mo.click = v as MentionOptions["click"]; await save(); }));
      new Setting(containerEl)
        .setName("Next mention looks in")
        .setDesc("Project: only notes in the same project folder (Projects, below) as the current note. A note in no project looks in the whole vault.")
        .addDropdown((d) => d
          .addOption("project", "This note's project")
          .addOption("vault", "The whole vault")
          .setValue(mo.reach)
          .onChange(async (v) => { mo.reach = v as MentionOptions["reach"]; await save(); }));
    }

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
      .setDesc("Text between [= name] and [/=] is on a layer (the older [l name] and [/l] still work). Show or hide layers in the Layers panel (ribbon icon, or the Open layers panel command). Hidden layers fold away in the editor (put the cursor on one to see it) and are left out of reading view and the copy commands. Off: tags show as typed and nothing is hidden.")
      .addToggle((t) => t.setValue(this.plugin.settings.layers).onChange(async (v) => { this.plugin.settings.layers = v; await save(); this.plugin.redrawLayers?.(); }));
    const lo = this.plugin.settings.layerOptions;
    const saveLook = async () => { await save(); this.plugin.redrawLayers?.(); };
    new Setting(containerEl)
      .setName("Color each layer")
      .setDesc("Each layer's text gets its own color in the editor. New layers get the next color in turn, from colors that don't clash with the theme (below); change one with the dot beside it in the Layers panel, where the ⋯ menu also has bold, italic and underline. Not in reading view.")
      .addToggle((t) => t.setValue(lo.colors).onChange(async (v) => { lo.colors = v; await saveLook(); }));
    new Setting(containerEl)
      .setName("Colors for layers to stay away from")
      .setDesc("New layers get Arvnfig's own colors, skipping any that look too close to the theme's accent, link, tag and highlight colors and the thread color (checked again when the theme changes). List more colors to skip here, separated by commas: #ff0000, rgb(0, 128, 255). Colors you picked for a layer stay.")
      .addText((t) => t.setPlaceholder("#ff0000, #00aa00").setValue(lo.avoidColors).onChange(async (v) => { lo.avoidColors = v; await saveLook(); }));
    new Setting(containerEl)
      .setName("Mark where layers end")
      .setDesc("In Live Preview, where a layer's tags are hidden, a small marker shows at its end. Click it to show the tags. A layer of only spaces or line breaks always gets the marker, so it can't go unseen.")
      .addToggle((t) => t.setValue(lo.marker).onChange(async (v) => { lo.marker = v; await saveLook(); }))
      .addText((t) => t.setPlaceholder("📑").setValue(lo.markerText).onChange(async (v) => { lo.markerText = v.trim() || "📑"; await saveLook(); }));
    new Setting(containerEl)
      .setName("Type the closing tag for me")
      .setDesc("Typing the ] of [= name], or picking a layer from the [= suggestions, adds [/=] after it, with the cursor between the two.")
      .addToggle((t) => t.setValue(lo.autoClose).onChange(async (v) => { lo.autoClose = v; await save(); }));

    this.joinSettings(containerEl, save);
    this.wrapSettings(containerEl, save);
    this.headingAliasSettings(containerEl, save);
    this.threadSettings(containerEl, save);
    this.leftOffSettings(containerEl, save);
    this.commentSettings(containerEl, save);
    this.cursorMarginSettings(containerEl, save);
    this.pasteImagesSettings(containerEl, save);
    this.projectSettings(containerEl, save);
    this.copyTextSettings(containerEl, save);
    this.sortSections(index);
    this.featureIndex(index);
    this.searchBox(searchEl, index);
  }

  private cursorMarginSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const m = this.plugin.settings.cursorMargin;
    new Setting(containerEl).setName("Keep the cursor clear of the bottom").setHeading();
    new Setting(containerEl)
      .setName("Keep the cursor above the bottom edge")
      .setDesc("When typing or moving the cursor scrolls the note, the cursor stops this many lines above the bottom, and above the status bar where it sits over the note. Like VS Code's cursor surrounding lines.")
      .addToggle((t) => t.setValue(m.enabled).onChange(async (v) => { m.enabled = v; await save(); }));
    new Setting(containerEl)
      .setName("Lines to keep below the cursor")
      .addSlider((sl) => sl.setLimits(0, 10, 1).setValue(m.lines).setDynamicTooltip().onChange(async (v) => { m.lines = v; await save(); }));
  }

  private pasteImagesSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const p = this.plugin.settings.pasteImages;
    new Setting(containerEl).setName("Paste encoded images as pictures").setHeading();
    new Setting(containerEl)
      .setName("Save encoded images as files")
      .setDesc("Some apps, like Microsoft Teams, copy an image as a long run of text (data:image/png;base64,…). On: pasting it saves the image in your attachment folder and embeds it. Not in code or the properties.")
      .addToggle((t) => t.setValue(p.enabled).onChange(async (v) => { p.enabled = v; await save(); }));
  }

  private commentSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const c = this.plugin.settings.comments;
    const apply = async () => { await save(); this.plugin.restyleComments(); };
    new Setting(containerEl).setName("Line comments").setHeading();
    new Setting(containerEl)
      .setName("Enable line comments")
      .setDesc("From the marker to the end of the line is a comment. The marker counts at a line's start or after a space, so links like https:// stay as they are. Not in code or the properties. Off: comments are ordinary text.")
      .addToggle((t) => t.setValue(c.enabled).onChange(async (v) => { c.enabled = v; await apply(); }));
    new Setting(containerEl)
      .setName("Comment marker")
      .setDesc("What starts a comment. Default: //")
      .addText((t) => t.setPlaceholder("//").setValue(c.marker).onChange(async (v) => { c.marker = cleanMarker(v); await apply(); }));
    new Setting(containerEl)
      .setName("How faded")
      .setDesc("How shown comments look. Lower is fainter.")
      .addSlider((sl) => sl.setLimits(0.1, 1, 0.05).setValue(c.opacity).setDynamicTooltip().onChange(async (v) => { c.opacity = v; await apply(); }));
    new Setting(containerEl)
      .setName("Show comments in notes without the property")
      .setDesc("Each note can show or hide its comments with the property below; the command Show or hide comments in this note, or the 💬 in the status bar, sets it. Hidden comments are left out of the editor (put the cursor on the line to see one), reading view and the copy commands. This is for notes that don't have the property.")
      .addToggle((t) => t.setValue(c.showByDefault).onChange(async (v) => { c.showByDefault = v; await apply(); }));
    new Setting(containerEl)
      .setName("Property name")
      .setDesc("true shows the note's comments, false hides them.")
      .addText((t) => t.setPlaceholder("show_arvnfig_comments").setValue(c.property).onChange(async (v) => { c.property = v.trim() || "show_arvnfig_comments"; await apply(); }));
    new Setting(containerEl)
      .setName("Show an icon where comment lines are hidden")
      .setDesc("Hidden lines that are only a comment leave a small icon in the margin between the lines around them; several such lines in a row share one icon. Click it to see the comment.")
      .addToggle((t) => t.setValue(c.hiddenLineIcon).onChange(async (v) => { c.hiddenLineIcon = v; await apply(); }));
    new Setting(containerEl)
      .setName("Mark where comments after text are hidden")
      .setDesc("A small mark where a hidden comment after some text is, in the editor. Click it to see the comment. The mark's text is used for the line icon too.")
      .addToggle((t) => t.setValue(c.hiddenMark).onChange(async (v) => { c.hiddenMark = v; await apply(); }))
      .addText((t) => t.setPlaceholder("💬").setValue(c.hiddenMarkText).onChange(async (v) => { c.hiddenMarkText = v.trim() || "💬"; await apply(); }));
    new Setting(containerEl)
      .setName("When an edit changes hidden comments")
      .setDesc("For example, select some lines and type, delete or paste over them, or find and replace. Ask first: shows the comments. Block: the edit doesn't happen. Allow: no check.")
      .addDropdown((d) => d
        .addOptions({ ask: "Ask first", block: "Block", allow: "Allow" })
        .setValue(c.guard)
        .onChange(async (v) => { c.guard = v as CommentGuard; await save(); }));
  }

  /** What's typed in the search box; kept when the tab redraws. */
  private query = "";

  /** The sections below the feature index, each a heading and the rows up to the next one. */
  private sections(index: HTMLElement): { name: string; els: HTMLElement[] }[] {
    const sections: { name: string; els: HTMLElement[] }[] = [];
    for (let el = index.nextElementSibling as HTMLElement | null; el; el = el.nextElementSibling as HTMLElement | null) {
      if (el.hasClass("setting-item-heading")) sections.push({ name: el.querySelector(".setting-item-name")?.textContent ?? "", els: [el] });
      else sections[sections.length - 1]?.els.push(el);
    }
    return sections;
  }

  /** Feature sections in alphabetical order. */
  private sortSections(index: HTMLElement): void {
    const sections = this.sections(index).sort((a, b) => a.name.localeCompare(b.name));
    for (const s of sections) for (const el of s.els) this.containerEl.appendChild(el);
  }

  /** A search box at the top: only settings (and features) whose name or description has every typed word show. */
  private searchBox(el: HTMLElement, index: HTMLElement): void {
    const apply = () => {
      const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = (target: HTMLElement) => {
        const text = (target.textContent ?? "").toLowerCase();
        return words.every((w) => text.includes(w));
      };
      const show = (target: HTMLElement, on: boolean) => { target.toggleClass("arvnfig-search-hidden", !on); target.style.display = on ? "" : "none"; };
      // The index: its rows, and its heading only if a row shows.
      const rows = Array.from(index.querySelectorAll<HTMLElement>(".arvnfig-feature"));
      let anyRow = false;
      for (const row of rows) { const on = hits(row); show(row, on); anyRow ||= on; }
      const indexHeading = index.querySelector<HTMLElement>(".setting-item-heading");
      if (indexHeading) show(indexHeading, words.length === 0 || anyRow);
      let found = anyRow;
      for (const section of this.sections(index)) {
        const [heading, ...rest] = section.els;
        // A section whose name matches shows whole; otherwise only its matching rows, under its heading.
        const whole = words.length === 0 || hits(heading!);
        let any = false;
        for (const item of rest) { const on = whole || hits(item); show(item, on); any ||= on; }
        show(heading!, whole || any);
        found ||= whole || any;
      }
      show(empty, words.length > 0 && !found);
    };
    new Setting(el).addSearch((s) => {
      s.setPlaceholder("Search Arvnfig settings").setValue(this.query).onChange((v) => { this.query = v; apply(); });
      s.inputEl.addClass("arvnfig-settings-search-input");
    }).settingEl.addClass("arvnfig-settings-search-row");
    const empty = el.createEl("p", { cls: "setting-item-description arvnfig-search-hidden", text: "No settings match." });
    apply();
  }

  private headingAliasSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const h = this.plugin.settings.headingAliases;
    new Setting(containerEl).setName("Headings to aliases").setHeading()
      .setDesc(`A note's headings become its aliases, so typing [[office room lists "office room", and picking it links the heading: [[Locations#office room|office room]]. Use the command Add this note's headings as aliases, or give a note the property "${h.property}" (checked) to keep its aliases up to date by themselves. Remove this note's heading aliases takes them away; aliases you added yourself always stay.`);
    new Setting(containerEl)
      .setName("Picking a heading alias links the heading")
      .setDesc("Off: the alias links the note, as any alias does.")
      .addToggle((t) => t.setValue(h.linkToHeading).onChange(async (v) => { h.linkToHeading = v; await save(); }));
    new Setting(containerEl)
      .setName("Heading levels")
      .setDesc("Which headings become aliases. Takes effect the next time a note's aliases are updated.")
      .addDropdown((d) => d.addOptions({ "1": "H1 only", "2": "H1–H2", "3": "H1–H3", "4": "H1–H4", "5": "H1–H5", "6": "All headings" })
        .setValue(String(h.maxLevel)).onChange(async (v) => { h.maxLevel = Number(v); await save(); }));
    new Setting(containerEl)
      .setName("Update notes with the property")
      .setDesc(`When notes with "${h.property}" checked get their heading aliases updated.`)
      .addDropdown((d) => d.addOptions({ both: "When opened and when changed", open: "When opened", change: "When changed", off: "Never (use the command)" })
        .setValue(h.auto).onChange(async (v) => { h.auto = v as typeof h.auto; await save(); }));
    new Setting(containerEl)
      .setName("Property name")
      .setDesc("The checkbox property that marks a note for automatic updates.")
      .addText((t) => t.setValue(h.property).onChange(async (v) => { h.property = v.trim() || "heading aliases"; await save(); }));
  }

  private joinSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const j = this.plugin.settings.joinLines;
    new Setting(containerEl).setName("Join lines").setHeading()
      .setDesc("The command Join lines joins the selected lines into one line: each line break, with any blank lines and spaces around it, becomes the joiner. With nothing selected, it joins the current paragraph, or the current line and the next one. No hotkey is set: assign one in Settings → Hotkeys.");
    new Setting(containerEl)
      .setName("Put between joined lines")
      .setDesc("A space for most writing; nothing for languages written without spaces.")
      .addDropdown((d) => d.addOptions({ " ": "A space", "": "Nothing" }).setValue(j.joiner)
        .onChange(async (v) => { j.joiner = v === "" ? "" : " "; await save(); }));
    new Setting(containerEl)
      .setName("Take markers off joined lines")
      .setDesc("On: list bullets and numbers, checkboxes, > quote marks and # heading marks come off the lines joined onto the first, so they don't end up in the middle of the line. The first line keeps its own.")
      .addToggle((t) => t.setValue(j.stripMarkers).onChange(async (v) => { j.stripMarkers = v; await save(); }));
  }

  private wrapSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const list = this.plugin.settings.wraps;
    new Setting(containerEl).setName("Wrap text").setHeading()
      .setDesc(`The command Wrap in quotes puts ${QUOTES.open} before and ${QUOTES.close} after the selected text. With nothing selected, it wraps the current line's text; its indent, bullet, checkbox, > or # stay outside. Add your own wraps below: each gets its own command, Wrap in …. No hotkeys are set: assign them in Settings → Hotkeys.`);
    for (const w of list) {
      new Setting(containerEl)
        .setName(`Wrap in ${wrapperName(w)}`)
        .setDesc(`Before: ${w.open}   After: ${w.close}`)
        .addExtraButton((b) => b.setIcon("trash").setTooltip("Remove this command").onClick(async () => {
          list.splice(list.indexOf(w), 1);
          await save();
          this.plugin.syncWraps();
          this.display();
        }));
    }
    let open = "";
    let close = "";
    const add = new Setting(containerEl)
      .setName("Add a wrap command")
      .setDesc("Type what goes before the text, and what goes after. Leave After empty for the same text, or the matching bracket: ( gives ), [[ gives ]].")
      .addText((t) => t.setPlaceholder("Before").onChange((v) => { open = v; }))
      .addText((t) => t.setPlaceholder("After").onChange((v) => { close = v; }))
      .addButton((b) => b.setButtonText("Add").onClick(async () => {
        if (open === "") { new Notice("Type what goes before the text first."); return; }
        const w = { open, close: close || closingFor(open) };
        if (list.some((x) => wrapperId(x) === wrapperId(w))) { new Notice(`Wrap in ${wrapperName(w)} is already there.`); return; }
        list.push(w);
        await save();
        this.plugin.syncWraps();
        this.display();
      }));
    add.settingEl.addClass("arvnfig-wrap-add");
  }

  private leftOffSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const l = this.plugin.settings.leftOff;
    new Setting(containerEl).setName("Where you left off").setHeading()
      .setDesc("Anchor: Mark where you left off puts a marker line under the paragraph you're in, with the date and time; Anchor: Go to where you left off goes back to it. Each note has one.");
    new Setting(containerEl)
      .setName("Go to the marker when a note opens")
      .setDesc("Opening a note that has a marker goes to it, with the cursor at the end of the text above it. A link, search result or anything else that opens the note at another place still goes there, and going back to a tab that's already open doesn't move the cursor.")
      .addToggle((c) => c.setValue(l.jump).onChange(async (v) => { l.jump = v; await save(); }));
    const text = new Setting(containerEl)
      .setName("Marker text")
      .setDesc("{{date}} and {{time}} become the date and time. To choose how they look, add a format: {{date:MMMM D, YYYY}} or {{time:HH:mm}} (the same formats as Obsidian's templates). In a Brass script, start with = (a synopsis) or // (a comment) to keep it off the printed page. Arvnfig finds a marker by this text, so if you change it, delete your old markers yourself.");
    const problem = text.descEl.createDiv({ cls: "mod-warning" });
    text.addText((c) => c.setPlaceholder(DEFAULT_LEFT_OFF_TEXT).setValue(l.text).onChange(async (v) => {
      const why = leftOffProblem(v);
      problem.setText(why ?? "");
      if (why) return;
      l.text = v.trim() || DEFAULT_LEFT_OFF_TEXT;
      await save();
    }));
    new Setting(containerEl)
      .setName("Link the date to its daily note")
      .setDesc("The marker's date becomes a link to that day's daily note, named the way your Daily notes settings name them: [[2026-12-04|December 04, 2026]]. A {{date}} with its own format shows that format instead.")
      .addToggle((c) => c.setValue(l.dailyLink).onChange(async (v) => { l.dailyLink = v; await save(); }));
    new Setting(containerEl)
      .setName("Ask before replacing the marker")
      .setDesc("When the note already has a marker, Mark where you left off asks first: delete the old one and add the new one, keep both, or cancel. Off: the marker just moves.")
      .addToggle((c) => c.setValue(l.ask).onChange(async (v) => { l.ask = v; await save(); }));
  }

  private threadSettings(containerEl: HTMLElement, save: () => Promise<void>): void {
    const t = this.plugin.settings.threads;
    const changed = async () => { await save(); this.plugin.redrawThreads(); };
    new Setting(containerEl).setName("Threads").setHeading();
    new Setting(containerEl)
      .setName("Enable threads")
      .setDesc("[&name] ties places together across notes: a theme, a question, a person, a running joke. Each shows as its name and a 🧵. Click: next place in this note (Shift: previous). Alt+click: next place in other notes. Ctrl/Cmd+click: the Threads panel. Typing [& lists the threads you've used. With the cursor in a thread, Follow link (Alt+Enter) goes to the next place. [&name|text] shows the text instead of the name; [&name|] shows the 🧵 alone. Off: [&name] is plain text.")
      .addToggle((c) => c.setValue(t.enabled).onChange(async (v) => { t.enabled = v; await changed(); }));
    new Setting(containerEl)
      .setName("Thread text")
      .setDesc("How a thread shows. With the 🧵 alone, the name shows while the cursor is in the thread.")
      .addDropdown((d) => d
        .addOptions({ right: "Text, then 🧵", left: "🧵, then text", text: "Text only", icon: "🧵 only" })
        .setValue(t.display)
        .onChange(async (v) => { t.display = v as ThreadSettings["display"]; await changed(); }));
    new Setting(containerEl)
      .setName("Thread color")
      .setDesc("The color of thread text and of the tag while you edit it. Reset: the theme's orange.")
      .addColorPicker((c) => c.setValue(t.color || "#e0823d").onChange(async (v) => { t.color = v; await changed(); }))
      .addExtraButton((b) => b.setIcon("rotate-ccw").setTooltip("Theme's orange").onClick(async () => { t.color = ""; await changed(); this.display(); }));
    new Setting(containerEl)
      .setName("Type && to start a thread")
      .setDesc("Typing && becomes [&] with the cursor inside, and the list of threads opens. [&& and &&& stay as typed.")
      .addToggle((c) => c.setValue(t.ampersands).onChange(async (v) => { t.ampersands = v; await save(); }));
    new Setting(containerEl)
      .setName("Threads reach")
      .setDesc("Where Alt+click, the Threads panel and the [& list look. Whole vault: every note (the first time reads them all, then only changed notes). Project: every note in the note's project folder, and notes it links to or that link to it (outside a project, as Nearby notes). Nearby notes: the note, notes it links to or that link to it, and notes in its folder.")
      .addDropdown((d) => d
        .addOptions({ vault: "Whole vault", project: "Project", linked: "Nearby notes" })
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
      .setDesc("Folders you work in as projects. A note is in a project when it's in the folder or one of its subfolders. Commands: Make this note's folder a project, Make a folder a project…, Stop using this note's project.");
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
    const found = this.plugin.projects?.found() ?? [];
    new Setting(containerEl)
      .setName("Also use projects from other plugins")
      .setDesc(createFragment((f) => {
        f.appendText("Folders that Brass (a screenplay project note), Longform (a project's index note) or the Projects plugin (a folder project) made into projects count too, without a background. Add one above to give it an image. ");
        f.appendText(found.length ? `Found: ${found.map((p) => `${p.folder} (${p.source})`).join(", ")}.` : "None found.");
      }))
      .addToggle((t) => t.setValue(ps.fromPlugins).onChange(async (v) => { ps.fromPlugins = v; await changed(); }));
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
    for (const f of [...FEATURES].sort((a, b) => a.name.localeCompare(b.name))) {
      const row = new Setting(el).setName(f.name).setDesc(f.desc);
      row.settingEl.addClass("arvnfig-feature");
      const target = f.setting ? settingNamed(f.setting) : undefined;
      if (target) {
        row.addExtraButton((b) => b.setIcon("arrow-down").setTooltip("Go to its settings").onClick(() => {
          if (target.hasClass("arvnfig-search-hidden")) { this.query = ""; this.display(); settingNamed(f.setting!)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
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
