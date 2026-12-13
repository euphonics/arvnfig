// Layers: which layers are hidden in each note, its groups and its rules.
// Kept in Arvnfig's settings, not in the note, so showing and hiding a layer
// never edits the note. A note keeps them for itself by default, or shares
// them with the other notes in its folder (and its subfolders): then they're
// kept under the folder's key, "Folder/" ("/" for the vault's top folder).

/** `collapsed`: the panel shows only the group's heading. */
export interface LayerGroup { name: string; layers: string[]; collapsed?: boolean }

/** "If Layer 1 is shown, then hide Group 3 and show Layer 2." */
export interface LayerRule {
  when: { kind: "layer" | "group"; name: string; shown: boolean };
  then: { show: boolean; kind: "layer" | "group"; name: string }[];
  /**
   * "And vice versa": each action also runs the other way round. "If A is
   * shown, then hide B" also means "if B is shown, then hide A", which makes
   * A and B exclusive.
   */
  both?: boolean;
}

/** How a layer's text looks in the editor, beyond its color. */
export interface LayerStyle { bold?: boolean; italic?: boolean; underline?: boolean }

export interface NoteLayers {
  hidden: string[];
  groups: LayerGroup[];
  rules: LayerRule[];
  /** Colors you picked; other layers get one from LAYER_PALETTE. */
  colors?: Record<string, string>;
  styles?: Record<string, LayerStyle>;
  /** A note that keeps its own layers inside a folder that shares them. */
  own?: boolean;
}

/** The folder keys a note can share layers with, nearest first: "a/b/c.md" → "a/b/", "a/", "/". */
export function folderKeys(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  const out: string[] = [];
  for (let i = parts.length; i > 0; i--) out.push(parts.slice(0, i).join("/") + "/");
  out.push("/");
  return out;
}

/** "a/b/" → "b", "/" → the vault's top folder. */
export function folderLabel(key: string): string {
  return key === "/" ? "the vault's top folder" : key.slice(0, -1).split("/").pop() ?? key;
}

/**
 * Colors new layers get, in turn. Set at startup and when the theme changes
 * (see palette.ts); until then, the theme's own colors.
 */
export let LAYER_PALETTE: string[] = ["blue", "green", "orange", "purple", "cyan", "pink", "yellow", "red"].map((c) => `var(--color-${c})`);
export function setLayerPalette(colors: readonly string[]): void {
  if (colors.length > 0) LAYER_PALETTE = [...colors];
}

/**
 * Each layer's color: the one you picked, or the next palette color that no
 * layer before it in the note has, so layers next to each other differ.
 */
export function layerColors(cfg: NoteLayers | undefined, names: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  const picked = cfg?.colors ?? {};
  const used = new Set(names.map((n) => picked[n]).filter(Boolean));
  let next = 0;
  for (const n of names) {
    if (picked[n]) { out.set(n, picked[n]); continue; }
    let tries = 0;
    while (used.has(LAYER_PALETTE[next % LAYER_PALETTE.length]) && tries++ < LAYER_PALETTE.length) next++;
    const c = LAYER_PALETTE[next % LAYER_PALETTE.length];
    used.add(c);
    out.set(n, c);
    next++;
  }
  return out;
}

/** A note's layers with one layer renamed: hidden, groups, rules, colors and styles follow. */
export function renameInConfig(cfg: NoteLayers, from: string, to: string): NoteLayers {
  const swap = (n: string) => (n === from ? to : n);
  const uniq = (list: string[]) => [...new Set(list)];
  const out: NoteLayers = {
    hidden: uniq(cfg.hidden.map(swap)),
    groups: cfg.groups.map((g) => ({ ...g, layers: uniq(g.layers.map(swap)) })),
    rules: cfg.rules.map((r) => ({
      ...r,
      when: { ...r.when, name: r.when.kind === "layer" ? swap(r.when.name) : r.when.name },
      then: r.then.map((a) => ({ ...a, name: a.kind === "layer" ? swap(a.name) : a.name })),
    })),
  };
  // A layer renamed to one that's already in a group stays only in the first.
  const seen = new Set<string>();
  for (const g of out.groups) {
    g.layers = g.layers.filter((l) => !seen.has(l));
    g.layers.forEach((l) => seen.add(l));
  }
  for (const field of ["colors", "styles"] as const) {
    const map = cfg[field] as Record<string, unknown> | undefined;
    if (!map) continue;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(map)) if (k !== from) next[k] = v;
    if (from in map && !(to in next)) next[to] = map[from];
    (out as unknown as Record<string, unknown>)[field] = next;
  }
  return out;
}
export type LayerData = Record<string, NoteLayers>;

const empty = (): NoteLayers => ({ hidden: [], groups: [], rules: [] });
const key = (kind: string, name: string) => `${kind}:${name}`;

export class LayerStore {
  private listeners = new Set<(key: string) => void>();

