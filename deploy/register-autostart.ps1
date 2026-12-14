# =============================================================================
#  Đăng ký CRABOR tự chạy khi Windows khởi động (Task Scheduler)
#
#  Vì sao cần: tunnel vĩnh viễn chỉ giữ liên kết khi tiến trình đang chạy.
#  Tắt máy rồi bật lại mà không có script này -> crabor.asia trả lỗi 1033.
#
#  CHẠY 1 LẦN, cần quyền Administrator:
#     powershell -ExecutionPolicy Bypass -File .\register-autostart.ps1
#
#  GỠ:
#     powershell -ExecutionPolicy Bypass -File .\register-autostart.ps1 -Uninstall
#
#  GHI CHÚ: bản đầu dùng Register-ScheduledTask với New-ScheduledTaskSettingsSet
#  thì lỗi 0x80070057 (The parameter is incorrect) — tham số
#  -ExecutionTimeLimit ([TimeSpan]::Zero) bị CIM từ chối. Bản này định nghĩa
#  task bằng XML trực tiếp, né toàn bộ các tham số dễ lỗi đó.
# =============================================================================

param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$dir      = Split-Path -Parent $PSScriptRoot
$script   = Join-Path $dir 'deploy\start-production.ps1'
$taskName = 'CRABOR Backend + Tunnel'

$isAdmin = ([Security.Principal.WindowsPrincipal] `
            [Security.Principal.WindowsIdentity]::GetCurrent()
          ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host 'Can quyen Administrator. Dang yeu cau UAC...' -ForegroundColor Yellow
    Write-Host 'Bam "Yes" o cua so UAC.' -ForegroundColor Yellow
    Start-Process powershell -Verb RunAs -ArgumentList `
        '-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$PSCommandPath`"",$Uninstall
    exit
}

# ── Gỡ ─────────────────────────────────────────────────────────────────────
if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Da go task '$taskName'." -ForegroundColor Green
    exit
}

if (-not (Test-Path $script)) {
    Write-Host "[LOI] Khong thay $script" -ForegroundColor Red
    exit 1
}

# ── Task định nghĩa bằng XML ────────────────────────────────────────────────
# S4U = chạy kể cả khi chưa đăng nhập Windows (đúng ý "bật máy là lên luôn").
$userId = "$env:USERDOMAIN\$env:USERNAME"
if ($env:USERDOMAIN -eq $env:COMPUTERNAME) { $userId = "$env:COMPUTERNAME\$env:USERNAME" }

$args = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}"' -f $script

$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>CRABOR backend (node server.js) + Cloudflare Tunnel -&gt; crabor.asia</Description>
    <URI>\\$taskName</URI>
  </RegistrationInfo>
  <Triggers>
    <BootTrigger>
      <Enabled>true</Enabled>
      <Delay>PT1M</Delay>
    </BootTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$userId</UserId>
      <LogonType>S4U</LogonType>
      <RunLevel>HighestAvailable</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>false</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <Enabled>true</Enabled>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <RestartOnFailure>
      <Interval>PT1M</Interval>
      <Count>5</Count>
    </RestartOnFailure>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>powershell.exe</Command>
      <Arguments>$args</Arguments>
      <WorkingDirectory>$dir</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@

try {
    Register-ScheduledTask -TaskName $taskName -Xml $xml -Force | Out-Null
} catch {
    Write-Host "[LOI] Register that bai: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host ''
    Write-Host 'Thu cach khong dung task scheduler — them vao Startup thu cong:' -ForegroundColor Yellow
    Write-Host "  1. Win+R -> shell:startup"
    Write-Host "  2. Tao Shortcut tro toi: $script" -ForegroundColor DarkGray
    exit 1
}

# ── Xác minh ────────────────────────────────────────────────────────────────
$t = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($t) {
    $i = Get-ScheduledTaskInfo -TaskName $taskName
    Write-Host "Da dang ky thanh cong task '$taskName'." -ForegroundColor Green
    Write-Host ''
    Write-Host "  User        : $($t.Principal.UserId)" -ForegroundColor DarkGray
    Write-Host "  Logon type  : $($t.Principal.LogonType)" -ForegroundColor DarkGray
    Write-Host "  Run level   : $($t.Principal.RunLevel)" -ForegroundColor DarkGray
    Write-Host "  Trigger     : $($t.Triggers.CimClass.CimClassName) (delay $($t.Triggers.Delay))" -ForegroundColor DarkGray
    Write-Host "  Last run    : $($i.LastRunTime)" -ForegroundColor DarkGray
    Write-Host "  Next run    : $($i.NextRunTime)" -ForegroundColor DarkGray
    Write-Host ''
    Write-Host 'Chay ngay ma khong can reboot:' -ForegroundColor Cyan
    Write-Host "  Start-ScheduledTask -TaskName '$taskName'"
    Write-Host ''
    Write-Host 'Kiem tra web co len khong:' -ForegroundColor Cyan
    Write-Host '  .\check-status.ps1' -ForegroundColor DarkGray
    Write-Host ''
    Write-Host 'Go task:' -ForegroundColor Cyan
    Write-Host "  powershell -ExecutionPolicy Bypass -File .\register-autostart.ps1 -Uninstall" -ForegroundColor DarkGray
} else {
    Write-Host '[LOI] Task khong ton tai sau khi dang ky.' -ForegroundColor Red
    exit 1
}