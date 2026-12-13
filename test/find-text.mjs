// Tests for src/features/findText.ts. Run with: npm run test:find
import { Text } from "@codemirror/state";
import { findMatches, replacementFor, preserveCase, spansLines, replaceChosen } from "../.test-build/findText.js";

const r = String.raw;
let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};
const O = (o = {}) => ({ matchCase: false, wholeWord: false, regex: false, preserveCase: false, ...o });
const doc = (s) => Text.of(s.split("\n"));
const found = (s, q, o) => findMatches(doc(s), q, O(o)).map((m) => s.slice(m.from, m.to));
const replaced = (s, q, t, o) => {
  let out = "";
  let at = 0;
  for (const m of findMatches(doc(s), q, O(o))) { out += s.slice(at, m.from) + replacementFor(m, t, O(o)); at = m.to; }
  return out + s.slice(at);
};
const re = { regex: true };

// Options
eq("any case", found("Cat cat CAT", "cat"), ["Cat", "cat", "CAT"]);
eq("match case", found("Cat cat CAT", "cat", { matchCase: true }), ["cat"]);
eq("plain text isn't a regex", found("a.b axb a.b", "a.b"), ["a.b", "a.b"]);
const symbols = r`\^$.*+?()[]{}|/-`;
eq("every special character is plain", found(`x${symbols}y`, symbols), [symbols]);
eq("whole word", found("cat concat cats cat's cat", "cat", { wholeWord: true }), ["cat", "cat", "cat"]);
eq("whole word, accents", found("caf café", "caf", { wholeWord: true }), ["caf"]);
eq("whole word, symbol at the start", found("#tag a#tag #tags", "#tag", { wholeWord: true }), ["#tag", "#tag"]);
eq("whole word, regex alternatives", found("cat dog catdog", "cat|dog", { ...re, wholeWord: true }), ["cat", "dog"]);
eq("whole word, backreference", found("aa bb abab", r`(\w)\1`, { ...re, wholeWord: true }), ["aa", "bb"]);
eq("accents, any case", found("É é", "é"), ["É", "é"]);
eq("offsets on later lines", findMatches(doc("a\nbb\na"), "a", O()).map((m) => m.from), [0, 5]);

// Regex
eq("^ and $ are line ends", found("ab\nab", "^a|b$", re), ["a", "b", "a", "b"]);
eq("doesn't cross lines by itself", found("a\n\nb", r`a\s+b`, re), []);
eq("[^x] doesn't cross lines", found("ab\ncd", "b[^x]*", re), ["b"]);
eq("crosses lines with \\n", found("a\nb", r`a\nb`, re), ["a\nb"]);
eq("^ in a regex with \\n", replaced("a\nb\nb", r`\n^b`, "!", re), "a!!");
eq("spansLines", [r`\n`, r`a\nb`, r`\\n`, r`\\\n`, r`[\n]`, "n", r`\w`].map(spansLines), [true, true, false, true, true, false, false]);
eq("escapes unicode mode rejects", found("a-b", r`a\-b`, re), ["a-b"]);
eq("same, whole word", found("a-b xa-b a-bé", r`a\-b`, { ...re, wholeWord: true }), ["a-b"]);
eq("unicode classes", found("né x", r`\p{L}+`, re), ["né", "x"]);
for (const bad of ["(", "[", "a)(b", ")", "*"]) {
  for (const wholeWord of [false, true]) {
    let error = "";
    try { findMatches(doc("x"), bad, O({ ...re, wholeWord })); } catch (e) { error = e.name; }
    eq(`invalid regex ${bad} ${wholeWord}`, error, "SyntaxError");
  }
}

// Empty matches
eq("^ starts every line", replaced("a\nb\n", "^", "- ", re), "- a\n- b\n- ");
eq(".* matches each line once", replaced("ab\ncd", ".*", "x", re), "x\nx");
eq("empty matches don't split emoji", replaced("😀a", "x*", "-", re), "-😀-a-");

