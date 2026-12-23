# Arvnfig

A personal Obsidian plugin (id `arvnfig`) that collects editor features one at a time: layers of text you can show and hide, threads that tie places together across notes, project folders, stricter headings, better find and replace, and a set of pane, tab and text commands.

Settings → Arvnfig opens with a **Features** index: one line on what each feature does, a button to its settings and a button that opens Hotkeys for its commands. A search box at the top filters every setting by the words you type, and the features and their sections are in alphabetical order. Every feature can be turned off on its own. No hotkeys are set by default.

## Writing and structure

### Layers

Put text on a layer by wrapping it in tags, then show or hide layers from the **Layers** panel. It's for text that runs through a note but belongs to only one version: material for another draft, or a side character you're trying in and out of a scene.

```
My text. [= layer1]Part of layer 1, [= layer2]and layer 2[/=], back to layer 1. [/=]My other text.
```

- **Tags:** `[= name]` opens a layer and `[/=]` closes it. The older `[l name]` and `[/l]` still work, and both kinds can be mixed. Names can be anything, spaces included. A layer can appear any number of times in a note, and layers can be inside other layers.
- **Typing help:** typing `[=` lists the note's layers, or offers **New layer**. When the note shares its layers with its folder, the layers of the folder's other notes are listed too. **New layer** in the panel (or the **Insert a new layer** command) puts `[= ]` and `[/=]` at the cursor, or around the selection, ready for the name; typing `]` after the name steps over the one already there. Typing the `]` of an opening tag adds the closing tag, with the cursor between them.
- **Colors and styles:** each shown layer has its own color in the editor. New layers get colors that stay clear of the theme's accent, link, tag and highlight colors and the thread color, worked out again when the theme changes; add your own colors to avoid in settings. In the panel you can pick another color or make a layer bold, italic or underlined.
- **End marker:** in Live Preview, where tags are hidden, a small 📑 marks where a layer ends. Click it to show the tags.
- **In the editor:** hidden layers fold away. Put the cursor on a hidden layer and it shows faded, with its tags. The tags of shown layers appear while the cursor is in the layer. A tag without a partner gets a red underline.
- **Layers panel** (ribbon icon or **Open layers panel**):
  - checkboxes show and hide each layer, and Show all and Hide all do every layer;
  - double-click a name to rename the layer everywhere in the note, in one undoable step;
  - drag layers into **groups**, which show or hide together; collapse a group to its heading, or all of them with **Collapse groups**;
  - **rules** of the form *If [layer or group] is [shown / hidden], then [show / hide] [layer or group]*, with more actions and an **and vice versa** option that makes two layers exclusive. Rules can't loop.
- **Reading view and the copy commands** leave out hidden layers and all tags.
- **Saved per note, or per folder:** what's shown or hidden is stored in the plugin's settings, never in the note. A note's layer settings can be shared with every note in its folder, so layers with the same names behave the same everywhere in it.

### Threads

Tag places with `[&name]` to tie them together across notes: a theme, a question you keep coming back to, a setup and its payoff.

```
He hides the key under the mat. [&red herring]
```

- **In the editor** a thread shows as its name and a 🧵.
  - Click: the next place in this note. Shift+click: the previous one.
  - Alt+click: the next place in other notes.
  - Ctrl/Cmd+click: the thread in the **Threads** panel.
  - **Follow link** (Alt+Enter) on a thread goes to the next place.
- **Names** match without regard to case or extra spaces. `[&name|text]` shows the text in place of the name, with italic and bold, and `[&name|]` shows the 🧵 alone.
- **Typing help:** `[&` lists the threads you've used, most used first. Type the start of words in the name, in order, skipping any: `gen run` finds "gen is a runner". `&&` starts a new thread anywhere.
- **Threads panel:** every thread within reach with its notes and lines, and a delete-everywhere button that asks you to type YES.
- **Commands:** Next in thread, Previous in thread, and Next in thread, in other notes.
- **Reach:** the whole vault, the current project, or nearby notes (linked notes and the folder).
- Threads show in reading view and callouts too, in a color you choose.
- **With Brass:** threads moved here from Brass (Apache 2.0, see `NOTICE`). Brass keeps them out of a script's preview, page count and exports. When Brass's Show and hide setting folds or hides threads in a script, Arvnfig draws none there.

### Strict headings

