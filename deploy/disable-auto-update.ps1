# =============================================================================
#  Tắc Windows Update tự làm gián đoạn server
#
#  VẤN ĐỀ: máy này sẽ chạy backend public 24/7. Windows Update tự cài bản vá
#  rồi TỰ KHỞI ĐỘNG LẠI MÁY → website sập giữa lúc khách đang đặt đơn.
#
#  Script này CHẶN TỰ ĐỘNG CÀI + TỰ KHỞI ĐỘNG LẠI, nhưng GIỮ nguyên khả
#  năng cập nhật thủ công. Đây là phương án đúng: máy đang public ra Internet
#  và giữ secrets nên bỏ hẳn Windows Update sẽ mất luôn bản vá bảo mật.
#  Muốn tắt hẳn (không khuyến nghị) — xem phần [OPTION B] bên dưới.
#
#  CÁCH CHẠY: chuột phải file này → Run with PowerShell
#             (nếu bị chặn: mở PowerShell Admin rồi chạy
#              powershell -ExecutionPolicy Bypass -File .\disable-auto-update.ps1)
# =============================================================================

$ErrorActionPreference = 'Continue'

# Chạy lại chính nó với quyền admin nếu chưa có
$isAdmin = ([Security.Principal.WindowsPrincipal] `
    [Security.Principal.WindowsIdentity]::GetCurrent()
  ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $isAdmin) {
  Write-Host "Can quyen Administrator. Dang yeu cau UAC..." -ForegroundColor Yellow
  Start-Process -FilePath "powershell.exe" -Verb RunAs `
    -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`""
  exit
}

# ── [OPTION A] CHẶN TỰ CÀI + TỰ RESTART (khuyến nghị) ────────────────────
# AUOptions = 4  → "Chuyen sang Che do thuong (theo yeu cau)" : co thong bao
#                        cho user biet, KHONG tu tai, KHONG tu restart
# NoAutoRebootWithLoggedOnUsers = 1 → co user dang dang nhap thi khong restart
$au = "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU"
$ux = "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate"

New-Item -Path $au -Force | Out-Null

Set-ItemProperty -Path $au -Name "AUOptions"             -Value 4 -Type DWord
Set-ItemProperty -Path $au -Name "NoAutoUpdate"           -Value 0 -Type DWord
Set-ItemProperty -Path $au -Name "NoAutoRebootWithLoggedOnUsers" -Value 1 -Type DWord
Set-ItemProperty -Path $au -Name "AutoInstallMinorUpdates"      -Value 0 -Type DWord
Set-ItemProperty -Path $au -Name "AllowMUUpdateService"          -Value 0 -Type DWord

# Không tải bản vá qua Windows Update / Microsoft Update / Store
New-Item -Path $ux -Force | Out-Null
Set-ItemProperty -Path $ux -Name "DeferFeatureUpdates"    -Value 1 -Type DWord
Set-ItemProperty -Path $ux -Name "DeferFeatureUpdatesPeriodInDays" -Value 30 -Type DWord
Set-ItemProperty -Path $ux -Name "DeferQualityUpdates"    -Value 1 -Type DWord
Set-ItemProperty -Path $ux -Name "DeferQualityUpdatesPeriodInDays" -Value 30 -Type DWord
Set-ItemProperty -Path $ux -Name "BranchReadinessLevel"   -Value 20 -Type DWord  # Semi-Annual Channel

Write-Host "[OK] Da chan Windows Update tu cai va tu restart." -ForegroundColor Green

# ── Dừng các tác vụ update đang chạy dở ───────────────────────────────────
# Update Orchestrator có thể đang tải bản vá ngay lúc này
foreach ($svc in @("wuauserv", "UsoSvc", "WaaSMedicSvc")) {
  $s = Get-Service $svc -ErrorAction SilentlyContinue
  if ($s) {
    try {
      if ($s.StartType -ne "Disabled") {
        Set-Service -Name $svc -StartupType Manual -ErrorAction Stop
        Stop-Service -Name $svc -Force -ErrorAction SilentlyContinue
        Write-Host "     $svc -> Manual (dung)"
      }
    } catch { Write-Warning "     $svc : $($_.Exception.Message)" }
  }
}

# Hủy mọi tác vụ update đang chờ trong Orchestrator
# (4 dong duoi deu tra ve exit code ma khong in ra - chay de han)
& "$env:SystemRoot\System32\UsoClient.exe" RefreshSettings 2>$null
& "$env:SystemRoot\System32\UsoClient.exe" ScanInstallWait 2>$null

# ── CÀNH BÁO: giờ có thể tắt hẳn Windows Update ──────────────────────────
Write-Host ""
Write-Host "[Tuy chon] Neu van bi Windows Update lam phien:" -ForegroundColor Cyan
Write-Host "  1. Settings > Windows Update > Pause updates (tam dung them 5 tuan)"
Write-Host "  2. Services > wuauserv > Startup: Disabled  (Stop truoc khi doi)"
Write-Host ""
Write-Host "Chi chay khi BAN CHAC CHAN khong muon bao tri bao ve:"
Write-Host '  Set-Service wuauserv -StartupType Disabled; Stop-Service wuauserv -Force'
Write-Host ""

Write-Host "Kiem tra lai: Get-Service wuauserv,UsoSvc | ft Name,Status,StartType" -ForegroundColor DarkGray
Write-Host "Xoa chinh sach (tra ve mac dinh Windows): Remove-Item -Recurse '$ux'" -ForegroundColor DarkGray