  constructor(private data: () => LayerData, private save: () => void) {}

  /** Where a note's layers are kept: its own entry, or the nearest folder that shares layers. */
  keyFor(path: string): string {
    const data = this.data();
    if (data[path]) return path;
    for (const f of folderKeys(path)) if (data[f]) return f;
    return path;
  }

  /** Whether a change to `key` (a note or a folder) changes this note. */
  covers(key: string, path: string): boolean {
    return key === path || this.keyFor(path) === key;
  }

  /** The folder a note shares layers with, or null when it keeps its own. */
  sharedFolder(path: string): string | null {
    const k = this.keyFor(path);
    return k.endsWith("/") ? k : null;
  }

  /**
   * Share a note's layers with its folder, or keep them for the note only.
   * Sharing with a folder that already shares layers joins them (the note's
   * own are dropped); otherwise the note's become the folder's. Keeping them
   * for the note copies the folder's, so nothing changes until you change it.
   * Returns "joined" when the note's own layers were dropped.
   */
  setScope(path: string, share: boolean): "joined" | "moved" | "copied" | null {
    const data = this.data();
    const current = this.keyFor(path);
    let result: "joined" | "moved" | "copied" | null = null;
    if (share) {
      if (current.endsWith("/")) return null;
      const folder = folderKeys(path)[0];
      const mine = this.get(path);
      delete mine.own;
      delete data[path];
      if (data[folder]) result = "joined";
      else { data[folder] = mine; result = "moved"; }
      this.save();
      this.notify(folder);
    } else {
      if (!current.endsWith("/")) return null;
      data[path] = { ...this.get(path), own: true };
      result = "copied";
      this.save();
      this.notify(path);
    }
    return result;
  }

  private notify(key: string): void {
    for (const run of this.listeners) run(key);
  }

  /** A note's layers (a copy to change, then pass to `set`). */
  get(path: string): NoteLayers {
    const cfg = this.data()[this.keyFor(path)];
    if (!cfg) return empty();
    const out: NoteLayers = {
      hidden: [...cfg.hidden],
      groups: cfg.groups.map((g) => ({ ...g, layers: [...g.layers] })),
      rules: cfg.rules.map((r) => ({ when: { ...r.when }, then: r.then.map((a) => ({ ...a })), ...(r.both ? { both: true } : {}) })),
    };
    if (cfg.colors) out.colors = { ...cfg.colors };
    if (cfg.styles) out.styles = Object.fromEntries(Object.entries(cfg.styles).map(([k, v]) => [k, { ...v }]));
    if (cfg.own) out.own = true;
    return out;
  }

  /** A note's layers as they are, not a copy: for reading only. */
  peek(path: string): NoteLayers | undefined {
    return this.data()[this.keyFor(path)];
  }

  isHidden(path: string, name: string): boolean {
    return this.data()[this.keyFor(path)]?.hidden.includes(name) ?? false;
  }

  /** `run` gets the key that changed: a note's path or a folder's key (see `covers`). */
  onChange(run: (key: string) => void): () => void {
    this.listeners.add(run);
    return () => this.listeners.delete(run);
  }

  set(path: string, cfg: NoteLayers): void {
    const data = this.data();
    const k = this.keyFor(path);
    if (cfg.colors && Object.keys(cfg.colors).length === 0) delete cfg.colors;
    if (cfg.styles) {
      for (const [k, v] of Object.entries(cfg.styles)) if (!v.bold && !v.italic && !v.underline) delete cfg.styles[k];
      if (Object.keys(cfg.styles).length === 0) delete cfg.styles;
    }
    // A folder's entry stays while you choose to share, even when empty.
    if (!k.endsWith("/") && !cfg.own && cfg.hidden.length === 0 && cfg.groups.length === 0 && cfg.rules.length === 0 && !cfg.colors && !cfg.styles) delete data[k];
    else data[k] = cfg;
    this.save();
    this.notify(k);
  }

  /** The layers in a group that are in the note. */
  groupLayers(cfg: NoteLayers, name: string, inNote: readonly string[]): string[] {
    return (cfg.groups.find((g) => g.name === name)?.layers ?? []).filter((l) => inNote.includes(l));
  }

  /** Show or hide layers, then follow the note's rules. */
  setShown(path: string, names: readonly string[], shown: boolean, inNote: readonly string[]): void {
    const cfg = this.get(path);
    const changed = this.change(cfg, names, shown);
    applyRules(cfg, changed, inNote, (n, s) => this.change(cfg, n, s));
    this.set(path, cfg);
  }

  /**
   * Save a note's layers after a rule was made or changed, and run that rule
   * now if its "if" is already true. With "and vice versa" and both sides
   * shown, the layer higher in the note wins.
   */
  setWithRule(path: string, cfg: NoteLayers, rule: LayerRule | undefined, inNote: readonly string[]): void {
    if (rule) {
      const change = (n: readonly string[], s: boolean) => this.change(cfg, n, s);
      const changed = enforceRules(cfg, expandRules([rule]), inNote, change);
      applyRules(cfg, changed, inNote, change);
    }
    this.set(path, cfg);
  }

