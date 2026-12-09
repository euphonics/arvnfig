// Tests for src/features/threads/parse.ts. Run with: npm run test:threads
import { findThreads, findNoteThreads, threadKey, stripThreads, orderedPlaces, stepPlace, removeThread, codeRanges, emphasisRuns, threadNameMatches, filterThreadNames } from "../.test-build/threads.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const names = (marks) => marks.map((m) => m.name);

// Finding threads
eq("one thread", findThreads("He hides the key.[&red herring]"), [{ from: 17, to: 31, name: "red herring", key: "red herring" }]);
eq("alias", findThreads("[&gun|the pistol]")[0].alias, "the pistol");
eq("spool only", findThreads("[&gun|]")[0].hidden, true);
eq("empty name skipped", findThreads("[&] [& ] [&|x]"), []);
eq("key ignores case and spaces", threadKey("  Red   Herring "), "red herring");
eq("several", names(findThreads("a [&x] b [&Y z] c")), ["x", "Y z"]);
eq("not across lines", findThreads("[&a\nb]"), []);

// Code and properties don't count
eq("inline code", names(findNoteThreads("text `[&no]` and [&yes]")), ["yes"]);
eq("double backticks", names(findNoteThreads("``a ` [&no] `` [&yes]")), ["yes"]);
eq("fenced block", names(findNoteThreads("[&a]\n```\n[&no]\n```\n[&b]")), ["a", "b"]);
eq("tilde fence", names(findNoteThreads("~~~js\n[&no]\n~~~\n[&b]")), ["b"]);
eq("unclosed fence runs to the end", names(findNoteThreads("[&a]\n```\n[&no]")), ["a"]);
eq("properties", names(findNoteThreads("---\ntags: [&no]\n---\n[&yes]")), ["yes"]);
eq("unclosed properties are text", names(findNoteThreads("---\n[&yes]")), ["yes"]);
eq("--- later is not properties", names(findNoteThreads("x\n---\n[&yes]\n---")), ["yes"]);
eq("lone backtick", names(findNoteThreads("it`s [&yes]")), ["yes"]);
eq("code ranges", codeRanges("a `b` c"), [[2, 5]]);

// Stripping (panel lines)
eq("strip end", stripThreads("Text. [&x]"), "Text.");
eq("strip start", stripThreads("[&x] Text"), "Text");
eq("strip keeps alias", stripThreads("He draws [&gun|the pistol]."), "He draws the pistol.");

// Order and stepping
const places = new Map([
  ["b.md", findThreads("[&x] [&y] [&x]")],
  ["a.md", findThreads("[&x]")],
  ["c.md", findThreads("[&X]")],
]);
const ordered = orderedPlaces(places, "x", ["b.md"]);
eq("current note first, then by path", ordered.map((p) => `${p.path}:${p.from}`), ["b.md:0", "b.md:10", "a.md:0", "c.md:0"]);
eq("next wraps", stepPlace(ordered, { path: "c.md", from: 0 }, 1)?.path, "b.md");
eq("previous", stepPlace(ordered, { path: "b.md", from: 10 }, -1)?.from, 0);
eq("alone", stepPlace(orderedPlaces(places, "y", ["b.md"]), { path: "b.md", from: 5 }, 1), null);

// Deleting a thread
eq("remove keeps alias text", removeThread("He draws [&gun|the pistol]. [&gun]", "gun", true), "He draws the pistol.");
eq("remove all text", removeThread("He draws [&gun|the pistol]. [&gun]", "gun", false), "He draws.");
eq("other threads stay", removeThread("a [&x] [&y]", "x", false), "a [&y]");
eq("line with only a thread goes with a blank", removeThread("a\n\n[&x]\n\nb", "x", false), "a\n\nb");
eq("code untouched", removeThread("`[&x]` [&x]", "x", false), "`[&x]`");
eq("indent kept", removeThread("  - [&x] item", "x", false), "  - item");
eq("no change returns the same", removeThread("plain", "x", false), "plain");
eq("several lines", removeThread("one [&x]\ntwo\nthree [&x]", "x", false), "one\ntwo\nthree");

// Emphasis in a thread's text.
const runs = (t) => emphasisRuns(t).map((r) => `${r.bold ? "B" : ""}${r.italic ? "I" : ""}:${r.text}`).join("|");
eq("emphasis: plain", runs("the pistol"), ":the pistol");
eq("emphasis: italic", runs("the *old* pistol"), ":the |I:old|: pistol");
eq("emphasis: underscore italic", runs("_old_ gun"), "I:old|: gun");
eq("emphasis: bold", runs("**big** gun"), "B:big|: gun");
eq("emphasis: both", runs("***big***"), "BI:big");
eq("emphasis: unpaired mark stays", runs("2 * 3"), ":2 * 3");

// Suggestion matching: query words start name words, in order, skipping allowed
eq("gen run matches", threadNameMatches("gen is a runner", "gen run"), true);
eq("case and extra spaces", threadNameMatches("Gen is a Runner", "  GEN   run "), true);
eq("skips several words", threadNameMatches("gen is a runner", "gen a"), true);
eq("one word anywhere", threadNameMatches("gen is a runner", "run"), true);
eq("empty query", threadNameMatches("gen is a runner", ""), true);
eq("out of order", threadNameMatches("gen is a runner", "run gen"), false);
eq("mid-word fragment", threadNameMatches("gen is a runner", "unner"), false);
eq("mid-word fragment second word", threadNameMatches("gen is a runner", "gen unn"), false);
eq("word used once", threadNameMatches("gen is a runner", "gen gen"), false);
eq("query longer than word", threadNameMatches("gen is a runner", "genie"), false);
const pool = [
  { name: "red herring", count: 9 },
  { name: "the gen run", count: 5 },
  { name: "gen is a runner", count: 3 },
  { name: "general", count: 1 },
];
eq("ranking: starts first, then most used", filterThreadNames(pool, "gen").map((e) => e.name), ["gen is a runner", "general", "the gen run"]);
eq("ranking: gen run", filterThreadNames(pool, "gen run").map((e) => e.name), ["the gen run", "gen is a runner"]);
eq("empty query lists all, most used first", filterThreadNames(pool, " ").map((e) => e.name), ["red herring", "the gen run", "gen is a runner", "general"]);
eq("no match", filterThreadNames(pool, "xyz"), []);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
