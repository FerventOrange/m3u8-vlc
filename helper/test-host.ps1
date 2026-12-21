# Checks URL and referrer validation in vlc-host.ps1. Run: powershell -File helper\test-host.ps1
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

$refCases = @(
    @('https://gooz.aapmains.net/', 'https://gooz.aapmains.net/'),
    @('https://player.example.com:8443/embed/1?x="y z', 'https://player.example.com:8443/'),
    @('javascript:alert(1)', $null),
    @('" --extraintf=lua', $null),
    @('', $null)
)

$failed = 0
foreach ($c in $cases) {
    $got = Get-StreamUrl $c[0]
    if ($got -ne $c[1]) { $failed++; Write-Host "FAIL url $($c[0]) -> '$got' (want '$($c[1])')" }
}
foreach ($c in $refCases) {
    $got = Get-Referrer $c[0]
    if ($got -ne $c[1]) { $failed++; Write-Host "FAIL referrer $($c[0]) -> '$got' (want '$($c[1])')" }
}
if ($failed) { exit 1 }
Write-Host "All $($cases.Count + $refCases.Count) cases passed."
