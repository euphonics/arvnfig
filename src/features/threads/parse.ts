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

// Threads: `[&red herring]` marks a place as part of a named thread. Every
// `[&…]` with the same name, in any note, belongs to the same thread, and
// clicking one goes to the next. `[&name|text]` shows its text, like a
// link's alias; `[&name|]` shows the spool only.
// Ported from Brass (src/screenplay/threads.ts), same syntax, so notes work
// with either plugin. Changed for Arvnfig: code and properties don't count.
// No `obsidian` imports: tested outside Obsidian (test/threads.mjs).

/** One `[&name]` in a text: offsets of the whole token, and its name. */
export interface ThreadMark {
  from: number;
  to: number;
  name: string;
  key: string;
  /** The text after "|" (`[&gun|the pistol]`), shown in place of the name. */
  alias?: string;
  /** `[&gun|]`: a "|" with nothing after it shows the spool only. */
  hidden?: boolean;
}

const THREAD = /\[&([^\]\n]+)\]/gu;

/** The name a thread is matched by: case and extra spaces don't count. */
export function threadKey(name: string): string {
  return name.trim().replace(/\s+/gu, " ").toLocaleLowerCase();
}

/**
 * Whether `query` picks out the thread `name`: every word of the query starts
 * a word of the name, in order, and name words may be skipped ("gen run"
 * matches "gen is a runner"). Case and extra spaces don't count; an empty
 * query matches everything.
 */
export function threadNameMatches(name: string, query: string): boolean {
  const want = threadKey(query);
  if (want === "") return true;
  const words = threadKey(name).split(" ");
  let at = 0;
  for (const part of want.split(" ")) {
    while (at < words.length && !words[at].startsWith(part)) at++;
    if (at === words.length) return false;
    at++;
  }
  return true;
}

/**
 * The thread names `query` matches (see threadNameMatches), names that start
 * with the query first; otherwise the order of `entries` (most used first) is kept.
 */
export function filterThreadNames<T extends { name: string }>(entries: readonly T[], query: string): T[] {
  const want = threadKey(query);
  const found = entries.filter((e) => threadNameMatches(e.name, want));
  if (want === "") return found;
  const starts = (e: T): number => (threadKey(e.name).startsWith(want) ? 0 : 1);
  return found.map((e, i) => ({ e, i, s: starts(e) })).sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.e);
}

/** Every `[&name]` in `text`, in order. Empty names don't count. Code is not skipped. */
export function findThreads(text: string): ThreadMark[] {
  const marks: ThreadMark[] = [];
  if (!text.includes("[&")) return marks;
  for (const match of text.matchAll(THREAD)) {
    const inner = match[1] ?? "";
    const pipe = inner.indexOf("|");
    const name = (pipe === -1 ? inner : inner.slice(0, pipe)).trim().replace(/\s+/gu, " ");
    if (name === "") continue;
    const alias = pipe === -1 ? "" : inner.slice(pipe + 1).trim();
    const from = match.index;
    marks.push({
      from,
      to: from + match[0].length,
      name,
      key: threadKey(name),
      ...(alias !== "" ? { alias } : {}),
      ...(pipe !== -1 && alias === "" ? { hidden: true } : {}),
    });
  }
  return marks;
}

/**
 * The parts of a Markdown note that aren't text: the properties at the top,
 * fenced code blocks and `inline code`. Sorted [from, to) ranges.
 */
export function codeRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  let at = 0;
  let fence: { char: string; len: number; from: number } | null = null;
  let lineNo = 0;
  let inProps = false;
  while (at <= text.length) {
    const end = text.indexOf("\n", at);
    const lineEnd = end === -1 ? text.length : end;
    const line = text.slice(at, lineEnd);
    if (lineNo === 0 && line === "---") inProps = true;
    else if (inProps) {
      if (line === "---" || line === "...") { out.push([0, lineEnd]); inProps = false; }
    } else if (fence) {
      const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (m && m[1][0] === fence.char && m[1].length >= fence.len) { out.push([fence.from, lineEnd]); fence = null; }
    } else {
      const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (m && !(m[1][0] === "`" && line.slice(m[0].length).includes("`"))) {
        fence = { char: m[1][0], len: m[1].length, from: at };
      } else if (line.includes("`")) {
        for (const [a, b] of inlineCode(line)) out.push([at + a, at + b]);
      }
    }
    if (end === -1) break;
    at = end + 1;
    lineNo++;
  }
  if (fence) out.push([fence.from, text.length]);
  // Unclosed properties are just text.
  return out;
}

