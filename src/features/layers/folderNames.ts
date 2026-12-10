// Layer names used in the notes of a folder that shares its layers, for the
// [= suggestions. Each note is read once, then again only when it changes;
// reading happens in the background, a few dozen notes at a time, so the
// suggestions never wait for it.

import type { App, TFile } from "obsidian";
import { layerNames, parseText } from "./parse";

const HAS_TAG = /\[(=|[lL]) /;
const BATCH = 40;

export class FolderLayers {
  private readonly cache = new Map<string, { mtime: number; names: string[] }>();
  private readonly warming = new Map<string, Promise<void>>();

  constructor(private readonly app: App) {}

  /** The folder's notes ("a/b/" or "/" for the whole vault), leaving out `except`. */
  private files(folder: string, except: string): TFile[] {
    return this.app.vault.getMarkdownFiles().filter((f) => f.path !== except && (folder === "/" || f.path.startsWith(folder)));
  }

  private fresh(f: TFile): boolean {
    return this.cache.get(f.path)?.mtime === f.stat.mtime;
  }

  /** Whether every note in the folder has been read since it last changed. */
  ready(folder: string, except: string): boolean {
    return this.files(folder, except).every((f) => this.fresh(f));
  }

  /** Read the notes not read yet. */
  warm(folder: string, except: string): Promise<void> {
    const running = this.warming.get(folder);
    if (running) return running;
    const run = (async () => {
      const stale = this.files(folder, except).filter((f) => !this.fresh(f));
      for (let i = 0; i < stale.length; i += BATCH) {
        await Promise.all(stale.slice(i, i + BATCH).map(async (f) => {
          const text = await this.app.vault.cachedRead(f);
          this.cache.set(f.path, { mtime: f.stat.mtime, names: HAS_TAG.test(text) ? layerNames(parseText(text)) : [] });
        }));
        if (i + BATCH < stale.length) await sleep(5);
      }
    })().finally(() => this.warming.delete(folder));
    this.warming.set(folder, run);
    return run;
  }

  /** Names in the folder's notes read so far, used in the most notes first. */
  namesNow(folder: string, except: string): string[] {
    const count = new Map<string, number>();
    for (const f of this.files(folder, except)) {
      for (const n of this.cache.get(f.path)?.names ?? []) count.set(n, (count.get(n) ?? 0) + 1);
    }
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
  }
}
