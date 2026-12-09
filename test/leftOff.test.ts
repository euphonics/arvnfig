/*
 * Copyright 2026 Christian Grobmeier
 * Modifications copyright 2026 arvn
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { Text } from "@codemirror/state";
import { describe, expect, it, report } from "./vitest-shim";
import {
  DEFAULT_LEFT_OFF_TEXT,
  findLeftOff,
  leftOffPattern,
  leftOffPosition,
  leftOffProblem,
  leftOffTemplate,
  leftOffText,
  placeLeftOff,
} from "../src/features/leftOff/text";

const VALUES: Record<string, string> = {
  "YYYY-MM-DD": "2026-11-30",
  "h:mm a": "1:45 am",
  "MMMM D, YYYY": "November 30, 2026",
};
const format = (pattern: string): string => VALUES[pattern] ?? pattern;
const pattern = leftOffPattern(DEFAULT_LEFT_OFF_TEXT, format);
const MARK = "= ⚓ left off here on 2026-11-30 1:45 am";
const OLD = "= ⚓ left off here on 2025-1-2 12:05 PM";

const doc = (text: string): Text => Text.of(text.split("\n"));

/** Mark at "|"; gives the new text, with "|" where the cursor ends up. */
function mark(text: string): string {
  const at = text.indexOf("|");
  const before = doc(text.replace("|", ""));
  const { changes, cursor } = placeLeftOff(before, at, pattern, MARK);
  const after = changes.apply(before).toString();
  return `${after.slice(0, cursor)}|${after.slice(cursor)}`;
}

describe("left-off marker text (#391)", () => {
  it("fills in the date and time", () => {
    expect(leftOffText(DEFAULT_LEFT_OFF_TEXT, format)).toBe(MARK);
    expect(
      leftOffText("// stopped {{date:MMMM D, YYYY}} ({{TIME}})", format),
    ).toBe("// stopped November 30, 2026 (1:45 am)");
  });

  it("finds a marker from any day, and nothing else", () => {
    expect(pattern.test(MARK)).toBe(true);
    expect(pattern.test(OLD)).toBe(true);
    expect(pattern.test(`${MARK} and more`)).toBe(false);
    expect(pattern.test("= ⚓ left off here on the beach")).toBe(false);
    const here = leftOffPattern("= Here {{date}}", format);
    expect(here.test("= Here we go")).toBe(false);
    const long = leftOffPattern("= Stopped {{date:MMMM D, YYYY}}", format);
    expect(long.test("= Stopped May 3, 2027")).toBe(true);
    expect(long.test("= Stopped by the police")).toBe(false);
  });

  it("uses the default for empty text, and needs a word or emoji", () => {
    expect(leftOffTemplate("  ")).toBe(DEFAULT_LEFT_OFF_TEXT);
    expect(leftOffTemplate("a\nb")).toBe("a b");
    expect(leftOffProblem("")).toBeNull();
    expect(leftOffProblem("= ⚓")).toBeNull();
    expect(leftOffProblem("= {{date}}")).not.toBeNull();
    expect(leftOffProblem("===")).not.toBeNull();
  });
});