In notes that opt in (`strict-headings: true`, the **Toggle strict headings in current note** command, or a whole-vault setting), you can't type straight into an existing heading. Changing a heading's text opens Obsidian's **Rename heading** box with your edit in it, so every link to the heading is updated. Deleting a linked heading asks first, and find and replace that would change one asks, blocks or allows (your choice for each case).

### Rename heading box

Whenever Obsidian's Rename heading box opens, it lists every link to that heading: note, line number and text. Click one to open it. Typing `[[` in the box suggests notes and aliases.

### Find headings by their parent headings

After `[[#` or `[[Note#`, type words from the parent headings and then the heading, in order: `[[#act 1 part 2 heading 3` finds "My heading 3" under "Act 1" › "Part 2". If the heading name is used more than once, the link gets the full path so it points to the right one.

### Headings to aliases

A note's headings become its aliases, so typing `[[office room` suggests it and picking it links the heading itself: `[[Locations#office room|office room]]`. For notes that hold many small sections (locations, characters). Run **Add this note's headings as aliases**, or give a note the checkbox property `heading aliases` to keep them updated. Aliases you added yourself are never removed. **Remove this note's heading aliases** takes away the ones Arvnfig added.

### Projects

Register the folders you work in as projects. A note is in a project when it's in that folder or below it.

- **Commands:** Make this note's folder a project, Make a folder a project…, and Stop using this note's project.
- **Other plugins:** folders that Brass, Longform or the Projects plugin treat as projects count too (setting).
- **Quick switcher** opens with the project's path typed in, so it lists the project's notes.
- **Search in all files** opens with `path:"…"` for the project.
- **Backgrounds:** each project can have a faint background image behind its panes. When every pane in a window shows the same project, one image spans the window.

### Where you left off

**Anchor: Mark where you left off** puts a marker, `= ⚓ left off here on 2026-12-09 8:37 am`, under the paragraph you're in, or moves the one already there. Opening the note later goes to it, unless a link, search result or your own scrolling already chose a place. **Anchor: Go to where you left off** goes there any time. Works in every note.

- **Settings:** the marker's text, with `{{date}}` and `{{time}}` and their formats; whether opening a note goes to the marker; linking the date to its daily note; asking before replacing a marker (Delete old, add new / Keep both / Cancel).
- **With Brass:** moved here from Brass (Apache 2.0, see `NOTICE`). The first time Arvnfig loads, it copies Brass's left-off settings. Markers are found by their text, so old ones keep working.

### Line comments

From `//` (or a marker you choose) to the end of the line is a comment, drawn faded. The marker counts at a line's start or after a space, so `https://` stays as it is; not in code or the properties.

Each note can hide its comments with the property `show_arvnfig_comments: false`. Set it with **Show or hide comments in this note**, or click the 💬 count in the status bar. Notes without the property follow a setting.

- **Hidden comments** are left out of the editor, reading view and the copy commands. A line that's only a comment collapses away, leaving a small 💬 in the left margin (one for lines in a row). Put the cursor on the line to see its comment. A hidden comment also shows while the find bar is on a match inside it.
- **Edits that would change a hidden comment** (typing or pasting over a selection, deleting, find and replace) ask first and list the comments; or block them, or allow them (setting).
- **For AI tools:** a model can keep its notes on `//` lines in a note with `show_arvnfig_comments: false`. The notes stay in the file for the model, out of your way while you write.

### Arvnfig pane

**Open the Arvnfig pane for this note** (command or ribbon icon) shows switches for the note you're in: **Show comments** (with the count), **Heading aliases**, and its **Project** (use this folder, choose one, or stop using it). The switches write the note's properties.

## Editing commands

### Find options in Obsidian's find bar

Adds VS Code-style buttons to Obsidian's own find and replace bar:

| Button | Shortcut | What it does |
|---|---|---|
| Match case | Alt+C | `John` doesn't find `JOHN` |
| Match whole word | Alt+W | `John` doesn't find `Johnson` |
| Use regular expression | Alt+R | The search is a JavaScript regular expression |
| Find in selection | Alt+L | Find and replace only inside the selected text |
| Preserve case | Alt+P | The replacement follows each match's capitalization |

- Shortcuts work only while the bar has focus (Cmd+Option on a Mac). Choices are remembered across notes.
- **Regex replace** supports `$1`, `$<name>`, `$&`, `\n`, `\t`, and `\U` / `\L` / `\u` / `\l` to change case.
- **Preserve case:** replacing `john` with `mary` turns `JOHN` into `MARY` and `John` into `Mary`, word by word when the word counts match.
- **Find in selection** shades the searched text and keeps the count, highlights and replace inside it. Opening the bar with several lines selected turns it on by itself.
- Replace all is one undo step.

