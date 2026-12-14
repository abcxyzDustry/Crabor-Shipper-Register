# =============================================================================
#  Khởi động CRABOR backend (production) + Cloudflare Tunnel
#
#  Dùng chế độ QUẢN LÝ CỤC BỘ: credentials-file + deploy\cloudflared-config.yml
#  (không dùng --token, vì token ép tunnel sang chế độ remotely-managed — khi
#  đó phải khai báo hostname trên dashboard Cloudflare thay vì trong file.)
#
#  Chạy:  chuột phải file này → Run with PowerShell
#  Dừng: nhấn Ctrl+C
#
#  Đăng ký tự chạy khi Windows khởi động:  .\register-autostart.ps1
# =============================================================================

$ErrorActionPreference = 'Stop'
$dir  = Split-Path -Parent $PSScriptRoot
Set-Location $dir

$cfg  = Join-Path $dir 'deploy\cloudflared-config.yml'
$cred = 'C:\Users\Admin\.cloudflared\2db56dde-799e-4c36-8661-07b1a4e5866f.json'
$cf   = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'

# ---- Kiểm tra trước khi chạy ----
$fail = $false
if (-not (Test-Path (Join-Path $dir '.env')))        { Write-Host "[LOI] Thieu file .env" -ForegroundColor Red; $fail = $true }
if (-not (Test-Path $cfg))                           { Write-Host "[LOI] Thieu $cfg"  -ForegroundColor Red; $fail = $true }
if (-not (Test-Path $cred))                          { Write-Host "[LOI] Thieu credentials tunnel: $cred" -ForegroundColor Red; $fail = $true }
if (-not (Test-Path $cf))                            { Write-Host "[LOI] Khong tim thay cloudflared.exe" -ForegroundColor Red; $fail = $true }
if ($fail) { Write-Host "`nChay lai sau khi sua cac thieu soat tren." -ForegroundColor Yellow; exit 1 }

# ---- Đọc cổng từ .env ----
$port = 3001
$pl = Select-String -Path (Join-Path $dir '.env') -Pattern '^PORT=(\d+)' | Select-Object -First 1
if ($pl) { $port = [int]$pl.Matches[0].Groups[1].Value }

# ---- Đóng gói chặt file .env (chứa DB URI + API keys) ----
# Bỏ quyền thừa: chỉ user hiện tại được đọc/ghi
& icacls (Join-Path $dir '.env') /inheritance:r /grant:r "$env:USERNAME`:(R,W)" 2>$null | Out-Null

Write-Host "==> [1/2] Backend  node server.js  (production, 127.0.0.1:$port)" -ForegroundColor Cyan
$node = Start-Process -FilePath 'node.exe' -ArgumentList 'server.js' `
        -WorkingDirectory $dir -PassThru -NoNewWindow `
        -RedirectStandardOutput "$env:TEMP\crabor-node.log" `
        -RedirectStandardError  "$env:TEMP\crabor-node-err.log"

# Chờ MongoDB kết nối + app listen trước khi bật tunnel,
# tránh lúc đầu Cloudflare bắn request vào cổng chưa mở -> 502
Start-Sleep -Seconds 12
if ($node.HasExited) {
    Write-Host "[LOI] Backend crash ngay. 20 dong log cuoi:" -ForegroundColor Red
    Get-Content "$env:TEMP\crabor-node-err.log" -Tail 20
    exit 1
}
try {
    $h = Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/health" -TimeoutSec 10 -UseBasicParsing
    Write-Host "      health -> HTTP $($h.StatusCode)" -ForegroundColor DarkGray
} catch {
    Write-Host "      [CANH BAO] health chua phan hoi. Van tien tuc tunnel." -ForegroundColor Yellow
}

Write-Host "==> [2/2] Cloudflare Tunnel  crabor.asia" -ForegroundColor Cyan
$tun = Start-Process -FilePath $cf `
        -ArgumentList 'tunnel','--no-autoupdate','--config',$cfg,'run','crabor-prod' `
        -PassThru -NoNewWindow `
        -RedirectStandardOutput "$env:TEMP\crabor-cf.log" `
        -RedirectStandardError  "$env:TEMP\crabor-cf-err.log"

Start-Sleep -Seconds 15

Write-Host ""
Write-Host "  https://crabor.asia" -ForegroundColor Green
Write-Host "  https://www.crabor.asia" -ForegroundColor Green
Write-Host ""
Write-Host "  backend PID $($node.Id)   tunnel PID $($tun.Id)" -ForegroundColor DarkGray
Write-Host "  log backend : $env:TEMP\crabor-node-err.log" -ForegroundColor DarkGray
Write-Host "  log tunnel  : $env:TEMP\crabor-cf-err.log" -ForegroundColor DarkGray
Write-Host ""
Write-Host "  Ctrl+C de dung ca hai." -ForegroundColor Yellow
Write-Host ""

# Giám sát: nếu 1 trong 2 chết thì tắt nốt cái kia
try {
    while (-not $node.HasExited -and -not $tun.HasExited) { Start-Sleep -Seconds 3 }
    Write-Host "`n[!] Mot trong hai tien trinh da ket thuc." -ForegroundColor Red
} finally {
    foreach ($p in @($tun, $node)) {
        if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
    }
    Write-Host "==> Da dung backend + tunnel." -ForegroundColor Yellow
}