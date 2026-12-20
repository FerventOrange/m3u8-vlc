# Registers the native messaging host for Chrome, for the current user (no admin needed).
# Run again after moving this folder. Use -Uninstall to remove.
param([switch]$Uninstall)

$hostKey = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.m3u8vlc.launcher'
$oldProtocolKey = 'HKCU:\Software\Classes\vlc' # vlc:// handler from v1.0, no longer used

$oldCommand = (Get-ItemProperty -LiteralPath "$oldProtocolKey\shell\open\command" -ErrorAction SilentlyContinue).'(default)'
if ($oldCommand -like '*vlc-launch.ps1*') { Remove-Item -LiteralPath $oldProtocolKey -Recurse } # only if it's ours

if ($Uninstall) {
    Remove-Item -LiteralPath $hostKey -Recurse -ErrorAction SilentlyContinue
    Write-Host 'VLC helper removed.'
    return
}

$vlc = (Get-ItemProperty 'HKLM:\SOFTWARE\VideoLAN\VLC' -ErrorAction SilentlyContinue).'(default)'
if (-not $vlc) { $vlc = (Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\VideoLAN\VLC' -ErrorAction SilentlyContinue).'(default)' }
if (-not $vlc -or -not (Test-Path -LiteralPath $vlc)) {
    Write-Error 'VLC not found. Install VLC, then run this again.'
    exit 1
}

$manifest = Join-Path $PSScriptRoot 'com.m3u8vlc.launcher.json'
New-Item -Path $hostKey -Force | Out-Null
Set-ItemProperty -LiteralPath $hostKey -Name '(default)' -Value $manifest

Write-Host "VLC helper registered (VLC: $vlc). Reload the extension in chrome://extensions."