describe("placing the left-off marker (#391)", () => {
  it("goes under the block the cursor is in", () => {
    expect(mark("She ru|ns.")).toBe(`She ru|ns.\n\n${MARK}`);
    expect(mark("BLA|KE\n(beat)\nHi.\n\nHe goes.")).toBe(
      `BLA|KE\n(beat)\nHi.\n\n${MARK}\n\nHe goes.`,
    );
  });

  it("keeps an empty line to type on", () => {
    expect(mark("She runs.\n\n|")).toBe(`She runs.\n\n|\n\n${MARK}`);
    expect(mark("She runs.\n\n|\n\nHe goes.")).toBe(
      `She runs.\n\n|\n\n${MARK}\n\nHe goes.`,
    );
    expect(mark("|")).toBe(`|\n${MARK}`);
  });

  it("moves the marker, leaving no gap", () => {
    expect(mark(`One.\n\n${OLD}\n\nTwo.|\n\nThree.`)).toBe(
      `One.\n\nTwo.|\n\n${MARK}\n\nThree.`,
    );
    expect(mark(`One|.\n\nTwo.\n\n${OLD}`)).toBe(`One|.\n\n${MARK}\n\nTwo.`);
    // Same place, the cursor on the marker, and two markers in a row.
    expect(mark(`One.|\n\n${OLD}\n\nTwo.`)).toBe(`One.|\n\n${MARK}\n\nTwo.`);
    expect(mark(`One.\n\n${OLD.slice(0, 9)}|${OLD.slice(9)}\n\nTwo.`)).toBe(
      `One.|\n\n${MARK}\n\nTwo.`,
    );
    expect(mark(`One.|\n\n${OLD}\n\n${OLD}\n\nTwo.`)).toBe(
      `One.|\n\n${MARK}\n\nTwo.`,
    );
    expect(mark(`${OLD}|`)).toBe(`|\n${MARK}`);
  });

  it("never goes in the properties", () => {
    const start = "---\nscreenplay: true\n---\n";
    expect(mark(`|${start}One.`)).toBe(`|${start}\n${MARK}\n\nOne.`);
    expect(mark(`${start}\nOne.|`)).toBe(`${start}\nOne.|\n\n${MARK}`);
  });
});

describe("going to the left-off marker (#391)", () => {
  const goTo = (text: string): string | null => {
    const at = doc(text);
    const number = findLeftOff(at, pattern);
    return number === null
      ? null
      : at.sliceString(0, leftOffPosition(at, number));
  };

  it("goes to the end of the text above the last marker", () => {
    expect(goTo(`One.\n\n\n${MARK}\n\nTwo.`)).toBe("One.");
    expect(goTo(`${OLD}\n\nOne.\n\n${MARK}`)).toBe(`${OLD}\n\nOne.`);
    expect(goTo("One.")).toBeNull();
  });

  it("goes to the marker when only properties are above", () => {
    expect(goTo(`---\na: b\n---\n\n${MARK}\n\nOne.`)).toBe(
      `---\na: b\n---\n\n${MARK}`,
    );
  });
});

describe("left-off date linked to its daily note (#419)", () => {
  const daily = "[DAY]_YYYY.MM.DD";
  const dated = (pattern: string): string =>
    ({
      "[DAY]_YYYY.MM.DD": "DAY_2026.12.04",
      "MMMM DD, YYYY": "December 04, 2026",
    })[pattern] ?? format(pattern);
  const LINKED =
    "= ⚓ left off here on [[DAY_2026.12.04|December 04, 2026]] 1:45 am";

  it("links the date, shown as a long date unless the text says", () => {
    expect(leftOffText(DEFAULT_LEFT_OFF_TEXT, dated, daily)).toBe(LINKED);
    expect(leftOffText("= stop {{date:YYYY-MM-DD}}", dated, daily)).toBe(
      "= stop [[DAY_2026.12.04|2026-11-30]]",
    );
  });

  it("finds linked and plain markers alike", () => {
    const both = leftOffPattern(DEFAULT_LEFT_OFF_TEXT, dated, daily);
    expect(both.test(LINKED)).toBe(true);
    expect(both.test(MARK)).toBe(true);
    expect(
      both.test(
        "= ⚓ left off here on [[DAY_2025.01.02|January 02, 2025]] 9:05 PM",
      ),
    ).toBe(true);
    expect(both.test("= ⚓ left off here on [[Some note]] 1:45 am")).toBe(
      false,
    );
  });

  it("keeps the old marker when asked", () => {
    const before = doc(`Line one.\n\n${OLD}\n\nLine two.`);
    const at = before.length;
    const { changes } = placeLeftOff(before, at, pattern, MARK, true);
    expect(changes.apply(before).toString()).toBe(
      `Line one.\n\n${OLD}\n\nLine two.\n\n${MARK}`,
    );
  });
});

report();
