// Tests for src/features/wrapText.ts. Run with: npm run test:wrap
import { lineBody, closingFor, wrapperName, wrapperId, cleanWrappers } from "../.test-build/wrap.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};

eq("plain line", lineBody("Hello there"), [0, 11]);
eq("indent and trailing spaces stay out", lineBody("  Hello  "), [2, 7]);
eq("bullet stays out", lineBody("- item"), [2, 6]);
eq("checkbox stays out", lineBody("- [ ] task"), [6, 10]);
eq("number stays out", lineBody("12. step"), [4, 8]);
eq("quote stays out", lineBody("> said"), [2, 6]);
eq("heading marks stay out", lineBody("## Title"), [3, 8]);
eq("blank line", lineBody("   "), null);
eq("only a bullet", lineBody("- "), null);
eq("a dash in the text stays", lineBody("a - b"), [0, 5]);

eq("quote mark closes the same", closingFor("\""), "\"");
eq("stars close the same", closingFor("**"), "**");
eq("bracket mirrors", closingFor("("), ")");
eq("double brackets mirror", closingFor("[["), "]]");
eq("curly quote", closingFor("“"), "”");
eq("mixed text closes the same", closingFor("<b>"), "<b>");

eq("name, same both sides", wrapperName({ open: "*", close: "*" }), "*");
eq("name, pair", wrapperName({ open: "(", close: ")" }), "(…)");
eq("id is stable", wrapperId({ open: "(", close: ")" }), "wrap-custom-28-29");
eq("id, emoji", wrapperId({ open: "🙂", close: "🙂" }), "wrap-custom-1f642-1f642");

eq("clean: not a list", cleanWrappers(undefined), []);
eq("clean: empty open dropped, close filled in, repeats dropped",
  cleanWrappers([{ open: "", close: "x" }, { open: "(" }, { open: "(", close: ")" }, { open: "*", close: "" }, { open: "<", close: "/>" }]),
  [{ open: "(", close: ")" }, { open: "*", close: "*" }, { open: "<", close: "/>" }]);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
