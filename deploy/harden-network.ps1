# =============================================================================
#  Harden may chu CRABOR — gom 3 viec can Administrator vao mot lan chay
# =============================================================================
#  1. DNS WI-FI   — bo DNS chet 192.168.2.253
#     Wi-Fi hien tro 2 DNS: 192.168.23.5 (trong mang, OK) va
#     192.168.2.253 (thuoc subnet KHAC, ping that, DNS loi).
#     Windows hoi ca hai → moi lan phan giai ten deu phai cho timeout o
#     server chet. Day la nghien nhan manh nhat cho viec "laptop hay mat
#     mang": khong phai Wi-Fi rot ma la DNS bi treo.
#
#  2. KHOA CONG LAN — chan inbound 135/139/445/5040/7680 + 49664-49672
#     May sau NAT, khong IPv6 global, firewall BlockInbound, 0 rule allow.
#     Them rule chan tuong minh nhu lop phong thu thu hai.
#
#  3. WIFI POWER SAVING — tat hanh vi Windows cat nguon card khi khoa man hinh
#     Cong "khong cho may tat thiet bi de tiet kiem" da la Maximum Performance,
#     va Sleep after = Never (may khong ngu). Van con "cho phep may tat thiet
#     bi de tiet kiem" o muc thiet bi nen van bi cat nguon adapter AR9485.
#
#  CHU Y: dong 1 dung DNS router nen LAN phai trong file
#  deploy/wifi-dns-backup.txt de them lai neu router doi.
# =============================================================================

$ErrorActionPreference = 'Continue'

# ---- Tu nen quyen ----
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "Can quyen Administrator. Dang chay lai voi quyen cao..." -ForegroundColor Yellow
    Start-Process -FilePath 'powershell.exe' `
        -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" -Verb RunAs
    return
}

Write-Host ""
Write-Host "################ [1/3] DNS WI-FI ################" -ForegroundColor Cyan
$ifAlias = 'Wi-Fi'
$cur = (Get-DnsClientServerAddress -InterfaceAlias $ifAlias -AddressFamily IPv4).ServerAddresses
Write-Host ("  hien tai: " + ($cur -join ', ')) -ForegroundColor DarkGray

# Giu lai DNS dang hoat dong (co tra loi) — bo nhet xoa sach
$good = @()
foreach ($s in $cur) {
    $ok = Test-Connection -ComputerName $s -Count 1 -Quiet -ErrorAction SilentlyContinue
    if ($ok) { $good += $s; Write-Host ("    giu  : " + $s + " (ping OK)") }
    else { Write-Host ("    bo   : " + $s + " (ping that)") -ForegroundColor Yellow }
}
if ($good.Count -eq 0) {
    Write-Host "  KHONG tim thay DNS nao con song. Dung nguyen danh sach (nguy hiem)." -ForegroundColor Red
    Write-Host "  Hay bat dau lai may de router cap lai DNS, roi chay lai script nay." -ForegroundColor Yellow
} else {
    Set-DnsClientServerAddress -InterfaceAlias $ifAlias -ServerAddresses $good -ErrorAction SilentlyContinue
    ipconfig /flushdns | Out-Null
    $now = (Get-DnsClientServerAddress -InterfaceAlias $ifAlias -AddressFamily IPv4).ServerAddresses
    Write-Host ("  -> sau khi sua: " + ($now -join ', ')) -ForegroundColor Green
    # Luu lai de khoi phuc neu router doi
    $bk = Join-Path $PSScriptRoot 'wifi-dns-backup.txt'
    Set-Content -Path $bk -Value ($good -join ',') -Encoding ASCII
    Write-Host ("  da luu DNS vao " + $bk) -ForegroundColor DarkGray
}

Write-Host ""
Write-Host "################ [2/3] KHOA CONG LAN ################" -ForegroundColor Cyan
$BLOCK = 'CRABOR - Chan cong LAN khong can thiet'
$PORTS = @(135, 139, 445, 5040, 7680, 49664, 49665, 49666, 49667, 49668, 49669, 49670, 49671, 49672)
$old = Get-NetFirewallRule -DisplayName $BLOCK -ErrorAction SilentlyContinue
if ($old) { $old | Remove-NetFirewallRule; Write-Host "  da xoa rule cu" }
$n = 0
foreach ($p in $PORTS) {
    $rn = "$BLOCK - TCP $p"
    if (Get-NetFirewallRule -DisplayName $rn -ErrorAction SilentlyContinue) { continue }
    New-NetFirewallRule -DisplayName $rn -Direction Inbound -Action Block `
        -Protocol TCP -LocalPort $p -Profile Any -Enabled True | Out-Null
    $n++
}
Write-Host ("  da them $n rule chan") -ForegroundColor Green

