# Chuyen toan bo luong Internet sang USB Wi-Fi moi (Realtek RTL8188FTV)
#
# Tinh hinh sau khi doi:
#   Wi-Fi    (Qualcomm AR9485, cu)  192.168.23.32  metric 55  -> dang chay, khong con duoc dung
#   Wi-Fi 2  (Realtek RTL8188FTV)   192.168.23.3   metric 25  -> DA GANG TRAFFIC
#
# Cloudflare Tunnel KHONG can tao moi. `cloudflared tunnel run` la ket noi
# RA NGOAI, khong gan IP cuc bo, no di theo bang dinh tuyen cua Windows. Do
# adapter moi co interface metric thap hon nen traffic tu chuyen sang. Tao
# them mot tunnel cho cung hostname se bi Cloudflare tu choi
# ("route already exists") va lam tunnel cu rung.
#
# CAN QUYEN ADMINISTRATOR. Chay:
#   powershell -ExecutionPolicy Bypass -File deploy\use-new-wifi.ps1
$ErrorActionPreference = 'Continue'

$NEW = 'Wi-Fi 2'      # adapter moi
$OLD = 'Wi-Fi'        # adapter cu (Qualcomm AR9485)
$GOOD_DNS = '192.168.23.5'

function Say($m, $c = 'Gray') { Write-Host $m -ForegroundColor $c }

Say ''
Say '=======================================================' 'Cyan'
Say ' CHUYEN SANG USB WI-FI MOI' 'Cyan'
Say '=======================================================' 'Cyan'

# ---------------------------------------------------------------- 1. DNS
Say ''
Say '[1/3] DNS cho adapter moi' 'Yellow'
$cur = (Get-DnsClientServerAddress -InterfaceAlias $NEW -AddressFamily IPv4).ServerAddresses
Say ("    hien tai : " + ($cur -join ', '))
if ($cur -contains '192.168.2.253') {
  Say '    -> 192.168.2.253 thuoc subnet cu, khong phai 192.168.23.x. Bat buoc go.' 'Yellow'
}
Say ("    dat cung : " + $GOOD_DNS)
try {
  Set-DnsClientServerAddress -InterfaceAlias $NEW -ServerAddresses $GOOD_DNS -ErrorAction Stop
  Say '    OK' 'Green'
} catch {
  Say ('    LOI: ' + $_.Exception.Message) 'Red'
}

# ---------------------------------------------------------------- 2. Power saving
Say ''
Say '[2/3] Chong Wi-Fi bi tat khi khoa man hinh' 'Yellow'

# a) Vo hieu hoa "may khong cho phep tat thiet bi de tiet kiem" trong moi
#    power scheme. Day la thu gay viec Wi-Fi bi tat khi may khoa.
$k = 'HKLM:\SYSTEM\CurrentControlSet\Control\Power\PowerSettings\19cbb8fa-5279-450e-9fac-8a3d5fedd0c1\12bbebe6-58d6-4636-95bb-3217ef867c1a'
try {
  Set-ItemProperty -Path $k -Name Attributes -Value 2 -ErrorAction Stop
  Say '    da vo hieu hoa allow-computerturnoff (Attributes=2)' 'Green'
} catch {
  Say ('    khong sua duoc khoa nay: ' + $_.Exception.Message) 'Yellow'
}

# b) Ep Maximum Performance cho moi scheme
foreach ($g in @('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c')) {
  $schemes = Get-ChildItem "HKLM:\SYSTEM\CurrentControlSet\Control\Power\User\PowerSchemes" -ErrorAction SilentlyContinue |
             Where-Object { $_.PSChildName -match "^$g" }
  foreach ($s in $schemes) {
    $sp = "HKLM:\SYSTEM\CurrentControlSet\Control\Power\User\PowerSchemes\$($s.PSChildName)\$g"
    New-ItemProperty -Path $sp -Name ACSettingIndex -PropertyType DWord -Value 1 -Force -ErrorAction SilentlyContinue | Out-Null
    New-ItemProperty -Path $sp -Name DCSettingIndex -PropertyType DWord -Value 1 -Force -ErrorAction SilentlyContinue | Out-Null
  }
  Say ("    ep Maximum Performance cho " + @($schemes).Count + " scheme") 'Green'
}

