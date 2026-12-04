// Layers: which layers are hidden in each note, its groups and its rules.
// Kept in Arvnfig's settings, not in the note, so showing and hiding a layer
// never edits the note.

export interface LayerGroup { name: string; layers: string[] }

/** "If Layer 1 is shown, then hide Group 3 and show Layer 2." */
export interface LayerRule {
  when: { kind: "layer" | "group"; name: string; shown: boolean };
  then: { show: boolean; kind: "layer" | "group"; name: string }[];
}

export interface NoteLayers { hidden: string[]; groups: LayerGroup[]; rules: LayerRule[] }
export type LayerData = Record<string, NoteLayers>;

const empty = (): NoteLayers => ({ hidden: [], groups: [], rules: [] });
const key = (kind: string, name: string) => `${kind}:${name}`;

export class LayerStore {
  private listeners = new Set<(path: string) => void>();

  constructor(private data: () => LayerData, private save: () => void) {}

  /** A note's layers (a copy to change, then pass to `set`). */
  get(path: string): NoteLayers {
    const cfg = this.data()[path];
    return cfg ? { hidden: [...cfg.hidden], groups: cfg.groups.map((g) => ({ ...g, layers: [...g.layers] })), rules: cfg.rules.map((r) => ({ when: { ...r.when }, then: r.then.map((a) => ({ ...a })) })) } : empty();
  }

  isHidden(path: string, name: string): boolean {
    return this.data()[path]?.hidden.includes(name) ?? false;
  }

  onChange(run: (path: string) => void): () => void {
    this.listeners.add(run);
    return () => this.listeners.delete(run);
  }

  set(path: string, cfg: NoteLayers): void {
    const data = this.data();
    if (cfg.hidden.length === 0 && cfg.groups.length === 0 && cfg.rules.length === 0) delete data[path];
    else data[path] = cfg;
    this.save();
    for (const run of this.listeners) run(path);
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

  /** Follow a note when it's renamed, and forget it when it's deleted. */
  renamed(oldPath: string, newPath: string | null): void {
    const data = this.data();
    if (!data[oldPath]) return;
    if (newPath) data[newPath] = data[oldPath];
    delete data[oldPath];
    this.save();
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
  for (let pass = 0; pass < 20 && pending.size > 0; pass++) {
    const next = new Set<string>();
    cfg.rules.forEach((rule, i) => {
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
