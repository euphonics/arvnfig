// Project backgrounds: a project's image shows behind its notes. Each pane
// shows the image of the project its note is in; when every pane in a
// window shows notes of the same project, the image spans the whole window.
// Runs when panes, tabs or notes change, never while you type.

import { TFile, type Plugin, type WorkspaceLeaf } from "obsidian";
import { projectFor, type Project, type ProjectSettings } from "./projects";

const ON_LEAF = "arvnfig-project-bg";
const ON_ROOT = "arvnfig-project-bg-root";

export const BACKGROUND_CSS = `
.${ON_LEAF}, .${ON_ROOT} { position: relative; isolation: isolate; }
.${ON_LEAF}::before, .${ON_ROOT}::before {
  content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background-image: var(--arvnfig-project-bg); background-size: cover; background-position: center;
  opacity: var(--arvnfig-project-bg-strength, 0.25);
}
.${ON_LEAF} .workspace-leaf-content, .${ON_LEAF} .view-header, .${ON_LEAF} .view-content,
.${ON_LEAF} .markdown-source-view, .${ON_LEAF} .cm-editor, .${ON_LEAF} .cm-scroller, .${ON_LEAF} .markdown-reading-view, .${ON_LEAF} .markdown-preview-view,
.${ON_ROOT} .workspace-tabs, .${ON_ROOT} .workspace-tab-header-container, .${ON_ROOT} .workspace-leaf, .${ON_ROOT} .workspace-leaf-content, .${ON_ROOT} .view-header, .${ON_ROOT} .view-content,
.${ON_ROOT} .markdown-source-view, .${ON_ROOT} .cm-editor, .${ON_ROOT} .cm-scroller, .${ON_ROOT} .markdown-reading-view, .${ON_ROOT} .markdown-preview-view {
  background-color: transparent !important;
}
`;

interface LeafInternals { containerEl: HTMLElement; getContainer?: () => { containerEl: HTMLElement } }

export function registerProjectBackgrounds(plugin: Plugin, settings: () => ProjectSettings, list: () => readonly Project[]): () => void {
  const { app } = plugin;
  const style = document.head.createEl("style", { attr: { id: "arvnfig-project-bg-css" } });
  style.textContent = BACKGROUND_CSS;
  // Pop-out windows have their own page, which needs the styles too.
  const popoutStyles: HTMLElement[] = [];
  plugin.registerEvent(app.workspace.on("window-open", (win) => {
    const el = win.doc.head.createEl("style", { attr: { id: "arvnfig-project-bg-css" } });
    el.textContent = BACKGROUND_CSS;
    popoutStyles.push(el);
  }));
  const styled = new Set<HTMLElement>();

  const clear = (el: HTMLElement) => {
    el.removeClass(ON_LEAF, ON_ROOT);
    el.style.removeProperty("--arvnfig-project-bg");
    el.style.removeProperty("--arvnfig-project-bg-strength");
    styled.delete(el);
  };
  const paint = (el: HTMLElement, cls: string, image: string) => {
    el.addClass(cls);
    el.style.setProperty("--arvnfig-project-bg", `url("${image}")`);
    el.style.setProperty("--arvnfig-project-bg-strength", String(settings().strength));
    styled.add(el);
  };

  /** The image for a pane's note, as a URL the window can load, or "". */
  const imageFor = (leaf: WorkspaceLeaf): string => {
    const file = (leaf.view as { file?: TFile | null }).file;
    const project = projectFor(list(), file?.path);
    if (!project?.background) return "";
    const image = app.vault.getAbstractFileByPath(project.background.trim());
    return image instanceof TFile ? app.vault.getResourcePath(image) : "";
  };

  const update = () => {
    const want = new Map<HTMLElement, { cls: string; image: string }>();
    if (settings().backgrounds) {
      // Panes in the main area and in pop-out windows, grouped by window.
      const groups = new Map<HTMLElement, { el: HTMLElement; image: string }[]>();
      const { leftSplit, rightSplit } = app.workspace;
      app.workspace.iterateAllLeaves((leaf) => {
        // The main area and pop-out windows, not the sidebars.
        const top = leaf.getRoot();
        if (top === leftSplit || top === rightSplit) return;
        const l = leaf as unknown as LeafInternals;
        if (!l.containerEl.isShown()) return;
        const root = l.getContainer?.().containerEl ?? (app.workspace.rootSplit as unknown as { containerEl: HTMLElement }).containerEl;
        const list = groups.get(root) ?? [];
        list.push({ el: l.containerEl, image: imageFor(leaf) });
        groups.set(root, list);
      });
      for (const [root, panes] of groups) {
        const first = panes[0]?.image ?? "";
        if (first && panes.every((p) => p.image === first)) {
          // One project everywhere: one image across the window.
          want.set(root, { cls: ON_ROOT, image: first });
        } else {
          for (const p of panes) if (p.image) want.set(p.el, { cls: ON_LEAF, image: p.image });
        }
      }
    }
    for (const el of [...styled]) if (!want.has(el)) clear(el);
    for (const [el, { cls, image }] of want) {
      if (!el.hasClass(cls)) clear(el);
      paint(el, cls, image);
    }
  };

  let frame = 0;
  const later = () => {
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(update);
  };
  plugin.registerEvent(app.workspace.on("layout-change", later));
  plugin.registerEvent(app.workspace.on("active-leaf-change", later));
  plugin.registerEvent(app.workspace.on("file-open", later));
  plugin.registerEvent(app.vault.on("rename", later));
  app.workspace.onLayoutReady(later);
  plugin.register(() => {
    window.cancelAnimationFrame(frame);
    for (const el of [...styled]) clear(el);
    style.remove();
    for (const el of popoutStyles) el.remove();
  });
  return later;
}
