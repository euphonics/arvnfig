// Paste encoded images as files: some apps (Microsoft Teams) put an image on
// the clipboard as text, data:image/png;base64,…, and Obsidian pastes that
// text. Here each such image is saved as an attachment, like any pasted image,
// and the note gets its embed. Runs only on a paste, and does nothing unless
// the paste has such an image.

import { Notice, base64ToArrayBuffer, editorInfoField, htmlToMarkdown, moment, type App, type Plugin, type TFile } from "obsidian";
import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { parseDataUri, placeImages, placeholder, takeImages, type EncodedImage } from "./pasteImagesText";
import { inCodeOrFrontmatter } from "./regions";

export interface PasteImagesSettings { enabled: boolean }
export const DEFAULT_PASTE_IMAGES: PasteImagesSettings = { enabled: true };

/** The pasted HTML as Markdown, with its encoded images taken out. Null if it has none. */
function fromHtml(html: string): { text: string; images: EncodedImage[] } | null {
  if (!/data:image\//i.test(html)) return null;
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const images: EncodedImage[] = [];
  body.querySelectorAll("img").forEach((el) => {
    const img = parseDataUri(el.getAttribute("src") ?? "");
    if (!img) return;
    el.setAttribute("src", placeholder(images.length));
    el.removeAttribute("srcset");
    images.push({ ...img, raw: `![](${img.raw})` });
  });
  return images.length ? { text: htmlToMarkdown(body), images } : null;
}

function read(app: App, data: DataTransfer): { text: string; images: EncodedImage[] } | null {
  const convert = (app.vault as unknown as { getConfig?(key: string): unknown }).getConfig?.("autoConvertHtml") !== false;
  const html = convert ? fromHtml(data.getData("text/html")) : null;
  if (html) return html;
  const plain = takeImages(data.getData("text/plain"));
  return plain.images.length ? plain : null;
}

/** Save the images; each one's embed, or its own text back if it couldn't be saved. */
async function save(app: App, images: EncodedImage[], notePath: string): Promise<string[]> {
  const embeds: string[] = [];
  let failed = 0;
  for (const img of images) {
    try {
      const path = await app.fileManager.getAvailablePathForAttachment(`Pasted image ${moment().format("YYYYMMDDHHmmss")}.${img.extension}`, notePath);
      const file = await app.vault.createBinary(path, base64ToArrayBuffer(img.base64));
      const link = app.fileManager.generateMarkdownLink(file, notePath);
      embeds.push(link.startsWith("!") ? link : `!${link}`);
    } catch (e) {
      console.error("Arvnfig: couldn't save a pasted image", e);
      failed++;
      embeds.push(img.raw);
    }
  }
  if (failed) new Notice(`Couldn't save ${failed === 1 ? "a pasted image" : `${failed} pasted images`}. Pasted as text instead.`);
  return embeds;
}

export function registerPasteImages(plugin: Plugin, settings: () => PasteImagesSettings): void {
  const { app } = plugin;
  const fileOf = (view: EditorView): TFile | null => view.state.field(editorInfoField, false)?.file ?? null;
  // Ahead of Obsidian's own handler, and so of other plugins' "editor-paste":
  // URL into Selection would paste a bare data: address as <data:…>.
  plugin.registerEditorExtension(Prec.highest(EditorView.domEventHandlers({
    paste(evt, view) {
      if (!settings().enabled || view.state.readOnly || !evt.clipboardData) return false;
      const file = fileOf(view);
      if (!file) return false;
      const { doc, selection } = view.state;
      if (inCodeOrFrontmatter(doc, doc.lineAt(selection.main.from).number)) return false;
      const found = read(app, evt.clipboardData);
      if (!found) return false;
      void save(app, found.images, file.path).then((embeds) => {
        let text = placeImages(found.text, embeds);
        // The pane may have moved to another note while the files were written.
        if (!view.dom.isConnected || fileOf(view) !== file) {
          void navigator.clipboard.writeText(text);
          new Notice("The note changed before the image was saved. Its embed is on the clipboard: paste it where you want it.");
          return;
        }
        // A table cell is one line.
        if (view.dom.closest(".cm-table-widget")) text = text.trim().replace(/\n+/g, "<br>");
        view.dispatch(view.state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true });
      });
      return true;
    },
  })));
}