Write-Host ""
Write-Host "################ [3/3] WIFI POWER SAVING ################" -ForegroundColor Cyan
$SUB = '19cbb8fa-5279-450e-9fac-8a3d5fedd0c1'
$SET = '12bbebe6-58d6-4636-95bb-3217ef867c1a'
$schemes = (powercfg /list 2>&1) | ForEach-Object {
    [regex]::Match($_, '([0-9a-f]{8}-[0-9a-f-]{27})').Groups[1].Value } | Where-Object { $_ }
foreach ($g in $schemes) {
    powercfg /setacvalueindex $g $SUB $SET 0 | Out-Null
    powercfg /setdcvalueindex $g $SUB $SET 0 | Out-Null
}
powercfg /setactive SCHEME_CURRENT | Out-Null
Write-Host ("  da ep Maximum Performance cho " + $schemes.Count + " scheme") -ForegroundColor Green

$np = 0
foreach ($a in (Get-CimInstance Win32_NetworkAdapter -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match 'Wi-Fi|Wireless|WLAN' -and $_.PNPDeviceID -match '^(PCI|USB)\\' })) {
    $dp = "HKLM:\SYSTEM\CurrentControlSet\Enum\$($a.PNPDeviceID)\Device Parameters"
    if (-not (Test-Path $dp)) { continue }
    $oldv = (Get-ItemProperty $dp -Name PnPCapabilities -ErrorAction SilentlyContinue).PnPCapabilities
    if ($null -eq $oldv) { $oldv = 0 }
    New-ItemProperty -Path $dp -Name PnPCapabilities -PropertyType DWord -Value ($oldv -bor 0x20) -Force | Out-Null
    $newv = (Get-ItemProperty $dp -Name PnPCapabilities).PnPCapabilities
    Write-Host ("  " + $a.Name + " : 0x{0:X} -> 0x{1:X}" -f $oldv, $newv) -ForegroundColor Green
    $np++
}

# fMinPowerTimeout — tat hanh vi WCM dat power timeout ngan
$k = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WcmSvc\GroupPolicy'
if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
New-ItemProperty -Path $k -Name fMinPowerTimeout -PropertyType DWord -Value 1 -Force | Out-Null
Write-Host ("  fMinPowerTimeout = " + (Get-ItemProperty $k).fMinPowerTimeout) -ForegroundColor Green

Write-Host ""
Write-Host "################ KET QUA ################" -ForegroundColor Cyan
$dns = (Get-DnsClientServerAddress -InterfaceAlias $ifAlias -AddressFamily IPv4).ServerAddresses
Write-Host ("  DNS Wi-Fi        : " + ($dns -join ', '))
Write-Host ("  rule chan cong   : " + @(Get-NetFirewallRule -DisplayName "$BLOCK*").Count)
Write-Host ("  adapter da khoa : " + $np)
Write-Host ""
Write-Host "  >>> Can TAI LAI MAY de thay doi thiet bi co hieu luc." -ForegroundColor Yellow
Write-Host "  >>> Sau khi tai lai, mo lai CRABOR Server." -ForegroundColor Yellow
Write-Host ""