// Sync pane position: every other pane showing the same note jumps to the
// focused pane's scroll position and cursor. One-shot, runs only on the command,
// so it costs nothing while typing.

import { MarkdownView, type Plugin, type WorkspaceLeaf } from "obsidian";

/** Other markdown panes (any window, any tab group) showing the same file. */
export function panesWithSameNote(plugin: Plugin, source: WorkspaceLeaf): WorkspaceLeaf[] {
  const file = (source.view as MarkdownView | undefined)?.file;
  if (!file) return [];
  return plugin.app.workspace.getLeavesOfType("markdown").filter((l) => {
    if (l === source) return false;
    // A tab that hasn't loaded yet still reports its file in its view state.
    const viewFile = (l.view as MarkdownView | undefined)?.file;
    const statePath = l.getViewState().state?.file;
    return viewFile ? viewFile.path === file.path : statePath === file.path;
  });
}

async function syncPanes(plugin: Plugin, source: WorkspaceLeaf, view: MarkdownView): Promise<number> {
  // { scroll: top visible line (fractional), cursor: { from, to } } in edit mode;
  // { scroll } in reading view.
  const state = view.getEphemeralState();
  const targets = panesWithSameNote(plugin, source);
  for (const leaf of targets) {
    await (leaf as unknown as { loadIfDeferred?: () => Promise<void> }).loadIfDeferred?.();
    leaf.view.setEphemeralState(state);
  }
  plugin.app.workspace.setActiveLeaf(source, { focus: true });
  return targets.length;
}

export function registerSyncPanes(plugin: Plugin): void {
  plugin.addCommand({
    id: "sync-pane-position",
    name: "Sync pane position",
    checkCallback: (checking) => {
      const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
      if (!view?.file) return false;
      const source = view.leaf;
      if (checking) return panesWithSameNote(plugin, source).length > 0;
      void syncPanes(plugin, source, view);
      return true;
    },
  });
}
