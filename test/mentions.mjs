// Tests for src/features/mentionsText.ts. Run with: npm run test:mentions
import { findWikiLinks, linkAt, orderMentions, stepMention } from "../.test-build/mentions.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const paths = (links) => links.map((l) => l.linkpath);

// Finding links
eq("plain, heading, alias", paths(findWikiLinks("[[A]] [[B#Part]] [[C|see]] [[D#x|y]]")), ["A", "B", "C", "D"]);
eq("offsets", findWikiLinks("ab [[Note]] c"), [{ from: 3, to: 11, linkpath: "Note" }]);
eq("embeds left out", paths(findWikiLinks("![[Pic.png]] [[A]]")), ["A"]);
eq("this-note heading links left out", paths(findWikiLinks("[[#Heading]] [[A]]")), ["A"]);
eq("code skipped", paths(findWikiLinks("`[[No]]` [[Yes]]\n```\n[[No]]\n```")), ["Yes"]);
eq("properties skipped", paths(findWikiLinks("---\nup: \"[[No]]\"\n---\n[[Yes]]")), ["Yes"]);
eq("spaces trimmed", paths(findWikiLinks("[[ red herring ]]")), ["red herring"]);
const links = findWikiLinks("x [[A]] y");
eq("link at: inside", linkAt(links, 4)?.linkpath, "A");
eq("link at: right after", linkAt(links, 7)?.linkpath, "A");
eq("link at: none", linkAt(links, 0), null);

// Order: this note first, then other notes by path
const m = [{ path: "b.md", from: 50 }, { path: "a.md", from: 10 }, { path: "cur.md", from: 30 }, { path: "cur.md", from: 5 }, { path: "b.md", from: 2 }];
const ordered = orderMentions(m, "cur.md");
eq("order", ordered.map((x) => `${x.path}:${x.from}`), ["cur.md:5", "cur.md:30", "a.md:10", "b.md:2", "b.md:50"]);

// Stepping
eq("next from a mention", stepMention(ordered, { path: "cur.md", from: 30 }, 1)?.mention, { path: "a.md", from: 10 });
eq("next wraps", stepMention(ordered, { path: "b.md", from: 50 }, 1)?.index, 0);
eq("previous wraps", stepMention(ordered, { path: "cur.md", from: 5 }, -1)?.mention, { path: "b.md", from: 50 });
eq("only one mention, on it", stepMention([{ path: "cur.md", from: 5 }], { path: "cur.md", from: 5 }, 1), null);
eq("off a mention: next after the cursor", stepMention(ordered, { path: "cur.md", from: 10 }, 1)?.mention, { path: "cur.md", from: 30 });
eq("off a mention: previous before the cursor", stepMention(ordered, { path: "cur.md", from: 10 }, -1)?.mention, { path: "cur.md", from: 5 });
eq("off, past the last in this note: next note", stepMention(ordered, { path: "cur.md", from: 99 }, 1)?.mention, { path: "a.md", from: 10 });
const elsewhere = orderMentions([{ path: "a.md", from: 1 }, { path: "b.md", from: 1 }], "cur.md");
eq("none in this note: next is the first", stepMention(elsewhere, { path: "cur.md", from: 0 }, 1)?.index, 0);
eq("none in this note: previous is the last", stepMention(elsewhere, { path: "cur.md", from: 0 }, -1)?.index, 1);
eq("one elsewhere, off it", stepMention([{ path: "a.md", from: 1 }], { path: "cur.md", from: 0 }, 1)?.index, 0);
eq("nothing", stepMention([], { path: "cur.md", from: 0 }, 1), null);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
