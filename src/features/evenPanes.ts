// Even out panes: snap the panes in the current window to equal sizes.
// Columns win over rows: if any panes sit side by side, only widths change
// and row heights stay as they are. With stacked panes only, heights change.
// Runs only on the command. Sidebars never change.

import type { Plugin } from "obsidian";

/** The parts of Obsidian's layout tree used here (not in its public types). */
interface LayoutNode {
  /** Splits only. "vertical": children side by side. "horizontal": stacked. */
  direction?: "vertical" | "horizontal";
  children?: LayoutNode[];
  /** A share in percent, or null for an equal share. Saved with the layout. */
  setDimension(size: number | null): void;
}

/** Every split under `node` that has at least two panes or groups to size. */
function splitsIn(node: LayoutNode): LayoutNode[] {
  if (!node.direction || !node.children) return []; // a tab group: its children are tabs
  const inner = node.children.flatMap(splitsIn);
  return node.children.length > 1 ? [node, ...inner] : inner;
}

/** The splits to even out: the side-by-side ones, or the stacked ones if there are none. */
export function splitsToEven(root: LayoutNode): LayoutNode[] {
  const all = splitsIn(root);
  const columns = all.filter((s) => s.direction === "vertical");
  return columns.length > 0 ? columns : all;
}

export function registerEvenPanes(plugin: Plugin): void {
  const ws = plugin.app.workspace;
  plugin.addCommand({
    id: "even-out-panes",
    name: "Even out panes",
    checkCallback: (checking) => {
      // The focused window: the main one (also when a sidebar has focus) or a pop-out.
      const root = (ws.activeLeaf?.getContainer() ?? ws.rootSplit) as unknown as LayoutNode;
      const splits = splitsToEven(root);
      if (checking) return splits.length > 0;
      for (const split of splits) for (const child of split.children ?? []) child.setDimension(null);
      (ws as unknown as { requestResize(): void }).requestResize();
      ws.requestSaveLayout();
      return true;
    },
  });
}
