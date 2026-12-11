# Every check before a commit, in one command, printing only what matters:
# type check, the pure Node tests, a build into Dev, a Dev reload that waits
# until Arvnfig is back, then the suite in Dev.
#
#   & test/check.ps1                 # everything (npm run check)
#   & test/check.ps1 -Only comments  # Dev suite for some sections only
#   & test/check.ps1 -NoDev          # type check and pure tests only
param([string[]]$Only = @(), [switch]$NoDev)

$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
$started = Get-Date
$failed = $false
try {
  # 1. Type check.
  $tsc = npx tsc --noEmit -p . 2>&1
  if ($LASTEXITCODE -ne 0) { "TSC FAILED:"; $tsc | Select-Object -First 20; $failed = $true }
  else { "tsc ok" }

  # 2. Pure tests: every test:* script in package.json.
  $scripts = (Get-Content package.json -Raw | ConvertFrom-Json).scripts.PSObject.Properties.Name | Where-Object { $_ -like 'test:*' }
  $bad = @()
  foreach ($s in $scripts) {
    $out = npm run -s $s 2>&1
    if ($LASTEXITCODE -ne 0) {
      $bad += $s
      "FAIL $s"
      $out | Where-Object { "$_" -notmatch 'Reparsing as ES module|"type": "module"|trace-warnings' } | Select-Object -Last 12
    }
  }
  if ($bad.Count -eq 0) { "pure tests ok ($($scripts.Count) scripts)" } else { $failed = $true }

  if ($NoDev) { return }
  if ($failed) { "Stopped before Dev: fix the failures above first."; return }

  # 3. Build into Dev.
  $build = npm run -s install-vault 2>&1
  if ($LASTEXITCODE -ne 0) { "BUILD FAILED:"; $build | Select-Object -Last 15; $failed = $true; return }

  # 4. Reload Dev and wait until Arvnfig has loaded again (not a fixed sleep:
  # a run before the reload finishes reports PASS 0).
  $null = obsidian vault=Dev eval code="window.__arvnCheck=1;setTimeout(()=>location.reload(),100);'ok'"
  Start-Sleep -Seconds 3
  $ready = $false
  for ($i = 0; $i -lt 40 -and -not $ready; $i++) {
    $r = obsidian vault=Dev eval code="(!window.__arvnCheck&&app.workspace.layoutReady&&app.plugins.plugins.arvnfig?._loaded)?'ready':'wait'" 2>$null
    if ("$r" -match 'ready') { $ready = $true } else { Start-Sleep -Seconds 1 }
  }
  if (-not $ready) { "DEV DIDN'T RELOAD in 43 s: is Obsidian's Dev vault open?"; $failed = $true; return }
  # Let plugins finish their startup work (indexes, Brass's settings copy).
  Start-Sleep -Seconds 3

  # 5. The suite in Dev.
  $suite = & (Join-Path $PSScriptRoot "run.ps1") -Only $Only
  $suite
  if (($suite | Select-String -CaseSensitive 'FAIL [1-9]|STOPPED|ERROR') -or -not ($suite | Select-String 'PASS [1-9]')) { $failed = $true }
} finally {
  Pop-Location
  $seconds = [int]((Get-Date) - $started).TotalSeconds
  if ($failed) { "CHECK FAILED (${seconds}s)" } else { "CHECK OK (${seconds}s)" }
}
