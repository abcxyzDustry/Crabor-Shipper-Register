# Chạy script chặn SMB bằng quyền Administrator.
# Dùng Start-Process -Verb RunAs để Windows hiện hộp thoại UAC cho người dùng bấm Yes.
$ErrorActionPreference = 'Stop'
$script = 'C:\Users\Admin\Downloads\gg\Crabor-Shipper-Register\deploy\disable-smb-public.ps1'

if (-not (Test-Path -LiteralPath $script)) { throw "Khong tim thay script: $script" }

Write-Host "Dang mo UAC... hay bam Yes trong hop thoai Windows." -ForegroundColor Cyan

Start-Process -FilePath 'powershell.exe' `
  -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $script) `
  -Verb RunAs -Wait

Write-Host ""
Write-Host "Da chay xong. Kiem tra ket qua:" -ForegroundColor Cyan
Start-Sleep -Seconds 2

# Doc lai bang netsh (Get-NetFirewallRule tra ve 0 rule tren may nay)
$out = netsh advfirewall firewall show rule name=all dir=in 2>&1 | Out-String
$blocks = $out -split '(?=Rule Name:)'
$still = @()
foreach ($b in $blocks) {
  if ($b -notmatch 'Action\s*:\s*Allow') { continue }
  if ($b -notmatch 'Enabled:\s*Yes') { continue }
  $pf = ([regex]::Match($b, 'Profiles?\s*:\s*(.+)')).Groups[1].Value.Trim()
  if ($pf -notmatch 'Public') { continue }
  $po = ([regex]::Match($b, 'LocalPort:\s*(.+)')).Groups[1].Value.Trim()
  $pr = ([regex]::Match($b, 'Protocol:\s*(.+)')).Groups[1].Value.Trim()
  if ($po -match '^(445|139|137|138)$') {
    $still += "$pr/$po  $($([regex]::Match($b,'Rule Name:\s*(.+)')).Groups[1].Value.Trim())"
  }
}
if ($still.Count -eq 0) {
  Write-Host "  [OK ] 445 / 139 / 137 / 138 DA DONG tren Public" -ForegroundColor Green
} else {
  Write-Host "  [BAO] van con rule bat:" -ForegroundColor Red
  $still | ForEach-Object { Write-Host "     $_" -ForegroundColor Red }
}

# Ghi ket qua ra file de shell khong can quyen cung doc duoc
$still | Set-Content "$env:TEMP\crabor-smb-audit.txt"
if ($still.Count -eq 0) { 'DONG' | Set-Content "$env:TEMP\crabor-smb-audit.txt" }