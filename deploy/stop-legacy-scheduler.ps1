# =============================================================================
#  Dừng hẳn hệ thống cũ "Scheduled Task" và nhường production cho CRABOR Server
# =============================================================================
#  TỪ CÁI GÌ?
#  Trước đây production được chạy bằng Scheduled Task "\CRABOR Backend + Tunnel"
#  → deploy\start-production.ps1 → node server.js + cloudflared.
#  Sau đó bạn có app CRABOR Server (Electron), app này cũng muốn quản lý
#  backend + tunnel. Hai bên cùng tranh cổng 3001 nên app không bao giờ lấy
#  được cổng, và chỉ có Task cũ phục vụ crabor.asia.
#
#  LÀM GÌ?
#  1. Dừng + vô hiệu hóa Task (để sau khi đăng nhập Windows nó không giành
#     cổng lại).
#  2. Tắt tiến trình node.exe / cloudflared.exe còn sót lại. Script chạy
#     -NoNewWindow nên con không chết theo cha — phải kill riêng.
#
#  CẦN QUYỀN GÌ?
#  Cần Administrator. Task chạy ở session 0 và tiến trình con kế thừa quyền
#  đó, nên tài khoản thường báo "Access is denied".
#  Script tự nâng quyền: chuột phải → Run with PowerShell, hoặc chạy:
#      powershell -NoProfile -ExecutionPolicy Bypass -File deploy\stop-legacy-scheduler.ps1
#
#  AN TOÀN: chỉ kill tiến trình đang LẮNG NGHE cổng 3001 (hoặc là node
#  server.js của CRABOR) — không đụng tiến trình khác của bạn.
# =============================================================================

$ErrorActionPreference = 'Stop'

# ---- Tự nâng quyền nếu chưa có ----
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "Can quyen Administrator. Dang chay lai voi quyen cao..." -ForegroundColor Yellow
    Start-Process -FilePath 'powershell.exe' `
        -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" `
        -Verb RunAs
    return
}

$TASK = '\CRABOR Backend + Tunnel'
$PORT = 3001

Write-Host ""
Write-Host "=== [1/3] Dung va vo hieu hoa Scheduled Task ===" -ForegroundColor Cyan
try {
    schtasks /end /tn "$TASK" 2>&1 | ForEach-Object { "    $_" }
} catch { "    Khong dung duoc (co the task da dung): $_" }
try {
    schtasks /change /tn "$TASK" /disable 2>&1 | ForEach-Object { "    $_" }
} catch { "    Khong vo hieu hoa duoc: $_" }

Write-Host ""
Write-Host "=== [2/3] Tat tien trinh con con sot lai ===" -ForegroundColor Cyan

function Get-PortOwnerPid([int]$p) {
    $row = netstat -ano -p tcp | Select-String "LISTENING" |
            Where-Object { $_ -match "^\s*TCP\s+\S+:$p\s+\S+\s+LISTENING\s+(\d+)\s*$" } |
            Select-Object -First 1
    if ($row) { return [int]$row.Matches[0].Groups[1].Value }
    return $null
}

# node server.js của CRABOR: giữ khi PID giữ cổng, hoặc khi cmdline chứa server.js
$targets = @()
$portPid = Get-PortOwnerPid $PORT
if ($portPid) { $targets += $portPid }

foreach ($proc in (Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)) {
    if ($proc.Name -eq 'node.exe' -and $proc.CommandLine -match 'server\.js') { $targets += $proc.ProcessId }
    if ($proc.Name -eq 'cloudflared.exe' -and $proc.CommandLine -match 'crabor-prod') { $targets += $proc.ProcessId }
}
$targets = $targets | Sort-Object -Unique

if ($targets.Count -eq 0) {
    Write-Host "    Khong con tien trinh CRABOR nao." -ForegroundColor Green
} else {
    foreach ($pid_ in $targets) {
        $p = Get-CimInstance Win32_Process -Filter "ProcessId=$pid_" -ErrorAction SilentlyContinue
        if (-not $p) { continue }
        Write-Host "    PID $pid_  $($p.Name)" -ForegroundColor Yellow
        try {
            Stop-Process -Id $pid_ -Force -ErrorAction Stop
            Write-Host "      -> da tat" -ForegroundColor Green
        } catch {
            Write-Host "      -> KHONG tat duoc: $($_.Exception.Message)" -ForegroundColor Red
        }
    }
}

Write-Host ""
Write-Host "=== [3/3] Kiem tra ket qua ===" -ForegroundColor Cyan
Start-Sleep -Seconds 3
$still = Get-PortOwnerPid $PORT
if ($still) {
    Write-Host "    Con PID $still giu cong $PORT." -ForegroundColor Red
    Write-Host "    Hay mo Task Manager (Run as administrator) roi Ket thuc PID do." -ForegroundColor Red
} else {
    Write-Host "    Cong $PORT da trong." -ForegroundColor Green
}

$state = (schtasks /query /tn "$TASK" /fo LIST 2>&1 | Select-String 'Scheduled Task State').Line
Write-Host "    Task '$TASK': $state"

Write-Host ""
Write-Host "=== Xong. Bay gio hay mo CRABOR Server de no lam chu production ===" -ForegroundColor Cyan
Write-Host "    Task da dung nen crabor.asia se tam dung giay va bay len lai ngay" -ForegroundColor Yellow
Write-Host "    khi app khoi dong backend."
Write-Host ""
