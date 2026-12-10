// Copy as rich text / clean text: two commands that copy the selection, or the
// whole note without its properties if nothing is selected.
// - Rich text: Obsidian renders the Markdown, and the result is reduced to
//   plain HTML (headings, bold, links, lists...) that other apps understand.
//   Apps that only take plain text get the clean text.
// - Clean text: see cleanText.ts.
// Runs only on the commands.

import { Component, MarkdownRenderer, Notice, arrayBufferToBase64, editorInfoField, getLinkpath } from "obsidian";
import type { App, Editor, Plugin, TFile } from "obsidian";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { cleanText, closesFence, linkText, openingFence, withMarks, type CleanOptions } from "./cleanText";
import { bodyStart } from "./pushText";
import { layerFilter } from "./layers/index";
import { commentFilter } from "./comments/index";
import { inCodeOrFrontmatter, regionsOf } from "./regions";

/** What rich text converts, and how. */
export interface RichOptions {
  /** [[Links]] to notes: plain words, or obsidian:// links that open the note */
  noteLinks: "text" | "obsidian";
  /** Checkboxes: ☐ ☑, [ ] [x], or removed */
  checkboxes: "symbols" | "brackets" | "remove";
  /** ==Highlights== keep their yellow background */
  highlightColor: boolean;
  /** #tags: kept as text, or removed */
  tags: "keep" | "remove";
  /** Images from the vault and the web are copied in */
  images: boolean;
  /** How > quotes look: any of italics, an indent and bold */
  quoteItalic: boolean;
  quoteIndent: boolean;
  quoteBold: boolean;
}

export const DEFAULT_RICH: RichOptions = {
  noteLinks: "text", checkboxes: "symbols", highlightColor: true, tags: "keep", images: true,
  quoteItalic: true, quoteIndent: false, quoteBold: false,
};

/**
 * Put the words in `el` in italics or bold, a run of text at a time: other
 * apps take those from <em> and <strong> more reliably than from a style on
 * a block. Code is left as it is.
 */
function styleWords(el: HTMLElement, italic: boolean, bold: boolean): void {
  if (!italic && !bold) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (t.data.trim() !== "" && !t.parentElement?.closest("pre, code")) texts.push(t);
  }
  for (const t of texts) {
    let wrapped: Node = t.cloneNode();
    if (bold && !t.parentElement?.closest("strong, b")) {
      const s = document.createElement("strong");
      s.appendChild(wrapped);
      wrapped = s;
    }
    if (italic && !t.parentElement?.closest("em, i")) {
      const e = document.createElement("em");
      e.appendChild(wrapped);
      wrapped = e;
    }
    t.replaceWith(wrapped);
  }
}

interface Picked {
  md: string;
  /** Nothing was selected, so this is the whole note. */
  whole: boolean;
  /** Part of one line, to be pasted into the middle of other text. */
  inline: boolean;
}

