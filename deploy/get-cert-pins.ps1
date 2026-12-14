# Compute SPKI SHA-256 certificate pins for crabor.asia (no openssl needed).
#
# Why this is hand-rolled: PowerShell 5.1 runs on .NET Framework, where
# RSACertificateExtensions::GetRSAPublicKey() and $cert.PublicKey.Key both return
# null, and RSA.ExportSubjectPublicKeyInfo() does not exist. So we parse the
# certificate DER directly, extract the SubjectPublicKeyInfo block, and SHA-256 it.
#
# ASCII ONLY on purpose: PowerShell 5.1 misreads UTF-8 files without a BOM, which
# corrupts the script (it broke on a Vietnamese em-dash while testing).
#
# WARNING: A WRONG PIN MAKES THE APP COMPLETELY OFFLINE. Cloudflare rotates
# certificates. See the notes at the bottom before using these values.
$ErrorActionPreference = 'Stop'
$target = 'crabor.asia'

# Read one DER TLV element starting at $pos.
function Read-DerElement([byte[]]$buf, [int]$pos) {
  $tag = $buf[$pos]
  $p = $pos + 1
  $first = $buf[$p]; $p++

  $len = 0
  if ($first -lt 0x80) {
    $len = $first
  } else {
    $n = $first -band 0x7F
    for ($i = 0; $i -lt $n; $i++) { $len = ($len -shl 8) -bor $buf[$p]; $p++ }
  }
  return @{ Tag = $tag; ContentStart = $p; ContentLen = $len; End = $p + $len; Start = $pos }
}

function Get-SpkiPinFromCert([byte[]]$der) {
  $cert = Read-DerElement $der 0
  if ($cert.Tag -ne 0x30) { throw "not a Certificate" }

  $tbs = Read-DerElement $der $cert.ContentStart
  $p = $tbs.ContentStart
  $end = $tbs.End

  # Walk to subjectPublicKeyInfo:
  #   [0] version (optional) | serialNumber | signature | issuer | validity | subject | SPKI
  $first = Read-DerElement $der $p
  if ($first.Tag -eq 0xA0) { $p = $first.End }

  for ($i = 0; $i -lt 5; $i++) {
    if ($p -ge $end) { throw "subjectPublicKeyInfo not found" }
    $e = Read-DerElement $der $p
    $p = $e.End
  }

  $spki = Read-DerElement $der $p
  if ($spki.Tag -ne 0x30) { throw "expected SEQUENCE" }

  # Hash the FULL SPKI DER, tag and length included.
  $spkiBytes = $der[$spki.Start..($spki.End - 1)]
  $sha = [System.Security.Cryptography.SHA256]::Create()
  return 'sha256/' + [Convert]::ToBase64String($sha.ComputeHash($spkiBytes))
}

"Fetching certificate from $target ..."

$tcp = New-Object System.Net.Sockets.TcpClient($target, 443)
$ssl = New-Object System.Net.Security.SslStream($tcp.GetStream(), $false, { param($s,$c,$ch,$e) $true })
$ssl.AuthenticateAsClient($target)

$der = $ssl.RemoteCertificate.GetRawCertData()
$c = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2(,$der)

""
"=== LEAF CERTIFICATE ==="
"  Subject : $($c.Subject)"
"  Issuer  : $($c.Issuer)"
"  Valid   : $($c.NotBefore.ToString('yyyy-MM-dd')) -> $($c.NotAfter.ToString('yyyy-MM-dd'))"
"  Serial  : $($c.SerialNumber)"
"  Algo    : $($c.SignatureAlgorithm.FriendlyName)"
""
$pin = Get-SpkiPinFromCert $der
"  >>> PIN: $pin"

$ssl.Close(); $tcp.Close()

""
"=== SANITY CHECK ==="
$decoded = [Convert]::FromBase64String($pin.Substring(7))
"  decoded length: $($decoded.Length) bytes (must be 32)"
if ($decoded.Length -eq 32) { "  OK - pin length is correct." } else { "  BAD - bug in the parser, DO NOT use this pin." }

""
"=== BEFORE YOU USE THIS ==="
"Cloudflare rotates certificates (this one is Google Trust Services WE1)."
"Pinning only the leaf breaks the app the moment Cloudflare reissues."
"You MUST also pin backup CA certs: Cloudflare Inc CA (E5 / E1) and"
"Isrg Root X1 (Let's Encrypt). Better still: monitor and re-run this script"
"before each release."