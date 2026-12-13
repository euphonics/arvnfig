// Tests for src/features/layers/palette.ts. Run with: npm run test:palette
import { parseColor, colorDistance, listedColors, layerPalette, DARK_COLORS, LIGHT_COLORS } from "../.test-build/palette.js";

let failed = 0;
let passed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const ok = (name, cond, info = "") => eq(name + (info ? ` (${info})` : ""), !!cond, true);

eq("short hex", parseColor("#fa0"), [255, 170, 0]);
eq("long hex", parseColor("#1F7A99"), [31, 122, 153]);
eq("rgb", parseColor("rgb(10, 20, 30)"), [10, 20, 30]);
eq("rgba solid enough", parseColor("rgba(10, 20, 30, 0.5)"), [10, 20, 30]);
eq("nearly see-through doesn't count", parseColor("rgba(255, 208, 0, 0.1)"), null);
eq("junk", parseColor("blue-ish"), null);

ok("same color is distance 0", colorDistance([10, 20, 30], [10, 20, 30]) === 0);
ok("black and white are far", colorDistance([0, 0, 0], [255, 255, 255]) > 90);
ok("two blues are near", colorDistance([100, 150, 230], [110, 155, 232]) < 10);

eq("listed colors", listedColors("#ff0000, rgb(0, 128, 255) junk #abc"), ["#ff0000", "rgb(0, 128, 255)", "#abc"]);
eq("nothing listed", listedColors(""), []);

eq("nothing to avoid: all of them", layerPalette(DARK_COLORS, []), DARK_COLORS);
const noBlue = layerPalette(DARK_COLORS, ["#6f9fe8"]);
ok("an avoided color goes", !noBlue.includes("#6f9fe8"), noBlue.join(" "));
ok("the rest stay", noBlue.length >= DARK_COLORS.length - 3, String(noBlue.length));
const purple = layerPalette(DARK_COLORS, ["rgb(168, 130, 255)"]);
ok("a near color goes too (theme purple accent)", !purple.includes("#a98be8"), purple.join(" "));
const everything = layerPalette(LIGHT_COLORS, LIGHT_COLORS);
ok("avoiding everything still leaves some", everything.length === 6, String(everything.length));
eq("order is kept", layerPalette(["#000000", "#ffffff", "#ff0000"], ["#ff0101"], 22, 1), ["#000000", "#ffffff"]);

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
