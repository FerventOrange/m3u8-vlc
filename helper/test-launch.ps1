# Checks the link parsing in vlc-launch.ps1. Run: powershell -File helper\test-launch.ps1
. "$PSScriptRoot\vlc-launch.ps1" -Vlc x -Link x

$enc = [Uri]::EscapeDataString
$cases = @(
    @("vlc://play/?$($enc.Invoke('https://cdn.example.com/live/index.m3u8?token=a&b=1'))", 'https://cdn.example.com/live/index.m3u8?token=a&b=1'),
    @("vlc://play/?$($enc.Invoke('http://example.com/a b"c.m3u8'))", 'http://example.com/a%20b%22c.m3u8'),
    @("vlc://play/?$($enc.Invoke('file:///C:/Windows/win.ini'))", $null),
    @("vlc://play/?$($enc.Invoke('--extraintf=lua https://x/y.m3u8'))", $null),
    @('vlc://play/', $null),
    @("http://play/?$($enc.Invoke('https://x/y.m3u8'))", $null)
)

$failed = 0
foreach ($c in $cases) {
    $got = Get-StreamUrl $c[0]
    if ($got -ne $c[1]) { $failed++; Write-Host "FAIL $($c[0]) -> '$got' (want '$($c[1])')" }
}
if ($failed) { exit 1 }
Write-Host "All $($cases.Count) cases passed."
