# Arvnfig: agent instructions

Personal Obsidian plugin (id `arvnfig`). Feature reference lives in the
Notes vault note `Tech/Obsidian/Arvnfig Plugin — Setup Documentation.md`;
the wish list in `Arvnfig wishlist.md`.

## Pipeline (same for all of the author's Obsidian plugins)

1. **Develop** here, in `C:\Users\arunc\Code\arvnfig`.
2. **Test in the Dev vault** (`C:\Users\arunc\Code\Obsidian Dev Vault\Dev`,
   CLI `obsidian vault=Dev`): `npm run install-vault`, then run the suite with
   `test/run.ps1` from PowerShell. It prints only failures, skips and the
   counts, and warns if the test note wasn't restored. Never test in the
   Notes vault.
   - **While working on a feature, run only its section:**
     `& test/run.ps1 -Only layers` (several: `-Only find,copy`). Sections:
     `strict`, `tabs`, `sync`, `push`, `panes`, `find`, `copy`, `alias`,
     `layers`, `threads`, `mentions`, `projects`, `rename`, `settings`. One section takes about 15–50 seconds; all of them
     about 3 minutes.
   - **Run every section once** (`& test/run.ps1`) before step 3, and only
     then.
   - The tests outside Obsidian (`npm run test:clean`, `test:find`,
     `test:layers`, `test:threads`, `test:mentions`, `test:regions`) take seconds: run the one for the code
     you changed.
   - A new feature gets its own section: a block wrapped in
     `if (want("name")) { … }` in `test/obsidian-tests.js`, with its name
     added to `SECTIONS` there and in `test/run.ps1`'s comment.
   - Check that an edit to a test went in before running it again: a failed
     edit means rerunning the old test.
   - Other sessions (Brass) test in the same Dev vault, and their key-press
     tests type into whichever editor has focus. `test/run.ps1` takes turns
     through `Dev/.test-lock`: it waits while another session's lock is under
     10 minutes old, writes its own, and removes it after. Probes run with
     `obsidian eval` directly should do the same.
3. **When confident** (tests pass in Dev), do both, without asking:
   `npm run install-notes` (copies the build into the Notes vault, where the
   author verifies it) and commit + push to GitHub.
4. **Release only on the author's explicit approval:**
   `npm run release -- x.y.z`. Releases are for other people who install
   with BRAT; the version goes up only here. One release per verified batch,
   never one per push. The Notes vault does not get Arvnfig through BRAT.

## Checks

- `npx tsc --noEmit -p .` before committing.
- The test suite uses `Strict Heading Test.md` in the Dev vault and restores
  its content (`strict-headings: true`, `## Test`) and all Arvnfig settings.
- Editor commands only work in the focused window; the suite focuses the Dev
  window first, since Notes is usually open too.

## Rules

- Run `obsidian` commands from PowerShell, not Bash.
- Never call another plugin's prototype methods in probes (it can run their
  onload/onunload).
- New features go in `src/features/<name>.ts` with their own settings
  section in `src/main.ts`.
