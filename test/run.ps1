# Run the Arvnfig test suite in the Dev vault and print only what matters:
# failures, skips and the counts.
#
#   & test/run.ps1                   # every section (before install-notes)
#   & test/run.ps1 -Only layers      # one section while working on it
#   & test/run.ps1 -Only find,copy   # several
#
# Sections: strict, tabs, sync, push, panes, find, copy, alias, layers, settings
param([string[]]$Only = @())

# -Only find,copy arrives as a list; the suite takes one comma-separated string.
$Only = ($Only | ForEach-Object { $_ -split '[,\s]+' } | Where-Object { $_ }) -join ','

$suite = (Join-Path $PSScriptRoot "obsidian-tests.js") -replace '\\', '/'
$code = "window.__arvnOnly='$Only';eval(require('fs').readFileSync('$suite','utf8'))"
$started = Get-Date
$out = obsidian vault=Dev eval code=$code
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