/** `inline code` spans in one line: a run of backticks up to the same run. */
function inlineCode(line: string): [number, number][] {
  const out: [number, number][] = [];
  const runs = [...line.matchAll(/`+/g)].map((m) => ({ at: m.index, len: m[0].length }));
  for (let i = 0; i < runs.length; i++) {
    // The closing run must be exactly as long.
    const j = runs.findIndex((r, n) => n > i && r.len === runs[i].len);
    if (j === -1) continue;
    out.push([runs[i].at, runs[j].at + runs[j].len]);
    i = j;
  }
  return out;
}

/** The threads of a Markdown note: `findThreads` without those in code or the properties. */
export function findNoteThreads(text: string): ThreadMark[] {
  const marks = findThreads(text);
  if (marks.length === 0) return marks;
  const code = codeRanges(text);
  if (code.length === 0) return marks;
  return marks.filter((m) => !code.some(([a, b]) => m.from < b && m.to > a));
}

/**
 * `line` without its threads, and the spaces before each one, so
 * `Text.[&x]` and `Text. [&x]` both give `Text.`. A thread at the start of
 * the line takes the spaces after it instead. A thread with text
 * (`[&gun|the pistol]`) leaves its text in place.
 */
export function stripThreads(line: string): string {
  if (!line.includes("[&")) return line;
  return line
    .replace(/\[&[^\]\n|]*\|([^\]\n]*\S[^\]\n]*)\]/gu, (_, text: string) => text.trim())
    .replace(/^[ \t]*\[&[^\]\n]*[^\]\n\s][^\]\n]*\][ \t]*/u, "")
    .replace(/[ \t]*\[&[^\]\n]*[^\]\n\s][^\]\n]*\]/gu, "");
}

/** One place in a thread: a note and the `[&name]`'s offsets in it. */
export interface ThreadPlace {
  path: string;
  from: number;
  to: number;
  name: string;
  key: string;
}

/**
 * The places in thread `key`, in the order clicking goes through them: the
 * notes in `firstPaths` first (the current note), then every other note by path.
 */
export function orderedPlaces(places: Map<string, ThreadMark[]>, key: string, firstPaths: readonly string[]): ThreadPlace[] {
  const first = new Set(firstPaths);
  const rest = [...places.keys()].filter((path) => !first.has(path)).sort();
  const ordered: ThreadPlace[] = [];
  for (const path of [...firstPaths, ...rest]) {
    for (const mark of places.get(path) ?? []) {
      if (mark.key === key) ordered.push({ path, from: mark.from, to: mark.to, name: mark.name, key: mark.key });
    }
  }
  return ordered;
}

/** The place `step` away from `current` (wrapping), or null if alone. */
export function stepPlace(ordered: readonly ThreadPlace[], current: { path: string; from: number }, step: 1 | -1): ThreadPlace | null {
  if (ordered.length < 2) return null;
  let at = ordered.findIndex((place) => place.path === current.path && place.from === current.from);
  if (at === -1) at = step === 1 ? -1 : 0;
  const next = (at + step + ordered.length) % ordered.length;
  return ordered[next] ?? null;
}

/** What deleting a thread leaves behind. */
export type ThreadDeleteLeaves = "text" | "nothing";

/**
 * `source` with every `[&…]` of thread `key` taken out (code left alone).
 * With `keepText`, a thread with its own text (`[&gun|the pistol]`) leaves
 * the text; otherwise it goes too. The spaces before a removed thread go
 * with it, and a line that held nothing else goes, with one blank line
 * around it.
 */
export function removeThread(source: string, key: string, keepText: boolean): string {
  const all = findNoteThreads(source).filter((m) => m.key === key);
  if (all.length === 0) return source;
  const lines = source.split("\n");
  const out: string[] = [];
  let lineStart = 0;
  let k = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const lineEnd = lineStart + line.length;
    const marks: ThreadMark[] = [];
    while (k < all.length && all[k].from < lineEnd + 1) {
      if (all[k].from >= lineStart) marks.push({ ...all[k], from: all[k].from - lineStart, to: all[k].to - lineStart });
      k++;
    }
    const nextStart = lineEnd + 1;
    if (marks.length === 0) {
      out.push(line);
      lineStart = nextStart;
      continue;
    }
    let next = "";
    let at = 0;
    for (const mark of marks) {
      const kept = keepText ? (mark.alias ?? "") : "";
      const before = line.slice(at, mark.from);
      next += kept === "" ? before.replace(/[ \t]+$/u, "") : before + kept;
      at = mark.to;
    }
    next += line.slice(at);
    const lead = /^[ \t]*/u.exec(line)?.[0] ?? "";
    next = lead + next.trimStart();
    if (next.trim() === "") {
      const blankBefore = out.length > 0 && out[out.length - 1]?.trim() === "";
      if (blankBefore && (lines[index + 1] ?? "x").trim() === "") {
        index += 1;
        lineStart = nextStart + (lines[index]?.length ?? 0) + 1;
        continue;
      }
      lineStart = nextStart;
      continue;
    }
    out.push(next);
    lineStart = nextStart;
  }
  return out.join("\n");
}

/** A piece of a thread's text with its Markdown emphasis. */
export interface EmphasisRun { text: string; italic: boolean; bold: boolean }

/**
 * A thread's text in pieces, with Markdown emphasis (*italic*, _italic_,
 * **bold**, __bold__, ***both***) as flags and the marks taken out. A mark
 * without a partner stays as text.
 */
export function emphasisRuns(text: string): EmphasisRun[] {
  const out: EmphasisRun[] = [];
  const push = (t: string, italic: boolean, bold: boolean) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.italic === italic && last.bold === bold) last.text += t;
    else out.push({ text: t, italic, bold });
  };
  const re = /(\*\*\*|___)(?=\S)(.+?)(?<=\S)\1|(\*\*|__)(?=\S)(.+?)(?<=\S)\3|(\*|_)(?=\S)(.+?)(?<=\S)\5/gu;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    push(text.slice(at, m.index), false, false);
    if (m[2] !== undefined) push(m[2], true, true);
    else if (m[4] !== undefined) push(m[4], false, true);
    else push(m[6] ?? "", true, false);
    at = m.index + m[0].length;
  }
  push(text.slice(at), false, false);
  return out;
}
