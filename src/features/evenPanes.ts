// Even out panes: snap the panes in the current window to an even split.
// Columns win over rows: if any panes sit side by side, only widths change
// and row heights stay as they are. With stacked panes only, heights change.
// Columns are even across the window, not just the pane area: next to a closed
// sidebar, the icon ribbon counts as part of the column beside it, so with two
// columns the divider is in the center of the window.
// Runs only on the command. Sidebars never change.

import type { Plugin, Workspace } from "obsidian";

/** The parts of Obsidian's layout tree used here (not in its public types). */
interface LayoutNode {
  /** Splits only. "vertical": children side by side. "horizontal": stacked. */
  direction?: "vertical" | "horizontal";
  children?: LayoutNode[];
  containerEl: HTMLElement;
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

/**
 * How much of the window beside the panes (the ribbon) counts as part of the
 * outer columns. None beside an open sidebar, or in a pop-out window.
 */
function besidePanes(ws: Workspace, root: LayoutNode): { left: number; right: number } {
  if (root !== (ws.rootSplit as unknown as LayoutNode)) return { left: 0, right: 0 };
  const panes = root.containerEl.getBoundingClientRect();
  const all = (ws as unknown as { containerEl: HTMLElement }).containerEl.getBoundingClientRect();
  return {
    left: ws.leftSplit.collapsed ? Math.max(0, panes.left - all.left) : 0,
    right: ws.rightSplit.collapsed ? Math.max(0, all.right - panes.right) : 0,
  };
}

/** Even out one split. Outer splits go first, since inner ones are measured here. */
function evenOut(split: LayoutNode, root: LayoutNode, beside: { left: number; right: number }): void {
  const children = split.children ?? [];
  const box = split.containerEl.getBoundingClientRect();
  const panes = root.containerEl.getBoundingClientRect();
  const columns = split.direction === "vertical";
  const left = columns && Math.abs(box.left - panes.left) < 2 ? beside.left : 0;
  const right = columns && Math.abs(box.right - panes.right) < 2 ? beside.right : 0;
  const share = (box.width + left + right) / children.length;
  const widths = children.map((_, i) =>
    share - (i === 0 ? left : 0) - (i === children.length - 1 ? right : 0));
  // Plain equal shares if nothing is beside the panes, or it's wider than a column.
  const equal = left + right < 1 || widths.some((w) => w <= 0);
  children.forEach((child, i) => child.setDimension(equal ? null : (100 * widths[i]) / box.width));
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
      const beside = besidePanes(ws, root);
      for (const split of splits) evenOut(split, root, beside);
      (ws as unknown as { requestResize(): void }).requestResize();
      ws.requestSaveLayout();
      return true;
    },
  });
}
