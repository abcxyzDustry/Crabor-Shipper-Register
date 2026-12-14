# =============================================================================
#  Khoa cac cong LAN khong can thiet
# =============================================================================
#  KIEM TRA DA LAM:
#  - May sau NAT (192.168.23.32/24). Public IP la cua router.
#  - Khong co IPv6 global (chi co Teredo relay) -> NAT khong bi vuot.
#  - Windows Firewall: ON, "BlockInbound,AllowOutbound" ca 3 profile.
#  - 0 rule inbound dang Allow.
#  - Cloudflare Tunnel chi mo 3 hostname, con lai tra 404.
#
#  VAN DE CAN KHOA
#  Mot so dich vu Windows lang nghe tren 0.0.0.0 / :: (moi interface):
#    135   RPC Endpoint Mapper
#    139   NetBIOS Session
#    445   SMB (chia se tep)
#    5040  Connected Devices Platform (CDPSvc)
#    7680  Delivery Optimization
#    49664-49672  RPC dong gian
#  Hien tai chung bi firewall chan inbound nen tu Internet khong vao duoc.
#  Nhung neu sau nay co ai do them rule "Allow all", hoac bat firewall, thi
#  cac cong nay se lo ra ngay. Script nay them rule CHAN TUONG MINH cho
#  chung — lop phong thu thu hai, doc lap voi policy mac dinh.
#
#  CAN QUYEN ADMINISTRATOR (ghi rule firewall he thong).
#  Script tu nen quyen. Chay:
#    powershell -NoProfile -ExecutionPolicy Bypass -File deploy\lock-lan-ports.ps1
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

$BLOCK_NAME = 'CRABOR - Chan cong LAN khong can thiet'
# Cong khong nen mo cho may nay. 49664-49672 la dai dong RPC cua Windows.
$PORTS = @(135, 139, 445, 5040, 7680, 49664, 49665, 49666, 49667, 49668, 49669, 49670, 49671, 49672)

Write-Host ""
Write-Host "=== [1/3] Xoa rule chan cu (neu co) ===" -ForegroundColor Cyan
$old = Get-NetFirewallRule -DisplayName $BLOCK_NAME -ErrorAction SilentlyContinue
if ($old) { $old | Remove-NetFirewallRule; Write-Host "    da xoa rule cu" -ForegroundColor Green }
else { Write-Host "    chua co rule nao truoc do" }

Write-Host ""
Write-Host "=== [2/3] Them rule chan inbound ===" -ForegroundColor Cyan
foreach ($p in $PORTS) {
    $ruleName = "$BLOCK_NAME - TCP $p"
    if (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue) {
        Write-Host "    TCP $p : da co rule" -ForegroundColor DarkGray
        continue
    }
    New-NetFirewallRule -DisplayName $ruleName `
        -Direction Inbound -Action Block -Protocol TCP -LocalPort $p `
        -Profile Any -Enabled True | Out-Null
    Write-Host "    TCP $p : da chan" -ForegroundColor Green
}

Write-Host ""
Write-Host "=== [3/3] Ket qua ===" -ForegroundColor Cyan
$rules = Get-NetFirewallRule -DisplayName "$BLOCK_NAME*" -ErrorAction SilentlyContinue
Write-Host ("    so rule chan: " + $rules.Count) -ForegroundColor Green
$rules | Where-Object { $_.Enabled -eq 'True' } |
    ForEach-Object {
        $pf = $_ | Get-NetFirewallPortFilter
        "      {0,-14} {1} {2}" -f $_.Action, $pf.Protocol, $pf.LocalPort
    }

Write-Host ""
Write-Host "=== GHI CHU ===" -ForegroundColor Yellow
Write-Host "    Rule nay chan inbound tren may nay. KHONG chan ra internet va khong"
Write-Host "    chan phia may chu CRABOR (no di Cloudflare Tunnel, nen dung 3001"
Write-Host "    qua 127.0.0.1). Neu sau nay may khong len duoc internet qua may,"
Write-Host "    xoa rule:  Remove-NetFirewallRule -DisplayName 'CRABOR - Chan cong LAN khong can thiet*'"
Write-Host ""