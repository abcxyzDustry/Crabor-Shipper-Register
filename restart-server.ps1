# ============================================================
# restart-server.ps1 - Restart backend CRABOR an toan, 1 lenh duy nhat
#
# Van de no giai quyet: cong 3001 "bi chiem" khi khoi dong lai.
# Nguyen nhan: instance cu van con song va dang nghe cong -> instance moi
# bao EADDRINUSE va chet ngay. Script nay kill dung tien trinh dang nghe
# cong truoc, roi moi start 1 instance duy nhat (detached - song sot khi
# dong cua so/terminal), roi cho /api/health tra 200 moi thoi.
#
# Cach dung:
#   powershell -ExecutionPolicy Bypass -File restart-server.ps1
# ============================================================
$ErrorActionPreference = "Continue"
$repo = Split-Path -Parent $MyInvocation.MyCommand.Path

# Node uu tien ban v24 cai rieng, fallback ban trong PATH
$node = "C:\Users\Admin\node-v24.22.1-win-x64\node.exe"
if (-not (Test-Path $node)) { $node = "node" }

$port   = 3001
$outLog = Join-Path $repo "srv_local_out.log"
$errLog = Join-Path $repo "srv_local_err.log"

Write-Host "== 1. Kill tien trinh dang nghe cong $port =="
$listeners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listeners) {
  foreach ($l in $listeners) {
    $pidToKill = $l.OwningProcess
    if ($pidToKill -and $pidToKill -ne 0) {
      $procName = (Get-Process -Id $pidToKill -ErrorAction SilentlyContinue).ProcessName
      Write-Host ("   kill PID $pidToKill ($procName)")
      Stop-Process -Id $pidToKill -Force -ErrorAction SilentlyContinue
    }
  }
  Start-Sleep -Seconds 2
} else {
  Write-Host "   cong dang trong"
}

# Xac nhan da giai phong - neu khong duoc thi dung thay vi start de
$still = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($still) {
  Write-Host "!! Khong giai phong duoc cong $port - can kiem tra tay: netstat -ano | findstr :$port"
  exit 1
}

Write-Host "== 2. Start server (detached, log: srv_local_out.log / srv_local_err.log) =="
$p = Start-Process -FilePath $node -ArgumentList "server.js" -WorkingDirectory $repo -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog -PassThru
Write-Host ("   PID " + $p.Id)

Write-Host "== 3. Cho /api/health (toi da 25s) =="
$ok = $false
for ($i = 0; $i -lt 25; $i++) {
  Start-Sleep -Seconds 1
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/health" -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -eq 200) { $ok = $true; break }
  } catch { }
}
if ($ok) {
  Write-Host "OK - Server LIVE tai http://127.0.0.1:$port (PID $($p.Id)) - crabor.asia qua tunnel hoat dong binh thuong"
} else {
  Write-Host "!! Health chua 200 sau 25s - 15 dong cuoi cua log loi:"
  Get-Content $errLog -Tail 15 -ErrorAction SilentlyContinue
  exit 1
}
