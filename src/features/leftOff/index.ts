/*
 * Copyright 2026 Christian Grobmeier
 * Modifications copyright 2026 arvn
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// Where you left off: the commands, and going to the marker when a note
// opens. Ported from Brass (commands/leftOff.ts); Brass did it in scripts
// only, Arvnfig does it in every note. Nothing here runs while you type.
// Opening a note reads that note's own text once; switching tabs only
// compares which note each tab shows.

import { Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { App, MarkdownView, Modal, Notice, Setting, moment, type Plugin, type TFile } from "obsidian";
import {
  DEFAULT_LEFT_OFF_TEXT,
  findLeftOff,
  leftOffPattern,
  leftOffPosition,
  leftOffProblem,
  leftOffTemplate,
  leftOffText,
  placeLeftOff,
  textStart,
  type FormatNow,
} from "./text";

export interface LeftOffSettings {
  /** Go to the marker when a note opens. */
  jump: boolean;
  /** The marker's text, with {{date}} and {{time}}. */
  text: string;
  /** The date links to its daily note. */
  dailyLink: boolean;
  /** Ask before replacing a marker the note already has. */
  ask: boolean;
  /** Brass's settings were copied over (once, after the move). */
  fromBrass: boolean;
}

export const DEFAULT_LEFT_OFF: LeftOffSettings = { jump: true, text: DEFAULT_LEFT_OFF_TEXT, dailyLink: false, ask: false, fromBrass: false };

export { DEFAULT_LEFT_OFF_TEXT, leftOffProblem };

/** Brass's left-off settings in its data.json, or null when it has none. */
export function brassLeftOffSettings(data: unknown): Partial<LeftOffSettings> | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const found: Partial<LeftOffSettings> = {};
  if (typeof d.leftOffText === "string" && leftOffProblem(d.leftOffText) === null) found.text = d.leftOffText.trim();
  if (typeof d.leftOffJump === "boolean") found.jump = d.leftOffJump;
  if (typeof d.leftOffDailyLink === "boolean") found.dailyLink = d.leftOffDailyLink;
  if (typeof d.leftOffAsk === "boolean") found.ask = d.leftOffAsk;
  return Object.keys(found).length > 0 ? found : null;
}

/** Obsidian's bundled moment, called as a function. */
const format: FormatNow = (pattern) =>
  (moment as unknown as () => { format: (pattern: string) => string })().format(pattern);

/**
 * When to try, in ms after opening. The first wait lets a link, search
 * result or Back go to its own place. The later tries are for reading
 * view, which takes a moment to draw, and for plugins that switch the
 * view between reading and editing just after it opens. The first jump in
 * the editor ends them.
 */
const TRIES_MS = [60, 250, 600, 1200];

/** What Obsidian puts on the place a link or search result goes to. */
const WENT_TO_A_PLACE = ".is-flashing, .mod-flashing, .obsidian-search-match-highlight";

/**
 * The file name format of Obsidian's Daily notes (`YYYY-MM-DD` when it has
 * none), or null when that core plugin is off.
 */
export function dailyNoteFormat(app: App): string | null {
  const daily = (app as unknown as {
    internalPlugins?: { getPluginById?: (id: string) => { enabled?: boolean; instance?: { options?: { format?: unknown } } } | null };
  }).internalPlugins?.getPluginById?.("daily-notes");
  if (!daily?.enabled) return null;
  const f = daily.instance?.options?.format;
  return typeof f === "string" && f.trim() !== "" ? f.trim() : "YYYY-MM-DD";
}

function editorView(view: MarkdownView): EditorView | null {
  const { cm } = view.editor as unknown as { cm?: unknown };
  return cm instanceof EditorView ? cm : null;
}

/** The marker's pattern: markers whose date links to its daily note are found too, whether or not that setting is on now. */
function markerPattern(app: App, settings: LeftOffSettings): RegExp {
  return leftOffPattern(leftOffTemplate(settings.text), format, dailyNoteFormat(app) ?? "YYYY-MM-DD");
}

/** "Mark where you left off": add the marker, or move it here. */
export function markLeftOff(app: App, settings: LeftOffSettings, cm: EditorView): void {
  const template = leftOffTemplate(settings.text);
  const pattern = markerPattern(app, settings);
  const daily = settings.dailyLink ? (dailyNoteFormat(app) ?? "YYYY-MM-DD") : null;
  const marker = leftOffText(template, format, daily);
  const place = (keepOld: boolean): void => {
    const { changes, cursor } = placeLeftOff(cm.state.doc, cm.state.selection.main.head, pattern, marker, keepOld);
    cm.dispatch({ changes, selection: { anchor: cursor }, userEvent: "input" });
    new Notice("Marked where you left off.");
  };
  if (settings.ask && findLeftOff(cm.state.doc, pattern) !== null) {
    new ReplaceMarkerModal(app, place).open();
    return;
  }
  place(false);
}

