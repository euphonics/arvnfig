// Tests for src/features/headingAliasesText.ts. Run with: npm run test:aliases
import { aliasForHeading, aliasesFor, aliasList, syncAliases, aliasLinksIn } from "../.test-build/aliases.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};

eq("plain", aliasForHeading("office room"), "office room");
eq("marks off", aliasForHeading("**Big** _room_ ==x=="), "Big room x");
eq("link text", aliasForHeading("Meet [[Jen (character)|Jen]] here"), "Meet Jen here");
eq("unsafe characters", aliasForHeading("Part: one #2 | b"), "Part one 2 b");
const hs = [{ heading: "Act 1", level: 1 }, { heading: "office room", level: 2 }, { heading: "Office Room", level: 3 }, { heading: "Locations", level: 1 }];
eq("levels and duplicates", aliasesFor(hs, 6, "Locations"), ["Act 1", "office room"]);
eq("H1 only", aliasesFor(hs, 1, "x"), ["Act 1", "Locations"]);
eq("alias list forms", [aliasList(["a", "", 3]), aliasList("a, b"), aliasList(null)], [["a"], ["a", "b"], []]);

eq("first sync", syncAliases(["Mine"], [], ["office room", "hall"]), { aliases: ["Mine", "office room", "hall"], added: ["office room", "hall"] });
eq("nothing changes", syncAliases(["Mine", "office room"], ["office room"], ["office room"]), null);
eq("heading gone", syncAliases(["Mine", "office room", "hall"], ["office room", "hall"], ["hall"]), { aliases: ["Mine", "hall"], added: ["hall"] });
eq("your own alias isn't claimed", syncAliases(["Hall"], [], ["hall", "den"]), { aliases: ["Hall", "den"], added: ["den"] });
eq("your own alias stays when the heading goes", syncAliases(["Hall", "den"], ["den"], []), { aliases: ["Hall"], added: [] });

eq("link at the change", aliasLinksIn("see [[tighter locations|office room]] now", 10, 30), [{ target: "tighter locations", alias: "office room", targetEnd: 23 }]);
eq("heading links skipped", aliasLinksIn("[[a#b|c]]", 0, 9), []);
eq("far links skipped", aliasLinksIn("[[a|b]] xxxxxxxx", 12, 14), []);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
