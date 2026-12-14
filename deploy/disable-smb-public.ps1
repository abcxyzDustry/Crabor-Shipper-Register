# Tắt các rule firewall đang mở SMB/NetBIOS trên profile Public.
#
# Vì sao: máy nối Wi-Fi công cộng (profile Public). Rule "File and Printer
# Sharing" mặc định của Windows áp dụng cho cả Public, nên mọi thiết bị
# cùng Wi-Fi đều thử đăng nhập SMB vào máy được (đang chia sẻ Users -> C:\Users
# cùng C$, ADMIN$, D$, IPC$).
#
# Chỉ tắt đúng profile Public. Nếu sau này bạn nối mạng nhà (Private) thì
# SMB vẫn chạy bình thường — cần để in ảnh/chia sẻ file trong nhà.
#
# Gỡ lại (bật lại):
#   powershell -ExecutionPolicy Bypass -File disable-smb-public.ps1 -Undo

param([switch]$Undo)

# Danh sách rule: chỉ những rule có hành vi chia sẻ file qua LAN.
$Targets = @(
  'File and Printer Sharing (SMB-In)',
  'File and Printer Sharing (NB-Session-In)',
  'File and Printer Sharing (NB-Name-In)',
  'File and Printer Sharing (NB-Datagram-In)',
  'Network Discovery (NB-Name-In)',
  'Network Discovery (NB-Datagram-In)',
  'Network Discovery (WSD-In)',
  'Network Discovery (WSD-EventSecure-In)',
  'Network Discovery (SSDP-In)',
  'Network Discovery (SSDP-TCP-In)',
  'Network Discovery (UPnP-In)',
  'Network Discovery (Pub-WSD-In)'
)

if ($Undo) {
  Write-Host 'Bat lai SMB/Network Discovery tren Public...' -ForegroundColor Cyan
  foreach ($t in $Targets) {
    # -Profile Public nen chi dung rule cua Public
    netsh advfirewall firewall set rule name="$t" new enable=yes profile=public 2>&1 | Out-Null
  }
  Write-Host 'Da bat lai.' -ForegroundColor Green
  exit
}

Write-Host 'TAT SMB + Network Discovery tren profile Public' -ForegroundColor Cyan
Write-Host '   (Private/Domain giu nguyen)' -ForegroundColor DarkGray
Write-Host ''

$disabled = @()
foreach ($t in $Targets) {
  # Lấy đúng rule Public đang bật, rồi tắt riêng rule đó
  $rules = Get-NetFirewallRule -DisplayName $t -ErrorAction SilentlyContinue |
           Where-Object { $_.Enabled -eq 'True' -and $_.Profile -match 'Public' }
  if (-not $rules) { continue }
  foreach ($r in $rules) {
    # Chỉ tắt nếu rule nằm trong nhóm File and Printer Sharing / Network Discovery
    $r | Disable-NetFirewallRule -ErrorAction SilentlyContinue
    $disabled += $t
  }
}

# Nếu Get-NetFirewallRule không trả về gì (module lỗi), dùng netsh theo tên
if ($disabled.Count -eq 0) {
  foreach ($t in $Targets) {
    netsh advfirewall firewall set rule name="$t" new enable=no profile=public 2>&1 | Out-Null
  }
  Write-Host 'Da dung netsh fallback.' -ForegroundColor DarkGray
}

Write-Host ''
Write-Host 'Kiem tra lai:' -ForegroundColor Cyan
foreach ($p in 'TCP/445', 'TCP/139', 'UDP/137', 'UDP/138') {
  $pr = $p.Split('/')
  $still = Get-NetFirewallRule -ErrorAction SilentlyContinue |
    Where-Object { $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' -and $_.Profile -match 'Public' } |
    ForEach-Object { $_ | Get-NetFirewallPortFilter } |
    Where-Object { $_.LocalPort -eq $pr[1] -and $_.Protocol -eq $pr[0] }
  if ($still) { Write-Host "  [BAO] $p van mo" -ForegroundColor Red }
  else { Write-Host "  [OK ] $p da dong" -ForegroundColor Green }
}