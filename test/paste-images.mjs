// Tests for src/features/pasteImagesText.ts. Run with: npm run test:paste
import { parseDataUri, placeImages, placeholder, takeImages } from "../.test-build/pasteImages.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const uri = `data:image/png;base64,${PNG}`;
const p0 = `![](${placeholder(0)})`;
const p1 = `![](${placeholder(1)})`;
const take = (t) => { const r = takeImages(t); return [r.text, r.images.map((i) => i.extension)]; };

eq("png", parseDataUri(uri)?.base64, PNG);
eq("jpeg is jpg", parseDataUri(`data:image/jpeg;base64,/9j/4AAQ`)?.extension, "jpg");
eq("extra parameters", parseDataUri(`data:image/png;charset=utf-8;base64,${PNG}`)?.base64, PNG);
eq("percent-encoded", parseDataUri(`data:image/png;base64,${encodeURIComponent(PNG)}`)?.base64, PNG);
eq("line breaks", parseDataUri(`data:image/png;base64,${PNG.slice(0, 40)}\r\n${PNG.slice(40)}`)?.base64, PNG);
eq("not an image", parseDataUri("data:text/html;base64,AAAA"), null);
eq("broken", parseDataUri("data:image/png;base64,??"), null);

eq("only the address", take(`  ${uri}\n`), [p0, ["png"]]);
eq("markdown", take(`Hi ![image](${uri}) there`), [`Hi ${p0} there`, ["png"]]);
eq("markdown with a title", take(`![image](${uri} "x")`), [p0, ["png"]]);
eq("two", take(`![](${uri})\n\n![](${uri})`), [`${p0}\n\n${p1}`, ["png", "png"]]);
eq("img tag", take(`a <img alt="x" src="${uri}" width="5"> b`), [`a ${p0} b`, ["png"]]);
eq("img tag, single quotes", take(`<img src='${uri}'/>`), [p0, ["png"]]);
eq("bare base64", take(PNG), [p0, ["png"]]);
eq("in a sentence, unwrapped: left", take(`see ${uri}`), [`see ${uri}`, []]);
eq("with a code block: left", take("```\n![](" + uri + ")\n```"), ["```\n![](" + uri + ")\n```", []]);
eq("ordinary text", take("iVBORw0KGgo is how a PNG starts"), ["iVBORw0KGgo is how a PNG starts", []]);
eq("ordinary image", take("![a](https://x.com/a.png)"), ["![a](https://x.com/a.png)", []]);

eq("placed", placeImages(`a ![x|300](${placeholder(1)}) ${p0}`, ["![[A.png]]", "![[B $& .png]]"]), "a ![[B $& .png]] ![[A.png]]");

const big = "A".repeat(20_000_000);
const t0 = Date.now();
eq("20 MB", take(`![](data:image/png;base64,${big})`)[1], ["png"]);
eq("20 MB is quick", Date.now() - t0 < 3000, true);

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