### Find and replace in a folder

**Find and replace in this folder** opens a sidebar panel with the same options as the find bar (match case, whole word, regex, preserve case). **In** starts on the current note's folder; empty means the whole vault. Results are grouped by note, each match with a checkbox and its replacement shown; click one to open it.

- **Replace** changes only the checked matches, after you type `yes` to "This is a destructive change impacting X files. Are you sure?". There's no undo.
- A note changed since the search keeps any match that no longer lines up.
- Strict headings and the hidden-comment guard don't check these replacements.

### Keep the cursor clear of the bottom

When typing or moving the cursor scrolls the note, the cursor stays some lines (3 by default, 0–10) above the bottom, measured from the top of the status bar where it covers the note. Setting, on by default.

### Paste encoded images as pictures

Some apps, like Microsoft Teams, copy an image as a long run of text (`data:image/png;base64,…`). Pasting one saves the image in your attachment folder and embeds it, with any text copied alongside. Not in code or the properties. Setting, on by default.

### Push selection to the bottom

**Push selection to bottom of this note** and **Push selection to bottom of another note** move the selection, or the current line, to the end of a note in one step. The note list puts the last note you pushed to first.

- Several selections move together, in order. Properties never move.
- The other note is written before the text is removed here, so nothing is lost.
- Undo in the same note puts the text back. After a push to another note, a notice says what's left there.
- Respects strict headings. When a whole heading moves to another note, links to it are updated to point there (setting).

### Join lines

**Join lines** joins the selected lines, or the current paragraph, into one line. Each line break, with blank lines and spaces around it, becomes one space. List bullets, checkboxes, quote marks and heading marks come off the joined lines (setting). Works with several cursors in one undo step.

### Wrap text

**Wrap in quotes** puts “ ” around the selection, or the current line's text (its indent, bullet, checkbox, `>` or `#` stay outside). Add your own wraps in settings, such as `**` or `[[ ]]`: each gets its own command, Wrap in ….

### Copy as rich text / clean text

Two commands copy the selection, or the whole note without its properties.

- **Copy as rich text** pastes into Google Docs, Word or Gmail with real headings, bold, italics, links, lists, quotes, tables, footnotes and images.
- **Copy as clean text** removes the Markdown and keeps your lines and indents. Link aliases are kept, not their targets.
- Hidden layers, layer tags and hidden comments are left out. How each kind of Markdown is copied can be changed in settings.

## Panes and tabs

### Close tabs to the right / left

Two commands close the tabs beside the active one, in its own tab group only. Pinned tabs stay open.

### Sync pane position

When one note is open in several panes, **Sync pane position** moves every other pane on that note to the focused pane's top line and cursor. Works in editing and reading view and across windows.

### Even out panes

**Even out panes** snaps the panes in the window to an even split. With any panes side by side, only widths change. With stacked panes only, heights do. Columns are even across the whole window, ribbon included, so two columns meet in the center.

## Paused

**Next / previous mention of a link** steps through every link to a note, in this note and then in others, using Obsidian's link index. Threads cover what it was for, so its commands are hidden for now (`SHOW_MENTIONS` in `src/main.ts`).

## Install with BRAT

In Obsidian, install BRAT, then **BRAT: Add a beta plugin for testing** and enter `euphonics/arvnfig`.

## Build

```
npm install
npm run build          # main.js
npm run install-vault  # build and copy into the dev vault
npm run install-notes  # build and copy into the main Notes vault
npm run release -- 0.1.1  # tag and publish a GitHub release (for BRAT users)
```

## Tests

`npm run check` (or `test/check.ps1`) runs everything: type check, the pure tests, a build into the Dev vault and the Obsidian suite. Most tests run inside Obsidian: see `test/obsidian-tests.js` (`test/run.ps1` runs just those, `-Only` for some sections). Pure tests run in Node:

- Find options: `npm run test:find`
- Clean text: `npm run test:clean`
- Layers: `npm run test:layers`
- Layer regions: `npm run test:regions`
- Threads: `npm run test:threads`
- Mentions: `npm run test:mentions`
- Heading aliases: `npm run test:aliases`
- Join lines: `npm run test:join`
- Wrap text: `npm run test:wrap`
- Where you left off: `npm run test:leftoff`
- Line comments: `npm run test:comments`
- Layer colors: `npm run test:palette`
- Paste encoded images: `npm run test:paste`
