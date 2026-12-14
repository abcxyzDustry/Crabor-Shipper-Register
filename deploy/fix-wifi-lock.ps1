# =============================================================================
#  KHOA WI-FI KHONG BI TAT KHI KHOA MAN HINH
# =============================================================================
#  VAN DE
#  May khong bao gio vao sleep (Sleep after = 0 = Never), nhung khi khoa man
#  hinh thi Wi-Fi van bi tat. Do man hinh tat, Windows duoc phep cat nguon card
#  mang. Tren may nay la Qualcomm Atheros AR9485 -- dong adapter cu, qua trinh
#  quan ly nang luong no, bat kiem tra lai se mat ket noi ngay.
#
#  DA Kiem TRA VA LOAI TRU
#  - Cong "khong cho may tat thiet bi de tiet kiem" (AC/DC) da la Maximum
#    Performance (0x0) -> khong phai nguyen nhan.
#  - Sleep after = 0 (Never), Hibernate after = 0 (Never) -> may khong ngu.
#  - AR9485 khong co thuoc tinh "Power Save" rieng trong Device Manager, phai
#    sua o tang registry.
#  - Khong tim thay phan mem OEM (Intel PROSet / Dell / Lenovo Vantage) gay ra.
#
#  SUA GI (2 muc)
#  1. fMinPowerTimeout = 1
#     Dich vu WCM (Windows Connection Manager) tu dat power timeout ngan lam
#     cho phai phai "tiet kiem" ngay khi man hinh tat. Policy nay tat hanh vi
#     do. Day la fix chinh thong dung cho tinh trang "WiFi mat ket noi khi
#     khoa man hinh / sleep".
#  2. PnPCapabilities = 0x20 cho card Wi-Fi
#     Bit 0x20 = "Allow the computer to turn off this device to save power" DA
#     TAT. Mac dinh Windows duoc phep cat nguon adapter, day moi la thu pham
#     truc tiep tren may nay.
#
#  CAN QUYEN ADMINISTRATOR (ghi HKLM + may tinh lai thiet bi).
#  Script tu nen quyen: chay
#      powershell -NoProfile -ExecutionPolicy Bypass -File deploy\fix-wifi-lock.ps1
# =============================================================================

$ErrorActionPreference = 'Stop'

$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "Can quyen Administrator. Dang chay lai voi quyen cao..." -ForegroundColor Yellow
    Start-Process -FilePath 'powershell.exe' `
        -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" -Verb RunAs
    return
}

$WCM_KEY = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WcmSvc\GroupPolicy'
$SUB_WIFI = '19cbb8fa-5279-450e-9fac-8a3d5fedd0c1'
$SET_SAVE = '12bbebe6-58d6-4636-95bb-3217ef867c1a'

Write-Host ""
Write-Host "=== [1/3] Bat minimum power timeout (WCM) ===" -ForegroundColor Cyan
if (-not (Test-Path $WCM_KEY)) { New-Item -Path $WCM_KEY -Force | Out-Null }
New-ItemProperty -Path $WCM_KEY -Name fMinPowerTimeout -PropertyType DWord -Value 1 -Force | Out-Null
Write-Host ("    fMinPowerTimeout = " + (Get-ItemProperty $WCM_KEY).fMinPowerTimeout) -ForegroundColor Green

Write-Host ""
Write-Host "=== [2/3] Ep Maximum Performance cho moi power scheme ===" -ForegroundColor Cyan
$n = 0
foreach ($line in (powercfg /list 2>&1)) {
    $g = [regex]::Match($line, '([0-9a-f]{8}-[0-9a-f-]{27})').Groups[1].Value
    if (-not $g) { continue }
    powercfg /setacvalueindex $g $SUB_WIFI $SET_SAVE 0 | Out-Null
    powercfg /setdcvalueindex $g $SUB_WIFI $SET_SAVE 0 | Out-Null
    $n++
}
powercfg /setactive SCHEME_CURRENT | Out-Null
Write-Host "    da ep $n scheme" -ForegroundColor Green

Write-Host ""
Write-Host "=== [3/3] Bat quyen tat nguon card Wi-Fi ===" -ForegroundColor Cyan
$adapters = Get-CimInstance Win32_NetworkAdapter -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match 'Wi-Fi|Wireless|WLAN' -and $_.PNPDeviceID -match '^(PCI|USB)\\' }
foreach ($a in $adapters) {
    $dp = "HKLM:\SYSTEM\CurrentControlSet\Enum\$($a.PNPDeviceID)\Device Parameters"
    if (-not (Test-Path $dp)) {
        Write-Host "    bo qua $($a.Name): khong tim thay Device Parameters" -ForegroundColor Yellow
        continue
    }
    $old = (Get-ItemProperty $dp -Name PnPCapabilities -ErrorAction SilentlyContinue).PnPCapabilities
    if ($null -eq $old) { $old = 0 }
    # OR bit 0x20, giu nguyen cac bit khac.
    # Dung New-ItemProperty -Force chu khong phai Set-ItemProperty: Set-ItemProperty
    # KHONG co tham so -Type, nen se nem loi runtime neu truyen vao.
    New-ItemProperty -Path $dp -Name PnPCapabilities -PropertyType DWord -Value ($old -bor 0x20) -Force | Out-Null
    $new = (Get-ItemProperty $dp -Name PnPCapabilities).PnPCapabilities
    Write-Host ("    " + $a.Name) -ForegroundColor Cyan
    Write-Host ("       PnPCapabilities 0x{0:X} -> 0x{1:X}  (0x20 = cam quyen tat nguon)" -f $old, $new) -ForegroundColor Green
}

Write-Host ""
Write-Host "=== Ket qua ===" -ForegroundColor Cyan
Write-Host ("    fMinPowerTimeout : " + (Get-ItemProperty $WCM_KEY).fMinPowerTimeout) -ForegroundColor Green
foreach ($a in $adapters) {
    $dp = "HKLM:\SYSTEM\CurrentControlSet\Enum\$($a.PNPDeviceID)\Device Parameters"
    if (Test-Path $dp) {
        $v = (Get-ItemProperty $dp -Name PnPCapabilities -ErrorAction SilentlyContinue).PnPCapabilities
        if ($null -eq $v) { $v = 0 }
        Write-Host ("    " + $a.Name + " : 0x{0:X}" -f $v) -ForegroundColor Green
    }
}
$ac = (powercfg /query SCHEME_CURRENT $SUB_WIFI $SET_SAVE 2>&1 | Select-String 'Current AC Power Setting Index').Line
$dc = (powercfg /query SCHEME_CURRENT $SUB_WIFI $SET_SAVE 2>&1 | Select-String 'Current DC Power Setting Index').Line
Write-Host ("    Wireless Power Saving " + $ac.Trim() + " / " + $dc.Trim()) -ForegroundColor Green

Write-Host ""
Write-Host "=== Can tai lai may de thay doi thiet bi co hieu luc ===" -ForegroundColor Yellow
Write-Host "    Dong app CRABOR Server truoc, tai lai may, roi mo lai app."
Write-Host ""
