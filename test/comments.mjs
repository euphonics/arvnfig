// Tests for src/features/comments/text.ts. Run with: npm run test:comments
import { commentStart, cleanMarker, lineComment, propertyFlag, readShowProperty, stripComments } from "../.test-build/comments.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};

eq("line start", commentStart("// note", "//"), 0);
eq("after text and a space", commentStart("JOHN walks // fix this", "//"), 11);
eq("after a tab", commentStart("a\t// b", "//"), 2);
eq("indented", commentStart("   // b", "//"), 3);
eq("url is not a comment", commentStart("see https://x.com", "//"), -1);
eq("url, then a comment", commentStart("see https://x.com // here", "//"), 18);
eq("glued to a word", commentStart("a//b", "//"), -1);
eq("none", commentStart("plain line", "//"), -1);
eq("marker alone", commentStart("//", "//"), 0);
eq("own marker", commentStart("text ;; aside", ";;"), 5);
eq("own marker, // is text", commentStart("text // aside", ";;"), -1);
eq("one-char marker", commentStart("a # b", "#"), 2);
eq("empty marker", commentStart("a // b", ""), -1);
eq("triple slash starts at the first", commentStart("a /// b", "//"), 2);

eq("clean: trims", cleanMarker("  ;; "), ";;");
eq("clean: empty is the default", cleanMarker("   "), "//");
eq("clean: not text", cleanMarker(undefined), "//");

eq("not in inline code", commentStart("use `a // b` here", "//"), -1);
eq("after inline code", commentStart("use `a // b` // here", "//"), 13);

eq("whole line", lineComment("  // all", "//"), { at: 2, hideFrom: 0, whole: true });
eq("inline takes the spaces before", lineComment("text   // note", "//"), { at: 7, hideFrom: 4, whole: false });
eq("no comment", lineComment("text", "//"), null);

eq("flag true", propertyFlag(true), true);
eq("flag string false", propertyFlag(" false"), false);
eq("flag quoted", propertyFlag('"no"'), false);
eq("flag junk", propertyFlag("maybe"), null);

const P = "show_arvnfig_comments";
eq("property false", readShowProperty("---\na: 1\nshow_arvnfig_comments: false\n---\nbody".split("\n"), P), { flag: false, lines: 4 });
eq("property absent", readShowProperty("---\na: 1\n---\nbody".split("\n"), P), { flag: null, lines: 3 });
eq("no properties", readShowProperty("body\n---".split("\n"), P), { flag: null, lines: 0 });
eq("never closed", readShowProperty("---\nshow_arvnfig_comments: false".split("\n"), P), { flag: null, lines: 0 });

eq("strip: inline and whole lines", stripComments("a // x\n// gone\nb", "//"), "a\nb");
eq("strip: code block stays", stripComments("```\n// code\n```\nc // y", "//"), "```\n// code\n```\nc");
eq("strip: properties stay", stripComments("---\nurl: x // y\n---\nz", "//"), "---\nurl: x // y\n---\nz");
eq("strip: urls stay", stripComments("https://x.com", "//"), "https://x.com");

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
