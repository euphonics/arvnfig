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

import { ChangeSet, type Text } from "@codemirror/state";

// Ported from Brass (screenplay/leftOff.ts), where it was #391.
/*
 * The left-off marker: one line that says where the writer stopped,
 * with the date and time. Its text is a setting. A marker is found again
 * by that text, with the date and time matched by their shape (digits for
 * digits, a word for a word), so "= Here we go" is never taken for
 * "= Here {{date}}".
 */

export const DEFAULT_LEFT_OFF_TEXT = "= ⚓ left off here on {{date}} {{time}}";

const DEFAULT_FORMATS = { date: "YYYY-MM-DD", time: "h:mm a" };

/** How a date linked to its daily note reads, unless the text says. */
export const LINKED_DATE_FORMAT = "MMMM DD, YYYY";

/** {{date}}, {{time}}, {{date:dddd, MMMM D}}. */
const VARIABLE = /\{\{(date|time)(?::([^}]+))?\}\}/giu;

/** Formats the current date and time, as moment's `format` does. */
export type FormatNow = (format: string) => string;

/** The setting's text on one line; the default when there's nothing in it. */
export function leftOffTemplate(setting: unknown): string {
  const text =
    typeof setting === "string" ? setting.replace(/\s+/gu, " ").trim() : "";
  return text === "" ? DEFAULT_LEFT_OFF_TEXT : text;
}

/** Why this text can't be used, or null. */
export function leftOffProblem(setting: string): string | null {
  // Only a date, or only "=", could be any line in the note.
  const own = leftOffTemplate(setting).replace(VARIABLE, "");
  return /[\p{L}\p{Extended_Pictographic}]/u.test(own)
    ? null
    : "Add a word or an emoji, so Arvnfig can find the marker again.";
}

/**
 * Each part of the text: as written, or a date or time's value. With
 * `daily` (the daily notes' file name format), the date is a link to that
 * day's note, showing the date as the text asks: `[[2026-12-04|December
 * 4]]`.
 */
function parts(
  template: string,
  format: FormatNow,
  daily: string | null = null,
): { text: string; isValue: boolean }[] {
  const found: { text: string; isValue: boolean }[] = [];
  let end = 0;
  for (const match of template.matchAll(VARIABLE)) {
    found.push({ text: template.slice(end, match.index), isValue: false });
    const kind = match[1]?.toLowerCase() === "time" ? "time" : "date";
    const pattern = match[2]?.trim() ?? "";
    const linked = kind === "date" && daily !== null;
    const own =
      pattern !== ""
        ? pattern
        : linked
          ? LINKED_DATE_FORMAT
          : DEFAULT_FORMATS[kind];
    const value = { text: format(own), isValue: true };
    if (linked)
      found.push(
        { text: "[[", isValue: false },
        { text: format(daily), isValue: true },
        { text: "|", isValue: false },
        value,
        { text: "]]", isValue: false },
      );
    else found.push(value);
    end = match.index + match[0].length;
  }
  found.push({ text: template.slice(end), isValue: false });
  return found;
}

/**
 * The marker's line, with the date and time filled in; with `daily`, the
 * date links to its daily note.
 */
export function leftOffText(
  template: string,
  format: FormatNow,
  daily: string | null = null,
): string {
  return parts(template, format, daily)
    .map(({ text }) => text)
    .join("")
    .trim();
}

/** Matches a whole marker line, whenever it was added. */
export function leftOffPattern(
  template: string,
  format: FormatNow,
  /** The daily notes' format: a marker linking its date matches too. */
  daily: string | null = null,
): RegExp {
  const escape = (text: string): string =>
    text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const body = (link: string | null): string =>
    parts(template, format, link)
      .map(({ text, isValue }) =>
        isValue
          ? text.replace(/\d+|[\p{L}\p{M}]+\.?|[^\d\p{L}\p{M}]+/gu, (piece) => {
              if (/^\d/u.test(piece)) return "\\d+";
              return /^\p{L}/u.test(piece)
                ? "[\\p{L}\\p{M}]+\\.?"
                : escape(piece);
            })
          : escape(text),
      )
      .join("")
      .trim();
  const plain = body(null);
  const linked = daily === null ? plain : body(daily);
  const either = linked === plain ? plain : `(?:${plain}|${linked})`;
  return new RegExp(`^\\s*${either}\\s*$`, "u");
}

