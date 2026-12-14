param(
  [switch]$Install,
  [switch]$Uninstall,
  [string]$Root
)
# ============================================================================
#  Auto-commit cho CRABOR
#
#  Git hook chay sau moi: commit, merge, rebase, checkout, reset.
#  Script tu stage file da doi -> quet secret -> commit.
#  Co secret trong staged => huy stage, KHONG commit.
#
#  Cai:      powershell -ExecutionPolicy Bypass -File scripts\auto-commit.ps1 -Install
#  Go:       powershell -ExecutionPolicy Bypass -File scripts\auto-commit.ps1 -Uninstall
#  Chay 1 lan:  node scripts\auto-commit.js "commit message"
# ============================================================================

$Script = Join-Path $PSScriptRoot 'auto-commit.js'
$Base = if ($Root) { (Resolve-Path $Root).Path } else { Split-Path $PSScriptRoot -Parent }

if ($Uninstall) {
  foreach ($d in (Get-ChildItem $Base -Directory | Where-Object { Test-Path "$($_.FullName)\.git" })) {
    foreach ($ev in 'post-commit', 'post-merge', 'post-rewrite', 'post-checkout') {
      $h = Join-Path $d.FullName ".git\hooks\$ev"
      if (Test-Path $h) { Remove-Item $h -Force; Write-Host "  go hook: $($d.Name)/$ev" }
    }
  }
  Write-Host "Da go auto-commit khoi tat ca repo."
  exit
}

if ($Install) {
  $n = 0
  foreach ($d in (Get-ChildItem $Base -Directory | Where-Object { Test-Path "$($_.FullName)\.git" })) {
    $hooks = Join-Path $d.FullName '.git\hooks'
    if (-not (Test-Path $hooks)) { New-Item -ItemType Directory -Path $hooks -Force | Out-Null }

    # Duong dan phai dung dau "/" - hook chay bang sh, nguoc duong "\" khong chay.
    $shScript = $Script -replace '\\', '/'
    foreach ($ev in 'post-commit', 'post-merge', 'post-rewrite', 'post-checkout') {
      $h = Join-Path $hooks $ev
      [System.IO.File]::WriteAllText(
        $h,
        "#!/bin/sh`nnode `"$shScript`"`n",
        (New-Object System.Text.UTF8Encoding $false)
      )
    }
    $n++
    Write-Host "  da cai hook: $($d.Name)"
  }
  Write-Host ""
  Write-Host "Auto-commit da bat trong $n repo."
  Write-Host "Bo qua: .env, app-config.json, node_modules/, dist/, _exptest/"
  exit
}

node $Script $args