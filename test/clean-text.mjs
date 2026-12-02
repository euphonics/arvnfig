// Tests for src/features/cleanText.ts. Run with: npm run test:clean
import { withMarks, cleanText } from "../.test-build/cleanText.js";

const r = String.raw;
let failed = 0;
let passed = 0;
const eq = (md, want) => {
  const got = cleanText(md);
  if (got === want) { passed++; return; }
  failed++;
  console.log(`FAIL ${JSON.stringify(md)}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};

// Links
eq("this would be copied [[this would not be copied|but this would]] this would be copied", "this would be copied but this would this would be copied");
eq("[[Note]] and [[Note#Part]] and [[#Part#Sub]]", "Note and Note > Part and Part > Sub");
eq("[[Note|**bold** alias]]", "bold alias");
eq("[[DAY_2026.03.06|March 06, 2026]]", "March 06, 2026");
eq("[text](https://a.com/x_(y)_z \"Title\") end", "text end");
eq("[a [b] **c**](<my file.md>)", "a [b] c");
eq("[text](Note%20name.md)", "text");
eq("[not a link] (at all) and [x]", "[not a link] (at all) and [x]");
eq("text\n[Bob]: hello", "text\n[Bob]: hello");
eq("[text][ref] [ref] [other]\n\n[ref]: https://a.com \"T\"", "text ref [other]\n");
eq("<https://a.com/x_y> <me@a.com>", "https://a.com/x_y me@a.com");
eq("https://a.com/_x_/*y*?a==b **https://b.com/q**", "https://a.com/_x_/*y*?a==b https://b.com/q");
eq("**[[Target|alias]]** and _[a](b)_", "alias and a");

// Images and embeds
eq("![[photo.png]]", "");
eq("a\n![[photo.png|300]]\nb", "a\nb");
eq("a ![[photo.png]] b", "a b");
eq("![[photo.png|A caption|300]]", "A caption");
eq("![alt|100x200](https://a.com/i.png) ![](x.png)", "alt ");
eq("![[Note]] ![[Note#Part|alias]]", "Note alias");

// Emphasis
eq("**b** *i* ***bi*** __b__ _i_ ~~s~~ ==h== `c`", "b i bi b i s h c");
eq("**bold *nested* bold** and ==**both**==", "bold nested bold and both");
eq("snake_case_name 2 * 3 * 4 a*b*c", "snake_case_name 2 * 3 * 4 abc");
eq("a == b and c == d, x ~ y, ** no **", "a == b and c == d, x ~ y, ** no **");
eq("**unclosed and *this*", "**unclosed and this");
eq("**over\ntwo lines**", "over\ntwo lines");
eq("**\"Quoted,\"** he said", "\"Quoted,\" he said");
eq("*a **b** c* **a *b***", "a b c a b");
eq("a ****", "a ****");
eq("**Note:**text *(x)*y", "Note:text (x)y");
eq("é_x_ **é**", "é_x_ é");

// Code, escapes, math, HTML
eq("`**not bold** [[x|y]]` ``a ` b`` `` `c` ``", "**not bold** [[x|y]] a ` b `c`");
eq("```js\n**a** %%b%%\n\n# c\n```\nd", "**a** %%b%%\n\n# c\nd");
eq("a\n\n```\ncode\n```\n\nb", "a\n\ncode\n\nb");
eq("~~~~\n~~~\n```\n~~~~\nx", "~~~\n```\nx");
eq("```\nnever closed", "never closed");
eq("> ```\n> code\n> ```\n> **b**", "code\nb");
eq("- item\n  ```\n  code\n    more\n  ```\n- next", "item\ncode\n  more\nnext");
eq("text\n\n    **code**\n\nend", "text\n\n    **code**\n\nend");
eq(r`\*not italic\* \[\[x]] \\ \a`, r`*not italic* [[x]] \ \a`);
eq("one\\\ntwo  \nthree", "one\ntwo\nthree");
eq("$x_1 + y_1$ costs $5 and $10", "x_1 + y_1 costs $5 and $10");
eq("$$\nx_1 * y * z\n$$\n**a**", "x_1 * y * z\na");
eq("<u>under</u> H<sub>2</sub>O<br>next <span style=\"color: red\">red</span> 1 < 2 > 1", "under H2O\nnext red 1 < 2 > 1");
eq("&amp; &lt;b&gt; &#39; &#x27; &unknown; AT&T", "& <b> ' ' &unknown; AT&T");

// Comments
eq("a %%hidden%% b", "a b");
eq("a\n%%hidden\nlines%%\nb", "a\nb");
eq("a\n\n%% hidden %%\n\nb", "a\n\nb");
eq("a <!-- hidden --> b", "a b");
eq("50% off `%%x%%` and 50%% unclosed", "50% off %%x%% and 50%% unclosed");
eq("%%```\nhidden\n```%%after", "after");

// Blocks
eq("# One\n## Two ##\n###### Six\n#tag #nope\n#", "One\nTwo\nSix\n#tag #nope\n");
eq("# **Bold** [[a|b]]\nText", "Bold b\nText");
eq("Title\n===\nOther\n---\nText", "Title\nOther\nText");
eq("a\n\n---\n\nb\n\n* * *\n\nc", "a\n\nb\n\nc");
eq("- a\n\t- **b**\n  * c\n+ d\n1. e\n2) f", "a\n\tb\n  c\nd\n1. e\n2) f");
eq("- [ ] todo ➕ 2026-11-30\n- [x] done\n1. [ ] third", "todo ➕ 2026-11-30\ndone\n1. third");
eq("-not a list\n2026.Not one", "-not a list\n2026.Not one");
eq("> quote\n> > **nested**\n>tight", "quote\nnested\ntight");
eq("> [!note] My *title*\n> Body\n\n> [!tip]-\n> Body", "My title\nBody\n\nBody");
eq("| A | **B** |\n|---|:-:|\n| [[x\\|y]] | `c` |\n\nend", "A\tB\ny\tc\n\nend");
eq("A | B\n--|--\n1 | 2\n\nx | y", "A\tB\n1\t2\n\nx | y");
eq("| only | a row |", "only\ta row");
eq("Text ^abc-1\n\n- item ^def\n\n^xyz\n\nx^2", "Text\n\nitem\n\nx^2");
eq("Word[^1] and word^[inline *note*].\n\n[^1]: The **note**.", "Word and word (inline note).\n\nThe note.");

// Layout stays as it is
eq("", "");
eq("a\n", "a\n");
eq("\n\na\n\n\nb\n\n", "\n\na\n\n\nb\n\n");
eq(" leading and trailing ", " leading and trailing ");
eq("a\r\n**b**\r\n", "a\nb\n");
const plain = "INT. HOUSE - DAY\n\nJohn (30s) walks in.\n\nJOHN\n(beat)\nHi... it's 5:00 & I'm late!\n\nCUT TO:";
eq(plain, plain);

// Options: each one keeps its markup as typed, and leaves the rest cleaned.
const eqo = (opts, md, want) => {
  const got = cleanText(md, opts);
  if (got === want) { passed++; return; }
  failed++;
  console.log(`FAIL ${JSON.stringify(opts)} ${JSON.stringify(md)}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const mixed = "**b** *i* ***bi*** ~~s~~ ==h== `c`";
eqo({ bold: false }, mixed, "**b** i **bi** s h c");
eqo({ italic: false }, mixed, "b *i* *bi* s h c");
eqo({ bold: false, italic: false }, mixed, "**b** *i* ***bi*** s h c");
eqo({ strikethrough: false, highlight: false }, mixed, "b i bi ~~s~~ ==h== c");
eqo({ inlineCode: false }, mixed, "b i bi s h `c`");
eqo({ bold: false }, "__b__ and **bold *nested* bold**", "__b__ and **bold nested bold**");
eqo({ bold: false }, "snake_case_name 2 * 3 * 4", "snake_case_name 2 * 3 * 4");
eqo({ headings: false }, "# One\n## Two ##\ntext", "# One\n## Two ##\ntext");
eqo({ headings: false, bold: true }, "## **Bold** title", "## Bold title");
eqo({ wikilinks: false }, "see [[Note|alias]] and ![[photo.png]] and **[[X]]**", "see [[Note|alias]] and ![[photo.png]] and [[X]]");
eqo({ links: "text-url" }, "[text](https://a.com/x \"T\") and [ref][r]\n\n[r]: https://b.com", "text (https://a.com/x) and ref\n");
eqo({ links: "text-url" }, "[file](<my file.md>) [sp](a%20b)", "file (my file.md) sp (a b)");
eqo({ links: "keep" }, "[**text**](https://a.com) and ![alt](i.png)", "[**text**](https://a.com) and ![alt](i.png)");
eqo({ bullets: false }, "- a\n  * b\n1. c", "- a\n  * b\n1. c");
eqo({ numbers: true }, "1. a\n2) b\n- c", "a\nb\nc");
eqo({ checkboxes: false }, "- [ ] todo\n- [x] done\n1. [ ] n", "[ ] todo\n[x] done\n1. [ ] n");
eqo({ bullets: false, checkboxes: false }, "- [ ] todo", "- [ ] todo");
eqo({ quotes: false }, "> **a**\n> b\n>\n> > c", "> a\n> b\n>\n> > c");
eqo({ quotes: false }, "> [!note] Title\n> body", "> Title\n> body");
eqo({ callouts: false }, "> [!note] Title\n> body", "[!note] Title\nbody");
eqo({ callouts: false, quotes: false }, "> [!tip]-\n> body", "> [!tip]-\n> body");
eqo({ quotes: false }, "> [!tip]\n> body", ">\n> body");
eqo({ tables: false }, "| a | **b** |\n|---|:-:|\n| c | d |", "| a | b |\n|---|:-:|\n| c | d |");
eqo({ rules: false }, "a\n\n---\n\nb", "a\n\n---\n\nb");
eqo({ comments: false }, "a %%note%% b\n<!-- c -->", "a %%note%% b\n<!-- c -->");
eqo({ footnotes: false }, "text[^1] and^[inline]\n\n[^1]: The note", "text[^1] and^[inline]\n\n[^1]: The note");
eqo({ math: false }, "$x_1$ and\n$$\na < b\n$$\nend", "$x_1$ and\n$$\na < b\n$$\nend");
eqo({ codeFences: false }, "a\n```js\n**x**\n```\nb", "a\n```js\n**x**\n```\nb");
eqo({ codeFences: false }, "> ```\n> code\n> ```", "> ```\n> code\n> ```");
eqo({ tags: "hash" }, "#tag and #nested/tag, not#this, #123 and a # b", "tag and nested/tag, not#this, #123 and a # b");
eqo({ tags: "remove" }, "text #tag more\n#only #tags\nend", "text more\nend");
eqo({ tags: "remove", headings: false }, "# Heading #tag", "# Heading");
eqo({}, "#tag", "#tag");

// Plain text never changes, and nothing hangs or throws on odd input.
const pick = (list) => list[Math.floor(Math.random() * list.length)];
for (let n = 0; n < 20000; n++) {
  const words = Array.from({ length: Math.floor(Math.random() * 20) }, () => pick(["word", "It's", " ", " ", "\n", "\n\n", "é", "(x)", "5", "😀", "—"])).join("");
  // Except spaces at the end of a line: two or more are a line break.
  const trim = (t) => t.replace(/ +$/gm, "");
  if (trim(cleanText(words)) !== trim(words)) { eq(words, words); break; }
  const odd = Array.from({ length: Math.floor(Math.random() * 25) }, () =>
    pick(["*", "**", "_", "[", "]", "[[", "]]", "(", ")", "|", "`", "```", "\n", "%%", "$", "$$", "\\", "<", ">", "!", "#", "- ", " ", "a", "~~", "==", "^", "&", "\t", "---", "<!--", "😀"])).join("");
  const out = cleanText(odd);
  if (out.includes("\uFDD0")) { console.log(`FAIL marker left in: ${JSON.stringify(odd)}`); failed++; break; }
  // Any mix of options: no marker left, no errors.
  const opts = Object.fromEntries(["bold", "italic", "strikethrough", "highlight", "inlineCode", "codeFences", "headings",
    "wikilinks", "bullets", "numbers", "checkboxes", "quotes", "callouts", "tables", "rules", "comments", "footnotes", "math"]
    .map((k) => [k, Math.random() < 0.5]));
  opts.links = pick(["text", "text-url", "keep"]);
  opts.tags = pick(["keep", "hash", "remove"]);
  const outOpts = cleanText(odd, opts);
  if (outOpts.includes("\uFDD0")) { console.log(`FAIL marker left in: ${JSON.stringify(opts)} ${JSON.stringify(odd)}`); failed++; break; }
  passed += 3;
}
// Long, unbalanced input stays fast.
for (const s of ["[", "*a ", "**a", "`a ", "<a ", "$a ", "![[", "_a_", "[a](", "(", "%%", "[a](((((("]) {
  const start = performance.now();
  cleanText(s.repeat(3000));
  const ms = performance.now() - start;
  if (ms > 1500) { failed++; console.log(`FAIL slow: ${JSON.stringify(s)} x 3000: ${Math.round(ms)} ms`); } else passed++;
}

// Marks a selection leaves out are added back.
const sel = (line, part, want, nth = 0) => {
  let from = -1;
  for (let k = 0; k <= nth; k++) from = line.indexOf(part, from + 1);
  const m = withMarks(line, from, from + part.length);
  const got = m.before + line.slice(m.from, m.to) + m.after;
  if (got === want) passed++;
  else { failed++; console.log(`FAIL marks: ${JSON.stringify([line, part])}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
};
sel("Plain ==highlighted words== end", "highlighted words", "==highlighted words==");
sel("Plain ==highlighted words== end", "ghlighted wor", "==ghlighted wor==");
sel("Plain ==highlighted words== end", "words== end", "==words== end");
sel("Plain ==highlighted words== end", "Plain ==high", "Plain ==high==");
sel("Plain ==highlighted words== end", "=highlighted", "==highlighted==");
sel("Plain ==highlighted words== end", "words=", "==words==");
sel("Plain ==highlighted words== end", "Plain ==highlighted words== end", "Plain ==highlighted words== end");
sel("Plain ==highlighted words== end", "ain", "ain");
sel("a **bold ==both== x** b", "both", "**==both==**");
sel("a **bold ==both== x** b", "ld ==bo", "**ld ==bo==**");
sel("a *it* and _it_ ~~gone~~ `code`", "t", "*t*");
sel("a *it* and _it_ ~~gone~~ `code`", "t", "_t_", 1);
sel("a *it* and _it_ ~~gone~~ `code`", "on", "~~on~~");
sel("a *it* and _it_ ~~gone~~ `code`", "od", "`od`");
sel("***both***", "bot", "***bot***");
sel("2 * 3 * 4 and a == b", "3", "3");
sel("[[Note|**bold** alias]] x", "old", "old");
sel("`==not== a mark`", "not", "`not`");
// Marks are matched within one line, so a highlight left open at its end gets none.
const multi = withMarks("first ==start of", 8, 16);
if (multi.before === "" && multi.after === "") passed++; else { failed++; console.log("FAIL marks: unclosed on its line", multi); }

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
