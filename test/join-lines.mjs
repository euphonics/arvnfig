// Tests for src/features/joinText.ts. Run with: npm run test:join
import { joinText, paragraphAround, linesForCursor } from "../.test-build/join.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const plain = { joiner: " ", stripMarkers: true };

eq("the example", joinText(["This.", "This.", "", "This."]), "This. This. This.");
eq("spaces around breaks collapse", joinText(["one   ", "   two", "\t three  "]), "one two three");
eq("several blank lines", joinText(["a", "", "", "  ", "b"]), "a b");
eq("first line keeps its indent", joinText(["  - item", "more"]), "  - item more");
eq("bullets come off joined lines", joinText(["- one", "- two", "* three", "+ four"]), "- one two three four");
eq("numbers and checkboxes", joinText(["1. one", "2. two", "- [ ] three", "- [x] four"]), "1. one two three four");
eq("quotes and headings", joinText(["> one", "> two", "## three"]), "> one two three");
eq("markers kept when off", joinText(["- one", "- two"], { joiner: " ", stripMarkers: false }), "- one - two");
eq("nothing between", joinText(["日本語の", "文章"], { joiner: "", stripMarkers: true }), "日本語の文章");
eq("dash in the middle stays", joinText(["a", "b - c"]), "a b - c");
eq("all blank", joinText(["", "  "]), "");
eq("a line of only a bullet", joinText(["a", "- ", "b"]), "a b");

const doc = ["", "p1 a", "p1 b", "", "single", "", "", "after", "last"];
eq("paragraph", paragraphAround(doc, 2), [1, 2]);
eq("blank line: none", paragraphAround(doc, 0), null);
eq("cursor in paragraph", linesForCursor(doc, 1), [1, 2]);
eq("single line joins the next non-blank", linesForCursor(doc, 4), [4, 7]);
eq("last line alone: nothing", linesForCursor(["a", "", "b"], 2), null);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
