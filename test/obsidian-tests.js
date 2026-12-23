(async () => {
  const out = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const closeModals = async () => { document.querySelectorAll(".modal-container .mod-cancel").forEach((b) => b.click()); await wait(150); };
  const modalText = () => document.querySelector(".modal.mod-file-rename textarea.rename-textarea");
  // Editor commands (Rename heading) only work in the focused window. With two
  // vaults open, bring this one to the front first.
  const win = require("electron").remote?.getCurrentWindow?.();
  if (win) { win.show(); win.focus(); } else window.focus();
  await wait(300);
  await closeModals();
  await app.plugins.disablePlugin("arvnfig");
  await app.plugins.enablePlugin("arvnfig");

  const body = "---\nstrict-headings: true\n---\nintro\n## Some Heading\nbody line\n\n```\n# not a heading\n```\n";
  const f = app.vault.getAbstractFileByPath("Strict Heading Test.md");
  const original = await app.vault.read(f);
  await app.vault.modify(f, body);
  let leaf = app.workspace.getLeavesOfType("markdown").find((l) => l.view.file === f);
  const opened = !leaf;
  if (!leaf) { leaf = app.workspace.getLeaf("tab"); await leaf.openFile(f, { state: { mode: "source" } }); }
  app.workspace.setActiveLeaf(leaf, { focus: false });
  await wait(700);
  const cm = leaf.view.editor.cm;
  for (let i = 0; i < 30 && cm.state.doc.toString() !== body; i++) await wait(100);
  if (cm.state.doc.toString() !== body) { await app.vault.modify(f, original); return "editor never loaded test content"; }
  const doc = () => cm.state.doc.toString();
  const lineOf = (t) => { for (let i = 1; i <= cm.state.doc.lines; i++) if (cm.state.doc.line(i).text === t) return cm.state.doc.line(i); };
  const ok = (c, name) => out.push(`${c ? "PASS" : "FAIL"} ${name}`);
  // Run some sections only: set window.__arvnOnly to names separated by commas
  // before eval (test/run.ps1 -Only does this). Unset or empty: every section.
  const SECTIONS = ["strict", "tabs", "sync", "push", "panes", "find", "copy", "alias", "layers", "threads", /* "mentions" (paused), */ "projects", "rename", "join", "wrap", "leftoff", "comments", "pane", "folderfind", "margin", "pasteimg", "aliases", "settings"];
  const only = String(window.__arvnOnly ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  window.__arvnOnly = null;
  const unknown = only.filter((x) => !SECTIONS.includes(x));
  if (unknown.length) { await app.vault.modify(f, original); return `ERROR unknown section: ${unknown.join(", ")}. Sections: ${SECTIONS.join(", ")}`; }
  // A section left out of SECTIONS (paused, like mentions) never runs.
  const want = (name) => SECTIONS.includes(name) && (only.length === 0 || only.includes(name));
  out.push(`Sections: ${only.length ? only.join(", ") : "all"}`);
  const savedSettings = { ...app.plugins.plugins.arvnfig.settings.lockedHeadings };
  Object.assign(app.plugins.plugins.arvnfig.settings.lockedHeadings, { vaultWide: false, linkedOnly: false, deleteLinkedOnly: false, openRenameOnEdit: true });

  try {
  if (want("strict")) {
  // 1. Moving the cursor through a heading is normal
  let h = lineOf("## Some Heading");
  cm.dispatch({ selection: { anchor: h.from + 5 } });
  await wait(200);
  ok(!modalText() && cm.state.selection.main.head === h.from + 5, "cursor moves into heading, no box");

  // 2. Typing opens Rename heading prefilled with the edit
  let before = doc();
  cm.dispatch({ changes: { from: h.from + 8, insert: "x" }, selection: { anchor: h.from + 9 }, userEvent: "input.type" });
  await wait(500);
  let ta = modalText();
  ok(doc() === before, "typed char not written to note");
  ok(ta && ta.value === "Some xHeading", `box prefilled: ${ta && JSON.stringify(ta.value)}`);
  ok(ta && ta.selectionStart === 6, `caret after typed char: ${ta && ta.selectionStart}`);
  await closeModals();

  // 3. Fast typing while the box opens keeps every character
  h = lineOf("## Some Heading");
  cm.dispatch({ changes: { from: h.to, insert: "a" }, selection: { anchor: h.to + 1 }, userEvent: "input.type" });
  cm.dispatch({ changes: { from: h.to, insert: "b" }, selection: { anchor: h.to + 1 }, userEvent: "input.type" });
  cm.dispatch({ changes: { from: h.to, insert: "c" }, selection: { anchor: h.to + 1 }, userEvent: "input.type" });
  await wait(500);
  ta = modalText();
  ok(ta && ta.value === "Some Headingabc", `fast typing captured: ${ta && JSON.stringify(ta.value)}`);
  await closeModals();

  // 4. Backspace that merges the next line opens the box with the current text
  h = lineOf("## Some Heading");
  cm.dispatch({ changes: { from: h.to, to: h.to + 1 }, userEvent: "delete.backward" });
  await wait(500);
  ta = modalText();
  ok(doc() === before && ta && ta.value === "Some Heading", `merge blocked, box shows current text: ${ta && JSON.stringify(ta.value)}`);
  await closeModals();

  // 5. Enter at end of heading still makes a new line, no box
  h = lineOf("## Some Heading");
  cm.dispatch({ changes: { from: h.to, insert: "\n" }, selection: { anchor: h.to + 1 }, userEvent: "input.type" });
  await wait(300);
  ok(doc() !== before && !modalText(), "Enter at end of heading allowed, no box");
  cm.dispatch({ changes: { from: h.to, to: h.to + 1 } });

  // 6. Full rename through the box
  h = lineOf("## Some Heading");
  cm.dispatch({ selection: { anchor: 0 } });
  cm.dispatch({ changes: { from: h.to - 7, to: h.to }, userEvent: "delete.cut" });
  await wait(500);
  ta = modalText();
  ok(ta && ta.value === "Some ", `cut prefilled: ${ta && JSON.stringify(ta.value)}`);
  if (ta) { ta.value = "Renamed Heading"; ta.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector(".modal.mod-file-rename button.mod-cta").click(); }
  await wait(800);
  ok(!!lineOf("## Renamed Heading"), "Save renames the heading");

  // 7. Double-click opens the box
  h = lineOf("## Renamed Heading");
  const c = cm.coordsAtPos(h.from + 6);
  cm.contentDOM.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: c.left + 1, clientY: (c.top + c.bottom) / 2 }));
  await wait(500);
  ta = modalText();
  ok(ta && ta.value === "Renamed Heading", "double-click opens box");
  await closeModals();

  // 8. Code block # line edits normally
  const cb = lineOf("# not a heading");
  cm.dispatch({ changes: { from: cb.to, insert: "!" }, userEvent: "input.type" });
  await wait(300);
  ok(!!lineOf("# not a heading!") && !modalText(), "code-block # line editable");

  // 9. Toggle command off -> typing edits heading directly
  cm.dispatch({ selection: { anchor: 0 } });
  app.commands.executeCommandById("arvnfig:toggle-strict-headings");
  await wait(1200);
  ok(!/strict-headings/.test(await app.vault.read(f)), "toggle off removes property");
  h = lineOf("## Renamed Heading");
  cm.dispatch({ changes: { from: h.to, insert: "!" }, userEvent: "input.type" });
  await wait(300);
  ok(!!lineOf("## Renamed Heading!") && !modalText(), "unlocked note edits heading directly");

  // 10. Toggle on again -> locked
  cm.dispatch({ selection: { anchor: 0 } });
  app.commands.executeCommandById("arvnfig:toggle-strict-headings");
  await wait(1200);
  ok(/strict-headings: true/.test(await app.vault.read(f)), "toggle on adds property");
  h = lineOf("## Renamed Heading!");
  before = doc();
  cm.dispatch({ changes: { from: h.to, insert: "?" }, userEvent: "input.type" });
  await wait(500);
  ok(doc() === before && !!modalText(), "locked again after toggle on");
  await closeModals();

  // 11. Typing # at the start changes the level, no box
  h = lineOf("## Renamed Heading!");
  cm.dispatch({ changes: { from: h.from, insert: "#" }, selection: { anchor: h.from + 1 }, userEvent: "input.type" });
  await wait(400);
  ok(!!lineOf("### Renamed Heading!") && !modalText(), "typing # raises level, no box");

  // 12. Still locked after a typed level change (cursor still on the line)
  h = lineOf("### Renamed Heading!");
  before = doc();
  cm.dispatch({ changes: { from: h.to, insert: "z" }, selection: { anchor: h.to + 1 }, userEvent: "input.type" });
  await wait(500);
  ok(doc() === before && !!modalText(), "still locked after typing #");
  await closeModals();

  // 13. Backspacing a # lowers the level, no box
  h = lineOf("### Renamed Heading!");
  cm.dispatch({ changes: { from: h.from + 2, to: h.from + 3 }, selection: { anchor: h.from + 2 }, userEvent: "delete.backward" });
  await wait(400);
  ok(!!lineOf("## Renamed Heading!") && !modalText(), "deleting # lowers level, no box");

  // 14. Set-heading hotkey command, then typing still opens the box
  h = lineOf("## Renamed Heading!");
  cm.dispatch({ selection: { anchor: h.to } });
  cm.focus();
  app.commands.executeCommandById("editor:set-heading-1");
  await wait(400);
  h = lineOf("# Renamed Heading!");
  ok(!!h && !modalText(), "set-heading command changes level");
  if (h) {
    before = doc();
    cm.dispatch({ changes: { from: h.to, insert: "q" }, selection: { anchor: h.to + 1 }, userEvent: "input.type" });
    await wait(500);
    ok(doc() === before && !!modalText(), "still locked after set-heading command");
    await closeModals();
  }

  // 15. Removing the last # (no longer a heading) is still blocked
  h = lineOf("# Renamed Heading!");
  if (h) {
    before = doc();
    cm.dispatch({ changes: { from: h.from, to: h.from + 2 }, userEvent: "delete.backward" });
    await wait(500);
    ok(doc() === before && !!modalText(), "removing heading marker blocked");
    await closeModals();
  }

  // 16. Undo that would change a locked heading's words is blocked, opens the box
  const ed = leaf.view.editor;
  h = lineOf("# Renamed Heading!");
  if (h) {
    await wait(700);
    cm.dispatch({ changes: { from: h.from + 2, to: h.to, insert: "Changed Heading" } });
    await wait(700);
    cm.dispatch({ selection: { anchor: 0 } });
    before = doc();
    ed.undo();
    await wait(500);
    ta = modalText();
    ok(doc() === before && ta && ta.value === "Renamed Heading!", `undo blocked, box prefilled: ${ta && JSON.stringify(ta.value)}`);
    await closeModals();
    // The undo step wasn't used up: undoing again gives the same box
    ed.undo();
    await wait(500);
    ok(doc() === before && !!modalText(), "undo history kept after block");
    await closeModals();
  }

  // 17. Undo of a level change is allowed
  h = lineOf("# Changed Heading");
  if (h) {
    await wait(700);
    cm.dispatch({ changes: { from: h.from, insert: "#" } });
    await wait(700);
    ed.undo();
    await wait(500);
    ok(!!lineOf("# Changed Heading") && !modalText(), "undo of level change allowed");
    // 18. Redo of it too
    ed.redo();
    await wait(500);
    ok(!!lineOf("## Changed Heading") && !modalText(), "redo of level change allowed");
  }

  // 18b. Ctrl+B (toggle bold) on a selection from a body line into a heading:
  // nothing changes and no box opens (a notice explains)
  h = lineOf("## Changed Heading");
  const intro = lineOf("intro");
  if (h && intro) {
    await wait(600);
    before = doc();
    cm.dispatch({ selection: { anchor: intro.from, head: h.from + 6 } });
    cm.focus();
    app.commands.executeCommandById("editor:toggle-bold");
    await wait(500);
    ok(doc() === before && !modalText(), "bold from body into heading: blocked, no box");
    await closeModals();
    // Ctrl+B inside one heading still opens the box with the bold text
    cm.dispatch({ selection: { anchor: h.from + 3, head: h.from + 10 } });
    cm.focus();
    app.commands.executeCommandById("editor:toggle-bold");
    await wait(500);
    ta = modalText();
    ok(doc() === before && ta && ta.value === "**Changed** Heading", `bold inside heading opens box: ${ta && JSON.stringify(ta.value)}`);
    await closeModals();
  } else ok(false, "bold tests: lines not found");

  // 19+. Multi-line deletes that remove headings follow the deleteMode setting
  const st = app.plugins.plugins.arvnfig.settings.lockedHeadings;
  const doc2 = "---\nstrict-headings: true\n---\n# Alpha\ntext\n## Beta\nmore [[#Beta]]\n";
  cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: doc2 }, selection: { anchor: doc2.length } });
  await leaf.view.save();
  await wait(1500);
  const bodyStart = doc2.indexOf("# Alpha");
  const delAll = () => cm.dispatch({ changes: { from: bodyStart, to: cm.state.doc.length }, userEvent: "delete.selection" });
  const confirmBox = () => document.querySelector(".modal.arvnfig-confirm-delete");
  const click = (box, sel) => { const b = box && box.querySelector(sel); if (b) b.click(); };

  st.deleteMode = "ask";
  delAll();
  await wait(500);
  let cbx = confirmBox();
  ok(doc() === doc2 && cbx && /2 strict headings/.test(cbx.textContent) && /1 link points/.test(cbx.textContent), `ask: box lists headings + links: ${cbx && JSON.stringify(cbx.textContent)}`);
  click(cbx, "button.mod-cancel");
  await wait(200);
  ok(doc() === doc2 && !confirmBox(), "ask: Cancel keeps text");
  delAll();
  await wait(500);
  click(confirmBox(), "button.mod-warning");
  await wait(300);
  ok(doc() === doc2.slice(0, bodyStart), "ask: Delete deletes");

  ed.undo();
  await wait(400);
  ok(doc() === doc2 && !confirmBox(), "undo of delete restores, no box");
  ed.redo();
  await wait(500);
  cbx = confirmBox();
  ok(doc() === doc2 && !!cbx, "redo of delete asks first");
  click(cbx, "button.mod-warning");
  await wait(300);
  ok(doc() === doc2.slice(0, bodyStart), "redo confirmed deletes");

  cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: doc2 }, selection: { anchor: doc2.length } });
  await wait(200);
  st.deleteMode = "block";
  delAll();
  await wait(400);
  ok(doc() === doc2 && !confirmBox() && !modalText(), "block: nothing deleted, no box");
  st.deleteMode = "allow";
  delAll();
  await wait(400);
  ok(doc() === doc2.slice(0, bodyStart) && !confirmBox(), "allow: deleted silently");

  // Linked-only settings. Alpha has no links; Beta has [[#Beta]].
  cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: doc2 }, selection: { anchor: doc2.length } });
  await leaf.view.save();
  await wait(1500);
  st.deleteMode = "ask";
  st.deleteLinkedOnly = true;
  const alphaBlock = "# Alpha\ntext\n";
  cm.dispatch({ changes: { from: bodyStart, to: bodyStart + alphaBlock.length }, userEvent: "delete.selection" });
  await wait(400);
  ok(doc() === doc2.replace(alphaBlock, "") && !confirmBox(), "deleteLinkedOnly: unlinked heading deleted without asking");
  cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: doc2 }, selection: { anchor: doc2.length } });
  await wait(200);
  delAll();
  await wait(500);
  cbx = confirmBox();
  ok(doc() === doc2 && cbx && /Delete 1 strict heading\?/.test(cbx.textContent) && /## Beta/.test(cbx.textContent) && !/Alpha/.test(cbx.textContent), `deleteLinkedOnly: box lists only the linked heading: ${cbx && JSON.stringify(cbx.textContent)}`);
  click(cbx, "button.mod-cancel");
  await wait(200);
  st.deleteLinkedOnly = false;

  st.linkedOnly = true;
  let a = lineOf("# Alpha");
  cm.dispatch({ changes: { from: a.to, insert: "!" }, selection: { anchor: a.to + 1 }, userEvent: "input.type" });
  await wait(400);
  ok(!!lineOf("# Alpha!") && !modalText(), "linkedOnly: unlinked heading edits directly, no box");
  cm.dispatch({ selection: { anchor: cm.state.doc.length } });
  await wait(100);
  let b = lineOf("## Beta");
  cm.dispatch({ changes: { from: b.to, insert: "!" }, selection: { anchor: b.to + 1 }, userEvent: "input.type" });
  await wait(500);
  ta = modalText();
  ok(!!lineOf("## Beta") && ta && ta.value === "Beta!", `linkedOnly: linked heading still locked: ${ta && JSON.stringify(ta.value)}`);
  await closeModals();
  st.linkedOnly = false;

  // Find and replace (mass edits)
  const doc3 = "---\nstrict-headings: true\n---\n# Foo heading\nfoo body\n";
  cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: doc3 }, selection: { anchor: doc3.length } });
  await wait(300);
  const replaceAll = (from, to) => {
    const t = cm.state.doc.toString();
    const changes = [];
    for (let i = t.indexOf(from); i >= 0; i = t.indexOf(from, i + 1)) changes.push({ from: i, to: i + from.length, insert: to });
    cm.dispatch({ changes, userEvent: "searchReplace" });
  };
  st.massEditMode = "ask";
  replaceAll("oo", "aa");
  await wait(500);
  cbx = confirmBox();
  ok(doc() === doc3 && cbx && /Find and replace would change 1 strict heading/.test(cbx.textContent) && /# Foo heading/.test(cbx.textContent), `find/replace ask: box shows heading: ${cbx && JSON.stringify(cbx.textContent)}`);
  click(cbx, "button.mod-cancel");
  await wait(200);
  ok(doc() === doc3, "find/replace ask: Cancel keeps text");
  replaceAll("oo", "aa");
  await wait(500);
  click(confirmBox(), "button.mod-warning");
  await wait(300);
  ok(doc() === doc3.replace(/oo/g, "aa"), "find/replace ask: Replace anyway replaces");
  cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: doc3 }, selection: { anchor: doc3.length } });
  await wait(200);
  cm.dispatch({ changes: { from: doc3.indexOf("body"), to: doc3.indexOf("body") + 4, insert: "text" }, userEvent: "searchReplace" });
  await wait(300);
  ok(doc() === doc3.replace("body", "text") && !confirmBox(), "find/replace in body only: allowed, no box");
  cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: doc3 }, selection: { anchor: doc3.length } });
  st.massEditMode = "block";
  replaceAll("oo", "aa");
  await wait(400);
  ok(doc() === doc3 && !confirmBox(), "find/replace block: nothing replaced");

  // Obsidian's real Replace all button
  st.massEditMode = "ask";
  app.commands.executeCommandById("editor:open-search-replace");
  await wait(500);
  const sInputs = [...leaf.view.containerEl.querySelectorAll(".document-search-container input")];
  if (sInputs.length >= 2) {
    sInputs[0].value = "foo"; sInputs[0].dispatchEvent(new Event("input", { bubbles: true }));
    sInputs[1].value = "bar"; sInputs[1].dispatchEvent(new Event("input", { bubbles: true }));
    await wait(300);
    [...leaf.view.containerEl.querySelectorAll(".document-search-container button, .document-search-container .document-search-button")].find((b) => /^Replace all/.test(b.textContent || b.getAttribute("aria-label") || ""))?.click();
    await wait(500);
    ok(doc() === doc3 && !!confirmBox(), "real Replace all: held, box opens");
    click(confirmBox(), "button.mod-cancel");
    await wait(200);
  } else ok(false, "real Replace all: search bar not found");
  leaf.view.containerEl.querySelector(".document-search-close-button")?.click();
  await wait(200);

  // A listed plugin's editor.setValue (stack shows plugin:<id>)
  st.massEditPlugins = "fake-replacer";
  const fakePlugin = eval("(function (ed, v) { ed.setValue(v); })\n//# sourceURL=plugin:fake-replacer");
  fakePlugin(leaf.view.editor, doc3.replace(/oo/g, "aa"));
  await wait(500);
  ok(doc() === doc3 && /fake-replacer would change 1 strict heading/.test(confirmBox()?.textContent ?? ""), `listed plugin: held, box opens: ${JSON.stringify(confirmBox()?.textContent)}`);
  click(confirmBox(), "button.mod-cancel");
  await wait(200);
  st.massEditPlugins = "";
  fakePlugin(leaf.view.editor, doc3.replace(/oo/g, "aa"));
  await wait(300);
  ok(doc() === doc3.replace(/oo/g, "aa") && !confirmBox(), "unlisted plugin: allowed");

  // Heading-path link suggestions
  const doc4 = "---\nstrict-headings: true\n---\n# Act 1\n## Part 2\n### My heading 3\n# Act 2\n## Part 2\n### My heading 3\n\n";
  cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: doc4 }, selection: { anchor: doc4.length } });
  await leaf.view.save();
  await wait(1500);
  // Other plugins (e.g. Scribidian) may also put a suggester at the front; ours
  // only has to come before Obsidian's own link suggester, which is last-registered core.
  const suggests = app.workspace.editorSuggest.suggests;
  const sugg = suggests.find((s) => typeof s.find === "function" && "target" in s);
  const coreLink = suggests.findIndex((s) => s !== sugg && /\[\[/.test(String(s.onTrigger)));
  ok(sugg && (coreLink < 0 || suggests.indexOf(sugg) < coreLink), "path suggester ahead of Obsidian's link suggester");
  const typed = "[[#act 1 part 2 heading 3";
  cm.dispatch({ changes: { from: doc4.length, insert: typed }, selection: { anchor: doc4.length + typed.length }, userEvent: "input.type" });
  await wait(600);
  const titles = [...document.querySelectorAll(".suggestion-container .suggestion-title")].map((e) => e.textContent);
  const notes = [...document.querySelectorAll(".suggestion-container .suggestion-note")].map((e) => e.textContent);
  ok(titles.length === 1 && titles[0] === "My heading 3" && notes[0] === "Act 1 › Part 2", `path suggestion shown: ${JSON.stringify(titles)} ${JSON.stringify(notes)}`);
  if (sugg.isOpen) sugg.suggestions.useSelectedItem(new KeyboardEvent("keydown"));
  await wait(300);
  const lastLine = cm.state.doc.line(cm.state.doc.lines).text;
  ok(lastLine === "[[#Act 1#Part 2#My heading 3]]", `duplicate heading gets full path: ${JSON.stringify(lastLine)}`);
  sugg.close();
  const trig = (text) => sugg.onTrigger({ line: 0, ch: text.length }, { getLine: () => text }, f);
  ok(trig("[[#act") === null, "one word: left to Obsidian's suggestions");
  ok(trig("[[Strict Heading Test#act 2 heading") !== null, "[[Note# form triggers");
  ok(trig("[[#zzz qqq") === null, "no match: left to Obsidian's suggestions");

  }
  // --- Close tabs to the right / left (only the active tab's group; pinned stay) ---
  if (want("tabs")) {
    const ws = app.workspace;
    const groupA = ws.getLeaf("split").parent; // a new tab group, so the user's tabs are untouched
    const a = [groupA.children[0]];
    for (let i = 1; i < 6; i++) a.push(ws.createLeafInParent(groupA, i));
    const groupB = ws.createLeafBySplit(a[0]).parent;
    const b = [groupB.children[0], ws.createLeafInParent(groupB, 1)];
    for (const l of [...a, ...b]) await l.setViewState({ type: "empty" });
    a[4].setPinned(true); // a[0..5], pinned a[4]
    const alive = (l) => l.parent != null && l.parent.children.includes(l);
    try {
      ws.setActiveLeaf(a[2], { focus: true });
      await wait(200);
      ok(app.commands.executeCommandById("arvnfig:close-tabs-to-the-right"), "close right: command runs");
      await wait(200);
      ok(alive(a[2]) && !alive(a[3]) && alive(a[4]) && !alive(a[5]), "close right: right tabs closed, pinned kept");
      ok(alive(a[0]) && alive(a[1]), "close right: left tabs kept");
      ok(alive(b[0]) && alive(b[1]), "close right: other tab group untouched");
      ok(ws.getMostRecentLeaf(ws.rootSplit) === a[2], "close right: active tab stays active");
      app.commands.executeCommandById("arvnfig:close-tabs-to-the-left");
      await wait(200);
      ok(!alive(a[0]) && !alive(a[1]) && alive(a[2]) && alive(a[4]), "close left: left tabs closed");
      ok(alive(b[0]) && alive(b[1]), "close left: other tab group untouched");
      // Nothing left to close on the left: the command is unavailable.
      ok(!app.commands.findCommand("arvnfig:close-tabs-to-the-left").checkCallback(true), "close left: unavailable when nothing to close");

      // A pop-out window: only its tabs close, not the main window's.
      const pop = ws.openPopoutLeaf();
      await pop.setViewState({ type: "empty" });
      const popGroup = pop.parent;
      const popTabs = [pop, ws.createLeafInParent(popGroup, 1), ws.createLeafInParent(popGroup, 2)];
      for (const l of popTabs.slice(1)) await l.setViewState({ type: "empty" });
      await wait(400);
      ws.setActiveLeaf(popTabs[0], { focus: true });
      await wait(200);
      const mainBefore = [a[2], a[4], b[0], b[1]].filter(alive).length;
      app.commands.executeCommandById("arvnfig:close-tabs-to-the-right");
      await wait(300);
      ok(alive(popTabs[0]) && !alive(popTabs[1]) && !alive(popTabs[2]), "close right: works in a pop-out window");
      ok([a[2], a[4], b[0], b[1]].filter(alive).length === mainBefore, "close right: a pop-out window leaves the main window's tabs alone");
      if (alive(popTabs[0])) popTabs[0].detach();
      await wait(300);
    } finally {
      a[4].setPinned(false);
      for (const l of [...a, ...b]) if (alive(l)) l.detach();
      if (leaf.parent) ws.setActiveLeaf(leaf, { focus: true });
    }
  }

  // --- Sync pane position (other panes on the same note jump to the focused one) ---
  if (want("sync")) {
    const ws = app.workspace;
    const path = "Sync Pane Test.md";
    const body = Array.from({ length: 12000 }, (_, i) => `Line ${i + 1} of the sync pane test.`).join("\n");
    const old = app.vault.getAbstractFileByPath(path);
    if (old) await app.vault.delete(old);
    const sf = await app.vault.create(path, body);
    const p1 = ws.getLeaf("split");
    const p2 = ws.createLeafBySplit(p1);
    const p3 = ws.createLeafBySplit(p2, "horizontal");
    const other = ws.createLeafBySplit(p3); // a different note: must not move
    const panes = [p1, p2, p3, other];
    const near = (a, b) => Math.abs(a - b) < 1.5;
    try {
      await p1.openFile(sf, { state: { mode: "source" } });
      await p2.openFile(sf, { state: { mode: "source" } });
      await p3.openFile(sf, { state: { mode: "preview" } });
      await other.openFile(f, { state: { mode: "source" } });
      await wait(500);
      p1.view.setEphemeralState({ scroll: 4, cursor: { from: { line: 5, ch: 2 }, to: { line: 5, ch: 2 } } });
      p2.view.setEphemeralState({ scroll: 999, cursor: { from: { line: 1000, ch: 0 }, to: { line: 1000, ch: 0 } } });
      p3.view.setEphemeralState({ scroll: 9999 });
      await wait(500);
      const otherBefore = other.view.getEphemeralState();
      // Focus pane 2 (line ~1000) and sync: panes 1 and 3 jump there.
      ws.setActiveLeaf(p2, { focus: true });
      await wait(200);
      const src = p2.view.getEphemeralState();
      ok(app.commands.executeCommandById("arvnfig:sync-pane-position"), "sync panes: command runs");
      await wait(800);
      const s1 = p1.view.getEphemeralState(), s3 = p3.view.getEphemeralState();
      ok(near(s1.scroll, src.scroll), `sync panes: edit pane scrolled to source (${s1.scroll} vs ${src.scroll})`);
      ok(s1.cursor && s1.cursor.from.line === src.cursor.from.line, `sync panes: edit pane cursor moved (${JSON.stringify(s1.cursor)})`);
      ok(near(s3.scroll, src.scroll), `sync panes: reading pane scrolled to source (${s3.scroll} vs ${src.scroll})`);
      ok(near(p2.view.getEphemeralState().scroll, src.scroll), "sync panes: source pane unchanged");
      ok(ws.getMostRecentLeaf(ws.rootSplit) === p2, "sync panes: source pane stays focused");
      ok(near(other.view.getEphemeralState().scroll ?? 0, otherBefore.scroll ?? 0), "sync panes: pane on another note untouched");
      // Focus the reading pane after moving it to the end: sync works from reading view too.
      p3.view.setEphemeralState({ scroll: 11500 });
      await wait(400);
      ws.setActiveLeaf(p3, { focus: true });
      await wait(200);
      const src3 = p3.view.getEphemeralState();
      app.commands.executeCommandById("arvnfig:sync-pane-position");
      await wait(800);
      ok(near(p1.view.getEphemeralState().scroll, src3.scroll) && near(p2.view.getEphemeralState().scroll, src3.scroll),
        `sync panes: from reading view (${p1.view.getEphemeralState().scroll}, ${p2.view.getEphemeralState().scroll} vs ${src3.scroll})`);
      // Only one pane on the note: the command is unavailable.
      p2.detach(); p3.detach();
      ws.setActiveLeaf(p1, { focus: true });
      await wait(200);
      ok(!app.commands.findCommand("arvnfig:sync-pane-position").checkCallback(true), "sync panes: unavailable with one pane on the note");
    } finally {
      for (const l of panes) if (l.parent) l.detach();
      await app.vault.delete(sf);
      if (leaf.parent) ws.setActiveLeaf(leaf, { focus: true });
    }
  }

  // --- Push text to the bottom of this note / another note ---
  if (want("push")) {
    const ws = app.workspace;
    const HERE = "arvnfig:push-to-bottom-of-this-note", THERE = "arvnfig:push-to-bottom-of-another-note";
    const make = async (path, text) => {
      const old = app.vault.getAbstractFileByPath(path);
      if (old) await app.vault.delete(old);
      return app.vault.create(path, text);
    };
    const src = await make("Push Test Source.md", "x");
    const dst = await make("Push Test Target.md", "target");
    const pl = ws.getLeaf("split");
    let tl = null;
    const lh = app.plugins.plugins.arvnfig.settings.lockedHeadings;
    const all = app.plugins.plugins.arvnfig.settings;
    const savedUpdate = all.updatePushedLinks;
    const extra = [];
    all.updatePushedLinks = false; // the first strict tests cover the setting off
    try {
      await pl.openFile(src, { state: { mode: "source" } });
      ws.setActiveLeaf(pl, { focus: true });
      await wait(500);
      const pcm = pl.view.editor.cm;
      const text = () => pcm.state.doc.toString();
      const J = JSON.stringify;
      // Set the note's text and select `sel` (a string in it), or put the cursor at `sel` if caret.
      const setup = (body, sel, caret = false) => {
        pcm.dispatch({ changes: { from: 0, to: pcm.state.doc.length, insert: body } });
        const at = body.indexOf(sel);
        pcm.dispatch({ selection: caret ? { anchor: at } : { anchor: at, head: at + sel.length } });
        pcm.focus();
      };
      const here = async () => { app.commands.executeCommandById(HERE); await wait(150); };
      const confirmBox = () => document.querySelector(".arvnfig-confirm-delete");
      const pick = async (name) => {
        app.commands.executeCommandById(THERE);
        await wait(400);
        const input = document.querySelector(".prompt input");
        if (!input) return false;
        input.value = name;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await wait(400);
        const item = document.querySelector(".prompt .suggestion-item");
        if (!item) return false;
        item.click();
        await wait(700);
        return true;
      };

      setup("one\ntwo\nthree", "one");
      await here();
      ok(text() === "two\nthree\none", `push here: whole line, no empty line left: ${J(text())}`);
      pl.view.editor.undo();
      ok(text() === "one\ntwo\nthree", `push here: one undo restores it: ${J(text())}`);
      setup("one\ntwo\nthree\n", "two", true);
      await here();
      ok(text() === "one\nthree\ntwo\n", `push here: no selection moves the current line: ${J(text())}`);
      setup("say hello now\nend", "hello ");
      await here();
      ok(text() === "say now\nend\nhello ", `push here: part of a line: ${J(text())}`);
      setup("a\nb\nc\nd", "a\nb\n");
      await here();
      ok(text() === "c\nd\na\nb", `push here: selection ending in a line break: ${J(text())}`);
      setup("a\nlast", "last");
      await here();
      ok(text() === "a\nlast", `push here: already at the bottom: ${J(text())}`);
      setup("---\nk: v\n---\na\nb", "---\nk: v\n---\na");
      await here();
      ok(text() === "---\nk: v\n---\nb\na", `push here: properties stay put: ${J(text())}`);
      // Source mode only: Live Preview moves the cursor out of the hidden properties.
      const setSource = async (source) => {
        await pl.setViewState({ type: "markdown", state: { file: src.path, mode: "source", source } });
        await wait(400);
      };
      await setSource(true);
      setup("---\nk: v\n---\na\nb", "k: v", true);
      ok(pcm.state.selection.main.head === 4, "push here: (setup) cursor is in the properties");
      await here();
      ok(text() === "---\nk: v\n---\na\nb", "push here: cursor in properties does nothing");
      await setSource(false);

      // Another note, not open: text added on its own line, then removed here.
      setup("keep\nmove me\nkeep 2", "move me");
      ok(await pick("Push Test Target"), "push there: note picker opens");
      ok(text() === "keep\nkeep 2", `push there: removed from source: ${J(text())}`);
      let got = await app.vault.read(dst);
      ok(got === "target\nmove me", `push there: added to target: ${J(got)}`);

      // Another note, open with unsaved typing: nothing lost.
      tl = ws.createLeafBySplit(pl);
      await tl.openFile(dst, { state: { mode: "source" } });
      await wait(400);
      const tcm = tl.view.editor.cm;
      tcm.dispatch({ changes: { from: tcm.state.doc.length, insert: " unsaved" }, userEvent: "input.type" });
      ws.setActiveLeaf(pl, { focus: true });
      setup("keep\nsecond", "second");
      await pick("Push Test Target");
      await wait(2500);
      got = await app.vault.read(dst);
      ok(got === "target\nmove me unsaved\nsecond", `push there: open target keeps unsaved typing: ${J(got)}`);
      ok(tcm.state.doc.toString() === got, `push there: open target shows it: ${J(tcm.state.doc.toString())}`);
      app.commands.executeCommandById(THERE);
      await wait(400);
      const first = document.querySelector(".prompt .suggestion-item")?.textContent;
      const listed = [...document.querySelectorAll(".prompt .suggestion-item")].map((e) => e.textContent);
      ok(first === "Push Test Target" && !listed.includes("Push Test Source"), `push there: last target first, current note not listed: ${J(first)}`);
      document.querySelector(".modal-bg")?.click();
      await wait(300);

      // Strict headings.
      const strict = "---\nstrict-headings: true\n---\n## Head\nbody\nend";
      const before = await app.vault.read(dst);
      Object.assign(lh, { linkedOnly: false, deleteLinkedOnly: false, deleteMode: "ask" });
      setup(strict, "## Head\nbody");
      await pl.view.save();
      for (let i = 0; i < 30 && !app.metadataCache.getFileCache(src)?.frontmatter?.["strict-headings"]; i++) await wait(100);
      await here();
      ok(!confirmBox() && text().endsWith("---\nend\n## Head\nbody"), `push here, strict: whole heading moves without asking: ${J(text())}`);
      setup(strict, "ad\nbody");
      await here();
      ok(confirmBox() && text() === strict, "push here, strict: part of a heading asks first");
      await closeModals();
      ok(text() === strict, "push here, strict: cancel changes nothing");
      setup(strict, "## Head\nbody");
      await pick("Push Test Target");
      ok(confirmBox() && text() === strict && (await app.vault.read(dst)) === before, "push there, strict: asks before touching either note");
      await closeModals();
      ok(text() === strict && (await app.vault.read(dst)) === before, "push there, strict: cancel changes neither note");
      lh.deleteMode = "block";
      setup(strict, "## Head\nbody");
      await pick("Push Test Target");
      ok(!confirmBox() && text() === strict && (await app.vault.read(dst)) === before, "push there, strict: block changes neither note");
      Object.assign(lh, { deleteMode: "ask", linkedOnly: true, deleteLinkedOnly: true });
      setup(strict, "## Head\nbody");
      await pick("Push Test Target");
      got = await app.vault.read(dst);
      ok(!confirmBox() && text() === "---\nstrict-headings: true\n---\nend" && got === before + "\n## Head\nbody", `push there, strict: unlinked heading moves under linked-only: ${J(got)}`);
      Object.assign(lh, { linkedOnly: false, deleteLinkedOnly: false });
      setup(strict, "## Head\nbody");
      await pick("Push Test Target");
      document.querySelector(".arvnfig-confirm-delete .mod-warning")?.click();
      await wait(700);
      const got2 = await app.vault.read(dst);
      ok(text() === "---\nstrict-headings: true\n---\nend" && got2 === got + "\n## Head\nbody", `push there, strict: "Push anyway" moves it: ${J(got2)}`);

      // --- Undo and redo of a push to another note say what they leave behind ---
      const notices = () => [...document.querySelectorAll(".notice")].map((e) => e.textContent);
      const clearNotices = () => document.querySelectorAll(".notice").forEach((e) => e.remove());
      const ed = pl.view.editor;
      tl.detach(); tl = null;
      pcm.focus();
      setup("keep\nundo me\nkeep 2", "undo me");
      pcm.dispatch({ changes: { from: 0, insert: "T" }, userEvent: "input.type" }); // typing right before the push
      pcm.dispatch({ selection: { anchor: text().indexOf("undo me"), head: text().indexOf("undo me") + 7 } });
      await pick("Push Test Target");
      ok(text() === "Tkeep\nkeep 2", `push undo: (setup) pushed: ${J(text())}`);
      pcm.dispatch({ changes: { from: text().length, insert: " later" }, userEvent: "input.type" });
      clearNotices();
      ed.undo();
      await wait(100);
      ok(text() === "Tkeep\nkeep 2" && !notices().some((n) => /^Undo/.test(n)), `push undo: undoing later typing says nothing: ${J(text())} ${J(notices())}`);
      ed.undo();
      await wait(100);
      ok(text() === "Tkeep\nundo me\nkeep 2", `push undo: undoes only the push: ${J(text())}`);
      ok(notices().some((n) => n.startsWith("Undo brought the text back here") && n.includes("Push Test Target") && !n.includes("link")), `push undo: warns about the copy: ${J(notices())}`);
      ok((await app.vault.read(dst)).endsWith("\nundo me"), "push undo: the copy is indeed still there");
      clearNotices();
      ed.redo();
      await wait(100);
      ok(text() === "Tkeep\nkeep 2" && notices().some((n) => n.startsWith("Redo removed the text here again")), `push redo: warns too: ${J(notices())}`);
      clearNotices();
      ed.undo();
      await wait(100);
      ok(notices().filter((n) => n.startsWith("Undo brought")).length === 1, "push undo: warns again after a redo");
      clearNotices();
      setup("one\ntwo", "one");
      await here();
      clearNotices();
      ed.undo();
      await wait(100);
      ok(text() === "one\ntwo" && !notices().some((n) => /^Undo/.test(n)), "push undo: none for a push within the note");

      // --- Links to pushed headings are updated (strict notes) ---
      const S = "Push Test Source", T = "Push Test Target";
      const FM = "---\nstrict-headings: true\n---\n";
      const oth = await make("Push Test Other.md", "x");
      extra.push(oth);
      const read = (f) => app.vault.read(f);
      // Put text in the notes, wait for the link index, then select `sel` in the source.
      const stage = async (srcText, sel, dstText, othText) => {
        await app.vault.modify(dst, dstText);
        await app.vault.modify(oth, othText);
        setup(srcText, sel);
        await pl.view.save();
        await wait(900);
        clearNotices();
      };
      const othText = `---\nrel: "[[${S}#Moved one]]"\n---\nü [[${S}#Moved one|alias]] ![[${S}#Moved one]] [md](Push%20Test%20Source.md#Moved%20one) [[${S}#Stays]] [[${S}]]\n\n| t |\n| --- |\n| [[${S}#Moved one\\|cell]] |\n\n\`\`\`\n[[${S}#Moved one]]\n\`\`\`\n`;
      const moved = `## Moved: one\nin [[#Moved one|self]] and [[${S}#Moved one]]`;
      const srcText = `${FM}See [[#Moved one]] and [[#Stays]].\n## Stays\nx\n${moved}`;
      Object.assign(lh, { linkedOnly: true, deleteLinkedOnly: true, deleteMode: "ask" });

      await stage(srcText, moved, "target\n", othText);
      await pick(T);
      ok(confirmBox() && text() === srcText, "push links: setting off asks, even for a heading with punctuation (\"Moved: one\")");
      await closeModals();

      all.updatePushedLinks = true;
      await stage(srcText, moved, `target [[${S}#Moved one]]\n`, othText);
      await pick(T);
      await wait(700);
      ok(!confirmBox(), "push links: no question when every link can be updated");
      ok(text() === `${FM}See [[${T}#Moved one]] and [[#Stays]].\n## Stays\nx\n`.replace(/\n$/, ""), `push links: source note: ${J(text())}`);
      let g = await read(dst);
      ok(g === `target [[#Moved one]]\n## Moved: one\nin [[#Moved one|self]] and [[#Moved one]]\n`, `push links: target note and pushed text: ${J(g)}`);
      g = await read(oth);
      const wantOther = othText.split("\`\`\`")[0].split("```")[0]
        .split(`${S}#Moved one`).join(`${T}#Moved one`)
        .replace("Push%20Test%20Source.md#Moved", "Push%20Test%20Target.md#Moved") + othText.slice(othText.indexOf("```"));
      ok(g === wantOther, `push links: links, embeds, properties, tables; not code or other headings: ${J(g)}`);
      ok(notices().some((n) => /Updated 8 links/.test(n)), `push links: notice counts them: ${J(notices())}`);
      clearNotices();
      ed.undo();
      await wait(150);
      ok(text() === srcText, `push links: undo restores the source, links too: ${J(text())}`);
      ok(notices().some((n) => n.startsWith("Undo brought") && /6 links in other notes still point to Push Test Target/.test(n)), `push links: undo warns about the links: ${J(notices())}`);

      // Same heading name already in the target: links would lead to the wrong one.
      await stage(srcText, moved, "## Moved: one\nalready here\n", othText);
      const dup = await read(dst);
      await pick(T);
      ok(confirmBox() && /links point/.test(confirmBox().textContent), `push links: name already in target asks: ${J(confirmBox()?.textContent)}`);
      await closeModals();
      ok(text() === srcText && (await read(dst)) === dup && (await read(oth)) === othText, "push links: cancel changes no note");
      await pick(T);
      document.querySelector(".arvnfig-confirm-delete .mod-warning")?.click();
      await wait(1000);
      ok((await read(dst)).startsWith(dup + "## Moved: one") && (await read(oth)) === othText, `push links: "Push anyway" doesn't redirect links to the wrong heading: ${J(await read(oth))}`);

      // Block still blocks.
      lh.deleteMode = "block";
      await stage(srcText, moved, "target\n", othText);
      await pick(T);
      ok(!confirmBox() && text() === srcText && (await read(dst)) === "target\n" && (await read(oth)) === othText, "push links: block changes no note");
      lh.deleteMode = "ask";

      // Two headings with the same name in the source: only links to the moved one change.
      const two = `${FM}# A\n## Dup\na\n# B\n## Dup\nb`;
      await stage(two, "# B\n## Dup\nb", "target\n", `[[${S}#Dup]] [[${S}#A#Dup]] [[${S}#B#Dup]] [[${S}#B]]\n`);
      await pick(T);
      await wait(700);
      g = await read(oth);
      ok(!confirmBox() && g === `[[${S}#Dup]] [[${S}#A#Dup]] [[${T}#B#Dup]] [[${T}#B]]\n`, `push links: duplicate names, only the moved heading's links: ${J(g)}`);

      // Moving a subheading without its parents: the parent part of the link is dropped.
      await stage(`${FM}# A\n## Sub\nb`, "## Sub\nb", "target\n", `[[${S}#A#Sub]]\n`);
      await pick(T);
      await wait(700);
      g = await read(oth);
      ok(g === `[[${T}#Sub]]\n`, `push links: parent heading left behind: ${J(g)}`);

      // Unsaved typing in another note that has links: kept, and links still right.
      await stage(`${FM}x\n## Solo\nb`, "## Solo\nb", "target\n", `[[${S}#Solo]]\n`);
      tl = ws.createLeafBySplit(pl);
      await tl.openFile(oth, { state: { mode: "source" } });
      await wait(400);
      ws.setActiveLeaf(pl, { focus: true });
      pcm.focus();
      tl.view.editor.cm.dispatch({ changes: { from: 0, insert: `new [[${S}#Solo|n]] ` }, userEvent: "input.type" });
      await pick(T);
      await wait(1500);
      g = await read(oth);
      ok(g === `new [[${T}#Solo|n]] [[${T}#Solo]]\n`, `push links: unsaved typing in a linking note: ${J(g)}`);
      ok(tl.view.editor.cm.state.doc.toString() === g, `push links: its open editor shows the update: ${J(tl.view.editor.cm.state.doc.toString())}`);

      // Not a strict note: links are left alone.
      tl.detach(); tl = null;
      await stage("x\n## Solo\nb", "## Solo\nb", "target\n", `[[${S}#Solo]]\n`);
      await pick(T);
      await wait(500);
      ok(text() === "x" && (await read(oth)) === `[[${S}#Solo]]\n`, "push links: a note without strict headings isn't affected");
    } finally {
      await closeModals();
      all.updatePushedLinks = savedUpdate;
      if (tl?.parent) tl.detach();
      if (pl.parent) pl.detach();
      await wait(300);
      await app.vault.delete(src);
      await app.vault.delete(dst);
      for (const x of extra) await app.vault.delete(x);
      if (leaf.parent) ws.setActiveLeaf(leaf, { focus: true });
    }
  }

  // --- Even out panes ---
  if (want("panes")) {
    const ws = app.workspace;
    const EVEN = "arvnfig:even-out-panes";
    const size = (n, side) => n.containerEl.getBoundingClientRect()[side];
    const even = (nodes, side) => { const s = nodes.map((n) => size(n, side)); return Math.max(...s) - Math.min(...s) < 3; };
    const uneven = (nodes) => nodes.forEach((n, i) => n.setDimension(i === 0 ? 70 : 30 / (nodes.length - 1)));
    const before = ws.rootSplit.children.map((n) => [n, n.dimension]);
    const made = [];
    let pop = null;
    const sides = [ws.leftSplit, ws.rightSplit];
    const wasCollapsed = sides.map((s) => s.collapsed);
    const setSides = async (left, right) => {
      for (const [s, open] of [[ws.leftSplit, left], [ws.rightSplit, right]]) {
        if (open && s.collapsed) s.expand();
        if (!open && !s.collapsed) s.collapse();
      }
      await wait(700);
    };
    // Right edge of each column but the last: where the dividers are.
    const dividers = (nodes) => nodes.slice(0, -1).map((n) => n.containerEl.getBoundingClientRect().right);
    const spaced = (nodes, from, to) =>
      dividers(nodes).every((x, i) => Math.abs(x - (from + ((i + 1) * (to - from)) / nodes.length)) < 2);
    try {
      await setSides(false, false);
      // Mixed: columns, one of them split into rows. Widths even out, heights stay.
      const c = ws.getLeaf("split");
      made.push(c);
      const below = ws.createLeafBySplit(c, "horizontal");
      made.push(below);
      const rows = below.parent.parent;
      ws.setActiveLeaf(c, { focus: true });
      await wait(300);
      const cols = rows.parent;
      ok(rows.direction === "horizontal" && cols.direction === "vertical", `even panes: (setup) rows inside columns: ${rows.direction} in ${cols.direction}`);
      uneven(cols.children);
      uneven(rows.children);
      await wait(300);
      const h0 = size(rows.children[0], "height");
      ok(!even(cols.children, "width") && !even(rows.children, "height"), "even panes: (setup) sizes are uneven");
      const sidebar = size(ws.leftSplit, "width");
      const whole = ws.containerEl.getBoundingClientRect();
      const paneArea = () => ws.rootSplit.containerEl.getBoundingClientRect();
      ok(paneArea().left - whole.left > 20, `even panes: (setup) ribbon is showing: ${Math.round(paneArea().left - whole.left)}px`);
      ok(app.commands.executeCommandById(EVEN), "even panes: command runs");
      await wait(400);
      ok(spaced(cols.children, whole.left, whole.right), `even panes, mixed: dividers even across the window, ribbon included: ${JSON.stringify(dividers(cols.children).map(Math.round))} of ${Math.round(whole.width)}`);
      ok(Math.abs(size(rows.children[0], "height") - h0) < 3 && !even(rows.children, "height"), "even panes, mixed: row heights unchanged");
      ok(size(ws.leftSplit, "width") === sidebar, "even panes: sidebar unchanged");
      const saved = cols.children.map((n) => n.serialize().dimension);
      ok(cols.children.every((n, i) => Math.abs(saved[i] - (100 * size(n, "width")) / paneArea().width) < 0.5), `even panes: Obsidian saves these sizes: ${JSON.stringify(saved.map((d) => Math.round(d)))}`);
      const first = dividers(cols.children);
      app.commands.executeCommandById(EVEN);
      await wait(300);
      ok(dividers(cols.children).every((x, i) => Math.abs(x - first[i]) < 1), "even panes: running it again changes nothing");

      // Columns inside the leftmost column: even within that column, ribbon included.
      const firstTabs = cols.children[0];
      const inner1 = ws.createLeafBySplit(firstTabs.children[0], "horizontal");
      const inner2 = ws.createLeafBySplit(inner1, "vertical");
      made.push(inner2, inner1);
      ws.setActiveLeaf(c, { focus: true });
      await wait(300);
      const nested = inner1.parent.parent;
      uneven(cols.children);
      uneven(nested.children);
      app.commands.executeCommandById(EVEN);
      await wait(400);
      ok(nested.direction === "vertical" && nested !== cols && spaced(nested.children, whole.left, dividers(cols.children)[0]) && spaced(cols.children, whole.left, whole.right),
        `even panes, nested: ${JSON.stringify(dividers(nested.children).map(Math.round))} in ${JSON.stringify(dividers(cols.children).map(Math.round))}`);
      inner2.detach();
      inner1.detach();
      await wait(300);

      // Right sidebar open: even between the window's left edge and the sidebar.
      await setSides(false, true);
      uneven(cols.children);
      app.commands.executeCommandById(EVEN);
      await wait(400);
      ok(paneArea().right < whole.right - 50 && spaced(cols.children, whole.left, paneArea().right), `even panes, right sidebar open: ${JSON.stringify(dividers(cols.children).map(Math.round))} up to ${Math.round(paneArea().right)}`);
      // Left sidebar open: the ribbon isn't next to the panes, so they're equal.
      await setSides(true, false);
      uneven(cols.children);
      app.commands.executeCommandById(EVEN);
      await wait(400);
      ok(size(ws.leftSplit, "width") > 50 && even(cols.children, "width"), `even panes, left sidebar open: equal panes: ${JSON.stringify(cols.children.map((n) => Math.round(size(n, "width"))))}`);
      await setSides(false, false);

      // Exactly two columns: the divider is in the center of the window. Closing
      // the test panes leaves Dev's own columns; only check if there are two.
      below.detach();
      c.detach();
      await wait(400);
      if (ws.rootSplit.direction === "vertical" && ws.rootSplit.children.length === 2) {
        ws.setActiveLeaf(leaf, { focus: true });
        uneven(ws.rootSplit.children);
        await wait(200);
        app.commands.executeCommandById(EVEN);
        await wait(400);
        const x = dividers(ws.rootSplit.children)[0];
        ok(Math.abs(x - (whole.left + whole.right) / 2) < 2, `even panes, two columns: divider in the center of the window: ${x.toFixed(1)} of ${whole.width.toFixed(1)}`);
      } else {
        out.push(`SKIP even panes, two columns: Dev has ${ws.rootSplit.children.length} (${ws.rootSplit.direction})`);
      }

      // Only stacked panes (a pop-out window): heights even out; the main window stays.
      const main = ws.rootSplit.children;
      uneven(main);
      const p1 = ws.openPopoutLeaf();
      pop = p1;
      await p1.setViewState({ type: "empty" });
      await wait(800);
      ws.setActiveLeaf(p1, { focus: true });
      ok(!app.commands.findCommand(EVEN).checkCallback(true), "even panes: unavailable with one pane in the window");
      const p2 = ws.createLeafBySplit(p1, "horizontal");
      const p3 = ws.createLeafBySplit(p2, "horizontal");
      made.push(p2, p3);
      ws.setActiveLeaf(p1, { focus: true });
      await wait(400);
      const stack = p1.parent.parent;
      ok(stack.direction === "horizontal" && stack.children.length === 3, `even panes: (setup) three stacked: ${stack.direction} ${stack.children.length}`);
      uneven(stack.children);
      await wait(300);
      ok(!even(stack.children, "height"), "even panes: (setup) stacked heights are uneven");
      app.commands.executeCommandById(EVEN);
      await wait(400);
      ok(even(stack.children, "height"), `even panes, stacked: equal heights: ${JSON.stringify(stack.children.map((n) => Math.round(size(n, "height"))))}`);
      ok(main[0].dimension === 70, "even panes: other windows unchanged");
    } finally {
      for (const l of [...made, pop]) if (l?.parent) l.detach();
      await wait(300);
      for (const [i, s] of sides.entries()) if (s.collapsed !== wasCollapsed[i]) { if (wasCollapsed[i]) s.collapse(); else s.expand(); }
      for (const [n, d] of before) if (ws.rootSplit.children.includes(n)) n.setDimension(d ?? null);
      ws.requestSaveLayout();
      if (leaf.parent) ws.setActiveLeaf(leaf, { focus: true });
    }
  }

  // Find bar options, on Obsidian's own find and replace bar.
  if (want("find")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const savedOptions = { ...plugin().settings.findOptions };
    const savedOn = plugin().settings.findBarOptions;
    const setAll = (o = {}) => Object.assign(plugin().settings.findOptions, { matchCase: false, wholeWord: false, regex: false, preserveCase: false }, o);
    const bar = leaf.view.editMode.search;
    const button = (o) => bar.searchContainerEl.querySelector(`[data-option="${o}"]`);
    const count = async () => { await wait(120); return bar.countEl.getText(); };
    const find = async (q) => { bar.searchInputEl.value = q; bar.searchInputEl.dispatchEvent(new Event("input", { bubbles: true })); return count(); };
    const setDoc = (text) => cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text }, selection: { anchor: 0 } });
    const open = async () => { app.workspace.setActiveLeaf(leaf, { focus: true }); app.commands.executeCommandById("editor:open-search-replace"); await wait(200); };
    const key = (k) => bar.searchInputEl.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: `Key${k.toUpperCase()}`, keyCode: k.toUpperCase().charCodeAt(0), altKey: true, bubbles: true, cancelable: true }));
    try {
      setAll();
      plugin().settings.findBarOptions = true;
      const text = "JOHN\nJohn met john. Johnson left.\n";
      setDoc(text);
      cm.dispatch({ selection: { anchor: 5, head: 9 } });
      await open();
      const findRow = [...bar.searchButtonContainerEl.children].map((e) => e.dataset.option ?? "");
      const replaceRow = [...bar.replaceInputEl.nextElementSibling.children].map((e) => e.dataset.option ?? "");
      ok(JSON.stringify(findRow) === JSON.stringify(["matchCase", "wholeWord", "regex", "inSelection", "", "", ""]), `find options: buttons in Obsidian's find row: ${JSON.stringify(findRow)}`);
      ok(JSON.stringify(replaceRow) === JSON.stringify(["preserveCase", "", ""]), `find options: button in the replace row: ${JSON.stringify(replaceRow)}`);
      ok(["matchCase", "wholeWord", "regex", "inSelection", "preserveCase"].every((o) => button(o).querySelector("svg")), "find options: every button has an icon");
      ok(bar.searchInputEl.value === "John" && activeDocument.activeElement === bar.searchInputEl, `find options: selected text is filled in: ${bar.searchInputEl.value}`);
      // One row if it fits, and never cut off
      const width = bar.searchContainerEl.style.width;
      const tops = () => new Set([bar.searchInputEl.parentElement, bar.searchButtonContainerEl].map((e) => Math.round(e.getBoundingClientRect().top))).size;
      const fits = () => [...bar.searchContainerEl.querySelectorAll("button")].every((b) => b.getBoundingClientRect().right <= bar.searchContainerEl.getBoundingClientRect().right + 1);
      const rows = [];
      for (const w of [440, 260]) {
        Object.assign(bar.searchContainerEl.style, { width: `${w}px`, maxWidth: "none", flex: "none" });
        await wait(100);
        rows.push(tops(), fits());
      }
      Object.assign(bar.searchContainerEl.style, { width, maxWidth: "", flex: "" });
      ok(rows.join() === "1,true,2,true", `find options: one row at 440px, two at 260px, nothing cut off: ${rows.join()}`);
      await open();
      ok(bar.searchContainerEl.querySelectorAll(".arvnfig-find-option").length === 5, "find options: opening again doesn't add more buttons");

      cm.dispatch({ selection: { anchor: 0 } });
      ok((await find("john")) === "1 / 4", `find options, all off: ${bar.countEl.getText()}`);
      ok(!/indexAt|matchesChanged/.test(String(bar.cursor.replaceAll)), "find options, all off: Obsidian's own search");
      button("matchCase").click();
      ok((await count()) === "1 / 1" && button("matchCase").hasClass("is-active"), `find options, match case: ${bar.countEl.getText()}`);
      ok(activeDocument.activeElement === bar.searchInputEl, "find options: focus stays in the find box");
      ok((await plugin().loadData()).findOptions.matchCase === true, "find options: choice is saved");
      button("matchCase").click();
      button("wholeWord").click();
      ok((await count()) === "1 / 3" || (await count()) === "3 / 3", `find options, whole word: ${bar.countEl.getText()}`);

      // Alt+W, only with the focus in the bar
      key("w");
      ok((await count()).endsWith("/ 4") && !plugin().settings.findOptions.wholeWord, `find options: Alt+W turns whole word off: ${bar.countEl.getText()}`);
      const scopeKeys = () => bar.scope.keys.filter((k) => ["C", "W", "R", "P", "L"].includes(k.key?.toUpperCase?.())).length;
      const inBar = scopeKeys();
      cm.focus();
      await wait(100);
      ok(inBar === 5 && scopeKeys() === 0, `find options: shortcuts are off while the note has focus: ${inBar}, ${scopeKeys()}`);
      bar.searchInputEl.focus();

      // Changing an option stays on the same match
      setAll({ matchCase: false });
      await find("john");
      bar.findNext();
      bar.findNext();
      const at = JSON.stringify(bar.cursor.current());
      button("wholeWord").click();
      ok(JSON.stringify(bar.cursor.current()) === at && (await count()) === "3 / 3", `find options: stays on the match: ${bar.countEl.getText()}`);
      button("wholeWord").click();
      ok(JSON.stringify(bar.cursor.current()) === at && (await count()) === "3 / 4", `find options: also when turned off: ${bar.countEl.getText()}`);

      // Next and previous wrap around
      setAll({ wholeWord: true });
      await find("john");
      const seen = [];
      for (let i = 0; i < 4; i++) { seen.push(bar.cursor.getIndexAndCount()[0]); bar.findNext(); }
      for (let i = 0; i < 3; i++) { bar.findPrevious(); seen.push(bar.cursor.getIndexAndCount()[0]); }
      ok(seen.join() === "1,2,3,1,1,3,2", `find options: next and previous wrap around: ${seen.join()}`);

      // Replace all with preserve case: one undo
      setAll({ wholeWord: true, preserveCase: true });
      await find("john");
      bar.replaceInputEl.value = "mary";
      bar.replaceAll();
      ok(doc() === "MARY\nMary met mary. Johnson left.\n", `find options, preserve case, replace all: ${JSON.stringify(doc())}`);
      ok((await count()) === "0 / 0", `find options: count updates after replace all: ${bar.countEl.getText()}`);
      leaf.view.editor.undo();
      ok(doc() === text, "find options: one undo brings it all back");

      // Replace one at a time
      cm.dispatch({ selection: { anchor: 0 } });
      await find("john");
      bar.replaceCurrentMatch();
      ok(doc() === text.replace("JOHN", "MARY") && (await count()) === "1 / 2", `find options, replace one: ${JSON.stringify(doc())} ${bar.countEl.getText()}`);
      bar.replaceInputEl.focus();
      bar.findNextOrReplace();
      ok(doc().startsWith("MARY\nMary met john."), `find options, Enter replaces: ${JSON.stringify(doc())}`);

      // New text isn't matched again
      setAll({ matchCase: true });
      setDoc("a a a");
      await find("a");
      bar.replaceInputEl.value = "aa";
      bar.replaceCurrentMatch();
      bar.replaceCurrentMatch();
      ok(doc() === "aa aa a", `find options: skips the text it just put in: ${doc()}`);

      // The note changed: nothing wrong gets replaced
      setDoc("one two");
      await find("two");
      cm.dispatch({ changes: { from: 0, insert: "new " } });
      bar.replaceInputEl.value = "X";
      bar.replaceCurrentMatch();
      ok(doc() === "new one two", `find options: an out-of-date match isn't replaced: ${doc()}`);
      bar.replaceCurrentMatch();
      ok(doc() === "new one X", `find options: then finds it again: ${doc()}`);

      // Regex
      setAll({ regex: true });
      setDoc("john smith\njane doe");
      await find("(\\w+) (\\w+)");
      bar.replaceInputEl.value = "\\U$2\\n$1";
      bar.replaceAll();
      ok(doc() === "SMITH\njohn\nDOE\njane", `find options, regex groups: ${JSON.stringify(doc())}`);
      setDoc("a\nb\nc");
      await find("^");
      bar.replaceInputEl.value = "- ";
      bar.replaceCurrentMatch();
      bar.replaceCurrentMatch();
      ok(/^(?:- a\n- b\nc|a\n- b\n- c)$/.test(doc()), `find options, regex ^, one at a time: ${JSON.stringify(doc())}`);
      const bad = await find("(");
      ok(bad === "0 / 0" && bar.searchInputEl.hasClass("mod-no-match") && button("regex").style.color !== "" && /Invalid/.test(button("regex").getAttribute("aria-label")),
        `find options, invalid regex: ${bad}, ${button("regex").getAttribute("aria-label")}`);
      bar.findNext(); bar.findPrevious(); bar.searchAll(); bar.replaceAll();
      ok((await find("b")) === "1 / 1" && button("regex").style.color === "", "find options: the error clears once the regex is valid");
      await find("");
      ok(!bar.countEl.isShown() && !bar.searchInputEl.hasClass("mod-no-match"), "find options: an empty search shows no count");

      // Find in selection
      {
        setAll();
        const scopeOn = () => button("inSelection").hasClass("is-active");
        const shaded = () => [...leaf.view.contentEl.querySelectorAll(".arvnfig-find-scope")].map((e) => e.textContent).join("");
        const lines = "john one\njohn two\njohn three\njohn four";
        bar.hide();
        setDoc(lines);
        const second = lines.indexOf("john two");
        const third = lines.indexOf("john four") - 1;
        cm.dispatch({ selection: { anchor: second, head: third } });
        await open();
        ok(scopeOn() && bar.searchInputEl.value === "" && /john two/.test(shaded()) && !/one|four/.test(shaded()),
          `find in selection: on by itself with two lines selected, box left empty, lines shaded: ${JSON.stringify(shaded())}`);
        ok((await find("john")) === "1 / 2", `find in selection: only matches in the selection: ${bar.countEl.getText()}`);
        const firstMatch = bar.cursor.current();
        ok(firstMatch && firstMatch.from.line === 1, `find in selection: starts at the top of the selection: ${JSON.stringify(firstMatch)}`);
        bar.findNext(); bar.findNext();
        ok(bar.cursor.current().from.line === 1, "find in selection: next wraps within the selection");
        bar.replaceInputEl.value = "MARY";
        bar.replaceAll();
        ok(doc() === "john one\nMARY two\nMARY three\njohn four", `find in selection: replace all only in the selection: ${JSON.stringify(doc())}`);
        ok(/MARY two/.test(shaded()) && /MARY three/.test(shaded()), `find in selection: the shading follows the replacements: ${JSON.stringify(shaded())}`);
        ok((await find("MARY")) === "1 / 2" && (await find("three")) === "1 / 1", "find in selection: still searching the same lines after replacing");
        cm.dispatch({ changes: { from: 0, insert: "john zero\n" } });
        ok((await find("MARY")) === "1 / 2" && /MARY two/.test(shaded()), "find in selection: edits above the selection don't move it off its text");
        await find("^M");
        ok(bar.countEl.getText() === "0 / 0", `find in selection: options still apply (regex off, so ^ is plain): ${bar.countEl.getText()}`);
        button("regex").click();
        ok((await count()) === "1 / 2", `find in selection: regex ^ in the selection: ${bar.countEl.getText()}`);
        button("regex").click();

        // Alt+L turns it off: the whole note again.
        await find("john");
        key("l");
        ok(!scopeOn() && shaded() === "" && (await count()).endsWith("/ 3"), `find in selection: Alt+L turns it off: ${bar.countEl.getText()}`);
        // With nothing selected, it can't turn on.
        cm.dispatch({ selection: { anchor: 0 } });
        button("inSelection").click();
        await wait(150);
        ok(!scopeOn() && [...document.querySelectorAll(".notice")].some((n) => /Select the text to search in/.test(n.textContent)), "find in selection: needs a selection to turn on");
        // Turned on by hand, with one line selected.
        const four = cm.state.doc.toString().indexOf("john four");
        cm.dispatch({ selection: { anchor: four, head: four + 9 } });
        button("inSelection").click();
        ok(scopeOn() && (await count()) === "1 / 1", `find in selection: turned on by hand: ${bar.countEl.getText()}`);
        // Escape closes the bar and ends it.
        bar.searchInputEl.focus();
        bar.searchInputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
        await wait(200);
        ok(!bar.isActive && shaded() === "", `find in selection: Escape closes the bar and clears the shading: ${bar.isActive} ${JSON.stringify(shaded())}`);

        // One line selected: Obsidian fills the box, as before.
        cm.dispatch({ selection: { anchor: four, head: four + 4 } });
        await open();
        ok(!scopeOn() && bar.searchInputEl.value === "john", `find in selection: one line selected fills the box as before: ${bar.searchInputEl.value}`);
        bar.hide();
        // Setting off: several lines don't turn it on.
        plugin().settings.findInSelectionAuto = false;
        cm.dispatch({ selection: { anchor: 0, head: four } });
        await open();
        ok(!scopeOn() && shaded() === "", "find in selection: setting off leaves it for you to turn on");
        plugin().settings.findInSelectionAuto = true;
        bar.hide();
        // The close button clears it too.
        cm.dispatch({ selection: { anchor: 0, head: four } });
        await open();
        bar.searchContainerEl.querySelector(".document-search-close-button").click();
        await wait(150);
        ok(shaded() === "", "find in selection: the close button clears the shading");
        await open();
      }

      // Locked headings still ask
      setAll({ matchCase: true });
      Object.assign(plugin().settings.lockedHeadings, { massEditMode: "ask", linkedOnly: false });
      setDoc(body);
      await wait(2500);
      await find("Some");
      bar.replaceInputEl.value = "Any";
      bar.replaceAll();
      await wait(300);
      ok(doc() === body && !!document.querySelector(".arvnfig-confirm-delete"), "find options: replacing a locked heading asks first");
      await closeModals();
      bar.replaceCurrentMatch();
      await wait(300);
      ok(doc() === body && !!document.querySelector(".arvnfig-confirm-delete"), "find options: so does replacing just one");
      await closeModals();

      // Turned off, and unloaded: Obsidian's bar as it was
      bar.hide();
      plugin().settings.findBarOptions = false;
      await open();
      ok(!button("regex") && bar.editor === leaf.view.editor, "find options: setting off puts the bar back");
      plugin().settings.findBarOptions = true;
      await open();
      ok(!!button("regex"), "find options: setting on adds them again");
      const proto = Object.getPrototypeOf(bar);
      const patched = proto.show;
      await plugin().saveSettings();
      await app.plugins.disablePlugin("arvnfig");
      ok(!button("regex") && bar.editor === leaf.view.editor && proto.show !== patched && [bar.searchInputEl.parentElement, bar.replaceInputEl].every((e) => e.style.minWidth === "" && e.style.flexBasis === "" && e.parentElement.style.flexWrap === ""),
        "find options: unloading puts the bar back");
      ok((await find("some")) === "1 / 1", `find options: Obsidian's search works after unloading: ${bar.countEl.getText()}`);
      await app.plugins.enablePlugin("arvnfig");
      await wait(300);
      ok(!!button("regex"), "find options: added to a bar that's already open");
    } finally {
      if (!app.plugins.plugins.arvnfig) await app.plugins.enablePlugin("arvnfig");
      bar.hide();
      Object.assign(plugin().settings.findOptions, savedOptions);
      plugin().settings.findBarOptions = savedOn;
      Object.assign(plugin().settings.lockedHeadings, savedSettings);
      await plugin().saveSettings();
    }
  }

  // Copy as rich text / clean text. The clipboard is stood in for, except once.
  if (want("copy")) {
    const clip = navigator.clipboard;
    const got = {};
    const standIn = () => {
      clip.write = async ([item]) => { for (const t of item.types) got[t] = await (await item.getType(t)).text(); };
      clip.writeText = async (t) => { got["text/plain"] = t; };
    };
    // Text first, then the selection: Live Preview keeps a selection out of
    // the properties, and in one step it goes by the old text's properties.
    const put = async (text, from = 0, to = from) => {
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text }, selection: { anchor: 0 } });
      await wait(100);
      cm.dispatch({ selection: { anchor: from, head: to } });
    };
    const run = async (id) => {
      for (const t of Object.keys(got)) delete got[t];
      app.workspace.setActiveLeaf(leaf, { focus: true });
      app.commands.executeCommandById(`arvnfig:copy-as-${id}-text`);
      for (let i = 0; i < 80 && got["text/plain"] === undefined; i++) await wait(25);
      await wait(50);
      return { html: got["text/html"], text: got["text/plain"] };
    };
    /** Copy `selected` (or everything) out of `text`. */
    const copy = async (id, text, selected = "") => {
      const from = selected ? text.indexOf(selected) : 0;
      await put(text, from, from + selected.length);
      return run(id);
    };
    const same = (a, b, name) => ok(a === b, `${name}: ${JSON.stringify(a)}`);
    const image = "Copy Test Image.png";
    const oldImage = app.vault.getAbstractFileByPath(image);
    if (oldImage) await app.vault.delete(oldImage);
    const plugin = () => app.plugins.plugins.arvnfig;
    const savedClean = { ...plugin().settings.copyClean };
    const savedRich = { ...plugin().settings.copyRich };
    try {
      standIn();
      const example = "this would be copied [[this would not be copied|but this would]] this would be copied";
      let c = await copy("clean", example, example);
      same(c.text, "this would be copied but this would this would be copied", "clean text: alias, not target");
      ok(c.html === undefined, "clean text: no HTML on the clipboard");

      const note = "---\nstrict-headings: true\n---\n# Head\nSome **bold** [link](https://example.com).\n";
      c = await copy("clean", note);
      same(c.text, "Head\nSome bold link.\n", "clean text: nothing selected copies the note without properties");
      ok(doc() === note, "clean text: the note doesn't change");
      await put(note, 0, note.length);
      c = await run("clean");
      same(c.text, "Head\nSome bold link.\n", "clean text: selecting everything leaves out the properties too");

      c = await copy("rich", note);
      same(c.html.replace(/\n/g, ""), '<h1>Head</h1><p>Some <strong>bold</strong> <a href="https://example.com">link</a>.</p>', "rich text: heading, bold and link");
      same(c.text, "Head\nSome bold link.\n", "rich text: clean text for apps without rich text");
      ok(doc() === note, "rich text: the note doesn't change");

      c = await copy("rich", "One **two** three", " **two** ");
      same(c.html, "<span> <strong>two</strong> </span>", "rich text: part of a line isn't its own paragraph");
      c = await copy("rich", "a\n## Title here\nb", "Title here");
      same(c.html, "<h2>Title here</h2>", "rich text: a whole heading without its #s is still a heading");
      c = await copy("rich", "a\n## Title here\nb", "Title");
      same(c.html, "<span>Title</span>", "rich text: part of a heading isn't a heading");
      c = await copy("rich", "- first item\n- second\n- third", "item\n- second");
      same(c.html.replace(/\n/g, ""), "<ul><li>item</li><li>second</li></ul>", "rich text: starts in the middle of a list item");
      c = await copy("rich", "- a\n\t- b\n\t\t- c\n\t- d\n- e", "\t- b\n\t\t- c\n\t- d");
      same(c.html.replace(/\n/g, ""), "<ul><li>b<ul><li>c</li></ul></li><li>d</li></ul>", "rich text: nested items aren't a code block");
      c = await copy("rich", "```js\nlet **a** = 1;\nlet b;\n```\nafter **x**", "let b;\n```\nafter **x**");
      same(c.html.replace(/\n/g, ""), "<pre><code>let b;</code></pre><p>after <strong>x</strong></p>", "rich text: starts inside a code block");
      c = await copy("clean", "```js\nlet **a** = 1;\nlet b;\n```\nafter **x**", "**a** = 1;\nlet b;\n```\nafter **x**");
      same(c.text, "**a** = 1;\nlet b;\n\nafter x".replace("\n\n", "\n"), "clean text: starts inside a code block");

      await put("**a** b **c**");
      leaf.view.editor.setSelections([[0, 5], [8, 13]].map(([a, b]) => ({ anchor: { line: 0, ch: a }, head: { line: 0, ch: b } })));
      c = await run("clean");
      same(c.text, "a\nc", "clean text: several selections");

      c = await copy("rich", "[[Note|alias]] [[Note]] #tag ==hi== $x_1 * y_2$ and $5\n\n$$\na_1 < b\n$$\n\n- [ ] todo\n- [x] done");
      ok(!/href|class=|data-|app:/.test(c.html) && /<p>alias Note #tag <span style="[^"]*">hi<\/span> x_1 \* y_2 and \$5<\/p>/.test(c.html)
        && /<pre><code>a_1 &lt; b\n<\/code><\/pre>/.test(c.html) && /☐ todo/.test(c.html) && /☑ done/.test(c.html),
        `rich text: links to notes, highlight, math and checkboxes: ${JSON.stringify(c.html)}`);

      c = await copy("rich", "```dataview\nLIST\n```\n\nNote[^1] and[^2]\n\n[^1]: The note");
      ok(/<pre><code>LIST\n<\/code><\/pre>/.test(c.html) && /Note<sup>\[1\]<\/sup> and<\/p>/.test(c.html) && /The note/.test(c.html) && !/↩/.test(c.html),
        `rich text: queries aren't run, footnotes: ${JSON.stringify(c.html)}`);

      c = await copy("rich", "<a href=\"javascript:alert(1)\" onclick=\"x()\">x</a> <img src=\"app://local/x.png\"> <script>1</script>[f](file:///c:/x)");
      ok(!/javascript|onclick|app:|script|file:/.test(c.html), `rich text: nothing unsafe or private: ${JSON.stringify(c.html)}`);

      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 4;
      const png = await new Promise((r) => canvas.toBlob(r, "image/png"));
      await app.vault.createBinary(image, await png.arrayBuffer());
      await wait(500);
      c = await copy("rich", `![[${image}|50]] ![[missing.png]] ![[Some Note|the note]]`);
      ok(/<img src="data:image\/png;base64,[^"]+" [^>]*width="50">/.test(c.html) && (c.html.match(/<img/g) ?? []).length === 1 && /the note/.test(c.html),
        `rich text: an image from the vault: ${JSON.stringify(c.html.replace(/base64,[^"]+/, "base64,..."))}`);
      ok([...document.querySelectorAll(".notice")].some((n) => /Left out 1 image/.test(n.textContent)), "rich text: says an image was left out");
      same(c.text.trim(), "the note", "rich text: plain version of images and embeds");

      // Settings: what gets removed or converted.
      const cs = plugin().settings.copyClean;
      const rs = plugin().settings.copyRich;
      Object.assign(cs, { bold: false, headings: false, wikilinks: false, tags: "remove" });
      c = await copy("clean", "# Head\n**b** *i* [[Note|alias]] end #tag");
      same(c.text, "# Head\n**b** i [[Note|alias]] end", "clean text settings: keep bold, # and [[ ]], remove tags");
      c = await copy("rich", "**b** *i*");
      same(c.text, "**b** i", "rich text: its plain version follows the clean text settings");
      Object.assign(cs, savedClean, { links: "text-url", bullets: false });
      c = await copy("clean", "- [site](https://example.com)");
      same(c.text, "- site (https://example.com)", "clean text settings: keep bullets, link with its address");
      Object.assign(cs, savedClean);

      const self = leaf.view.file.basename;
      Object.assign(rs, { noteLinks: "obsidian", checkboxes: "brackets", highlightColor: false, tags: "remove", images: false });
      c = await copy("rich", `[[${self}|me]] [[No Such Note]] ==hi== #tag ![[${image}]]\n\n- [ ] todo\n- [x] done`);
      ok(/<a href="obsidian:\/\/open\?vault=[^"&]+&amp;file=[^"]+">me<\/a>/.test(c.html) && !/href="[^"]*No/.test(c.html) && /No Such Note/.test(c.html)
        && !/<span style/.test(c.html) && /hi/.test(c.html) && !/#tag/.test(c.html) && !/<img/.test(c.html)
        && /\[ \] todo/.test(c.html) && /\[x\] done/.test(c.html),
        `rich text settings: obsidian links, [ ] boxes, no highlight, tags or images: ${JSON.stringify(c.html)}`);
      rs.checkboxes = "remove";
      c = await copy("rich", "- [ ] todo");
      ok(!/[☐☑]|\[ \]/.test(c.html) && /todo/.test(c.html), `rich text settings: checkboxes removed: ${JSON.stringify(c.html)}`);
      Object.assign(rs, savedRich);

      // Live Preview hides ==, ** and the like, so a selection can leave them out.
      c = await copy("rich", "Plain ==highlighted words== and **bold ==both==**.", "highlighted words");
      ok(/^<span><span style="background-color[^"]*">highlighted words<\/span><\/span>$/.test(c.html), `rich text: highlighted words selected without their == stay highlighted: ${JSON.stringify(c.html)}`);
      c = await copy("rich", "Plain ==highlighted words== and **bold ==both==**.", "ted words== and **bo");
      ok(/<span style="[^"]*">ted words<\/span> and <strong>bo<\/strong>/.test(c.html) && !/==|\*\*/.test(c.html), `rich text: starts in a highlight, ends in bold: ${JSON.stringify(c.html)}`);
      c = await copy("clean", "Plain ==highlighted words== end", "words== end");
      same(c.text, "words end", "clean text: no stray == when the selection starts in a highlight");
      c = await copy("rich", "a\n- one ==two\nthree== four", "two\nthree");
      ok(!/==/.test(c.html), `rich text: a highlight over two lines leaves no == behind: ${JSON.stringify(c.html)}`);

      // Quotes: italics by default; indent and bold are options.
      const quote = "> my **text**\n> line two\n\nafter";
      c = await copy("rich", quote);
      ok(/^<div><p><em>my <\/em><strong><em>text<\/em><\/strong><br><em>line two<\/em><\/p><\/div><p>after<\/p>$/.test(c.html.replace(/\s*\n\s*/g, "")), `rich text: a quote is in italics, not indented: ${JSON.stringify(c.html)}`);
      Object.assign(rs, { quoteItalic: false, quoteIndent: true, quoteBold: true });
      c = await copy("rich", "> my *text*\n\n```\n> not a quote\n```\n\n> code `x`");
      ok(/^<blockquote><p><strong>my <\/strong><em><strong>text<\/strong><\/em><\/p><\/blockquote>/.test(c.html.replace(/\s*\n\s*/g, "")) && /<pre><code>&gt; not a quote/.test(c.html) && /<strong>code <\/strong><code>x<\/code>/.test(c.html),
        `rich text: quote indented and bold, code left as it is: ${JSON.stringify(c.html)}`);
      Object.assign(rs, { quoteItalic: false, quoteIndent: false, quoteBold: false });
      c = await copy("rich", "> plain");
      same(c.html.replace(/\s+/g, ""), "<div><p>plain</p></div>", "rich text: a quote with every option off");
      c = await copy("rich", "> [!note] Title\n> Body");
      ok(/^<blockquote><p><strong>Title<\/strong><\/p>/.test(c.html), `rich text: callouts aren't changed by the quote settings: ${JSON.stringify(c.html)}`);
      Object.assign(rs, savedRich);
      app.setting.open();
      app.setting.openTabById("arvnfig");
      await wait(800);
      const boxes = [...(app.setting.activeTab?.containerEl.querySelectorAll(".arvnfig-quote-option input") ?? [])].map((b) => `${b.dataset.option}:${b.checked}`);
      app.setting.close();
      same(boxes.join(), "quoteItalic:true,quoteIndent:false,quoteBold:false", "rich text: the quote checkboxes in settings, italics on by default");

      for (const t of Object.keys(got)) delete got[t];
      await put("---\na: 1\n---\n");
      app.commands.executeCommandById("arvnfig:copy-as-rich-text");
      app.commands.executeCommandById("arvnfig:copy-as-clean-text");
      await wait(400);
      ok(Object.keys(got).length === 0 && [...document.querySelectorAll(".notice")].some((n) => /no text to copy/.test(n.textContent)), "copy: nothing but properties copies nothing");

      // Once for real, with the clipboard put back (unless it
      // holds something else, such as an image). Nothing can be read from it while the
      // PC is locked, so then there would be nothing to put back.
      delete clip.write;
      delete clip.writeText;
      const { clipboard } = require("electron");
      const formats = clipboard.availableFormats();
      win?.focus();
      await wait(200);
      // The browser only lets a focused window write to the clipboard.
      const focused = document.hasFocus();
      if (focused && formats.length > 0 && formats.every((x) => /^text\/(plain|html|rtf)$/.test(x))) {
        const old = { text: clipboard.readText(), html: clipboard.readHTML(), rtf: clipboard.readRTF() };
        try {
          await put("# Real\n**bold** [l](https://example.com)");
          win?.focus();
          app.workspace.setActiveLeaf(leaf, { focus: true });
          app.commands.executeCommandById("arvnfig:copy-as-rich-text");
          await wait(800);
          const html = clipboard.readHTML();
          ok(/<h1[^>]*>Real<\/h1>/.test(html) && /<strong[^>]*>bold<\/strong>/.test(html) && /<a href="https:\/\/example.com\/?"/.test(html) && clipboard.readText().replace(/\r/g, "") === "Real\nbold l",
            "rich text, real clipboard: heading, bold, link and clean text (what was there isn't shown)");
          app.commands.executeCommandById("arvnfig:copy-as-clean-text");
          await wait(400);
          ok(clipboard.readText().replace(/\r/g, "") === "Real\nbold l" && clipboard.readHTML() === "", "clean text, real clipboard: text only");
        } finally {
          const back = Object.fromEntries(Object.entries(old).filter(([, v]) => v));
          if (Object.keys(back).length > 0) clipboard.write(back);
        }
      } else {
        out.push(`SKIP copy, real clipboard: ${!focused ? "the Dev window doesn't have the focus" : formats.length > 0 ? `it holds ${formats.join(", ")}` : "it's empty, or the PC is locked"}`);
      }
    } finally {
      Object.assign(plugin().settings.copyClean, savedClean);
      Object.assign(plugin().settings.copyRich, savedRich);
      delete clip.write;
      delete clip.writeText;
      const f2 = app.vault.getAbstractFileByPath(image);
      if (f2) await app.vault.delete(f2);
    }
  }

  // Heading links without the alias: # on an alias in Obsidian's [[ suggestions.
  if (want("alias")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const target = "Jennifer (alias test target).md";
    const old = app.vault.getAbstractFileByPath(target);
    if (old) await app.vault.delete(old);
    const tf = await app.vault.create(target, "---\naliases:\n  - Jenny\n---\n# Backstory\ntext\n");
    await wait(800);
    const type = async (text) => {
      for (const ch of text) {
        const at = cm.state.selection.main.head;
        cm.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: "input.type" });
        await wait(60);
      }
      await wait(600);
    };
    const press = async (key, code) => {
      cm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key, code, shiftKey: key === "#", bubbles: true, cancelable: true }));
      await wait(400);
    };
    const fresh = async () => {
      document.querySelectorAll(".suggestion-container").forEach(() => cm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })));
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: "" }, selection: { anchor: 0 } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      cm.focus();
      await wait(200);
    };
    const saved = plugin().settings.aliasHash;
    try {
      await fresh();
      await type("[[Jenny");
      const top = document.querySelector(".suggestion-container .suggestion-item.is-selected")?.textContent ?? "";
      await press("#", "Digit3");
      ok(/^Jenny/.test(top) && /(^|\n)\[\[Jennifer \(alias test target\)#\]\]$/.test(doc()), `alias links: # on an alias links the note, no alias: ${JSON.stringify(doc())} (top: ${top})`);
      await press("Enter", "Enter");
      ok(doc().endsWith("[[Jennifer (alias test target)#Backstory]]") && !doc().includes("|"), `alias links: then a heading can be picked: ${JSON.stringify(doc())}`);

      await fresh();
      await type("[[Jenny");
      await press("Enter", "Enter");
      ok(doc() === "[[Jennifer (alias test target)|Jenny]]", `alias links: Enter still keeps the alias: ${JSON.stringify(doc())}`);

      plugin().settings.aliasHash = false;
      await fresh();
      await type("[[Jenny");
      await press("#", "Digit3");
      ok(doc() === "[[Jennifer (alias test target)#|Jenny]]", `alias links: setting off, Obsidian's own way: ${JSON.stringify(doc())}`);
      plugin().settings.aliasHash = true;

      await plugin().saveSettings();
      await app.plugins.disablePlugin("arvnfig");
      await fresh();
      await type("[[Jenny");
      await press("#", "Digit3");
      ok(doc() === "[[Jennifer (alias test target)#|Jenny]]", `alias links: unloading puts Obsidian's back: ${JSON.stringify(doc())}`);
      await app.plugins.enablePlugin("arvnfig");
      await wait(800);
      await fresh();
      await type("[[Jenny");
      await press("#", "Digit3");
      ok(doc() === "[[Jennifer (alias test target)#]]", `alias links: works again after loading: ${JSON.stringify(doc())}`);
    } finally {
      if (!app.plugins.plugins.arvnfig) await app.plugins.enablePlugin("arvnfig");
      plugin().settings.aliasHash = saved;
      await plugin().saveSettings();
      await fresh();
      await app.vault.delete(tf);
    }
  }

  // Layers
  if (want("layers")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const savedNotes = JSON.parse(JSON.stringify(plugin().settings.layerNotes ?? {}));
    const savedLook = { ...plugin().settings.layerOptions };
    // The older tests check text without the marker, and type tags without the closing tag added.
    Object.assign(plugin().settings.layerOptions, { marker: false, autoClose: false, colors: true });
    const path = leaf.view.file.path;
    const body2 = "Intro.\n\nMy text.  [l layer1]My text that is part of [l layer2]layer 2 and[/l] and layer 1. [/l]My other text.\n\n[l scene b]\nA whole line.\n[/l]\nAfter.";
    const lineText = (start) => [...cm.contentDOM.querySelectorAll(".cm-line")].map((e) => e.textContent).find((t) => t.startsWith(start)) ?? "(none)";
    const shownText = () => [...cm.contentDOM.querySelectorAll(".cm-line")].map((e) => e.textContent).join("\n");
    let panelLeaf = null;
    try {
      delete plugin().settings.layerNotes[path];
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: body2 }, selection: { anchor: 0 } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      // Focusing can put the cursor back where it was, which may be in a layer.
      cm.dispatch({ selection: { anchor: 0 } });
      await wait(200);
      ok(lineText("My text") === "My text.  My text that is part of layer 2 and and layer 1. My other text.", `layers: all shown, tags hidden: ${JSON.stringify(lineText("My text"))}`);
      // The cursor in a layer shows both of its tags (and those of the layers around it).
      const inner = cm.state.doc.toString().indexOf("layer 2 and") + 3;
      cm.dispatch({ selection: { anchor: inner } });
      await wait(200);
      ok(lineText("My text") === "My text.  [l layer1]My text that is part of [l layer2]layer 2 and[/l] and layer 1. [/l]My other text.", `layers: cursor in a layer shows both its tags: ${JSON.stringify(lineText("My text"))}`);
      const outerOnly = cm.state.doc.toString().indexOf("part of") + 2;
      cm.dispatch({ selection: { anchor: outerOnly } });
      await wait(200);
      ok(lineText("My text") === "My text.  [l layer1]My text that is part of layer 2 and and layer 1. [/l]My other text.", `layers: only the layer the cursor is in: ${JSON.stringify(lineText("My text"))}`);
      cm.dispatch({ selection: { anchor: 0 } });
      await wait(200);

      app.commands.executeCommandById("arvnfig:open-layers-panel");
      await wait(800);
      panelLeaf = app.workspace.getLeavesOfType("arvnfig-layers")[0];
      const panel = panelLeaf?.view;
      // Another note may have been active: come back to the test note.
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await panel.refresh();
      // Focusing the note can put the cursor back where it was; on a layer, that shows it.
      cm.dispatch({ selection: { anchor: 0 } });
      await wait(200);
      const box = (name) => panel.contentEl.querySelector(`.arvnfig-layers-row[data-layer="${name}"] input[type="checkbox"]`);
      const rows = [...panel.contentEl.querySelectorAll(".arvnfig-layers-row")].map((r) => r.dataset.layer);
      ok(JSON.stringify(rows) === JSON.stringify(["layer1", "layer2", "scene b"]), `layers panel: lists the note's layers in order: ${JSON.stringify(rows)}`);

      box("layer2").click();
      await wait(300);
      ok(lineText("My text") === "My text.  My text that is part of  and layer 1. My other text.", `layers: unchecking layer2 hides it: ${JSON.stringify(lineText("My text"))}`);
      box("layer1").click();
      await wait(300);
      ok(lineText("My text") === "My text.  My other text.", `layers: both unchecked: ${JSON.stringify(lineText("My text"))}`);
      ok(plugin().settings.layerNotes[path]?.hidden.length === 2, "layers: saved for the note");

      // The cursor on a hidden layer shows it, faded.
      const at = cm.state.doc.toString().indexOf("[l layer1]");
      cm.dispatch({ selection: { anchor: at } });
      await wait(250);
      ok(lineText("My text").includes("[l layer1]My text that is part of") && !!cm.contentDOM.querySelector(".arvnfig-layer-revealed"), `layers: the cursor shows a hidden layer: ${JSON.stringify(lineText("My text"))}`);
      cm.dispatch({ selection: { anchor: 0 } });
      await wait(250);
      ok(lineText("My text") === "My text.  My other text.", "layers: hidden again when the cursor leaves");

      // A layer on lines of its own leaves no blank line.
      box("scene b").click();
      await wait(300);
      ok(shownText() === "Intro.\n\nMy text.  My other text.\n\nAfter.", `layers: a layer on its own lines folds away whole: ${JSON.stringify(shownText())}`);

      // Show all / hide all
      [...panel.contentEl.querySelectorAll(".arvnfig-layers-button")].find((b) => b.textContent === "Show all").click();
      await wait(300);
      ok((plugin().settings.layerNotes[path]?.hidden.length ?? 0) === 0 && lineText("My text").includes("layer 2 and"), "layers: Show all");
      app.commands.executeCommandById("arvnfig:hide-all-layers");
      await wait(500);
      ok(plugin().settings.layerNotes[path]?.hidden.length === 3, `layers: Hide all command: ${JSON.stringify(plugin().settings.layerNotes[path]?.hidden)}`);
      app.commands.executeCommandById("arvnfig:show-all-layers");
      await wait(500);

      // Groups: drag a layer onto "start a group", then another onto that group.
      const drag = (layer, target) => {
        const dt = new DataTransfer();
        panel.contentEl.querySelector(`.arvnfig-layers-row[data-layer="${layer}"]`).dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true }));
        target().dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
        target().dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      };
      drag("layer1", () => panel.contentEl.querySelector(".arvnfig-layers-new-group"));
      await wait(300);
      drag("scene b", () => panel.contentEl.querySelector('.arvnfig-layers-group[data-group="Group 1"]'));
      await wait(300);
      const groups = plugin().settings.layerNotes[path]?.groups;
      ok(JSON.stringify(groups) === JSON.stringify([{ name: "Group 1", layers: ["layer1", "scene b"] }]), `layers groups: made by dragging: ${JSON.stringify(groups)}`);
      const groupBox = () => panel.contentEl.querySelector('.arvnfig-layers-group[data-group="Group 1"] .arvnfig-layers-group-head input[type="checkbox"]');
      groupBox().click();
      await wait(300);
      ok(JSON.stringify(plugin().settings.layerNotes[path].hidden.sort()) === JSON.stringify(["layer1", "scene b"]) && !groupBox().checked, "layers groups: the group checkbox hides its layers");
      box("layer1").click();
      await wait(300);
      ok(groupBox().indeterminate, "layers groups: partly shown group shows a dash");
      // Rename the group: double-click its name.
      panel.contentEl.querySelector(".arvnfig-layers-group-name").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      await wait(100);
      const input = panel.contentEl.querySelector(".arvnfig-layers-rename");
      input.value = "Side character";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await wait(300);
      ok(plugin().settings.layerNotes[path].groups[0].name === "Side character", "layers groups: renamed by double-clicking");
      drag("scene b", () => panel.contentEl.querySelector(".arvnfig-layers-group.is-ungrouped"));
      await wait(300);
      ok(JSON.stringify(plugin().settings.layerNotes[path].groups[0].layers) === JSON.stringify(["layer1"]), "layers groups: dragged back out");
      // Collapse a group: only its heading, with a count; Expand groups opens it again.
      panel.contentEl.querySelector('.arvnfig-layers-group[data-group="Side character"] .arvnfig-layers-fold').click();
      await wait(300);
      const g0 = () => panel.contentEl.querySelector('.arvnfig-layers-group[data-group="Side character"]');
      ok(plugin().settings.layerNotes[path].groups[0].collapsed === true && !g0().querySelector(".arvnfig-layers-row") && g0().querySelector(".arvnfig-layers-count")?.textContent === "1", "layers groups: collapsed to its heading and a count");
      ok(!!panel.contentEl.querySelector('.arvnfig-layers-row[data-layer="scene b"]'), "layers groups: ungrouped layers stay listed");
      const groupsButton = () => [...panel.contentEl.querySelectorAll(".arvnfig-layers-button")].find((b) => /groups$/.test(b.textContent));
      ok(groupsButton()?.textContent === "Expand groups", `layers groups: the button offers Expand groups: ${groupsButton()?.textContent}`);
      groupsButton().click();
      await wait(300);
      ok(!plugin().settings.layerNotes[path].groups[0].collapsed && !!g0().querySelector('.arvnfig-layers-row[data-layer="layer1"]') && groupsButton()?.textContent === "Collapse groups", "layers groups: Expand groups opens them");

      // Rules: if layer1 is shown, hide layer2 and show scene b.
      const cfg = plugin().settings.layerNotes[path];
      cfg.hidden = ["layer1"];
      cfg.rules = [{ when: { kind: "layer", name: "layer1", shown: true }, then: [{ show: false, kind: "layer", name: "layer2" }, { show: true, kind: "layer", name: "scene b" }] }];
      // And the other way: if layer2 is shown, hide the group (layer1).
      cfg.rules.push({ when: { kind: "layer", name: "layer2", shown: true }, then: [{ show: false, kind: "group", name: "Side character" }] });
      cfg.hidden.push("scene b");
      await plugin().saveSettings();
      panel.draw();
      box("layer1").click();
      await wait(300);
      ok(JSON.stringify(plugin().settings.layerNotes[path].hidden.sort()) === JSON.stringify(["layer2"]), `layers rules: showing layer1 hides layer2 and shows scene b: ${JSON.stringify(plugin().settings.layerNotes[path].hidden)}`);
      box("layer2").click();
      await wait(300);
      ok(JSON.stringify(plugin().settings.layerNotes[path].hidden.sort()) === JSON.stringify(["layer1"]), `layers rules: showing layer2 hides the group, and rules don't loop: ${JSON.stringify(plugin().settings.layerNotes[path].hidden)}`);
      ok(panel.contentEl.querySelectorAll(".arvnfig-layers-rule").length === 2 && panel.contentEl.querySelectorAll(".arvnfig-layers-rule select").length === 10, "layers rules: shown in the panel");
      [...panel.contentEl.querySelectorAll(".arvnfig-layers-button")].find((b) => b.textContent === "Add rule").click();
      await wait(200);
      ok(plugin().settings.layerNotes[path].rules.length === 3, "layers rules: Add rule");

      // Copy leaves out hidden layers and the tags.
      const got = {};
      navigator.clipboard.writeText = async (t) => { got.text = t; };
      app.workspace.setActiveLeaf(leaf, { focus: true });
      cm.dispatch({ selection: { anchor: 0 } });
      app.commands.executeCommandById("arvnfig:copy-as-clean-text");
      await wait(400);
      delete navigator.clipboard.writeText;
      ok(got.text?.includes("My text.  My other text.") && !/\[l |\[\/l\]/.test(got.text), `layers: copy leaves out hidden layers and tags: ${JSON.stringify(got.text)}`);

      // Reading view
      await leaf.setViewState({ type: "markdown", state: { file: path, mode: "preview" } });
      await wait(900);
      const reading = () => leaf.view.previewMode.containerEl.querySelector(".markdown-preview-sizer")?.textContent.replace(/\s+/g, " ") ?? "";
      ok(/My text\. My other text\./.test(reading()) && !/\[l |\[\/l\]|layer 1\./.test(reading()), `layers: reading view leaves out hidden layers: ${JSON.stringify(reading().slice(0, 160))}`);
      box("layer1").click();
      await wait(800);
      ok(/and layer 1\./.test(reading()) && !/\[l /.test(reading()), `layers: reading view updates when a layer is shown: ${JSON.stringify(reading().slice(0, 160))}`);
      await leaf.setViewState({ type: "markdown", state: { file: path, mode: "source", source: false } });
      await wait(600);

      // Typing [l lists the note's layers.
      {
        app.workspace.setActiveLeaf(leaf, { focus: true });
        cm.focus();
        const typeAtEnd = async (text) => {
          for (const ch of text) {
            const at = cm.state.selection.main.head;
            cm.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: "input.type" });
            await wait(50);
          }
          await wait(400);
        };
        const items = () => [...document.querySelectorAll(".suggestion-container .suggestion-item")].map((e) => e.textContent);
        const press = async (key) => { cm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true })); await wait(300); };
        const end = () => cm.dispatch({ selection: { anchor: cm.state.doc.length } });
        const lastLine = () => cm.state.doc.line(cm.state.doc.lines).text;

        end();
        cm.dispatch({ changes: { from: cm.state.doc.length, insert: "\nNew " }, selection: { anchor: cm.state.doc.length + 5 } });
        await typeAtEnd("[l");
        ok(JSON.stringify(items()) === JSON.stringify(["layer1", "layer2", "scene b"]), `layer suggestions: [l lists the note's layers: ${JSON.stringify(items())}`);
        await typeAtEnd(" sc");
        ok(JSON.stringify(items()) === JSON.stringify(["scene b", "scNew layer"]), `layer suggestions: typing filters them, and offers a new layer: ${JSON.stringify(items())}`);
        await press("Enter");
        ok(lastLine() === "New [l scene b]" && cm.state.selection.main.head === cm.state.doc.length, `layer suggestions: Enter inserts the tag: ${JSON.stringify(lastLine())}`);

        // A bracket Obsidian already closed isn't doubled.
        const at = cm.state.doc.length;
        cm.dispatch({ changes: { from: at, insert: " [l]" }, selection: { anchor: at + 3 } });
        await typeAtEnd(" lay");
        await press("Enter");
        ok(lastLine() === "New [l scene b] [l layer1]", `layer suggestions: uses a ] that's already there: ${JSON.stringify(lastLine())}`);

        // A new name, and [[l isn't a layer.
        await typeAtEnd(" [l Brand new");
        ok(JSON.stringify(items()) === JSON.stringify(["Brand newNew layer"]), `layer suggestions: a new name: ${JSON.stringify(items())}`);
        await press("Escape");
        await typeAtEnd(" [[l");
        ok(!items().includes("layer1"), "layer suggestions: not after [[");
        await press("Escape");
        cm.dispatch({ changes: { from: cm.state.doc.toString().lastIndexOf("\nNew "), to: cm.state.doc.length } });
        await wait(200);
      }

      // Colors: each shown layer's text has its own color.
      {
        cm.dispatch({ selection: { anchor: 0 } });
        Object.assign(plugin().settings.layerNotes[path], { hidden: [], rules: [] });
        await plugin().saveSettings();
        plugin().redrawLayers();
        await wait(300);
        const colored = [...cm.contentDOM.querySelectorAll(".arvnfig-layer-text")].map((e) => e.getAttribute("style"));
        const distinct = new Set(colored.map((c) => /color: ([^;]+)/.exec(c ?? "")?.[1]));
        ok(colored.length >= 2 && distinct.size >= 2, `layers look: layers get different colors: ${JSON.stringify([...distinct])}`);
        const c = plugin().settings.layerNotes[path];
        c.styles = { layer2: { bold: true } };
        c.colors = { layer2: "#ff0000" };
        await plugin().saveSettings();
        plugin().redrawLayers();
        await wait(200);
        const styled = [...cm.contentDOM.querySelectorAll(".arvnfig-layer-text")].map((e) => e.getAttribute("style")).find((st) => st?.includes("#ff0000") || st?.includes("rgb(255, 0, 0)"));
        ok(!!styled && styled.includes("font-weight"), `layers look: a picked color and bold: ${styled}`);
        panel.draw();
        ok(panel.contentEl.querySelector('.arvnfig-layers-row[data-layer="layer2"] input[type="color"]')?.value === "#ff0000", "layers look: the panel's dot shows the color");
      }

      // The marker at the end of a layer whose tags are hidden.
      {
        plugin().settings.layerOptions.marker = true;
        plugin().redrawLayers();
        cm.dispatch({ selection: { anchor: 0 } });
        await wait(200);
        const markers = cm.contentDOM.querySelectorAll(".arvnfig-layer-marker");
        ok(markers.length === 3 && lineText("My text").includes("📑"), `layers marker: shown at the end of each layer: ${markers.length}`);
        markers[0].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        await wait(200);
        ok(lineText("My text").includes("[l layer1]"), `layers marker: clicking it shows the tags: ${JSON.stringify(lineText("My text"))}`);
        plugin().settings.layerOptions.marker = false;
        const end = cm.state.doc.length;
        cm.dispatch({ changes: { from: end, insert: "\nGap [= gap]  [/=] here" }, selection: { anchor: 0 } });
        await wait(250);
        const gapMarkers = [...cm.contentDOM.querySelectorAll(".arvnfig-layer-marker")];
        ok(gapMarkers.length === 1 && gapMarkers[0].classList.contains("is-empty"), `layers marker: off, but a layer of only spaces still gets one: ${gapMarkers.length}`);
        await panel.refresh();
        ok(!!panel.contentEl.querySelector('.arvnfig-layers-row[data-layer="gap"]'), "layers: [= name] tags are layers");
        cm.dispatch({ changes: { from: end, to: cm.state.doc.length } });
        await wait(200);
      }

      // The closing tag typed for you.
      {
        plugin().settings.layerOptions.autoClose = true;
        app.workspace.setActiveLeaf(leaf, { focus: true });
        cm.focus();
        const EV = cm.constructor;
        const typeKey = (ch) => {
          const at = cm.state.selection.main.head;
          const handled = cm.state.facet(EV.inputHandler).some((h) => h(cm, at, at, ch, () => null));
          if (!handled) cm.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: "input.type" });
        };
        const lastLine = () => cm.state.doc.line(cm.state.doc.lines).text;
        const start = cm.state.doc.length;
        cm.dispatch({ changes: { from: start, insert: "\nAuto [= mine" }, selection: { anchor: start + 13 } });
        typeKey("]");
        await wait(200);
        ok(lastLine() === "Auto [= mine][/=]" && cm.state.selection.main.head === cm.state.doc.length - 4, `layers auto-close: typing ] adds [/=]: ${JSON.stringify(lastLine())}`);
        // Obsidian's own ] (from typing [) is typed over, not doubled.
        const at2 = cm.state.doc.length;
        cm.dispatch({ changes: { from: at2, insert: " [l two]" }, selection: { anchor: at2 + 7 } });
        typeKey("]");
        await wait(200);
        ok(lastLine() === "Auto [= mine][/=] [l two][/l]", `layers auto-close: uses Obsidian's ], and [l gets [/l]: ${JSON.stringify(lastLine())}`);
        // Picking from the suggestions adds it too.
        cm.dispatch({ selection: { anchor: cm.state.doc.length } });
        const items = () => [...document.querySelectorAll(".suggestion-container .suggestion-item")].map((e) => e.textContent);
        for (const ch of " [= sc") {
          const at = cm.state.selection.main.head;
          cm.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: "input.type" });
          await wait(50);
        }
        await wait(400);
        ok(items().includes("scene b"), `layer suggestions: [= lists the layers: ${JSON.stringify(items())}`);
        cm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
        await wait(300);
        ok(lastLine().endsWith(" [= scene b][/=]"), `layer suggestions: picking adds the closing tag: ${JSON.stringify(lastLine())}`);
        // New layer: the panel's button puts [= ][/=] at the cursor, ready for the name.
        await panel.refresh();
        const s1 = cm.state.doc.length;
        cm.dispatch({ changes: { from: s1, insert: "\nNew " }, selection: { anchor: s1 + 5 } });
        [...panel.contentEl.querySelectorAll(".arvnfig-layers-button")].find((b) => b.textContent === "New layer").click();
        await wait(200);
        ok(lastLine() === "New [= ][/=]" && cm.state.selection.main.head === cm.state.doc.length - 5, `new layer: the button inserts the tags: ${JSON.stringify(lastLine())} ${cm.state.doc.length - cm.state.selection.main.head}`);
        ok(app.workspace.activeLeaf === leaf, "new layer: the note gets focus back");
        for (const ch of "fresh") typeKey(ch);
        typeKey("]");
        await wait(200);
        ok(lastLine() === "New [= fresh][/=]" && cm.state.selection.main.head === cm.state.doc.length - 4, `new layer: typing ] steps over the one there: ${JSON.stringify(lastLine())}`);
        // The command wraps the selection.
        const s3 = cm.state.doc.length;
        cm.dispatch({ changes: { from: s3, insert: "\nwrap me" }, selection: { anchor: s3 + 1, head: s3 + 8 } });
        app.commands.executeCommandById("arvnfig:insert-new-layer");
        await wait(200);
        ok(lastLine() === "[= ]wrap me[/=]" && cm.state.selection.main.head === s3 + 4, `new layer: the command wraps the selection: ${JSON.stringify(lastLine())}`);
        plugin().settings.layerOptions.autoClose = false;
        cm.dispatch({ changes: { from: start, to: cm.state.doc.length } });
        await wait(200);
      }

      // Shared with a folder: [= also lists the layers of the folder's other notes.
      {
        const dir = "Arvnfig Layer Folder Test";
        if (!app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir);
        const a = await app.vault.create(`${dir}/A ${Date.now()}.md`, "Here ");
        const b = await app.vault.create(`${dir}/B ${Date.now()}.md`, "x [= from b]text[/=] y\n");
        const fl = app.workspace.getLeaf("tab");
        try {
          await fl.openFile(a);
          app.workspace.setActiveLeaf(fl, { focus: true });
          await wait(400);
          const fcm = fl.view.editor.cm;
          fcm.focus();
          const items = () => [...document.querySelectorAll(".suggestion-container .suggestion-item")].map((e) => e.textContent);
          const typeIn = async (text) => {
            for (const ch of text) {
              const at = fcm.state.selection.main.head;
              fcm.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: "input.type" });
              await wait(50);
            }
            await wait(500);
          };
          fcm.dispatch({ selection: { anchor: fcm.state.doc.length } });
          await typeIn("[= fr");
          ok(!items().some((t) => t.startsWith("from b")), `layer suggestions: not shared, other notes' layers aren't listed: ${JSON.stringify(items())}`);
          fcm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
          fcm.dispatch({ changes: { from: 0, to: fcm.state.doc.length, insert: "Here " }, selection: { anchor: 5 } });
          await wait(200);
          plugin().settings.layerNotes[`${dir}/`] = { hidden: [], groups: [], rules: [] };
          await typeIn("[= fr");
          for (let i = 0; i < 20 && !items().some((t) => t.startsWith("from b")); i++) await wait(100);
          ok(items().includes("from bIn other notes in the folder"), `layer suggestions: shared with the folder, its notes' layers are listed: ${JSON.stringify(items())}`);
          fcm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
          await wait(300);
          ok(fcm.state.doc.toString().startsWith("Here [= from b]"), `layer suggestions: picking one from the folder: ${JSON.stringify(fcm.state.doc.toString())}`);
        } catch (e) {
          ok(false, `layer suggestions (folder): ERROR ${e.message}`);
        } finally {
          fl.detach();
          delete plugin().settings.layerNotes[`${dir}/`];
          await app.vault.delete(a);
          await app.vault.delete(b);
          const folder = app.vault.getAbstractFileByPath(dir);
          if (folder) await app.vault.delete(folder, true);
          app.workspace.setActiveLeaf(leaf, { focus: true });
          await wait(200);
        }
      }

      // Rename a layer from the panel: every tag, and its settings.
      {
        await panel.refresh();
        const before = (cm.state.doc.toString().match(/\[l scene b\]/g) ?? []).length;
        await panel.renameLayer("scene b", "scene c");
        await wait(300);
        const text = cm.state.doc.toString();
        ok(before === 1 && text.includes("[l scene c]") && !text.includes("scene b"), `layers rename: the tags change: ${JSON.stringify(text.slice(text.indexOf("[l scene"), text.indexOf("[l scene") + 14))}`);
        ok(!JSON.stringify(plugin().settings.layerNotes[path]).includes("scene b"), "layers rename: the note's layer settings follow");
        leaf.view.editor.undo();
        await wait(200);
        ok(cm.state.doc.toString().includes("[l scene b]"), "layers rename: one undo puts it back");
        cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: body2 } });
        await wait(200);
      }

      // "And vice versa" makes two layers exclusive.
      {
        const c = plugin().settings.layerNotes[path] ?? { hidden: [], groups: [], rules: [] };
        c.hidden = [];
        c.rules = [{ when: { kind: "layer", name: "layer1", shown: true }, then: [{ show: false, kind: "layer", name: "layer2" }], both: true }];
        plugin().settings.layerNotes[path] = c;
        await plugin().saveSettings();
        await panel.refresh();
        panel.draw();
        box("layer2").click(); // hide layer2
        await wait(200);
        box("layer2").click(); // show it: layer1 hides
        await wait(300);
        ok(JSON.stringify(plugin().settings.layerNotes[path].hidden) === JSON.stringify(["layer1"]), `layers rules: and vice versa: ${JSON.stringify(plugin().settings.layerNotes[path].hidden)}`);
        box("layer1").click(); // show layer1: layer2 hides
        await wait(300);
        ok(JSON.stringify(plugin().settings.layerNotes[path].hidden) === JSON.stringify(["layer2"]), `layers rules: and vice versa, the first way: ${JSON.stringify(plugin().settings.layerNotes[path].hidden)}`);
        ok(panel.contentEl.querySelector(".arvnfig-layers-both input")?.checked === true, "layers rules: the vice versa checkbox shows");
      }

      // Setting off: tags show and nothing is hidden.
      plugin().settings.layers = false;
      cm.dispatch({ selection: { anchor: 0 } });
      await wait(200);
      ok(lineText("My text").includes("[l layer1]") && lineText("My text").includes("layer 2 and"), "layers: setting off shows everything as typed");
      plugin().settings.layers = true;
    } finally {
      plugin().settings.layers = true;
      plugin().settings.layerNotes = savedNotes;
      plugin().settings.layerOptions = savedLook;
      plugin().redrawLayers?.();
      await plugin().saveSettings();
      panelLeaf?.detach();
      if (leaf.view.getMode?.() !== "source") await leaf.setViewState({ type: "markdown", state: { file: path, mode: "source", source: false } });
    }
  }

  // Threads: [&name] across notes.
  if (want("threads")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const api = plugin().threadsApi;
    const savedThreads = { ...plugin().settings.threads };
    const path = leaf.view.file.path;
    const otherPath = "Thread Test Other.md";
    let other = null;
    let panelLeaf = null;
    const source = () => [...cm.contentDOM.querySelectorAll(".arvnfig-thread-source")].map((e) => e.textContent).join("");
    const widgets = () => [...cm.contentDOM.querySelectorAll(".arvnfig-thread")];
    const notices = () => [...document.querySelectorAll(".notice")].map((n) => n.textContent);
    const click = (el, opts = {}) => el.dispatchEvent(new MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true, ...opts }));
    const body3 = "Intro [&red herring]\n\nMiddle.\n\nEnd [&Red Herring|the clue]\n`[&code]` and [&solo]";
    try {
      Object.assign(plugin().settings.threads, { enabled: true, display: "right", reach: "linked", deleteLeaves: "text", color: "", ampersands: true });
      other = app.vault.getAbstractFileByPath(otherPath) ?? await app.vault.create(otherPath, "Elsewhere [&red herring]");
      // Linked to the test note, so it's within reach (Dev has other notes with threads).
      await app.vault.modify(other, "Elsewhere [&red herring] [[Strict Heading Test]]");
      for (let i = 0; i < 30 && !app.metadataCache.resolvedLinks[otherPath]?.[path]; i++) await wait(100);
      // Open in a tab of its own, so Alt+click goes there and leaves the test note's tab alone.
      const otherLeaf = app.workspace.getLeaf("tab");
      await otherLeaf.openFile(other);
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: body3 }, selection: { anchor: 0 } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      cm.dispatch({ selection: { anchor: cm.state.doc.line(3).from } });
      plugin().redrawThreads();
      await wait(300);
      const shown = widgets().map((w) => w.textContent);
      ok(JSON.stringify(shown) === JSON.stringify(["red herring🧵", "the clue🧵", "solo🧵"]), `threads: drawn as text and spool, not in code: ${JSON.stringify(shown)}`);

      // The cursor in a thread shows its source.
      cm.dispatch({ selection: { anchor: 8 } });
      await wait(200);
      ok(widgets().length === 2 && source() === "[&red herring]", `threads: the cursor in one shows its source: ${widgets().length} ${JSON.stringify(source())}`);
      // Like links: when the editor loses the focus, the thread goes back to its name and 🧵.
      cm.contentDOM.blur();
      await wait(200);
      ok(widgets().length === 3 && source() === "", `threads: drawn again when the editor loses focus: ${widgets().length} ${JSON.stringify(source())}`);
      cm.focus();
      await wait(200);
      ok(source() === "[&red herring]", `threads: its source shows again with the focus back: ${JSON.stringify(source())}`);
      cm.dispatch({ selection: { anchor: cm.state.doc.line(3).from } });
      await wait(200);

      // Click: next in this note; Shift+click: previous.
      const second = doc().indexOf("[&Red Herring|the clue]");
      click(widgets()[0]);
      await wait(300);
      ok(cm.state.selection.main.head === second + "[&Red Herring|the clue]".length, `threads: click goes to the next place: ${cm.state.selection.main.head}`);
      cm.dispatch({ selection: { anchor: cm.state.doc.line(3).from } });
      await wait(200);
      click(widgets()[1], { shiftKey: true });
      await wait(300);
      ok(cm.state.selection.main.head === "Intro [&red herring]".length, `threads: Shift+click goes to the previous one: ${cm.state.selection.main.head}`);
      cm.dispatch({ selection: { anchor: cm.state.doc.line(3).from } });
      await wait(200);
      click(widgets()[2]);
      await wait(300);
      ok(notices().some((n) => n.includes("solo: the only place in this note")), "threads: a thread used once says so");

      // Alt+click: other notes.
      click(widgets()[1], { altKey: true });
      await wait(800);
      ok(app.workspace.getActiveFile()?.path === otherPath, `threads: Alt+click goes to another note: ${app.workspace.getActiveFile()?.path}`);
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      cm.dispatch({ selection: { anchor: cm.state.doc.line(3).from } });

      // Before the other notes are read, the [& list doesn't wait: it lists this note's threads at once.
      {
        api.navigator.index.forget(otherPath);
        ok(!api.navigator.index.ready(leaf.view.file), "threads: the index knows a note is unread");
        const at = cm.state.doc.length;
        cm.dispatch({ changes: { from: at, insert: "\n[&so" }, selection: { anchor: at + 5 } });
        await wait(100);
        const e0 = leaf.view.editor;
        const t0 = api.suggest.onTrigger(e0.getCursor(), e0);
        const started = performance.now();
        const l0 = t0 ? await api.suggest.getSuggestions({ ...t0, editor: e0, file: leaf.view.file }) : [];
        ok(JSON.stringify(l0.map((x) => x.name)) === JSON.stringify(["solo"]) && performance.now() - started < 50, `threads: [& list before reading the vault: ${JSON.stringify(l0)} in ${Math.round(performance.now() - started)} ms`);
        await api.navigator.index.warm();
        ok(api.navigator.index.ready(leaf.view.file), "threads: reading in the background finishes");
        cm.dispatch({ changes: { from: at, to: cm.state.doc.length } });
      }
      // The [& list: names used, most used first; the one being typed left out.
      const names = await api.navigator.index.names(leaf.view.file, doc());
      ok(JSON.stringify(names) === JSON.stringify([{ name: "red herring", count: 3 }, { name: "solo", count: 1 }]), `threads: names across the vault: ${JSON.stringify(names)}`);
      cm.dispatch({ changes: { from: cm.state.doc.length, insert: "\n[&re" }, selection: { anchor: cm.state.doc.length + 5 } });
      await wait(100);
      const ed = leaf.view.editor;
      const cur = ed.getCursor();
      const trig = api.suggest.onTrigger(cur, ed);
      const list = trig ? await api.suggest.getSuggestions({ ...trig, editor: ed, file: leaf.view.file }) : [];
      ok(trig?.query === "re" && JSON.stringify(list.map((x) => x.name)) === JSON.stringify(["red herring"]), `threads: [& suggestions filter: ${JSON.stringify(list)}`);
      api.suggest.context = { ...trig, editor: ed, file: leaf.view.file };
      api.suggest.selectSuggestion(list[0]);
      ok(doc().endsWith("\n[&red herring]"), `threads: picking a suggestion completes it: ${JSON.stringify(doc().slice(-20))}`);
      cm.dispatch({ changes: { from: doc().lastIndexOf("\n[&red herring]"), to: cm.state.doc.length } });
      // Word starts, in order, inside a tag that's already closed: "[&r her|]".
      {
        const at = cm.state.doc.length;
        cm.dispatch({ changes: { from: at, insert: "\n[&r her]" }, selection: { anchor: at + 8 } });
        await wait(100);
        const t2 = api.suggest.onTrigger(ed.getCursor(), ed);
        const l2 = t2 ? await api.suggest.getSuggestions({ ...t2, editor: ed, file: leaf.view.file }) : [];
        ok(t2?.query === "r her" && JSON.stringify(l2.map((x) => x.name)) === JSON.stringify(["red herring"]), `threads: [& suggestions match word starts inside a tag: ${JSON.stringify(t2?.query)} ${JSON.stringify(l2)}`);
        cm.dispatch({ changes: { from: at, to: cm.state.doc.length } });
      }

      // Close the other note, so deleting changes it on disk.
      for (const l of app.workspace.getLeavesOfType("markdown")) if (l.view.file?.path === otherPath) l.detach();
      await wait(300);

      // The panel.
      app.commands.executeCommandById("arvnfig:open-threads-panel");
      await wait(800);
      panelLeaf = app.workspace.getLeavesOfType("arvnfig-threads")[0];
      const panel = panelLeaf?.view;
      app.workspace.setActiveLeaf(leaf, { focus: true });
      panel.select(null);
      await wait(800);
      const rows = [...panel.contentEl.querySelectorAll(".arvnfig-threads-thread > .arvnfig-threads-self")].map((r) => r.textContent);
      ok(rows.length === 2 && rows[0].startsWith("🧵 red herring") && rows[0].endsWith("3") && rows[1].includes("Used once"), `threads panel: lists the threads: ${JSON.stringify(rows)}`);
      const places = [...panel.contentEl.querySelectorAll(".arvnfig-threads-place")].map((p) => p.textContent);
      ok(places.includes("Intro") && places.includes("End the clue") && places.includes("Elsewhere [[Strict Heading Test]]"), `threads panel: each place's line: ${JSON.stringify(places)}`);

      // Delete: the alias text stays (setting), other notes change too.
      await panel.deleteThread("red herring", "red herring", [path, otherPath]);
      await wait(500);
      ok(doc() === "Intro\n\nMiddle.\n\nEnd the clue\n`[&code]` and [&solo]", `threads: delete leaves the alias text: ${JSON.stringify(doc())}`);
      const otherText = await app.vault.read(other);
      ok(otherText === "Elsewhere [[Strict Heading Test]]", `threads: delete changes closed notes on disk: ${JSON.stringify(otherText)}`);

      // Reading view draws threads too.
      await leaf.setViewState({ type: "markdown", state: { file: path, mode: "preview" } });
      await wait(800);
      const preview = leaf.view.previewMode.containerEl;
      ok(!!preview.querySelector(".arvnfig-thread, .brass-thread") && !preview.textContent.includes("[&solo]") && preview.textContent.includes("[&code]"), "threads: reading view draws them, not in code");
      await leaf.setViewState({ type: "markdown", state: { file: path, mode: "source", source: false } });
      await wait(500);

      // Off: plain text. And with Brass drawing threads, Arvnfig leaves them to it.
      plugin().settings.threads.enabled = false;
      plugin().redrawThreads();
      await wait(300);
      ok(widgets().length === 0 && lineOf("`[&code]` and [&solo]") !== undefined, "threads: setting off draws nothing");
      plugin().settings.threads.enabled = true;
      cm.dispatch({ selection: { anchor: 0 } });
      plugin().redrawThreads();
      await wait(300);
      ok(widgets().length > 0, `threads: drawn even with Brass on (threads moved to Arvnfig) (${widgets().length}, ${JSON.stringify(cm.state.doc.toString().slice(0, 120))})`);

      // Brass's Show and hide setting hides threads in a script: Arvnfig draws none.
      {
        const brass = app.plugins.plugins.brass;
        if (typeof brass?.threadWay !== "function") ok(false, "threads: Brass has threadWay (install the current Brass in Dev)");
        else {
          const real = brass.threadWay;
          ok(real(leaf.view.file) === "show", "threads: Brass says show for a plain note");
          for (const way of ["hide", "fold"]) {
            brass.threadWay = () => way;
            cm.dispatch({});
            await wait(200);
            ok(widgets().length === 0, `threads: none drawn when Brass's setting is "${way}" (${widgets().length})`);
          }
          brass.threadWay = real;
          cm.dispatch({});
          await wait(200);
          ok(widgets().length > 0, "threads: drawn again when Brass shows them");
        }
      }

      // Typing: "&&" starts a thread, "]" steps over its own "]".
      {
        app.workspace.setActiveLeaf(leaf, { focus: true });
        cm.focus();
        const EV = cm.constructor;
        const typeKey = (ch) => {
          const at = cm.state.selection.main.head;
          const handled = cm.state.facet(EV.inputHandler).some((h) => h(cm, at, at, ch, () => null));
          if (!handled) cm.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: "input.type" });
        };
        const lastLine = () => cm.state.doc.line(cm.state.doc.lines).text;
        // "&&" opens the same list, and "gen run" finds "gen is a runner".
        {
          const s0 = cm.state.doc.length;
          const add = "\nG [&gen is a runner] [&general]\nRun ";
          cm.dispatch({ changes: { from: s0, insert: add }, selection: { anchor: s0 + add.length } });
          typeKey("&"); typeKey("&");
          for (const ch of "gen run") typeKey(ch);
          const ed2 = leaf.view.editor;
          const t3 = api.suggest.onTrigger(ed2.getCursor(), ed2);
          const l3 = t3 ? await api.suggest.getSuggestions({ ...t3, editor: ed2, file: leaf.view.file }) : [];
          ok(lastLine() === "Run [&gen run]" && JSON.stringify(l3.map((x) => x.name)) === JSON.stringify(["gen is a runner"]), `threads: && then "gen run" suggests "gen is a runner": ${JSON.stringify(lastLine())} ${JSON.stringify(l3)}`);
          cm.dispatch({ changes: { from: s0, to: cm.state.doc.length } });
        }
        const start = cm.state.doc.length;
        cm.dispatch({ changes: { from: start, insert: "\nAmp " }, selection: { anchor: start + 5 } });
        typeKey("&"); typeKey("&");
        ok(lastLine() === "Amp [&]" && cm.state.selection.main.head === cm.state.doc.length - 1, `threads: && becomes [&] with the cursor inside (${JSON.stringify(lastLine())})`);
        for (const ch of "gun") typeKey(ch);
        typeKey("]");
        ok(lastLine() === "Amp [&gun]" && cm.state.selection.main.head === cm.state.doc.length, `threads: ] steps over the thread's own ] (${JSON.stringify(lastLine())})`);
        typeKey(" "); typeKey("["); typeKey("&"); typeKey("&");
        ok(lastLine().startsWith("Amp [&gun] [&&"), `threads: [&& stays as typed (${JSON.stringify(lastLine())})`);
        plugin().settings.threads.ampersands = false;
        cm.dispatch({ selection: { anchor: cm.state.doc.length } });
        typeKey(" "); typeKey("&"); typeKey("&");
        ok(lastLine().endsWith(" &&"), "threads: && stays as typed with the setting off");
        plugin().settings.threads.ampersands = true;
        const s2 = cm.state.doc.length;
        cm.dispatch({ changes: { from: 0, to: s2, insert: body3 }, selection: { anchor: 0 } });
        await wait(300);
      }

      // Color: a CSS variable on the window.
      plugin().settings.threads.color = "#123456";
      plugin().redrawThreads();
      ok(document.body.style.getPropertyValue("--arvnfig-thread-color") === "#123456", "threads: color set on the window");
      plugin().settings.threads.color = "";
      plugin().redrawThreads();
      ok(document.body.style.getPropertyValue("--arvnfig-thread-color") === "", "threads: no color = theme's orange");

      // Follow link with the cursor in a thread goes to its next place.
      {
        const first = body3.indexOf("[&red herring]") + 3;
        cm.dispatch({ selection: { anchor: first } });
        app.workspace.setActiveLeaf(leaf, { focus: true });
        const cmd = app.commands.commands["editor:follow-link"];
        const check = cmd.checkCallback ? cmd.checkCallback(true) : cmd.editorCheckCallback?.(true, leaf.view.editor, leaf.view);
        ok(check === true, "threads: Follow link is offered in a thread");
        app.commands.executeCommandById("editor:follow-link");
        await wait(400);
        const at = cm.state.selection.main.head;
        ok(at >= body3.indexOf("[&Red Herring") && at <= body3.indexOf("[&Red Herring") + 30, `threads: Follow link goes to the next place (${at})`);
      }

      // Brass's old settings come over.
      const got = api.fromBrass({ threadsEnabled: false, threadDisplay: "icon", threadColor: "#abcdef", threadDeleteLeaves: "nothing", threadAmpersands: false, other: 1 });
      ok(JSON.stringify(got) === JSON.stringify({ enabled: false, display: "icon", color: "#abcdef", deleteLeaves: "nothing", ampersands: false }), `threads: Brass settings carried over (${JSON.stringify(got)})`);
      ok(api.fromBrass({ fontSize: 12 }) === null, "threads: nothing to carry over without Brass thread settings");
    } finally {
      plugin().settings.threads = savedThreads;
      await plugin().saveSettings();
      plugin().redrawThreads();
      panelLeaf?.detach();
      for (const l of app.workspace.getLeavesOfType("markdown")) if (l.view.file?.path === otherPath) l.detach();
      if (other) await app.vault.delete(other);
      if (leaf.view.getMode?.() !== "source") await leaf.setViewState({ type: "markdown", state: { file: path, mode: "source", source: false } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
    }
  }

  // Next / previous mention of a link.
  if (want("mentions")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const path = leaf.view.file.path;
    const made = [];
    const make = async (p, text) => {
      const old = app.vault.getAbstractFileByPath(p);
      const file = old ?? await app.vault.create(p, text);
      if (old) await app.vault.modify(old, text);
      made.push(file);
      return file;
    };
    const notices = () => [...document.querySelectorAll(".notice")].map((n) => n.textContent);
    const run = async (id) => { const r = app.commands.executeCommandById(`arvnfig:${id}`); await wait(500); return r; };
    const active = () => app.workspace.activeLeaf?.view;
    const here = () => ({ path: active()?.file?.path, at: active()?.editor.cm.state.selection.main.head });
    const body4 = "x [[Mention Target]] y\n\n[[Mention Target|alias]] z\n[[Ghost Note]]";
    try {
      await make("Mention Target.md", "The target.");
      const noteB = await make("Mention Test B.md", "see [[Mention Target#Part]] and [[ghost note]]");
      // Open in a tab of its own, so going there leaves the test note's tab alone.
      await app.workspace.getLeaf("tab").openFile(noteB);
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: body4 } });
      for (let i = 0; i < 40 && !app.metadataCache.resolvedLinks["Mention Test B.md"]?.["Mention Target.md"]; i++) await wait(100);
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      const second = body4.indexOf("[[Mention Target|alias]]");
      cm.dispatch({ selection: { anchor: 5 } });
      await run("next-mention");
      ok(here().path === path && here().at === second + 2, `mentions: next goes to the next link in this note: ${JSON.stringify(here())}`);
      ok(notices().some((n) => n.includes("Mention Target: 2 of 3, in this note")), `mentions: says where you are: ${notices().slice(-1)}`);
      await run("next-mention");
      ok(here().path === "Mention Test B.md" && here().at === 6, `mentions: then the next note: ${JSON.stringify(here())}`);
      await run("next-mention");
      ok(here().path === path && here().at === 4, `mentions: wraps to the first: ${JSON.stringify(here())}`);
      await run("previous-mention");
      ok(here().path === "Mention Test B.md", `mentions: previous wraps back: ${JSON.stringify(here())}`);

      // Notes that don't exist yet, matched without case.
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      cm.dispatch({ selection: { anchor: body4.indexOf("[[Ghost") + 3 } });
      await run("next-mention");
      ok(here().path === "Mention Test B.md" && here().at === "see [[Mention Target#Part]] and ".length + 2, `mentions: links to a note that doesn't exist: ${JSON.stringify(here())}`);

      // On no link: the links to this note.
      const targetLeaf = app.workspace.getLeaf("tab");
      await targetLeaf.openFile(app.vault.getAbstractFileByPath("Mention Target.md"));
      app.workspace.setActiveLeaf(targetLeaf, { focus: true });
      await wait(400);
      await run("next-mention");
      ok(here().path === "Mention Test B.md", `mentions: on no link, steps through links to this note: ${JSON.stringify(here())}`);

      // Setting off: the commands aren't there.
      plugin().settings.mentions = false;
      ok(app.commands.findCommand("arvnfig:next-mention").checkCallback(true) === false, "mentions: setting off hides the commands");
      plugin().settings.mentions = true;
    } finally {
      plugin().settings.mentions = true;
      for (const file of made) {
        for (const l of app.workspace.getLeavesOfType("markdown")) if (l.view.file?.path === file.path) l.detach();
      }
      for (const file of made) await app.vault.delete(file);
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
    }
  }

  // Projects: the quick switcher and search start in the project; backgrounds.
  if (want("projects")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const savedProjects = JSON.parse(JSON.stringify(plugin().settings.projects));
    const made = [];
    let popout = null;
    let inside = null;
    const closePrompt = async () => { document.querySelectorAll(".modal-container .prompt").forEach((p) => p.closest(".modal-container")?.querySelector(".modal-bg")?.click()); app.workspace.activeModal?.close?.(); document.querySelectorAll(".modal-container").forEach((m) => m.remove()); await wait(200); };
    const prompt = () => document.querySelector(".prompt-input");
    // A 1x1 PNG.
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)).buffer;
    try {
      if (!app.vault.getAbstractFileByPath("Proj Test")) { await app.vault.createFolder("Proj Test"); made.push("Proj Test"); }
      const f1 = app.vault.getAbstractFileByPath("Proj Test/Inside.md") ?? await app.vault.create("Proj Test/Inside.md", "Inside the project.");
      const bg = app.vault.getAbstractFileByPath("Proj Test/bg.png") ?? await app.vault.createBinary("Proj Test/bg.png", png);
      made.unshift("Proj Test/Inside.md", "Proj Test/bg.png");
      Object.assign(plugin().settings.projects, { list: [{ folder: "Proj Test", background: "Proj Test/bg.png" }], scopeSwitcher: true, scopeSearch: true, backgrounds: true, strength: 0.25 });

      // Switcher from a note in the project.
      inside = app.workspace.getLeaf("split");
      await inside.openFile(f1);
      app.workspace.setActiveLeaf(inside, { focus: true });
      await wait(400);
      app.commands.executeCommandById("switcher:open");
      await wait(500);
      const typed = prompt()?.value;
      const shown = [...document.querySelectorAll(".prompt .suggestion-item")].map((e) => e.textContent).join(" | ");
      ok(typed === "Proj Test/" && shown.includes("Inside"), `projects: the quick switcher starts in the project: ${JSON.stringify(typed)} → ${shown.slice(0, 120)}`);
      await closePrompt();

      // Not in a project: nothing typed.
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      app.commands.executeCommandById("switcher:open");
      await wait(500);
      ok(prompt()?.value === "", `projects: outside a project the switcher is empty: ${JSON.stringify(prompt()?.value)}`);
      await closePrompt();

      // Search.
      app.workspace.setActiveLeaf(inside, { focus: true });
      await wait(300);
      app.commands.executeCommandById("global-search:open");
      await wait(600);
      const searchInput = app.workspace.getLeavesOfType("search")[0]?.view?.searchComponent?.inputEl;
      ok(searchInput?.value.startsWith('path:"Proj Test" '), `projects: search starts in the project: ${JSON.stringify(searchInput?.value)}`);
      app.workspace.getLeavesOfType("search")[0]?.view?.setQuery?.("");

      // Backgrounds: the project's pane gets the image; the test note's pane doesn't.
      plugin().repaintBackgrounds();
      await wait(300);
      ok(inside.containerEl.hasClass("arvnfig-project-bg") && inside.containerEl.style.getPropertyValue("--arvnfig-project-bg").includes("bg.png") && !leaf.containerEl.hasClass("arvnfig-project-bg"),
        "projects: a pane on a project note shows its background, others don't");
      // A window with only project notes: one image across it.
      popout = app.workspace.openPopoutLeaf();
      await popout.openFile(f1);
      await wait(1200);
      const root = popout.getContainer?.().containerEl;
      ok(!!root?.classList.contains("arvnfig-project-bg-root") && !!root.ownerDocument.getElementById("arvnfig-project-bg-css"), "projects: a window with one project shows it across the window");
      popout.detach();
      popout = null;
      await wait(500);
      // Off: no backgrounds.
      plugin().settings.projects.backgrounds = false;
      plugin().repaintBackgrounds();
      await wait(300);
      ok(!inside.containerEl.hasClass("arvnfig-project-bg"), "projects: backgrounds off");
    } finally {
      await closePrompt();
      popout?.detach();
      inside?.detach();
      plugin().settings.projects = savedProjects;
      await plugin().saveSettings();
      plugin().repaintBackgrounds();
      for (const p of made) { const x = app.vault.getAbstractFileByPath(p); if (x) await app.vault.delete(x, true); }
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
    }
  }

  // Link suggestions in the Rename heading box.
  if (want("rename")) {
    const box = () => document.querySelector(".modal.mod-file-rename textarea.rename-textarea");
    const items = () => [...document.querySelectorAll(".arvnfig-rename-suggest .suggestion-item")].map((e) => e.textContent);
    const typeIn = async (text) => {
      const b = box();
      b.value += text;
      b.setSelectionRange(b.value.length, b.value.length);
      b.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(150);
    };
    const key = async (k) => { box().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); await wait(150); };
    const made = [];
    try {
      const target = app.vault.getAbstractFileByPath("Rename Suggest Target.md") ?? await app.vault.create("Rename Suggest Target.md", "---\naliases: [Zebra Alias]\n---\nx");
      made.push(target);
      await wait(600);
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: "---\nstrict-headings: true\n---\n## Old name\nbody" } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      cm.dispatch({ selection: { anchor: cm.state.doc.toString().indexOf("Old name") + 2 } });
      app.commands.executeCommandById("editor:rename-heading");
      await wait(600);
      ok(!!box(), "rename suggest: the box opened");
      await typeIn(" [[Rename Sugg");
      ok(items().some((t) => t.startsWith("Rename Suggest Target")), `rename suggest: [[ lists notes: ${JSON.stringify(items().slice(0, 3))}`);
      await key("Enter");
      ok(box()?.value.endsWith("[[Rename Suggest Target]]") && items().length === 0, `rename suggest: Enter inserts the link, box stays open: ${JSON.stringify(box()?.value)}`);
      await typeIn(" [[zebra");
      ok(items().some((t) => t.startsWith("Zebra Alias")), `rename suggest: aliases too: ${JSON.stringify(items().slice(0, 3))}`);
      await key("Tab");
      ok(box()?.value.endsWith("[[Rename Suggest Target|Zebra Alias]]"), `rename suggest: an alias keeps its text: ${JSON.stringify(box()?.value)}`);
      await typeIn(" [[Rename");
      await key("Escape");
      ok(items().length === 0 && !!box(), "rename suggest: Esc closes the list, not the box");
    } finally {
      await closeModals();
      for (const f of made) await app.vault.delete(f);
    }
  }

  // Settings: the index of features at the top.
  // Join lines: selected lines, or the paragraph, into one line.
  if (want("join")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const saved = cm.state.doc.toString();
    try {
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      // Focusing can move the cursor a moment later: set the selection after the text.
      const set = async (text, anchor, head = anchor) => {
        cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text } });
        await wait(150);
        cm.dispatch({ selection: { anchor, head } });
      };
      const join = async () => { app.commands.executeCommandById("arvnfig:join-lines"); await wait(200); };
      const t1 = "Top\n\nThis.\nThis.\n\nThis.\n\nEnd";
      await set(t1, t1.indexOf("This."), t1.indexOf("End") - 2);
      await join();
      ok(cm.state.doc.toString() === "Top\n\nThis. This. This.\n\nEnd", `join: the selected lines and the blank lines between: ${JSON.stringify(cm.state.doc.toString())}`);
      leaf.view.editor.undo();
      await wait(100);
      ok(cm.state.doc.toString() === t1, "join: one undo");
      const t2 = "Para one\nstill one\n- and a bullet\n\nNext";
      await set(t2, 3);
      await join();
      ok(cm.state.doc.toString() === "Para one still one and a bullet\n\nNext", `join: the paragraph around the cursor, bullet off: ${JSON.stringify(cm.state.doc.toString())}`);
      const t3 = "Alone\n\n\nNext line\nmore";
      await set(t3, 2);
      await join();
      ok(cm.state.doc.toString() === "Alone Next line\nmore", `join: a line on its own joins the next: ${JSON.stringify(cm.state.doc.toString())}`);
      const t4 = "a\nb\n\nc\nd";
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: t4 }, selection: { anchor: 0, head: 0 } });
      cm.dispatch({ selection: cm.state.selection.constructor.create([cm.state.selection.constructor.cursor(0), cm.state.selection.constructor.cursor(5)]) });
      await join();
      ok(cm.state.doc.toString() === "a b\n\nc d", `join: several cursors: ${JSON.stringify(cm.state.doc.toString())}`);
      plugin().settings.joinLines.joiner = "";
      await set("日本語の\n文章", 0);
      await join();
      ok(cm.state.doc.toString() === "日本語の文章", `join: nothing between: ${JSON.stringify(cm.state.doc.toString())}`);
      plugin().settings.joinLines.joiner = " ";
    } finally {
      plugin().settings.joinLines.joiner = " ";
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: saved }, selection: { anchor: 0 } });
      await wait(200);
    }
  }

  // Wrap text: Wrap in quotes, and wrap commands added in settings.
  if (want("wrap")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const saved = cm.state.doc.toString();
    const savedWraps = plugin().settings.wraps.map((w) => ({ ...w }));
    try {
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      const set = async (text, anchor, head = anchor) => {
        cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text } });
        await wait(150);
        cm.dispatch({ selection: { anchor, head } });
      };
      const run = async (id) => { const r = app.commands.executeCommandById(id); await wait(200); return r; };
      const t1 = "She said hello there.";
      await set(t1, t1.indexOf("hello"), t1.indexOf("hello") + "hello there".length);
      await run("arvnfig:wrap-in-quotes");
      ok(doc() === "She said \"hello there\".", `wrap: the selection in quotes: ${JSON.stringify(doc())}`);
      const sel = cm.state.selection.main;
      ok(cm.state.sliceDoc(sel.from, sel.to) === "hello there", `wrap: the text stays selected inside the quotes: ${JSON.stringify(cm.state.sliceDoc(sel.from, sel.to))}`);
      leaf.view.editor.undo();
      await wait(100);
      ok(doc() === t1, "wrap: one undo");
      await set("  - a list item  \nnext", 6);
      await run("arvnfig:wrap-in-quotes");
      ok(doc() === "  - \"a list item\"  \nnext", `wrap: no selection wraps the line's text, bullet outside: ${JSON.stringify(doc())}`);
      ok(cm.state.selection.main.head === 7, `wrap: the cursor stays on its character: ${cm.state.selection.main.head}`);
      await set("one\ntwo", 0);
      cm.dispatch({ selection: cm.state.selection.constructor.create([cm.state.selection.constructor.cursor(0), cm.state.selection.constructor.cursor(7)]) });
      await run("arvnfig:wrap-in-quotes");
      ok(doc() === "\"one\"\n\"two\"", `wrap: several cursors: ${JSON.stringify(doc())}`);
      await set("\n", 0);
      await run("arvnfig:wrap-in-quotes");
      ok(doc() === "\n", "wrap: a blank line stays as it is");
      // A wrap command added in settings.
      plugin().settings.wraps = [{ open: "[[", close: "]]" }];
      plugin().syncWraps();
      const id = "arvnfig:wrap-custom-5b.5b-5d.5d";
      ok(app.commands.findCommand(id)?.name === "Arvnfig: Wrap in [[…]]", `wrap: an added wrap gets its command: ${app.commands.findCommand(id)?.name}`);
      await set("Jen and Blake", 0, 3);
      await run(id);
      ok(doc() === "[[Jen]] and Blake", `wrap: the added command wraps: ${JSON.stringify(doc())}`);
      plugin().settings.wraps = [];
      plugin().syncWraps();
      ok(!app.commands.findCommand(id), "wrap: removing it takes its command away");
    } finally {
      plugin().settings.wraps = savedWraps;
      plugin().syncWraps();
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: saved }, selection: { anchor: 0 } });
      await wait(200);
    }
  }

  // Headings to aliases, and picking one links the heading.
  if (want("leftoff")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const saved = cm.state.doc.toString();
    const savedLeftOff = { ...plugin().settings.leftOff };
    const markPath = "Left Off Test.md";
    let markFile = null;
    const offPath = "Left Off Test Off.md";
    let offFile = null;
    try {
      Object.assign(plugin().settings.leftOff, { jump: true, text: "= ⚓ left off here on {{date}} {{time}}", dailyLink: false, ask: false });
      for (let i = 0; i < 30 && !savedLeftOff.fromBrass && !plugin().settings.leftOff.fromBrass; i++) await wait(100);
      ok(plugin().settings.leftOff.fromBrass === true, "left off: Brass's settings were looked for once");
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(300);
      const body = "First paragraph\nstill first.\n\nSecond paragraph.";
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: body } });
      await wait(150);
      cm.dispatch({ selection: { anchor: 3 } });
      app.commands.executeCommandById("arvnfig:mark-left-off");
      await wait(200);
      const lines = doc().split("\n");
      ok(/^= ⚓ left off here on \d{4}-\d{2}-\d{2} \d+:\d{2} [ap]m$/.test(lines[3] ?? "") && lines[2] === "" && lines[4] === "", `left off: the marker goes under the paragraph, with blank lines: ${JSON.stringify(doc())}`);
      ok(cm.state.selection.main.head === 3, `left off: the cursor stays in its text: ${cm.state.selection.main.head}`);
      // Marking again moves it.
      cm.dispatch({ selection: { anchor: doc().length } });
      app.commands.executeCommandById("arvnfig:mark-left-off");
      await wait(200);
      ok((doc().match(/⚓/g) ?? []).length === 1 && /Second paragraph\.\n\n= ⚓/.test(doc()), `left off: marking again moves the marker: ${JSON.stringify(doc())}`);
      // Go to it.
      cm.dispatch({ selection: { anchor: 0 } });
      app.commands.executeCommandById("arvnfig:go-to-left-off");
      await wait(200);
      ok(cm.state.selection.main.head === doc().indexOf("Second paragraph.") + "Second paragraph.".length, `left off: go to it puts the cursor at the end of the text above: ${cm.state.selection.main.head}`);
      // Opening a note with a marker goes to it.
      markFile = app.vault.getAbstractFileByPath(markPath) ?? await app.vault.create(markPath, "");
      await app.vault.modify(markFile, "Top\n\n" + "Filler line.\n\n".repeat(60) + "Where I was.\n\n= ⚓ left off here on 2026-12-01 9:05 pm\n\nAfter.");
      const other = app.workspace.getLeaf("tab");
      await other.openFile(markFile);
      const ocm = other.view.editor.cm;
      const want = ocm.state.doc.toString().indexOf("Where I was.") + "Where I was.".length;
      for (let i = 0; i < 25 && ocm.state.selection.main.head !== want; i++) await wait(100);
      ok(ocm.state.selection.main.head === want, `left off: opening the note goes to the marker: ${ocm.state.selection.main.head} vs ${want}`);
      other.detach();
      // Off: opening doesn't move (another note, so nothing remembers where the first one was).
      plugin().settings.leftOff.jump = false;
      offFile = app.vault.getAbstractFileByPath(offPath) ?? await app.vault.create(offPath, "");
      await app.vault.modify(offFile, "Top\n\n" + "Filler line.\n\n".repeat(60) + "Where I was.\n\n= ⚓ left off here on 2026-12-01 9:05 pm\n\nAfter.");
      const other2 = app.workspace.getLeaf("tab");
      await other2.openFile(offFile);
      await wait(900);
      ok(other2.view.editor.cm.state.selection.main.head < 10, `left off: setting off, the note opens at the top: ${other2.view.editor.cm.state.selection.main.head}`);
      other2.detach();
      // Brass's settings, read from its data.json.
      ok(JSON.stringify(plugin().leftOffApi?.fromBrass({ leftOffText: "// stopped {{date}}", leftOffJump: false, leftOffAsk: true })) === JSON.stringify({ text: "// stopped {{date}}", jump: false, ask: true }), "left off: Brass's settings are read");
    } catch (e) {
      ok(false, `left off: ERROR ${e.message}`);
    } finally {
      Object.assign(plugin().settings.leftOff, savedLeftOff);
      if (markFile) await app.vault.delete(markFile);
      if (offFile) await app.vault.delete(offFile);
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: saved } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
    }
  }

  if (want("comments")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const saved = cm.state.doc.toString();
    const savedComments = { ...plugin().settings.comments };
    const p = "Arvnfig Comment Test.md";
    let file = null;
    let rleaf = null;
    const faded = () => [...cm.contentDOM.querySelectorAll(".arvnfig-comment")].map((e) => e.textContent);
    try {
      Object.assign(plugin().settings.comments, { enabled: true, marker: "//", opacity: 0.5 });
      plugin().restyleComments();
      app.workspace.setActiveLeaf(leaf, { focus: true });
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: "JOHN walks // fix this\nsee https://x.com\n// whole line\n`a // b`\nplain" } });
      await wait(300);
      const f1 = faded();
      ok(f1.includes("// fix this") && f1.includes("// whole line"), `comments: text after // is faded: ${JSON.stringify(f1)}`);
      ok(!f1.some((t) => t.includes("x.com")) && !f1.some((t) => t.includes("a // b")), `comments: urls and inline code aren't: ${JSON.stringify(f1)}`);
      const el = cm.contentDOM.querySelector(".arvnfig-comment");
      ok(el && Math.abs(parseFloat(getComputedStyle(el).opacity) - 0.5) < 0.01, `comments: faded to the set opacity: ${el && getComputedStyle(el).opacity}`);
      plugin().settings.comments.opacity = 0.3;
      plugin().restyleComments();
      await wait(100);
      ok(Math.abs(parseFloat(getComputedStyle(cm.contentDOM.querySelector(".arvnfig-comment")).opacity) - 0.3) < 0.01, "comments: changing the setting changes it");
      // Typing a marker fades the rest of the line.
      cm.dispatch({ changes: { from: cm.state.doc.length - 2, insert: " // " }, userEvent: "input.type" });
      await wait(200);
      ok(faded().includes("// in"), `comments: typing the marker fades the rest: ${JSON.stringify(faded())}`);
      // Own marker.
      plugin().settings.comments.marker = ";;";
      plugin().restyleComments();
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: "a ;; mine\nb // not now" } });
      await wait(300);
      ok(JSON.stringify(faded()) === JSON.stringify([";; mine"]), `comments: own marker: ${JSON.stringify(faded())}`);
      // Off.
      plugin().settings.comments.enabled = false;
      plugin().restyleComments();
      await wait(200);
      ok(faded().length === 0, "comments: off, nothing is faded");
      // Reading view.
      Object.assign(plugin().settings.comments, { enabled: true, marker: "//" });
      plugin().restyleComments();
      file = app.vault.getAbstractFileByPath(p) ?? await app.vault.create(p, "");
      await app.vault.modify(file, "Line one // aside **bold** end\nLine two\n\nhttps://x.com stays\n\n- item // note\n");
      rleaf = app.workspace.getLeaf("tab");
      await rleaf.openFile(file, { state: { mode: "preview" } });
      await wait(800);
      const rd = [...rleaf.view.containerEl.querySelectorAll(".markdown-preview-view .arvnfig-comment")].map((e) => e.textContent);
      ok(rd.includes("// aside bold end") && rd.includes("// note") && !rd.some((t) => t.includes("Line two") || t.includes("x.com")), `comments: reading view fades to the line's end only: ${JSON.stringify(rd)}`);
      rleaf.detach();
      rleaf = null;

      // Hidden: a note whose property is false.
      Object.assign(plugin().settings.comments, { guard: "ask", showByDefault: true, hiddenMark: false });
      plugin().restyleComments();
      app.workspace.setActiveLeaf(leaf, { focus: true });
      const hiddenText = "---\nshow_arvnfig_comments: false\n---\nFirst line // model note\n// whole model line\nSecond line\nThird";
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: hiddenText }, selection: { anchor: hiddenText.length } });
      await wait(300);
      const lineText = (n) => [...cm.contentDOM.querySelectorAll(".cm-line")].map((e) => e.textContent);
      const shownLines = lineText().join("|");
      ok(!shownLines.includes("model note") && !shownLines.includes("whole model line") && shownLines.includes("First line") && shownLines.includes("Second line"), `comments hidden: left out of the editor: ${shownLines}`);
      ok(!lineText().some((t) => t === ""), `comments hidden: a whole-line comment leaves no blank line: ${JSON.stringify(lineText())}`);
      const icons = () => cm.contentDOM.querySelectorAll(".arvnfig-comment-lines-icon").length;
      ok(icons() === 1, `comments hidden: an icon marks the hidden line: ${icons()}`);
      cm.dispatch({ changes: { from: doc().indexOf("Second line"), insert: "// another\n// and another\n" } });
      await wait(200);
      ok(icons() === 1 && !lineText().join("|").includes("another"), `comments hidden: lines in a row share one icon: ${icons()}`);
      cm.dispatch({ changes: { from: doc().indexOf("Third"), insert: "// apart\n" } });
      await wait(200);
      ok(icons() === 2, `comments hidden: a run elsewhere gets its own icon: ${icons()}`);
      const iconEl = cm.contentDOM.querySelector(".arvnfig-comment-lines-icon");
      iconEl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      await wait(200);
      ok(lineText().join("|").includes("// whole model line"), "comments hidden: clicking the icon shows the first comment");
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: hiddenText }, selection: { anchor: hiddenText.length } });
      await wait(200);
      // The cursor on the line shows it.
      cm.dispatch({ selection: { anchor: doc().indexOf("First line") } });
      await wait(150);
      ok(lineText().join("|").includes("// model note") && faded().includes("// model note"), `comments hidden: the cursor's line shows its comment, faded: ${JSON.stringify(faded())}`);
      // The find bar's current match shows the comment it's in, with and without Find bar options.
      {
        const bar = leaf.view.editMode.search;
        const savedBarOptions = plugin().settings.findBarOptions;
        try {
          for (const barOptions of [true, false]) {
            plugin().settings.findBarOptions = barOptions;
            cm.dispatch({ selection: { anchor: doc().length } });
            app.workspace.setActiveLeaf(leaf, { focus: true });
            app.commands.executeCommandById("editor:open-search");
            await wait(200);
            const find = async (q) => { bar.searchInputEl.value = q; bar.searchInputEl.dispatchEvent(new Event("input", { bubbles: true })); await wait(200); };
            await find("model line");
            ok(lineText().join("|").includes("// whole model line") && !lineText().join("|").includes("model note"), `comments hidden, find${barOptions ? " (options on)" : ""}: a match in a hidden comment line shows it: ${lineText().join("|")}`);
            await find("model note");
            ok(lineText().join("|").includes("// model note") && !lineText().join("|").includes("whole model line"), `comments hidden, find${barOptions ? " (options on)" : ""}: a match in a comment after text shows it, the other hides again: ${lineText().join("|")}`);
            await find("Second");
            ok(!lineText().join("|").includes("model"), `comments hidden, find${barOptions ? " (options on)" : ""}: a match outside comments shows none: ${lineText().join("|")}`);
            await find("model line");
            bar.searchInputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
            await wait(250);
            if (bar.searchContainerEl.isConnected) { bar.hide(); await wait(200); }
            // Closing the bar puts the cursor on the match, so the comment stays; moving off it hides it.
            ok(lineText().join("|").includes("// whole model line"), `comments hidden, find${barOptions ? " (options on)" : ""}: closing the bar leaves the cursor's comment shown: ${lineText().join("|")}`);
            cm.dispatch({ selection: { anchor: doc().length } });
            await wait(150);
            ok(!lineText().join("|").includes("model"), `comments hidden, find${barOptions ? " (options on)" : ""}: after closing, moving off hides it again: ${lineText().join("|")}`);
          }
        } finally {
          plugin().settings.findBarOptions = savedBarOptions;
          if (bar.searchContainerEl.isConnected) bar.hide();
        }
      }
      // Status bar.
      cm.dispatch({ selection: { anchor: doc().length } });
      await wait(400);
      const st = document.querySelector(".arvnfig-comments-status");
      ok(st && st.isShown() && st.textContent === "💬 2 hidden", `comments hidden: the status bar counts them: ${st?.textContent}`);
      // Deleting a selection with hidden comments asks first; Cancel keeps them.
      const before = doc();
      const bodyFrom = doc().indexOf("First line");
      const secondTo = doc().indexOf("Second line") + "Second line".length;
      cm.dispatch({ selection: { anchor: bodyFrom + 6, head: secondTo } });
      await wait(100);
      cm.dispatch(cm.state.update({ changes: { from: bodyFrom + 6, to: secondTo, insert: "" }, userEvent: "delete.selection" }));
      await wait(300);
      let modal = document.querySelector(".modal.arvnfig-confirm-delete");
      // The selection starts on the first line, so its comment shows and isn't counted.
      ok(modal && doc() === before && /1 hidden comment(?!s)/.test(modal.textContent) && modal.textContent.includes("// whole model line") && !modal.textContent.includes("model note"), `comments guard: asks first about the hidden one, and nothing is deleted yet: ${modal?.textContent}`);
      modal?.querySelector(".mod-cancel")?.click();
      await wait(200);
      ok(doc() === before, "comments guard: Cancel keeps the text");
      // Confirm deletes.
      cm.dispatch({ selection: { anchor: bodyFrom + 6, head: secondTo } });
      cm.dispatch(cm.state.update({ changes: { from: bodyFrom + 6, to: secondTo, insert: "" }, userEvent: "delete.selection" }));
      await wait(300);
      modal = document.querySelector(".modal.arvnfig-confirm-delete");
      modal?.querySelector(".mod-warning")?.click();
      await wait(200);
      ok(doc().endsWith("---\nFirst \nThird"), `comments guard: Change anyway deletes: ${JSON.stringify(doc())}`);
      // Backspace across a collapsed comment line also asks; block mode just blocks.
      plugin().settings.comments.guard = "block";
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: hiddenText }, selection: { anchor: hiddenText.indexOf("Second line") } });
      await wait(150);
      const b2 = doc();
      const at = doc().indexOf("Second line");
      cm.dispatch(cm.state.update({ changes: { from: at - 1, to: at }, userEvent: "delete.backward" }));
      await wait(150);
      ok(doc() === b2, "comments guard, block: an edit into a hidden line is blocked");
      // Typing elsewhere is fine.
      cm.dispatch(cm.state.update({ changes: { from: doc().length, insert: "!" }, userEvent: "input.type" }));
      await wait(100);
      ok(doc().endsWith("Third!"), "comments guard: ordinary typing goes through");
      // Copy as clean text leaves hidden comments out.
      const clip = navigator.clipboard;
      const savedWrite = clip.writeText;
      let copied = null;
      clip.writeText = async (t) => { copied = t; };
      try {
        cm.dispatch({ selection: { anchor: doc().length } });
        app.commands.executeCommandById("arvnfig:copy-as-clean-text");
        for (let i = 0; i < 40 && copied === null; i++) await wait(25);
      } finally { clip.writeText = savedWrite; }
      ok(copied !== null && !copied.includes("model") && copied.includes("First line") && copied.includes("Second line"), `comments hidden: copy leaves them out: ${JSON.stringify(copied)}`);
      // The toggle command writes the property.
      plugin().settings.comments.guard = "ask";
      await app.vault.modify(file, "---\nshow_arvnfig_comments: false\n---\nKeep // secret aside\n// own line secret\nVisible\n");
      rleaf = app.workspace.getLeaf("tab");
      await rleaf.openFile(file, { state: { mode: "preview" } });
      await wait(900);
      const rtext = () => rleaf.view.containerEl.querySelector(".markdown-preview-view")?.textContent ?? "";
      ok(!rtext().includes("secret") && rtext().includes("Keep") && rtext().includes("Visible"), `comments hidden: reading view leaves them out: ${rtext()}`);
      app.workspace.setActiveLeaf(rleaf, { focus: true });
      app.commands.executeCommandById("arvnfig:toggle-comments");
      for (let i = 0; i < 30 && !(await app.vault.read(file)).includes("show_arvnfig_comments: true"); i++) await wait(100);
      ok((await app.vault.read(file)).includes("show_arvnfig_comments: true"), "comments: the command switches the property to true");
      // Reading view redraws when it's painted, which a window behind others
      // may not be: check a newly opened one instead.
      rleaf.detach();
      rleaf = app.workspace.getLeaf("tab");
      await rleaf.openFile(file, { state: { mode: "preview" } });
      for (let i = 0; i < 30 && !rtext().includes("secret"); i++) await wait(100);
      ok(rtext().includes("secret aside") && rtext().includes("own line secret"), `comments: reading view shows them after switching: ${rtext()}`);
    } catch (e) {
      ok(false, `comments: ERROR ${e.message}`);
    } finally {
      Object.assign(plugin().settings.comments, savedComments);
      plugin().restyleComments();
      rleaf?.detach();
      if (file) await app.vault.delete(file);
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: saved } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
    }
  }

  if (want("pane")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const p = "Arvnfig Pane Test.md";
    let file = null;
    let noteLeaf = null;
    try {
      file = app.vault.getAbstractFileByPath(p) ?? await app.vault.create(p, "");
      await app.vault.modify(file, "Body // a note\n");
      noteLeaf = app.workspace.getLeaf("tab");
      await noteLeaf.openFile(file);
      app.workspace.setActiveLeaf(noteLeaf, { focus: true });
      await wait(300);
      app.commands.executeCommandById("arvnfig:open-note-pane");
      await wait(500);
      const pane = () => app.workspace.getLeavesOfType("arvnfig-note")[0]?.view;
      const rows = () => [...(pane()?.contentEl.querySelectorAll(".setting-item") ?? [])];
      const row = (name) => rows().find((r) => r.querySelector(".setting-item-name")?.textContent === name);
      ok(pane() && pane().contentEl.querySelector("h4")?.textContent === "Arvnfig Pane Test", `pane: shows the current note: ${pane()?.contentEl.querySelector("h4")?.textContent}`);
      ok(row("Show comments") && row("Heading aliases") && row("Project"), `pane: lists the note's switches: ${rows().map((r) => r.querySelector(".setting-item-name")?.textContent).join(", ")}`);
      ok(/1 line comment/.test(row("Show comments")?.textContent ?? ""), `pane: counts the comments: ${row("Show comments")?.textContent}`);
      // Switching comments off writes the property.
      row("Show comments").querySelector(".checkbox-container").click();
      for (let i = 0; i < 30 && !(await app.vault.read(file)).includes("show_arvnfig_comments: false"); i++) await wait(100);
      ok((await app.vault.read(file)).includes("show_arvnfig_comments: false"), "pane: Show comments off writes the property");
      await wait(400);
      ok(row("Show comments")?.querySelector(".checkbox-container")?.classList.contains("is-enabled") === false, "pane: the switch shows it off after the redraw");
      // Heading aliases on writes its property.
      const aprop = plugin().settings.headingAliases.property;
      row("Heading aliases").querySelector(".checkbox-container").click();
      for (let i = 0; i < 30 && !(await app.vault.read(file)).includes(`${aprop}: true`); i++) await wait(100);
      ok((await app.vault.read(file)).includes(`${aprop}: true`), "pane: Heading aliases on writes its property");
      ok(/None/.test(row("Project")?.textContent ?? ""), `pane: no project: ${row("Project")?.textContent}`);
    } catch (e) {
      ok(false, `pane: ERROR ${e.message}`);
    } finally {
      app.workspace.getLeavesOfType("arvnfig-note").forEach((l) => l.detach());
      noteLeaf?.detach();
      if (file) await app.vault.delete(file);
      app.workspace.setActiveLeaf(leaf, { focus: true });
    }
  }

  if (want("folderfind")) {
    const dir = "Arvnfig Folder Find Test";
    const made = [];
    try {
      if (!app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir);
      made.push(await app.vault.create(`${dir}/A.md`, "The Cat sat.\ncat and cat"));
      made.push(await app.vault.create(`${dir}/B.md`, "no felines\nconcatenate"));
      made.push(await app.vault.create(`${dir}/Sub/C.md`.replace("/Sub", ""), "CAT"));
      const outside = await app.vault.create("Arvnfig Folder Find Outside.md", "cat outside");
      made.push(outside);
      app.workspace.setActiveLeaf(leaf, { focus: true });
      const aLeaf = app.workspace.getLeaf("tab");
      await aLeaf.openFile(made[0]);
      app.workspace.setActiveLeaf(aLeaf, { focus: true });
      await wait(200);
      app.commands.executeCommandById("arvnfig:find-in-folder");
      await wait(600);
      const view = app.workspace.getLeavesOfType("arvnfig-find-in-folder")[0]?.view;
      ok(view && view.pathInput.value === dir, `folder find: starts in the note's folder: ${view?.pathInput.value}`);
      const type = async (input, text) => { input.value = text; input.dispatchEvent(new Event("input")); };
      await type(view.findInput, "cat");
      await view.searchNow();
      const count = () => view.results.reduce((a, n) => a + n.hits.length, 0);
      ok(count() === 5 && view.results.length === 3, `folder find: finds in the folder only, any case: ${count()} in ${view.results.length}`);
      view.contentEl.querySelector('[data-option="wholeWord"]').click();
      await view.searching;
      ok(count() === 4, `folder find: whole word leaves out concatenate: ${count()}`);
      view.contentEl.querySelector('[data-option="matchCase"]').click();
      await view.searching;
      ok(count() === 2, `folder find: match case: ${count()}`);
      view.contentEl.querySelector('[data-option="matchCase"]').click();
      await view.searching;
      // Uncheck one match, replace the rest with preserve case.
      await type(view.replaceInput, "dog");
      view.contentEl.querySelector('[data-option="preserveCase"]').click();
      const firstHit = view.contentEl.querySelector(".arvnfig-find-hit input");
      firstHit.click();
      ok(view.chosen().matches === 3, `folder find: an unchecked match isn't counted: ${view.chosen().matches}`);
      view.contentEl.querySelector(".arvnfig-find-row.is-actions button").click();
      await wait(300);
      const modal = document.querySelector(".modal.arvnfig-find-confirm");
      const go = modal?.querySelector("button.mod-warning");
      ok(modal && /impacting 2 files\. Are you sure\?/.test(modal.textContent) && go.disabled, `folder find: the confirm box asks, Replace off: ${modal?.textContent}`);
      const input = modal.querySelector("input");
      input.value = "no"; input.dispatchEvent(new Event("input"));
      ok(go.disabled, "folder find: anything but yes keeps Replace off");
      input.value = "yes"; input.dispatchEvent(new Event("input"));
      ok(!go.disabled, "folder find: typing yes turns Replace on");
      go.click();
      for (let i = 0; i < 30 && !(await app.vault.read(made[0])).includes("dog"); i++) await wait(100);
      await wait(300);
      const a = await app.vault.read(made[0]);
      const c = await app.vault.read(made[2]);
      ok(a === "The Cat sat.\ndog and dog" && c === "DOG", `folder find: replaced the checked matches, case kept: ${JSON.stringify(a)} ${JSON.stringify(c)}`);
      ok((await app.vault.read(outside)) === "cat outside", "folder find: notes outside the folder aren't touched");
      aLeaf.detach();
    } catch (e) {
      ok(false, `folder find: ERROR ${e.message}`);
    } finally {
      app.workspace.getLeavesOfType("arvnfig-find-in-folder").forEach((l) => l.detach());
      document.querySelectorAll(".modal.arvnfig-find-confirm .mod-cancel").forEach((b) => b.click());
      for (const f of made) if (app.vault.getAbstractFileByPath(f.path)) await app.vault.delete(f);
      const d = app.vault.getAbstractFileByPath(dir);
      if (d) await app.vault.delete(d, true);
      app.workspace.setActiveLeaf(leaf, { focus: true });
    }
  }

  if (want("margin")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const saved = cm.state.doc.toString();
    const savedM = { ...plugin().settings.cursorMargin };
    try {
      Object.assign(plugin().settings.cursorMargin, { enabled: true, lines: 3 });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      const text = Array.from({ length: 300 }, (_, i) => `Line ${i + 1}`).join("\n");
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text }, selection: { anchor: 0 }, scrollIntoView: true });
      await wait(200);
      const bar = document.querySelector(".status-bar").getBoundingClientRect();
      const box = cm.scrollDOM.getBoundingClientRect();
      const bottom = Math.min(box.bottom, bar.left < box.right && bar.right > box.left ? bar.top : Infinity);
      const gap = () => bottom - cm.coordsAtPos(cm.state.selection.main.head).bottom;
      const lh = cm.defaultLineHeight;
      // Move down past the bottom: the editor scrolls, keeping 3 lines.
      const target = cm.state.doc.line(120).to;
      cm.dispatch({ selection: { anchor: target }, scrollIntoView: true });
      await wait(250);
      ok(gap() >= 3 * lh - 2, `margin: 3 lines kept below the cursor: ${gap().toFixed(0)}px, line ${lh.toFixed(0)}px`);
      // The last line too.
      cm.dispatch({ selection: { anchor: cm.state.doc.length }, scrollIntoView: true });
      await wait(250);
      ok(gap() >= 0, `margin: the last line clears the status bar: ${gap().toFixed(0)}px`);
      plugin().settings.cursorMargin.enabled = false;
      cm.dispatch({ selection: { anchor: 0 }, scrollIntoView: true });
      await wait(150);
      cm.dispatch({ selection: { anchor: target }, scrollIntoView: true });
      await wait(250);
      ok(gap() < 3 * lh - 2, `margin: off, the cursor can go to the edge: ${gap().toFixed(0)}px`);
    } catch (e) {
      ok(false, `margin: ERROR ${e.message}`);
    } finally {
      Object.assign(plugin().settings.cursorMargin, savedM);
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: saved }, selection: { anchor: 0 } });
    }
  }

  if (want("pasteimg")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const saved = cm.state.doc.toString();
    const wasOn = plugin().settings.pasteImages.enabled;
    const before = new Set(app.vault.getFiles().map((x) => x.path));
    const made = () => app.vault.getFiles().filter((x) => !before.has(x.path));
    const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const uri = `data:image/png;base64,${PNG}`;
    const put = (text, at = text.length) => cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text }, selection: { anchor: at } });
    const paste = async (types) => {
      const data = new DataTransfer();
      for (const [type, value] of Object.entries(types)) data.setData(type, value);
      cm.contentDOM.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      await wait(400);
      return cm.state.doc.toString();
    };
    try {
      plugin().settings.pasteImages.enabled = true;
      app.workspace.setActiveLeaf(leaf, { focus: true });
      put("Start ");
      let got = await paste({ "text/html": `<p>Hello <b>bold</b></p><p><img alt="image" src="${uri}" width="10"></p><p>After</p>`, "text/plain": "Hello bold After" });
      let files = made();
      ok(files.length === 1 && /^Pasted image \d{14}.*\.png$/.test(files[0].name), `pasteimg: HTML: one file saved: ${files.map((x) => x.path)}`);
      ok(!got.includes("base64") && !got.includes("arvnfig.invalid") && got.includes(`![[${files[0]?.name}]]`) && got.includes("**bold**") && got.includes("After"), `pasteimg: HTML: embed and text: ${JSON.stringify(got.slice(0, 200))}`);
      const bytes = files[0] ? new Uint8Array(await app.vault.readBinary(files[0])) : [];
      ok(btoa(String.fromCharCode(...bytes)) === PNG, "pasteimg: the file is the image");
      app.commands.executeCommandById("editor:undo");
      cm.focus();
      put("A  B", 2);
      got = await paste({ "text/plain": uri });
      ok(/^A !\[\[Pasted image [^\]]+\.png\]\] B$/.test(got), `pasteimg: plain text, at the cursor: ${JSON.stringify(got.slice(0, 120))}`);
      put("");
      got = await paste({ "text/plain": `![](${uri})\n![](${uri})` });
      const names = [...got.matchAll(/!\[\[([^\]]+)\]\]/g)].map((m) => m[1]);
      ok(names.length === 2 && names[0] !== names[1], `pasteimg: two images, two files: ${names}`);
      const n = made().length;
      put("```\n\n```", 4);
      got = await paste({ "text/plain": uri });
      ok(got.includes("base64") && made().length === n, "pasteimg: in a code block it stays text");
      put("");
      got = await paste({ "text/plain": "just words" });
      ok(got === "just words" && made().length === n, `pasteimg: ordinary paste is as before: ${JSON.stringify(got)}`);
      plugin().settings.pasteImages.enabled = false;
      put("");
      got = await paste({ "text/html": `<img src="${uri}">`, "text/plain": "" });
      ok(got.includes("base64") && made().length === n, `pasteimg: off: Obsidian pastes the text: ${JSON.stringify(got.slice(0, 60))}`);
    } catch (e) {
      ok(false, `pasteimg: ERROR ${e.message}`);
    } finally {
      plugin().settings.pasteImages.enabled = wasOn;
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: saved }, selection: { anchor: 0 } });
      for (const x of made()) if (/^Pasted image /.test(x.name)) await app.vault.delete(x);
    }
  }

  if (want("aliases")) {
    const plugin = () => app.plugins.plugins.arvnfig;
    const p = "Arvnfig Alias Test.md";
    const old = app.vault.getAbstractFileByPath(p);
    if (old) await app.vault.delete(old);
    const file = await app.vault.create(p, "---\naliases:\n  - Mine\n---\n# Office Room\ntext\n## Hall: east\n### Deep one\n# Office room\n");
    const saved = cm.state.doc.toString();
    try {
      for (let i = 0; i < 30 && !app.metadataCache.getFileCache(file)?.headings; i++) await wait(100);
      const otherLeaf = app.workspace.getLeaf("tab");
      await otherLeaf.openFile(file);
      await wait(400);
      app.commands.executeCommandById("arvnfig:headings-to-aliases");
      await wait(1200);
      const aliases = () => app.metadataCache.getFileCache(file)?.frontmatter?.aliases;
      ok(JSON.stringify(aliases()) === JSON.stringify(["Mine", "Office Room", "Hall east", "Deep one"]), `aliases: headings added after your own: ${JSON.stringify(aliases())}`);
      ok(JSON.stringify(plugin().settings.headingAliases.added[p]) === JSON.stringify(["Office Room", "Hall east", "Deep one"]), "aliases: remembers which it added");
      // Picking an alias in the suggestions inserts [[note|alias]]: that becomes a heading link.
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(200);
      cm.dispatch({ changes: { from: cm.state.doc.length, insert: "\nGo to [[]]" }, selection: { anchor: cm.state.doc.length + 9 } });
      const at = cm.state.selection.main.head;
      cm.dispatch({ changes: { from: at, insert: "Arvnfig Alias Test|Hall east" }, userEvent: "input.complete" });
      await wait(200);
      const last = () => cm.state.doc.line(cm.state.doc.lines).text;
      ok(last() === "Go to [[Arvnfig Alias Test#Hall east|Hall east]]", `aliases: picking one links the heading: ${JSON.stringify(last())}`);
      leaf.view.editor.undo();
      await wait(100);
      ok(last() === "Go to [[]]", `aliases: one undo takes the whole link: ${JSON.stringify(last())}`);
      cm.dispatch({ changes: { from: cm.state.doc.line(cm.state.doc.lines).to - 2, insert: "Arvnfig Alias Test|Mine" }, userEvent: "input.complete" });
      await wait(200);
      ok(last() === "Go to [[Arvnfig Alias Test|Mine]]", `aliases: your own alias stays a note link: ${JSON.stringify(last())}`);
      // A heading goes: its alias goes too, your own stays.
      await app.vault.process(file, (t) => t.replace("### Deep one\n", ""));
      for (let i = 0; i < 20 && (app.metadataCache.getFileCache(file)?.headings ?? []).some((h) => h.heading === "Deep one"); i++) await wait(100);
      app.workspace.setActiveLeaf(otherLeaf, { focus: true });
      app.commands.executeCommandById("arvnfig:headings-to-aliases");
      await wait(1200);
      ok(JSON.stringify(aliases()) === JSON.stringify(["Mine", "Office Room", "Hall east"]), `aliases: a removed heading's alias goes: ${JSON.stringify(aliases())}`);
      // Automatic, with the property.
      await app.fileManager.processFrontMatter(file, (fm) => { fm["heading aliases"] = true; });
      await app.vault.process(file, (t) => t + "## Brand new\n");
      await wait(2500);
      ok(aliases()?.includes("Brand new"), `aliases: with the property, updated when the note changes: ${JSON.stringify(aliases())}`);
      await app.fileManager.processFrontMatter(file, (fm) => { fm["heading aliases"] = false; });
      await wait(1500);
      app.commands.executeCommandById("arvnfig:remove-heading-aliases");
      await wait(1200);
      ok(JSON.stringify(aliases()) === JSON.stringify(["Mine"]), `aliases: Remove leaves your own: ${JSON.stringify(aliases())}`);
      otherLeaf.detach();
    } finally {
      cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: saved }, selection: { anchor: 0 } });
      delete plugin().settings.headingAliases.added[p];
      const f2 = app.vault.getAbstractFileByPath(p);
      if (f2) await app.vault.delete(f2);
      app.workspace.setActiveLeaf(leaf, { focus: true });
      await wait(200);
    }
  }

  if (want("settings")) {
    app.setting.open();
    app.setting.openTabById("arvnfig");
    await wait(800);
    try {
      const tab = app.setting.activeTab;
      const first = tab.containerEl.querySelector(".setting-item:not(.arvnfig-settings-search-row)");
      const rows = [...tab.containerEl.querySelectorAll(".arvnfig-feature")];
      ok(first?.textContent.startsWith("Features") && rows.length === app.plugins.plugins.arvnfig.features.length, `settings index: at the top, every feature: ${rows.length} of ${app.plugins.plugins.arvnfig.features.length}`);
      const names = rows.map((r) => r.querySelector(".setting-item-name").textContent);
      ok(names.includes("Strict headings") && names.includes("Copy as rich text / clean text"), `settings index: names: ${names.join(" | ")}`);
      // Alphabetical: the index, and the sections below it.
      const sorted = (list) => list.every((x, i) => i === 0 || list[i - 1].localeCompare(x) <= 0);
      ok(sorted(names), `settings index: alphabetical: ${names.join(" | ")}`);
      const headings = [...tab.containerEl.querySelectorAll(".setting-item-heading .setting-item-name")].map((e) => e.textContent).filter((t) => t !== "Features");
      ok(sorted(headings) && headings.length >= 10, `settings sections: alphabetical: ${headings.join(" | ")}`);
      // The search box: words match name or description; headings show for matching rows.
      {
        const input = tab.containerEl.querySelector(".arvnfig-settings-search-input");
        const visible = () => [...tab.containerEl.querySelectorAll(".setting-item-name")].filter((e) => e.offsetParent !== null).map((e) => e.textContent).filter(Boolean);
        const type = async (v) => { input.value = v; input.dispatchEvent(new Event("input")); await wait(100); };
        ok(document.activeElement !== null && input && tab.containerEl.querySelector(".arvnfig-settings-search-row") === tab.containerEl.querySelector(".setting-item"), "settings search: box at the top");
        await type("thread color");
        let v = visible();
        ok(v.includes("Thread color") && v.includes("Threads") && !v.includes("Enable strict headings"), `settings search: "thread color": ${v.join(" | ")}`);
        await type("strict");
        v = visible();
        ok(v.includes("Enable strict headings") && v.includes("Strict headings") && !v.includes("Thread color"), `settings search: a section's name shows it whole: ${v.length}`);
        await type("zzqx");
        ok(visible().length === 0 && [...tab.containerEl.querySelectorAll("p")].some((e) => e.offsetParent !== null && e.textContent === "No settings match."), "settings search: no match says so");
        await type("");
        ok(visible().includes("Thread color") && visible().includes("Enable strict headings"), "settings search: empty shows everything");
      }
      // Every arrow goes to a setting further down.
      const jumps = rows.map((r) => r.querySelector('[aria-label="Go to its settings"]')).filter(Boolean);
      const scroller = tab.containerEl.closest(".vertical-tab-content") ?? tab.containerEl;
      let moved = 0;
      for (const b of jumps) {
        scroller.scrollTop = 0;
        b.click();
        await wait(700);
        if (scroller.scrollTop > 0) moved++;
      }
      ok(jumps.length === app.plugins.plugins.arvnfig.features.filter((f) => f.setting).length && moved === jumps.length, `settings index: every "go to its settings" button scrolls: ${moved} of ${jumps.length}`);
      // Every keyboard button opens Hotkeys with Arvnfig's commands showing.
      const keys = rows.map((r) => [r.querySelector(".setting-item-name").textContent, r.querySelector('[aria-label="Set hotkeys for its commands"]')]).filter(([, b]) => b);
      const found = [];
      for (const [name, b] of keys) {
        app.setting.openTabById("arvnfig");
        await wait(400);
        const again = [...app.setting.activeTab.containerEl.querySelectorAll(".arvnfig-feature")]
          .find((r) => r.querySelector(".setting-item-name").textContent === name)
          .querySelector('[aria-label="Set hotkeys for its commands"]');
        again.click();
        await wait(500);
        const shown = [...app.setting.activeTab.containerEl.querySelectorAll(".setting-item-name")]
          .filter((e) => e.offsetParent !== null && /^Arvnfig: /.test(e.textContent)).length;
        found.push(`${name}: ${app.setting.activeTab.id} ${shown}`);
      }
      ok(keys.length === app.plugins.plugins.arvnfig.features.filter((f) => f.hotkeys).length && found.every((f) => / hotkeys [1-9]/.test(f)), `settings index: hotkey buttons open Hotkeys with the commands: ${found.join("; ")}`);
      app.setting.openTabById("arvnfig");
      await wait(400);
      const text = app.setting.activeTab.containerEl.textContent;
      ok(!/locked/i.test(text.replace(/blocked/gi, "")), `settings: strict headings, never "locked": ${(text.match(/.{0,30}locked.{0,30}/i) ?? [""])[0]}`);
    } finally {
      app.setting.close();
    }
  }

  } catch (e) { out.push("ERROR " + e.message + " | doc=" + JSON.stringify(cm.state.doc.toString())); }
  Object.assign(app.plugins.plugins.arvnfig.settings.lockedHeadings, savedSettings);
  // Sections that save settings saved the test values too: save the real ones.
  await app.plugins.plugins.arvnfig.saveSettings();
  await closeModals();
  cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: original } });
  await wait(2500);
  await app.vault.modify(f, original);
  if (opened) leaf.detach();
  return out.join("\n");
})()
