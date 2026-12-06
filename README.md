# Arvnfig

Personal Obsidian plugin (id `arvnfig`).

- Strict headings: in notes with `strict-headings: true`, renaming a heading that links point to opens Obsidian's rename box, deleting one asks first, and find and replace that would change one asks, blocks or allows.
- Close tabs to the right / left: two commands (assign hotkeys in Obsidian) that close the tabs beside the active one in its own tab group only. Pinned tabs stay.
- Sync pane position: one command; every other pane showing the focused note jumps to its scroll position and cursor (edit or reading view, any window).
- Push selection to the bottom of this note / another note: two commands that move the selection (or the current line) to the end of a note. Respects strict headings. In notes with strict headings, links to a whole heading pushed to another note are updated (setting). Undoing a push to another note says what's left there.
- Even out panes: one command that snaps panes to an even split. Columns win over rows: with any panes side by side, only widths change; with stacked panes only, heights do. Columns are even across the window, ribbon included, so two columns meet in the center.
- Find options: match case, whole word, regex, find in selection and preserve case buttons in Obsidian's own find and replace bar (editing views). Alt+C / W / R / L / P while the bar has focus (Cmd+Option on a Mac). Opening the bar with several lines selected finds in them.
- Layers: text between `[l name]` and `[/l]` is on a layer (layers nest and repeat). The Layers panel (ribbon icon) shows and hides them, with groups made by dragging and if/then rules. Hidden layers fold away in the editor (the cursor shows them), and are left out of reading view and the copy commands.
- Threads: `[&name]` ties places together across notes. Each shows as its name and a 🧵: click for the next place in the note (Shift: previous), Alt+click for other notes, Ctrl/Cmd+click for the Threads panel. Typing `[&` lists the threads used. Ported from Brass (Apache 2.0, see `NOTICE`); while Brass draws its own threads, Arvnfig leaves them to it.
- Projects: register project folders. With the current note in one, the quick switcher opens with the project's path typed in and search with `path:"…"`, and each project can have a background image (per pane; across the window when every pane shows the same project).
- Copy as rich text / clean text: two commands that copy the selection, or the whole note without its properties. Rich text pastes as real headings, bold, links, lists and tables. Clean text has no Markdown and keeps link aliases, not targets.
- Next / previous mention of a link: two commands that step through every link to the note under the cursor (or to the current note), in this note and then in other notes. Works for notes that don't exist yet. Uses Obsidian's link index; no notes are read.
- Rename heading box: lists the links to the heading, and typing `[[` in it suggests notes and aliases.
- Heading-path link suggestions: after `[[#` or `[[Note#`, type words from parent headings then the heading, in order.

## Build

```
npm install
npm run build          # main.js
npm run install-vault  # build and copy into the dev vault
npm run install-notes  # build and copy into the main Notes vault
npm run release -- 0.1.1  # tag and publish a GitHub release (for BRAT users)
```

## Install with BRAT

In Obsidian, install BRAT, then **BRAT: Add a beta plugin for testing** and enter `euphonics/arvnfig`.

Tests run inside Obsidian: see `test/obsidian-tests.js`. Matching and replacement for the find options: `npm run test:find`. Clean text: `npm run test:clean`. Layers: `npm run test:layers`. Threads: `npm run test:threads`. Next mention: `npm run test:mentions`.