/** The note already has a marker: delete it and add the new one, add the new one and keep the old, or do nothing. */
class ReplaceMarkerModal extends Modal {
  constructor(app: App, private readonly place: (keepOld: boolean) => void) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("You already left off somewhere");
    this.contentEl.createEl("p", { text: "This note already has a marker. Go to where you left off goes to the last one in the note." });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((button) => button.setButtonText("Keep both").onClick(() => { this.close(); this.place(true); }))
      .addButton((button) => {
        button.setButtonText("Delete old, add new").setCta().onClick(() => { this.close(); this.place(false); });
        window.setTimeout(() => button.buttonEl.focus(), 0);
      });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Go to the marker; false when there isn't one. */
export function goToLeftOff(app: App, settings: LeftOffSettings, view: MarkdownView): boolean {
  const pattern = markerPattern(app, settings);
  const cm = editorView(view);
  if (cm === null) return false;
  if (view.getMode() === "preview") {
    const doc = Text.of(view.getViewData().split("\n"));
    const number = findLeftOff(doc, pattern);
    if (number === null) return false;
    view.previewMode.applyScroll(number - 1);
    return true;
  }
  const { doc } = cm.state;
  const number = findLeftOff(doc, pattern);
  if (number === null) return false;
  const at = leftOffPosition(doc, number);
  cm.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
  return true;
}

/** Goes to the marker when a note is opened in a view (not when you go back to a tab that's open). */
class LeftOffJump {
  /** The note each open view showed last. */
  private readonly shown = new WeakMap<MarkdownView, TFile | null>();

  constructor(private readonly app: App, private readonly settings: () => LeftOffSettings) {}

  /** Arvnfig was loaded with notes open: leave them where they are. */
  remember(): void {
    for (const view of this.views()) this.shown.set(view, view.file);
  }

  /** Something was opened or shown: go to the marker in any newly opened note. */
  check(): void {
    for (const view of this.views()) {
      const { file } = view;
      if (this.shown.get(view) === file) continue;
      // Behind another tab: look once it's shown.
      if (!view.containerEl.isShown()) continue;
      this.shown.set(view, file);
      if (file === null || !this.settings().jump) continue;
      void this.jump(view, file);
    }
  }

  private views(): MarkdownView[] {
    return this.app.workspace.getLeavesOfType("markdown").map(({ view }) => view).filter((view): view is MarkdownView => view instanceof MarkdownView);
  }

  private async jump(view: MarkdownView, file: TFile): Promise<void> {
    let waited = 0;
    let scrolledReading = false;
    for (const at of TRIES_MS) {
      await sleep(at - waited);
      waited = at;
      if (view.file !== file || !this.settings().jump) return;
      const reading = view.getMode() === "preview";
      if (reading && at === TRIES_MS[0]) continue;
      if (this.wentSomewhere(view)) {
        // Its own scroll: wait, in case the view switches to editing.
        if (reading && scrolledReading) continue;
        return;
      }
      if (!goToLeftOff(this.app, this.settings(), view) || !reading) return;
      scrolledReading = true;
    }
  }

  /** Whether something already chose a place in the note. */
  private wentSomewhere(view: MarkdownView): boolean {
    if (view.contentEl.querySelector(WENT_TO_A_PLACE) !== null) return true;
    if (view.getMode() === "preview") return view.previewMode.getScroll() > 0;
    const cm = editorView(view);
    if (cm === null) return true;
    const { main } = cm.state.selection;
    // A note opens with the cursor at the start of its text.
    return !main.empty || main.head > textStart(cm.state.doc) || cm.scrollDOM.scrollTop > 0;
  }
}

export function registerLeftOff(plugin: Plugin, settings: () => LeftOffSettings): void {
  const { app } = plugin;
  const jump = new LeftOffJump(app, settings);
  if (app.workspace.layoutReady) jump.remember();
  else app.workspace.onLayoutReady(() => jump.check());
  plugin.registerEvent(app.workspace.on("file-open", () => jump.check()));
  plugin.registerEvent(app.workspace.on("active-leaf-change", () => jump.check()));

  plugin.addCommand({
    id: "mark-left-off",
    name: "Anchor: Mark where you left off",
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(MarkdownView);
      const cm = view && view.getMode() !== "preview" ? editorView(view) : null;
      if (!cm) return false;
      if (!checking) markLeftOff(app, settings(), cm);
      return true;
    },
  });
  plugin.addCommand({
    id: "go-to-left-off",
    name: "Anchor: Go to where you left off",
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(MarkdownView);
      if (!view) return false;
      if (!checking && !goToLeftOff(app, settings(), view)) new Notice("No marker in this note. Add one with Anchor: Mark where you left off.");
      return true;
    },
  });
}
