# Checks URL validation in vlc-host.ps1. Run: powershell -File helper\test-host.ps1
. "$PSScriptRoot\vlc-host.ps1"

$long = 'https://usher.ttvnw.net/api/channel/hls/x.m3u8?token=' + ('%7B%22a%22%3A1%7D' * 200)
$cases = @(
    @('https://cdn.example.com/live/index.m3u8?token=a&b=1', 'https://cdn.example.com/live/index.m3u8?token=a&b=1'),
    @('http://example.com/a b"c.m3u8', 'http://example.com/a%20b%22c.m3u8'),
    @($long, $long),
    @('file:///C:/Windows/win.ini', $null),
    @('--extraintf=lua https://x/y.m3u8', $null),
    @('', $null)
)

$failed = 0
foreach ($c in $cases) {
    $got = Get-StreamUrl $c[0]
    if ($got -ne $c[1]) { $failed++; Write-Host "FAIL $($c[0]) -> '$got' (want '$($c[1])')" }
}
if ($failed) { exit 1 }
Write-Host "All $($cases.Count) cases passed."
