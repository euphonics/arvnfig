// Tests for src/features/layers/parse.ts. Run with: npm run test:layers
import { EditorState } from "@codemirror/state";
import { applyLayers, layerNames, layerState, parseText } from "../.test-build/layers.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const hide = (...names) => (n) => names.includes(n);

// The examples from the request
const ex = "My text.  [l layer1]My text that is part of [l layer2]layer 2 and[/l] and layer 1. [/l]My other text.";
eq("all shown", applyLayers(ex, hide()), "My text.  My text that is part of layer 2 and and layer 1. My other text.");
eq("layer 2 hidden", applyLayers(ex, hide("layer2")), "My text.  My text that is part of  and layer 1. My other text.");
eq("both hidden", applyLayers(ex, hide("layer1", "layer2")), "My text.  My other text.");
eq("only the outer hidden hides the inner too", applyLayers(ex, hide("layer1")), "My text.  My other text.");
eq("names in order", layerNames(parseText(ex)), ["layer1", "layer2"]);

// Names, instances, nesting
const many = "[l my layer name here]a[/l] b [l my layer name here]c[/l] d [l Other]e[/l]";
eq("names with spaces, several instances", layerNames(parseText(many)), ["my layer name here", "Other"]);
eq("every instance hides", applyLayers(many, hide("my layer name here")), " b  d e");
eq("capital L and spaces around the name", applyLayers("[L  Big ]x[/L]y", hide("Big")), "y");
eq("over several lines", applyLayers("a\n[l L]b\nc\n[/l]d", hide("L")), "a\nd");
eq("three deep", applyLayers("[l a]1[l b]2[l c]3[/l]2[/l]1[/l]", hide("b")), "11");
eq("spans", parseText("[l a]x[l b]y[/l][/l]").spans.map((s) => [s.name, s.from, s.openTo, s.closeFrom, s.to]), [["a", 0, 5, 16, 20], ["b", 6, 11, 12, 16]]);

// Things that aren't layers
eq("in inline code", applyLayers("`[l a]`x`[/l]`", hide("a")), "`[l a]`x`[/l]`");
eq("in a code block", applyLayers("```\n[l a]x[/l]\n```", hide("a")), "```\n[l a]x[/l]\n```");
eq("in properties", parseText("---\nx: \"[l a]\"\n---\n[l b]y[/l]").spans.map((s) => s.name), ["b"]);
eq("a tag with no name isn't a layer", applyLayers("[l ]x[/l]", hide("")), "[l ]x");
eq("a link [l](x) isn't a tag", applyLayers("[l](x) [link]", hide()), "[l](x) [link]");
eq("unclosed: tag removed, text kept", applyLayers("a [l open]b", hide("open")), "a b");
eq("stray closing tag removed", applyLayers("a[/l]b", hide()), "ab");
eq("unclosed name still listed", layerNames(parseText("[l half]x")), ["half"]);
eq("no tags: same text", applyLayers("plain [text] here", hide()), "plain [text] here");

// The editor's layers, kept up to date edit by edit, match a fresh scan.
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const bits = ["[l a]", "[l b]", "[l long name]", "[/l]", "text ", "`", "\n", "\n```\n", "\n---\n", "[", "]", "l", "/", " ", "x"];
const fresh = (doc) => JSON.stringify(EditorState.create({ doc, extensions: [layerState] }).field(layerState));
let state = EditorState.create({ doc: "", extensions: [layerState] });
for (let n = 0; n < 30000; n++) {
  if (n % 500 === 0) state = EditorState.create({ doc: Array.from({ length: 30 }, () => pick(bits)).join(""), extensions: [layerState] });
  const len = state.doc.length;
  const from = Math.floor(Math.random() * (len + 1));
  const to = Math.min(len, from + (Math.random() < 0.5 ? 0 : Math.floor(Math.random() * 6)));
  const insert = Math.random() < 0.8 ? Array.from({ length: 1 + Math.floor(Math.random() * 2) }, () => pick(bits)).join("") : "";
  const changes = Math.random() < 0.1 && len > 4 ? [{ from: 0, to: 1, insert }, { from: len - 1, to: len, insert: pick(bits) }] : { from, to, insert };
  state = state.update({ changes }).state;
  const got = JSON.stringify(state.field(layerState));
  const want = fresh(state.doc.toString());
  if (got !== want) { eq(`incremental ${n}: ${JSON.stringify(state.doc.toString())}`, got, want); break; }
  passed++;
}

// The = tags, and both kinds together
eq("= tags", applyLayers("a[= one]b[/=]c", hide("one")), "ac");
eq("= and l mixed", applyLayers("[= a]1[l b]2[/l]3[/=]4", hide("b")), "134");
eq("= names", layerNames(parseText("[= first]x[/=] [l second]y[/l]")), ["first", "second"]);
eq("[== is not a tag", parseText("[==mark==] and [=x]").tokens.length, 0);
eq("= name position", (() => { const t = parseText("ab[= name]").tokens[0]; return "ab[= name]".slice(t.from + 3, t.to - 1); })(), "name");

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
