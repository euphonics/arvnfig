// Heading links without the alias: in Obsidian's [[link suggestions, typing #
// takes the highlighted suggestion and starts a heading link. If that
// suggestion is an alias (typing [[Jen suggests the alias "Jen" of "Jen
// (character)"), the link keeps the alias: [[Jen (character)#|Jen]], and the
// heading typed after the # never shows. Here, # takes the note itself
// instead: [[Jen (character)#]]. Enter and Tab still keep the alias.
// Runs only when a suggestion is picked.

import type { Plugin } from "obsidian";

interface Suggestion { type?: string; file?: unknown; alias?: string }

/** Obsidian's [[link suggester (not in its public types). */
interface LinkSuggest {
  selectSuggestion(item: Suggestion, evt: MouseEvent | KeyboardEvent): void;
  suggestManager?: unknown;
  scope?: { keys?: { key: string | null }[] };
}

/** Obsidian's [[link suggester: the one that takes # and ^ to start a heading or block link. */
function linkSuggester(plugin: Plugin): LinkSuggest | null {
  const list = (plugin.app.workspace as unknown as { editorSuggest?: { suggests?: unknown[] } }).editorSuggest?.suggests ?? [];
  for (const s of list) {
    const suggest = s as LinkSuggest;
    const keys = suggest.scope?.keys?.map((k) => k.key) ?? [];
    if (suggest.suggestManager && typeof suggest.selectSuggestion === "function" && keys.includes("#") && keys.includes("^")) return suggest;
  }
  return null;
}

export function registerAliasHash(plugin: Plugin, enabled: () => boolean): void {
  plugin.app.workspace.onLayoutReady(() => {
    const suggest = linkSuggester(plugin);
    if (!suggest) return; // a different Obsidian version: leave it alone
    const original = suggest.selectSuggestion;
    const select = function (this: LinkSuggest, item: Suggestion, evt: MouseEvent | KeyboardEvent) {
      const hash = evt instanceof KeyboardEvent && evt.key === "#";
      if (enabled() && hash && item?.type === "alias" && item.file) {
        const { alias: _alias, ...rest } = item;
        return original.call(this, { ...rest, type: "file" }, evt);
      }
      return original.call(this, item, evt);
    };
    // On the suggester itself: the list calls it when # picks an item.
    suggest.selectSuggestion = select;
    plugin.register(() => {
      if (suggest.selectSuggestion === select) delete (suggest as Partial<LinkSuggest>).selectSuggestion;
    });
  });
}
