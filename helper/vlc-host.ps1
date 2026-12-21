# Chrome native messaging host: reads one {"url": "..."} message on stdin,
# opens the URL in VLC as a network stream (with an optional "referrer"), and replies {"ok": true|false}.
# Only http(s) URLs are accepted.

function Get-StreamUrl([string]$Raw) {
    $uri = $null
    if (-not [Uri]::TryCreate($Raw, [UriKind]::Absolute, [ref]$uri)) { return $null }
    if ($uri.Scheme -ne 'http' -and $uri.Scheme -ne 'https') { return $null }
    # AbsoluteUri percent-encodes quotes and spaces, so it is safe inside one quoted argument.
    return $uri.AbsoluteUri
}

# Reduces a referrer to "scheme://host[:port]/" so it can't carry quotes or extra VLC options.
function Get-Referrer([string]$Raw) {
    $uri = $null
    if (-not $Raw -or -not [Uri]::TryCreate($Raw, [UriKind]::Absolute, [ref]$uri)) { return $null }
    if ($uri.Scheme -ne 'http' -and $uri.Scheme -ne 'https') { return $null }
    return $uri.GetLeftPart([UriPartial]::Authority) + '/'
}

function Get-VlcPath {
    foreach ($k in 'HKLM:\SOFTWARE\VideoLAN\VLC', 'HKLM:\SOFTWARE\WOW6432Node\VideoLAN\VLC') {
        $p = (Get-ItemProperty $k -ErrorAction SilentlyContinue).'(default)'
        if ($p -and (Test-Path -LiteralPath $p)) { return $p }
    }
    return $null
}

if ($MyInvocation.InvocationName -eq '.') { return } # dot-sourced for testing

$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Read-Bytes([int]$Count) {
    $buf = New-Object byte[] $Count
    $read = 0
    while ($read -lt $Count) {
        $n = $stdin.Read($buf, $read, $Count - $read)
        if ($n -le 0) { return $null }
        $read += $n
    }
    return , $buf
}

function Send-Reply($Obj) {
    $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $Obj -Compress))
    $stdout.Write([BitConverter]::GetBytes([int32]$bytes.Length), 0, 4)
    $stdout.Write($bytes, 0, $bytes.Length)
    $stdout.Flush()
}

$len = Read-Bytes 4
if (-not $len) { exit 1 }
$size = [BitConverter]::ToInt32($len, 0)
if ($size -le 0 -or $size -gt 1MB) { exit 1 }
$body = Read-Bytes $size
if (-not $body) { exit 1 }

try { $msg = [Text.Encoding]::UTF8.GetString($body) | ConvertFrom-Json } catch { $msg = $null }
$url = if ($msg -and $msg.url -is [string]) { Get-StreamUrl $msg.url } else { $null }
if (-not $url) { Send-Reply @{ ok = $false; error = 'Not an http(s) URL' }; exit 0 }

$vlc = Get-VlcPath
if (-not $vlc) { Send-Reply @{ ok = $false; error = 'VLC is not installed' }; exit 0 }

try {
    $vlcArgs = "`"$url`""
    $ref = if ($msg.referrer -is [string]) { Get-Referrer $msg.referrer } else { $null }
    if ($ref) { $vlcArgs += " `":http-referrer=$ref`"" } # per-item option: VLC sends it as the Referer header
    Start-Process -FilePath $vlc -ArgumentList $vlcArgs
    Send-Reply @{ ok = $true }
} catch {
    Send-Reply @{ ok = $false; error = 'VLC failed to start' }
}