// Replacements
eq("plain replacement is as typed", replaced("a", "a", r`$1\n$&`), r`$1\n$&`);
eq("groups", replaced("john smith", r`(\w+) (\w+)`, "$2, $1", re), "smith, john");
eq("whole match", replaced("ab", "b", "[$&$0]", re), "a[bb]");
eq("named group", replaced("ab", "(?<x>b)", "<$<x>>", re), "a<b>");
eq("missing named group stays", replaced("ab", "(?<x>b)", "$<y>", re), "a$<y>");
eq("$$ and prices", replaced("5", r`(\d)`, "$$$1.00 $9", re), "$5.00 $9");
eq("$12 with one group", replaced("a", "(a)", "$12", re), "a2");
eq("$10 with ten groups", replaced("abcdefghij", "(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)", "$10$1", re), "ja");
eq("group that didn't match", replaced("b", "(a)?b", "[$1]", re), "[]");
eq("line break and tab", replaced("a,b", ",", r`\n\t`, re), "a\n\tb");
eq("other backslashes", replaced("a", "a", r`\\n\q` + "\\", re), r`\n\q` + "\\");
eq("\\U \\L", replaced("Foo Bar", r`(\w+) (\w+)`, r`\U$1 \L$2`, re), "FOO bar");
eq("\\u \\l", replaced("foo BAR", r`(\w+) (\w+)`, r`\u$1 \l$2`, re), "Foo bAR");
eq("\\u\\L", replaced("fOO", r`\w+`, r`\u\L$&`, re), "Foo");
eq("ends with $", replaced("a", "a", "x$", re), "x$");

// Preserve case
const P = (m, t, want) => eq(`preserve case ${m} -> ${t}`, preserveCase(m, t), want);
P("john", "Mary", "mary");
P("John", "mary", "Mary");
P("JOHN", "mary", "MARY");
P("John", "McKay", "McKay");
P("jOHN", "Mary", "mary");
P("A", "the", "The");
P("a", "The", "the");
P("New York", "los angeles", "Los Angeles");
P("NEW YORK", "los angeles", "LOS ANGELES");
P("I RAN", "we ran", "WE RAN");
P("New York", "paris", "Paris");
P("Foo-Bar", "baz-qux", "Baz-Qux");
P("foo_Bar", "baz_qux", "baz_Qux");
P("123", "abc", "abc");
P("", "abc", "abc");
P("John", "", "");
P('"Hello', '"goodbye', '"Goodbye');
P("Été", "hiver", "Hiver");
const keep = { preserveCase: true };
eq("preserve case, all three", replaced("JOHN\nJohn met john.", "john", "mary", keep), "MARY\nMary met mary.");
eq("preserve case, regex", replaced("Cat CAT cat", "c(at)", "b$1", { ...keep, ...re }), "Bat BAT bat");
eq("\\U beats preserve case", replaced("cat", "c(at)", r`\U$1`, { ...keep, ...re }), "AT");

// Random: same as JavaScript's own search and replace, line by line.
const pick = (list) => list[Math.floor(Math.random() * list.length)];
for (let n = 0; n < 20000; n++) {
  const s = Array.from({ length: Math.floor(Math.random() * 14) }, () => pick(["a", "b", "A", "é", " ", ".", "\n", "(", "$"])).join("");
  const q = Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => pick(["a", "b", "A", ".", "(", "$", " "])).join("");
  const matchCase = Math.random() < 0.5;
  const flags = matchCase ? "gu" : "giu";
  const a = replaced(s, q, "$&!", { matchCase });
  const b = s.replace(new RegExp(q.replace(/[.()$]/g, "\\$&"), flags), () => "$&!");
  if (a !== b) { eq(`random plain ${JSON.stringify([s, q, matchCase])}`, a, b); break; }
  const rq = pick(["a+", "(a)(b)?", "[ab]", "b.", "a|é", r`\s`, r`(.)\1`]);
  const ra = replaced(s, rq, "<$1$&>", { regex: true, matchCase });
  const rb = s.split("\n").map((l) => l.replace(new RegExp(rq, flags), "<$1$&>")).join("\n");
  if (ra !== rb) { eq(`random regex ${JSON.stringify([s, rq, matchCase])}`, ra, rb); break; }
  passed += 2;
}

// Replacing chosen matches (find and replace across notes)
{
  const s = "cat Cat\ncat";
  eq("chosen: all", replaceChosen(doc(s), "cat", "dog", O(), () => true), { text: "dog dog\ndog", count: 3 });
  eq("chosen: skip the second", replaceChosen(doc(s), "cat", "dog", O(), (m, i) => i !== 1), { text: "dog Cat\ndog", count: 2 });
  eq("chosen: none", replaceChosen(doc(s), "cat", "dog", O(), () => false), { text: s, count: 0 });
  eq("chosen: preserve case", replaceChosen(doc(s), "cat", "dog", O({ preserveCase: true }), () => true), { text: "dog Dog\ndog", count: 3 });
  eq("chosen: regex groups", replaceChosen(doc("a1 b2"), r`(\w)(\d)`, "$2$1", O(re), () => true), { text: "1a 2b", count: 2 });
  eq("chosen: by position", replaceChosen(doc(s), "cat", "x", O(), (m) => m.from === 8), { text: "cat Cat\nx", count: 1 });
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