/** What comes before a line's words: quote marks, indent, #s or a list marker. */
const LINE_MARKUP = /^(?:[ \t]*>)*[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+(?:\[.\][ \t]+)?)?(?:#{1,6}[ \t]+)?/;

/** One selected range as Markdown that makes sense on its own. */
function rangeText(state: EditorState, start: number, end: number): { md: string; inline: boolean } {
  const doc = state.doc;
  const line = doc.lineAt(start);
  if (start >= bodyStart(doc) && inCodeOrFrontmatter(doc, line.number)) {
    // It starts inside a code block: put back the line that opened it.
    const region = regionsOf(doc).find(([a, b]) => line.from >= a && line.from <= b);
    const open = region && openingFence(doc.lineAt(region[0] - 1).text);
    const text = doc.sliceString(start, end);
    return { md: open ? `${open.fence}\n${text}` : text, inline: false };
  }
  // Starting or ending inside **bold**, ==highlight== and the like: add the
  // marks the selection leaves out (Live Preview hides them).
  const lastLine = doc.lineAt(end);
  const first = withMarks(line.text, start - line.from, Math.min(end, line.to) - line.from);
  const last = lastLine.number === line.number ? first : withMarks(lastLine.text, 0, end - lastLine.from);
  const from = line.from + first.from;
  const to = lastLine.from + last.to;
  const marked = (md: string) => first.before + md + last.after;
  const text = marked(doc.sliceString(from, to));
  const markup = LINE_MARKUP.exec(line.text)?.[0] ?? "";
  const wordsFrom = line.from + markup.length;
  const severalLines = to > line.to;
  // Live Preview hides the #s, so selecting a heading can leave them out. And
  // if several lines are selected, the first is still a list item, quote, etc.
  const wholeHeading = from === wordsFrom && to === line.to && /#[ \t]+$/.test(markup);
  if (from > line.from && (wholeHeading || severalLines) && markup !== "") {
    return { md: markup + marked(doc.sliceString(Math.max(from, wordsFrom), to)), inline: false };
  }
  return { md: text, inline: !severalLines && (from > line.from || to < line.to) };
}

/** What to copy, or null if there's nothing. Properties are never copied. */
export function pickText(editor: Editor): Picked | null {
  const { cm, activeCM } = editor as Editor & { cm: EditorView; activeCM?: EditorView };
  // A table cell being edited in Live Preview has an editor of its own.
  const cell = activeCM && activeCM !== cm ? activeCM.state : null;
  if (cell && !cell.selection.main.empty) {
    const { from, to } = cell.selection.main;
    return { md: cell.sliceDoc(from, to), whole: false, inline: true };
  }
  const state = cm.state;
  const start = bodyStart(state.doc);
  const selected = state.selection.ranges.filter((r) => !r.empty);
  const ranges = (selected.length > 0 ? selected : [{ from: 0, to: state.doc.length }])
    .map((r) => ({ from: Math.max(r.from, start), to: r.to }))
    .filter((r) => r.to > r.from);
  const parts = ranges.map((r) => rangeText(state, r.from, r.to));
  // Hidden layers aren't copied, and neither are layer tags.
  const path = state.field(editorInfoField, false)?.file?.path ?? "";
  const joined = parts.map((p) => p.md).join("\n");
  const layered = layerFilter.apply ? layerFilter.apply(path, joined) : joined;
  // Hidden comments aren't copied either.
  const md = commentFilter.apply ? commentFilter.apply(state, layered) : layered;
  if (md.trim() === "") return null;
  return { md, whole: selected.length === 0, inline: parts.length === 1 && parts[0].inline };
}

/** Make some Markdown safe to render on its own. */
export function prepareForRender(md: string): string {
  const lines = md.split("\n");
  // Text cut from a nested list would otherwise turn into an indented code block.
  const indent = /^[ \t]*/.exec(lines[0])?.[0] ?? "";
  if (indent !== "") {
    for (let i = 0; i < lines.length && (lines[i].startsWith(indent) || lines[i].trim() === ""); i++) {
      lines[i] = lines[i].slice(indent.length);
    }
  }
  const defined = new Set(lines.map((l) => /^\[\^([^\]\s]+)\]:/.exec(l)?.[1]));
  let fence: string | null = null;
  let inMath = false;
  return lines.map((line) => {
    if (fence !== null) {
      if (closesFence(line, fence)) fence = null;
      return line;
    }
    const open = openingFence(line);
    if (open) {
      // Without its language, a block is copied as code: queries, diagrams and
      // the like aren't run.
      fence = open.fence;
      return open.prefix + open.fence;
    }
    // Rendered formulas only work in Obsidian, so they're copied as written:
    // a block as code, and the rest with any symbols escaped.
    if (/^[ \t]*\$\$[ \t]*$/.test(line)) { inMath = !inMath; return "```"; }
    if (inMath) return line;
    // Code, escapes and URLs stay as they are. Footnote numbers go if their
    // notes aren't being copied.
    return line.replace(
      /(`+)(?:(?!`).)+\1|\\.|https?:\/\/\S+|\[\^([^\]\s]+)\]|\$\$([^$]+)\$\$|\$(?![\s$])((?:\\.|[^$\\])*?(?:\\.|[^\s$\\]))\$(?!\d)/g,
      (m, _ticks, id, block, inline) => {
        if (id !== undefined) return defined.has(id) ? m : "";
        const math: string | undefined = block ?? inline;
        return math === undefined ? m : math.replace(/[!-\/:-@[-`{-~]/g, "\\$&");
      },
    );
  }).join("\n");
}

const KEEP = new Set([
  "H1", "H2", "H3", "H4", "H5", "H6", "P", "BR", "HR", "STRONG", "B", "EM", "I", "U", "DEL", "S", "INS", "SUB", "SUP",
  "CODE", "PRE", "KBD", "BLOCKQUOTE", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD",
]);
const DROP = "style, script, button, svg, iframe, audio, video, .frontmatter, .frontmatter-container, .metadata-container, "
  + ".mod-header, .mod-footer, .collapse-indicator, .heading-collapse-indicator, .list-collapse-indicator, .list-bullet, "
  + ".callout-icon, .callout-fold, .footnote-backref, .copy-code-button";
/** Larger images would make the clipboard slow, and many apps refuse them. */
const MAX_IMAGE = 10 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = {
  avif: "image/avif", bmp: "image/bmp", gif: "image/gif", jpeg: "image/jpeg", jpg: "image/jpeg",
  png: "image/png", svg: "image/svg+xml", webp: "image/webp",
};

/** Rebuilds rendered Markdown as plain HTML, without Obsidian's own elements. */
class HtmlCleaner {
  /** Images that couldn't be copied. */
  skipped = 0;

  constructor(private app: App, private sourcePath: string, private opts: RichOptions = DEFAULT_RICH) {}

  async children(from: Node, to: HTMLElement): Promise<void> {
    for (const node of Array.from(from.childNodes)) await this.node(node, to);
  }

  private async node(node: Node, to: HTMLElement): Promise<void> {
    if (node.nodeType === Node.TEXT_NODE) { to.appendChild(document.createTextNode(node.textContent ?? "")); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.matches(DROP)) return;
    if (el.matches(".internal-embed")) { await this.embed(el, to); return; }
    const add = (tag: string): HTMLElement => {
      const child = document.createElement(tag);
      to.appendChild(child);
      return child;
    };
    switch (el.tagName) {
      case "INPUT":
        if (el.getAttribute("type") === "checkbox" && this.opts.checkboxes !== "remove") {
          const checked = el.hasAttribute("checked") || (el as HTMLInputElement).checked;
          const [on, off] = this.opts.checkboxes === "brackets" ? ["[x] ", "[ ] "] : ["☑ ", "☐ "];
          to.appendChild(document.createTextNode(checked ? on : off));
        }
        return;
      case "IMG":
        this.image(to, el.getAttribute("src") ?? "", el.getAttribute("alt") ?? "", el.getAttribute("width"));
        return;
      case "A": {
        const href = el.getAttribute("href") ?? "";
        if (el.matches(".tag") && this.opts.tags === "remove") return;
        if (el.matches(".internal-link") && this.opts.noteLinks === "obsidian") {
          const target = this.noteUri(el.getAttribute("data-href") ?? href);
          const child = target ? add("a") : to;
          if (target) child.setAttribute("href", target);
          await this.children(el, child);
          return;
        }
        // Links to notes, headings, tags and footnotes don't work outside Obsidian.
        const outside = /^(?!app:|javascript:|data:|file:)[a-z][a-z0-9+.-]*:/i.test(href) && !el.matches(".internal-link, .tag");
        let child = to;
        if (outside) {
          child = add("a");
          child.setAttribute("href", href);
        }
        await this.children(el, child);
        return;
      }
      case "MARK": {
        if (!this.opts.highlightColor) { await this.children(el, to); return; }
        // Google Docs and others ignore <mark>, but keep the color.
        const child = add("span");
        child.setAttribute("style", "background-color: #fff3a3; color: #000000");
        await this.children(el, child);
        return;
      }
    }
    if (el.matches(".callout")) { await this.children(el, add("blockquote")); return; }
    if (el.tagName === "BLOCKQUOTE") {
      // An indent is what <blockquote> looks like in other apps.
      const quote = add(this.opts.quoteIndent ? "blockquote" : "div");
      await this.children(el, quote);
      styleWords(quote, this.opts.quoteItalic, this.opts.quoteBold);
      return;
    }
    if (el.matches(".callout-title")) { await this.children(el, add("p").appendChild(document.createElement("strong"))); return; }
    if (!KEEP.has(el.tagName)) { await this.children(el, to); return; }

    const child = add(el.tagName.toLowerCase());
    if (el.tagName === "OL" && el.hasAttribute("start")) child.setAttribute("start", el.getAttribute("start") ?? "1");
    if (el.tagName === "TABLE") {
      child.setAttribute("border", "1");
      child.setAttribute("style", "border-collapse: collapse");
    }
    if (el.tagName === "TH" || el.tagName === "TD") {
      const align = el.getAttribute("align") || el.style.textAlign;
      child.setAttribute("style", `padding: 4px 8px${align ? `; text-align: ${align}` : ""}`);
      for (const span of ["colspan", "rowspan"]) if (el.hasAttribute(span)) child.setAttribute(span, el.getAttribute(span) ?? "1");
    }
    await this.children(el, child);
  }

  /** An obsidian:// link that opens the note a [[link]] points to, if it exists. */
  private noteUri(link: string): string | null {
    const file = this.app.metadataCache.getFirstLinkpathDest(getLinkpath(link), this.sourcePath);
    if (!file) return null;
    const vault = encodeURIComponent(this.app.vault.getName());
    return `obsidian://open?vault=${vault}&file=${encodeURIComponent(file.path)}`;
  }

  private image(to: HTMLElement, src: string, alt: string, width: string | null): void {
    if (!this.opts.images) return;
    if (!/^(?:https?:|data:image\/)/i.test(src)) { this.skipped++; return; }
    const img = document.createElement("img");
    img.setAttribute("src", src);
    if (alt) img.setAttribute("alt", alt);
    if (width && /^\d+$/.test(width)) img.setAttribute("width", width);
    to.appendChild(img);
  }

  /** ![[...]]: an image from the vault goes into the text; a note becomes its name. */
  private async embed(el: HTMLElement, to: HTMLElement): Promise<void> {
    const src = el.getAttribute("src") ?? "";
    const alt = el.getAttribute("alt") ?? "";
    const path = getLinkpath(src);
    const file = this.app.metadataCache.getFirstLinkpathDest(path, this.sourcePath);
    const extension = (file?.extension ?? /\.([a-z0-9]+)$/i.exec(path)?.[1] ?? "").toLowerCase();
    const type = IMAGE_TYPES[extension];
    if (type) {
      if (!this.opts.images) return;
      if (!file || file.stat.size > MAX_IMAGE) { this.skipped++; return; }
      const data = arrayBufferToBase64(await this.app.vault.readBinary(file));
      // Without a caption, Obsidian puts the link itself in alt.
      this.image(to, `data:${type};base64,${data}`, alt === src ? file.basename : alt, el.getAttribute("width"));
      return;
    }
    if (extension !== "" && extension !== "md") return; // audio, video, PDF
    to.appendChild(document.createTextNode(alt && alt !== src ? alt : linkText(src)));
  }
}

/** The Markdown as HTML for other apps, and how many images it leaves out. */
export async function richHtml(
  app: App, picked: Picked, sourcePath: string, opts: RichOptions = DEFAULT_RICH,
): Promise<{ html: string; skipped: number }> {
  const rendered = document.createElement("div");
  const out = document.createElement("div");
  const cleaner = new HtmlCleaner(app, sourcePath, opts);
  // Never loaded, so embedded notes aren't either.
  const component = new Component();
  try {
    await MarkdownRenderer.render(app, prepareForRender(picked.md), rendered, sourcePath, component);
    await cleaner.children(rendered, out);
  } finally {
    component.unload();
  }
  // Part of a line goes into the middle of a paragraph, not into one of its own.
  const only = out.children.length === 1 ? out.children[0] : null;
  if (picked.inline && only?.tagName === "P" && out.textContent?.trim() === only.textContent?.trim()) {
    // Rendering can drop the spaces at the ends.
    const start = /^[ \t]+/.test(picked.md) ? " " : "";
    const end = /[ \t]+$/.test(picked.md) ? " " : "";
    return { html: `<span>${start}${only.innerHTML.trim()}${end}</span>`, skipped: cleaner.skipped };
  }
  return { html: out.innerHTML.trim(), skipped: cleaner.skipped };
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

async function copyRich(app: App, editor: Editor, file: TFile | null, rich: RichOptions, clean: CleanOptions): Promise<void> {
  const picked = pickText(editor);
  if (!picked) { new Notice("There's no text to copy."); return; }
  try {
    const result = richHtml(app, picked, file?.path ?? "", rich);
    const blob = (text: string, type: string) => new Blob([text], { type });
    // The HTML is passed as a promise: on iOS, the copy has to start right away.
    await navigator.clipboard.write([new ClipboardItem({
      "text/html": result.then(({ html }) => blob(html, "text/html")),
      "text/plain": blob(cleanText(picked.md, clean), "text/plain"),
    })]);
    const { skipped } = await result;
    const left = skipped > 0 ? ` Left out ${count(skipped, "image")} (not found, or over 10 MB).` : "";
    new Notice(`Copied ${picked.whole ? "the whole note " : ""}as rich text.${left}`, left ? 8000 : undefined);
  } catch (e) {
    console.error("[arvnfig] Couldn't copy as rich text", e);
    new Notice("Couldn't copy as rich text. The clipboard wasn't changed.");
  }
}

async function copyClean(editor: Editor, clean: CleanOptions): Promise<void> {
  const picked = pickText(editor);
  const text = picked && cleanText(picked.md, clean);
  if (!picked || !text || text.trim() === "") { new Notice("There's no text to copy."); return; }
  try {
    await navigator.clipboard.writeText(text);
    new Notice(`Copied ${picked.whole ? "the whole note " : ""}as clean text.`);
  } catch (e) {
    console.error("[arvnfig] Couldn't copy as clean text", e);
    new Notice("Couldn't copy as clean text. The clipboard wasn't changed.");
  }
}

export function registerCopyText(plugin: Plugin, getClean: () => CleanOptions, getRich: () => RichOptions): void {
  plugin.addCommand({
    id: "copy-as-rich-text",
    name: "Copy as rich text",
    editorCallback: (editor, ctx) => void copyRich(plugin.app, editor, ctx.file, getRich(), getClean()),
  });
  plugin.addCommand({
    id: "copy-as-clean-text",
    name: "Copy as clean text",
    editorCallback: (editor) => void copyClean(editor, getClean()),
  });
}
