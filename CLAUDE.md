# Arvnfig: agent instructions

Personal Obsidian plugin (id `arvnfig`). Feature reference lives in the
Notes vault note `Tech/Obsidian/Arvnfig Plugin — Setup Documentation.md`;
the wish list in `Arvnfig wishlist.md`.

## Pipeline

Per feature, keep it lean (author's rule, 2026-12-06): develop, test what
changed in Dev, install in Notes. Docs, the full suite, commits and pushes
wait until the author asks for them (step 4), so tokens go into the features.

1. **Develop** here, in `C:\Users\arunc\Code\arvnfig`.
2. **Test in the Dev vault** (`C:\Users\arunc\Code\Obsidian Dev Vault\Dev`,
   CLI `obsidian vault=Dev`). **Use `test/check.ps1` from PowerShell:** one
   command that type-checks, runs every pure Node test, builds into Dev,
   reloads Dev and waits until Arvnfig is back (no fixed sleep), then runs the
   suite. It prints a few lines: failures, skips, counts, CHECK OK/FAILED.
   `-Only <sections>` limits the Dev suite; `-NoDev` stops after the pure
   tests. `test/run.ps1` alone runs just the suite (no build or reload); it
   warns if the test note wasn't restored. Never test in the Notes vault.
   - **While working on a feature, run only its section:**
     `& test/check.ps1 -Only layers` (several: `-Only find,copy`). Sections:
     `strict`, `tabs`, `sync`, `push`, `panes`, `find`, `copy`, `alias`,
     `layers`, `threads`, `mentions`, `projects`, `rename`, `join`, `wrap`,
     `leftoff`, `comments`, `aliases`, `settings`. One section takes about 15–50 seconds; all of them
     about 3 minutes.
   - **Per feature, run only the sections and outside-Obsidian tests for
     what changed.** The full suite runs only in step 4.
   - The tests outside Obsidian (every `test:*` script in package.json) take
     seconds; `check.ps1` runs them all, and finds new ones by their name.
   - The settings tests count features from the plugin's own feature list
     (`features` on the plugin), so a new feature needs no count changes.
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
3. **When those tests pass,** run `npm run install-notes` without asking
   (it copies the build into the Notes vault, where the author tries it),
   then stop and report briefly: what changed, how to try it, what wasn't
   tested. Don't commit or push, and don't update the setup doc, the wish
   list or the vault changelog.
4. **Only when the author asks** ("full suite", "update docs", "wrap up"):
   run every section once (`& test/check.ps1`), update the setup doc (with its
   diagrams and history), mark wish list items done, add a vault changelog
   entry, and commit + push to GitHub. The uncommitted changes (`git status`,
   `git diff`) are the record of what this step has to catch up on.
5. **Release only on the author's explicit approval:**
   `npm run release -- x.y.z`. Releases are for other people who install
   with BRAT; the version goes up only here. One release per verified batch,
   never one per push. The Notes vault does not get Arvnfig through BRAT.

## Checks

- `npx tsc --noEmit -p .` before every install.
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