  /** Change layers in `cfg`; returns the layers and groups whose state changed. */
  private change(cfg: NoteLayers, names: readonly string[], shown: boolean): Set<string> {
    const changed = new Set<string>();
    for (const n of names) {
      const hidden = cfg.hidden.includes(n);
      if (hidden === !shown) continue;
      cfg.hidden = shown ? cfg.hidden.filter((h) => h !== n) : [...cfg.hidden, n];
      changed.add(key("layer", n));
      for (const g of cfg.groups) if (g.layers.includes(n)) changed.add(key("group", g.name));
    }
    return changed;
  }

  /** Follow a note or folder when it's renamed, and forget it when it's deleted. */
  renamed(oldPath: string, newPath: string | null): void {
    const data = this.data();
    let changed = false;
    for (const k of Object.keys(data)) {
      let next: string | null | undefined;
      if (k === oldPath) next = newPath;
      else if (k.startsWith(oldPath + "/")) next = newPath === null ? null : newPath + "/" + k.slice(oldPath.length + 1);
      else continue;
      if (next) data[next] = data[k];
      delete data[k];
      changed = true;
    }
    if (changed) this.save();
  }
}

/** Is a layer or group shown? A group is shown if all of its layers are. */
export function isShown(cfg: NoteLayers, kind: "layer" | "group", name: string, inNote: readonly string[]): boolean {
  if (kind === "layer") return !cfg.hidden.includes(name);
  const layers = (cfg.groups.find((g) => g.name === name)?.layers ?? []).filter((l) => inNote.includes(l));
  return layers.length > 0 && layers.every((l) => !cfg.hidden.includes(l));
}

/**
 * Run the rules whose condition just came true. What they change can set off
 * other rules; each rule runs at most once, so rules can't loop.
 */
export function applyRules(
  cfg: NoteLayers,
  changed: Set<string>,
  inNote: readonly string[],
  change: (names: readonly string[], shown: boolean) => Set<string>,
): void {
  const ran = new Set<number>();
  let pending = changed;
  const rules = expandRules(cfg.rules);
  for (let pass = 0; pass < 20 && pending.size > 0; pass++) {
    const next = new Set<string>();
    rules.forEach((rule, i) => {
      if (ran.has(i) || !pending.has(key(rule.when.kind, rule.when.name))) return;
      if (isShown(cfg, rule.when.kind, rule.when.name, inNote) !== rule.when.shown) return;
      // "Hidden" also counts a group that's only partly hidden.
      ran.add(i);
      for (const action of rule.then) {
        const names = action.kind === "layer" ? [action.name] : (cfg.groups.find((g) => g.name === action.name)?.layers ?? []);
        for (const k of change(names, action.show)) next.add(k);
      }
    });
    pending = next;
  }
}

/**
 * Run `rules` whose "if" is true now, the one whose subject is higher in the
 * note first. A rule is checked again just before it runs, so an earlier one
 * can stop it (two exclusive layers: the first stays, the second hides).
 * Returns what changed.
 */
export function enforceRules(
  cfg: NoteLayers,
  rules: readonly LayerRule[],
  inNote: readonly string[],
  change: (names: readonly string[], shown: boolean) => Set<string>,
): Set<string> {
  const place = (kind: "layer" | "group", name: string) => {
    const layers = kind === "layer" ? [name] : (cfg.groups.find((g) => g.name === name)?.layers ?? []);
    const at = layers.map((l) => inNote.indexOf(l)).filter((i) => i >= 0);
    return at.length ? Math.min(...at) : Infinity;
  };
  const order = rules.map((r, i) => ({ r, i, at: place(r.when.kind, r.when.name) })).sort((a, b) => a.at - b.at || a.i - b.i);
  const changed = new Set<string>();
  for (const { r } of order) {
    if (isShown(cfg, r.when.kind, r.when.name, inNote) !== r.when.shown) continue;
    for (const action of r.then) {
      const names = action.kind === "layer" ? [action.name] : (cfg.groups.find((g) => g.name === action.name)?.layers ?? []);
      for (const k of change(names, action.show)) changed.add(k);
    }
  }
  return changed;
}

/** The rules with each "and vice versa" rule's reverse added after it. */
export function expandRules(rules: readonly LayerRule[]): LayerRule[] {
  const out: LayerRule[] = [];
  for (const r of rules) {
    out.push(r);
    if (!r.both) continue;
    for (const a of r.then) {
      out.push({ when: { kind: a.kind, name: a.name, shown: r.when.shown }, then: [{ show: a.show, kind: r.when.kind, name: r.when.name }] });
    }
  }
  return out;
}