# c) fMinPowerTimeout = 1 cho tung adapter Wi-Fi dang hoat dong
$WCM = 'HKLM:\SYSTEM\CurrentControlSet\Control\Power\PowerSettings\19cbb8fa-5279-450e-9fac-8a3d5fedd0c1\12bbebe6-58d6-4636-95bb-3217ef867c1a'
try {
  New-ItemProperty -Path $WCM -Name fMinPowerTimeout -PropertyType DWord -Value 1 -Force -ErrorAction Stop | Out-Null
  Say '    fMinPowerTimeout = 1' 'Green'
} catch {
  Say ('    fMinPowerTimeout: ' + $_.Exception.Message) 'Yellow'
}

# d) Giam khoang thoi gian adapter nho ngam truoc khi bi dong
foreach ($pat in @('*PowerSaving*', '*PowerSave*', '*UAPSD*')) {
  foreach ($n in (Get-NetAdapterAdvancedProperty -Name $NEW -AllProperties -ErrorAction SilentlyContinue |
                 Where-Object { $_.DisplayName -like $pat })) {
    $val = if ($pat -like '*UAPSD*') { 0 } else { 1 }
    try {
      Set-NetAdapterAdvancedProperty -Name $NEW -RegistryKeyword $n.RegistryKeyword -RegistryValue $val -NoRestart -ErrorAction Stop | Out-Null
      Say ("    " + $n.DisplayName + " -> " + $val) 'Green'
    } catch {
      Say ("    bo qua " + $n.DisplayName + " (adapter khong ho tro)") 'DarkGray'
    }
  }
}

# ---------------------------------------------------------------- 3. Adapter cu
# KHONG tu tat adapter cu. Ly do: adapter cu dang la duong lui an toan. Driver
# Realtek RTL8188FTV duoc biet la hay rut/chuyen SSID. Neu ta tat adapter cu
# roi adapter moi rut, may mat mang hoan toan va khong ai goi duoc vao may.
# Hien metric da uu tien adapter moi nen hai adapter cung len van khong xung dot.
Say ''
Say '[3/3] Adapter cu — GIU NGUYEN lam duong lui' 'Yellow'
$old = Get-NetAdapter -Name $OLD -ErrorAction SilentlyContinue
if ($old) {
  Say ("    " + $old.Name + " : " + $old.Status + " | " + $old.InterfaceDescription) 'DarkGray'
  Say '    Hai adapter cung len: Windows van uu tien adapter moi (metric thap hon),'
  Say '    nen luong Internet di adapter moi. Giu adapter cu de phong adapter moi rut.'
  Say ''
  Say '    Sau khi chay xong va kiem tra on dinh vai ngay, muon tat adapter cu:'
  Say ('      Disable-NetAdapter -Name "' + $OLD + '"')
  # PHẢI bọc ngoặc. Không có ngoặc thì PowerShell hiểu là
  # `Say 'text'`, rồi `+`, rồi `$OLD`, rồi `'")'` thành 4 đối số —
  # nên $c (ForegroundColor) nhận giá trị "+" và lỗi:
  #   Cannot convert value "+" to type "System.ConsoleColor"
  # Đây chính là lỗi đã gặp khi chạy script lần đầu.
  Say ('    (bat lai:  Enable-NetAdapter -Name "' + $OLD + '")')
}

# ---------------------------------------------------------------- Kiem tra
Say ''
Say '=======================================================' 'Cyan'
Say ' KET QUA' 'Cyan'
Say '=======================================================' 'Cyan'
Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | ForEach-Object {
  $if = Get-NetAdapter -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue
  Say ("  route: " + $if.Name + " (metric " + $_.RouteMetric + ") qua " + $_.NextHop)
}
Say ''
Get-DnsClientServerAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.InterfaceAlias -match 'Wi-Fi' } | ForEach-Object {
  Say ("  DNS " + $_.InterfaceAlias + " = " + ($_.ServerAddresses -join ', '))
}
Say ''
Say 'KHONG can tao tunnel moi. cloudflared tunnel run la ket noi ra ngoai,'
Say 'tu di theo bang dinh tuyen cua Windows.'
Say ''
Say 'May nen tat lai mot lan, mo lai CRABOR Server, roi kiem tra:'
Say '  https://crabor.asia/api/health'
Say ''