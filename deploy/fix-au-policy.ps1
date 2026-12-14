# =============================================================================
#  Ghi lại policy Windows Update — phần quan trọng nhất (subkey AU)
#
#  deploy\disable-auto-update.ps1 đã chạy nhưng subkey
#  HKLM\...\WindowsUpdate\AU KHÔNG được tạo (lỗi bị nuốt do ErrorAction).
#  Script này làm lại đúng phần đó và BÁO LỖI nếu thất bại.
#
#  KẾT QUẢ CẦN ĐẠT:
#    AUOptions                     = 4   (báo cho biết, không tự tải/cài)
#    NoAutoUpdate                  = 0
#    NoAutoRebootWithLoggedOnUsers = 1   (không tự restart khi đang đăng nhập)
#
#  Cách chạy: chuột phải file → Run with PowerShell
# =============================================================================

$ErrorActionPreference = 'Stop'
$k = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'

function Write-Step($m) { Write-Host "  $m" -ForegroundColor DarkGray }

Write-Host "=== Sua policy Windows Update ===" -ForegroundColor Cyan

# --- 1. Tạo subkey AU, báo rõ nếu hỏng ---
try {
    New-Item -Path $k -Force -ErrorAction Stop | Out-Null
    if (Test-Path $k) {
        Write-Step "[OK] subkey AU ton tai"
    } else {
        throw "New-Item khong bao loi nhung Test-Path van false"
    }
} catch {
    Write-Host "[LOI] Khong tao duoc subkey AU:" -ForegroundColor Red
    Write-Host "       $($_.Exception.Message)" -ForegroundColor Red
    Write-Host ""
    Write-Host "       Thu chay lai BANG TAY trong PowerShell Administrator:" -ForegroundColor Yellow
    Write-Host '       reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU" /v AUOptions /t REG_DWORD /d 4 /f'
    Write-Host '       reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU" /v NoAutoRebootWithLoggedOnUsers /t REG_DWORD /d 1 /f'
    Write-Host '       reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU" /v NoAutoUpdate /t REG_DWORD /d 0 /f'
    exit 1
}

# --- 2. Ghi từng giá trị ---
$values = @(
    @{ Name = 'AUOptions';                     Value = 4 },
    @{ Name = 'NoAutoUpdate';                   Value = 0 },
    @{ Name = 'NoAutoRebootWithLoggedOnUsers';  Value = 1 },
    @{ Name = 'AutoInstallMinorUpdates';        Value = 0 },
    @{ Name = 'AllowMUUpdateService';           Value = 0 }
)

foreach ($v in $values) {
    try {
        New-ItemProperty -Path $k -Name $v.Name -Value $v.Value `
                         -PropertyType DWord -Force -ErrorAction Stop | Out-Null
        Write-Step "[OK] $($v.Name) = $($v.Value)"
    } catch {
        Write-Host "[LOI] $($v.Name): $($_.Exception.Message)" -ForegroundColor Red
        exit 1
    }
}

# --- 3. Đọc lại để xác minh (không tin lời ghi, đọc thật) ---
Write-Host ""
Write-Host "=== Doc lai tu registry ===" -ForegroundColor Cyan
$check = Get-ItemProperty -Path $k

$expect = @{
    'AUOptions'                     = 4
    'NoAutoUpdate'                  = 0
    'NoAutoRebootWithLoggedOnUsers' = 1
}

$fail = $false
foreach ($name in $expect.Keys) {
    $actual = $check.$name
    if ($actual -eq $expect[$name]) {
        Write-Host ("  {0,-30} = {1}  OK" -f $name, $actual) -ForegroundColor Green
    } else {
        Write-Host ("  {0,-30} = {1}  SAI (can {2})" -f $name, $actual, $expect[$name]) -ForegroundColor Red
        $fail = $true
    }
}

Write-Host ""
if ($fail) {
    Write-Host "=> VAN SAI. Chay lai may sau khi khoi dong lai Windows." -ForegroundColor Red
    exit 1
} else {
    Write-Host "=> Windows Update se KHONG tu tai va KHONG tu restart." -ForegroundColor Green
    Write-Host "   Ban van cap nhat thu cong duoc khi mo Settings > Windows Update." -ForegroundColor DarkGray
}