/** The number of the last marker's line, or null. */
export function findLeftOff(doc: Text, pattern: RegExp): number | null {
  let found: number | null = null;
  let number = 0;
  for (const text of doc.iterLines()) {
    number += 1;
    if (pattern.test(text)) found = number;
  }
  return found;
}

const isBlank = (doc: Text, number: number): boolean =>
  doc.line(number).text.trim() === "";

/** The number of the line that closes the properties, or 0. */
function propertiesEnd(doc: Text): number {
  if (
    doc
      .line(1)
      .text.replace(/^\uFEFF/u, "")
      .trim() !== "---"
  )
    return 0;
  for (let number = 2; number <= doc.lines; number += 1)
    if (doc.line(number).text.trim() === "---") return number;
  return 0;
}

/** The start of the first text under the properties. */
export function textStart(doc: Text): number {
  for (let number = propertiesEnd(doc) + 1; number <= doc.lines; number += 1)
    if (!isBlank(doc, number)) return doc.line(number).from;
  return doc.length;
}

/**
 * Where to go for the marker on line `number`: the end of the text above
 * it, where the writer stopped, so typing there never changes the marker.
 * With no text above, the end of the marker.
 */
export function leftOffPosition(doc: Text, number: number): number {
  const first = propertiesEnd(doc) + 1;
  for (let above = number - 1; above >= first; above -= 1)
    if (!isBlank(doc, above)) return doc.line(above).to;
  return doc.line(number).to;
}

/** Take out the marker on line `number`, and the blank line above it. */
function removal(doc: Text, number: number): { from: number; to: number } {
  const below = number < doc.lines;
  const openAbove = number === 1 || isBlank(doc, number - 1);
  const openBelow = !below || isBlank(doc, number + 1);
  let first = number;
  let last = number;
  if (openAbove && openBelow) {
    if (number > 1) first = number - 1;
    else if (below) last = number + 1;
  }
  return last < doc.lines
    ? { from: doc.line(first).from, to: doc.line(last + 1).from }
    : { from: Math.max(0, doc.line(first).from - 1), to: doc.length };
}

/**
 * Put `marker` under the block of text the cursor is in, with a blank line
 * around it, and take out any markers already there (unless `keepOld`,). A speech or paragraph is never split, and the marker never goes
 * in the properties. The cursor stays in its text, above the marker.
 */
export function placeLeftOff(
  doc: Text,
  cursor: number,
  pattern: RegExp,
  marker: string,
  keepOld = false,
): { changes: ChangeSet; cursor: number } {
  let changes = ChangeSet.empty(doc.length);
  let now = doc;
  let at = cursor;
  // The cursor on the marker itself: it stays where it is.
  const line = doc.lineAt(cursor);
  if (pattern.test(line.text)) at = leftOffPosition(doc, line.number);
  while (!keepOld) {
    const old = findLeftOff(now, pattern);
    if (old === null) break;
    const step = ChangeSet.of(removal(now, old), now.length);
    changes = changes.compose(step);
    now = step.apply(now);
    at = step.mapPos(at, -1);
  }

  const properties = propertiesEnd(now);
  let block = Math.max(now.lineAt(at).number, properties);
  let before = "\n\n";
  if (isBlank(now, block)) {
    // An empty line to type on keeps a blank line under it.
    if (block === 1 || !isBlank(now, block - 1)) before = "\n";
  } else if (block > properties) {
    while (block < now.lines && !isBlank(now, block + 1)) block += 1;
  }
  const after = block < now.lines && !isBlank(now, block + 1) ? "\n" : "";
  const insert = ChangeSet.of(
    { from: now.line(block).to, insert: `${before}${marker}${after}` },
    now.length,
  );
  return { changes: changes.compose(insert), cursor: insert.mapPos(at, -1) };
}
