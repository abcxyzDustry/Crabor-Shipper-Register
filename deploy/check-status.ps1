# =============================================================================
#  Kiểm tra CRABOR backend + Cloudflare Tunnel có đang chạy không
#
#  Dùng sau khi bật máy (hoặc bất cứ lúc nào) để biết crabor.asia có sống.
#  Chạy KHÔNG cần quyền Administrator.
#
#      .\check-status.ps1
# =============================================================================

$ErrorActionPreference = 'SilentlyContinue'
$dir  = Split-Path -Parent $PSScriptRoot
$port = 3001
$pl = Select-String -Path (Join-Path $dir '.env') -Pattern '^PORT=(\d+)' | Select-Object -First 1
if ($pl) { $port = [int]$pl.Matches[0].Groups[1].Value }

$ok = $true
function Line($label, $value, $good) {
    $color = if ($good) { 'Green' } else { 'Red' }
    $mark  = if ($good) { 'OK  ' } else { 'FAIL' }
    Write-Host ("  [{0}] {1,-26} {2}" -f $mark, $label, $value) -ForegroundColor $color
}

Write-Host ''
Write-Host '=== TIEN TRINH ===' -ForegroundColor Cyan

$node = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -match 'server\.js' }
if ($node) { Line 'backend (node server.js)' "PID $($node.ProcessId)" $true }
else { Line 'backend (node server.js)' 'khong chay' $false; $ok = $false }

$cf = Get-Process cloudflared -ErrorAction SilentlyContinue
if ($cf) { Line 'cloudflared tunnel' "PID $($cf.Id -join ',')" $true }
else { Line 'cloudflared tunnel' 'khong chay' $false; $ok = $false }

Write-Host ''
Write-Host '=== CANG NOI BO ===' -ForegroundColor Cyan
$listen = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listen) {
    $addr = ($listen | Select-Object -ExpandProperty LocalAddress -Unique) -join ', '
    Line "port $port" "dang listen tren $addr" $true
    if ($addr -notmatch '127\.0\.0\.1|::1') {
        Write-Host '       [CANH BAO] Dang nghe tren moi dia chi, khong chi loopback.' -ForegroundColor Yellow
        Write-Host '       Kiểm tra HOST=127.0.0.1 trong .env' -ForegroundColor DarkGray
    }
} else { Line "port $port" 'khong co ket noi nao' $false; $ok = $false }

Write-Host ''
Write-Host '=== WEBSITE ===' -ForegroundColor Cyan
foreach ($h in @('crabor.asia', 'www.crabor.asia')) {
    try {
        $r = Invoke-WebRequest -Uri "https://$h/api/health" -TimeoutSec 20 -UseBasicParsing
        Line "https://$h" "HTTP $($r.StatusCode)  $($r.Content)" $true
    } catch {
        $code = $_.Exception.Response.StatusCode.value__
        Line "https://$h" "HTTP $code - $($_.Exception.Message)" $false
        $ok = $false
    }
}

Write-Host ''
if ($ok) {
    Write-Host '=> TAT CA BINH THUONG. crabor.asia dang hoat dong.' -ForegroundColor Green
} else {
    Write-Host '=> CO VAN DE. Xem log:' -ForegroundColor Red
    Write-Host "   $env:TEMP\crabor-node-err.log" -ForegroundColor DarkGray
    Write-Host "   $env:TEMP\crabor-cf-err.log"   -ForegroundColor DarkGray
    Write-Host ''
    Write-Host '   Thu chay lai thu cong:' -ForegroundColor Cyan
    Write-Host "   .\start-production.ps1" -ForegroundColor Cyan
}
Write-Host ''