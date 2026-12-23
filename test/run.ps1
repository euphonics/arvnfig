# Run the Arvnfig test suite in the Dev vault and print only what matters:
# failures, skips and the counts.
#
#   & test/run.ps1                   # every section (before install-notes)
#   & test/run.ps1 -Only layers      # one section while working on it
#   & test/run.ps1 -Only find,copy   # several
#
# Sections: strict, tabs, sync, push, panes, find, copy, alias, layers, threads, mentions, projects, rename, join, wrap, leftoff, comments, pane, folderfind, margin, pasteimg, aliases, settings
param([string[]]$Only = @())

# -Only find,copy arrives as a list; the suite takes one comma-separated string.
$Only = ($Only | ForEach-Object { $_ -split '[,\s]+' } | Where-Object { $_ }) -join ','

# Other sessions (Brass) test in the same Dev vault, and key-press tests type
# into whichever editor has focus. Take turns: a lock file under 10 minutes old
# that another session wrote means wait.
$lock = "C:\Users\arunc\Code\Obsidian Dev Vault\Dev\.test-lock"
$me = "Arvnfig"
$waited = 0
while ((Test-Path $lock) -and ((Get-Date) - (Get-Item $lock).LastWriteTime).TotalMinutes -lt 10) {
  $owner = (Get-Content $lock -Raw).Trim()
  if ($owner -eq $me) { break }
  if ($waited -ge 600) { "STOPPED: Dev is still in use by $owner (lock file). Try again later."; exit 1 }
  if ($waited -eq 0) { "Waiting: Dev is in use by $owner..." }
  Start-Sleep -Seconds 15
  $waited += 15
}
Set-Content -Path $lock -Value $me

$suite = (Join-Path $PSScriptRoot "obsidian-tests.js") -replace '\\', '/'
$code = "window.__arvnOnly='$Only';eval(require('fs').readFileSync('$suite','utf8'))"
$started = Get-Date
try {
  $out = obsidian vault=Dev eval code=$code
} finally {
  if ((Test-Path $lock) -and (Get-Content $lock -Raw).Trim() -eq $me) { Remove-Item $lock }
}
$seconds = [int]((Get-Date) - $started).TotalSeconds

$out | Select-String -CaseSensitive '^(=> )?(FAIL|ERROR|SKIP)' | ForEach-Object {
  $line = $_.Line -replace '^=> ', ''
  $line.Substring(0, [Math]::Min(300, $line.Length))
}
$pass = ($out | Select-String -CaseSensitive '^(=> )?PASS').Count
$fail = ($out | Select-String -CaseSensitive '^(=> )?(FAIL|ERROR)').Count
$sections = if ($Only) { $Only } else { "all" }
"PASS $pass  FAIL $fail  ($sections, ${seconds}s)"

# The suite puts its test note back as it was; say so if it didn't.
$note = "C:\Users\arunc\Code\Obsidian Dev Vault\Dev\Strict Heading Test.md"
$expected = "---`nstrict-headings: true`n---`n## Test"
if (((Get-Content $note -Raw) -replace "`r", '').Trim() -ne $expected) { "WARNING: $note wasn't restored" }
