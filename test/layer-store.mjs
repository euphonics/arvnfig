// Tests for src/features/layers/store.ts: rules that run when made, and
// layers shared with a folder. Run with: npm run test:layer-store
import { LayerStore, folderKeys } from "../.test-build/layer-store.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const make = (data = {}) => { const store = new LayerStore(() => data, () => {}); return { store, data }; };
const exclusive = (a, b) => ({ when: { kind: "layer", name: a, shown: true }, then: [{ show: false, kind: "layer", name: b }], both: true });

// A new "and vice versa" rule with both layers shown: the higher one stays.
{
  const { store } = make();
  const cfg = store.get("n.md");
  cfg.rules.push(exclusive("Layer 1", "Layer 2"));
  store.setWithRule("n.md", cfg, cfg.rules[0], ["Layer 1", "Layer 2"]);
  eq("vice versa on: lower layer hides", store.get("n.md").hidden, ["Layer 2"]);
}
{
  const { store } = make();
  const cfg = store.get("n.md");
  cfg.rules.push(exclusive("Layer 2", "Layer 1"));
  store.setWithRule("n.md", cfg, cfg.rules[0], ["Layer 1", "Layer 2"]);
  eq("vice versa written the other way: still the lower layer hides", store.get("n.md").hidden, ["Layer 2"]);
}
{
  const { store } = make();
  const cfg = store.get("n.md");
  cfg.hidden = ["A"];
  cfg.rules.push({ when: { kind: "layer", name: "A", shown: true }, then: [{ show: false, kind: "layer", name: "B" }] });
  store.setWithRule("n.md", cfg, cfg.rules[0], ["A", "B"]);
  eq("rule whose if is false does nothing", store.get("n.md").hidden, ["A"]);
}
{
  const { store } = make();
  const cfg = store.get("n.md");
  cfg.rules.push({ when: { kind: "layer", name: "A", shown: true }, then: [{ show: false, kind: "layer", name: "B" }] });
  cfg.rules.push({ when: { kind: "layer", name: "B", shown: false }, then: [{ show: false, kind: "layer", name: "C" }] });
  store.setWithRule("n.md", cfg, cfg.rules[0], ["A", "B", "C"]);
  eq("a rule made now sets off the next one", store.get("n.md").hidden.sort(), ["B", "C"]);
}

// Folder keys
eq("folder keys", folderKeys("a/b/c.md"), ["a/b/", "a/", "/"]);
eq("folder keys, top folder", folderKeys("c.md"), ["/"]);

// Sharing with a folder
{
  const { store, data } = make();
  store.setShown("P/one.md", ["x"], false, ["x"]);
  eq("own by default", Object.keys(data), ["P/one.md"]);
  eq("share: moves to the folder", store.setScope("P/one.md", true), "moved");
  eq("share: kept under the folder", Object.keys(data), ["P/"]);
  eq("another note in the folder sees it", store.isHidden("P/two.md", "x"), true);
  eq("a note in a subfolder too", store.isHidden("P/sub/three.md", "x"), true);
  eq("a note elsewhere doesn't", store.isHidden("Q/four.md", "x"), false);
  store.setShown("P/two.md", ["y"], false, ["x", "y"]);
  eq("a change from another note changes the folder's", data["P/"].hidden, ["x", "y"]);
  eq("covers", [store.covers("P/", "P/one.md"), store.covers("P/", "Q/four.md")], [true, false]);
  eq("back to this note only: copies", store.setScope("P/one.md", false), "copied");
  store.setShown("P/one.md", ["x", "y"], true, ["x", "y"]);
  eq("own copy changes alone", [store.isHidden("P/one.md", "x"), store.isHidden("P/two.md", "x")], [false, true]);
  eq("own copy kept even when empty", data["P/one.md"]?.own, true);
  eq("share again: joins the folder's", store.setScope("P/one.md", true), "joined");
  eq("joined: uses the folder's", store.isHidden("P/one.md", "x"), true);
  store.renamed("P", "Proj");
  eq("folder rename follows", Object.keys(data), ["Proj/"]);
  store.renamed("Proj", null);
  eq("folder delete forgets", Object.keys(data), []);
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
