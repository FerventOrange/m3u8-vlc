# Registers the vlc:// protocol for the current user (no admin needed).
# Run again after moving this folder or reinstalling VLC. Use -Uninstall to remove.
param([switch]$Uninstall)

$key = 'HKCU:\Software\Classes\vlc'

if ($Uninstall) {
    Remove-Item -LiteralPath $key -Recurse -ErrorAction SilentlyContinue
    Write-Host 'vlc:// protocol removed.'
    return
}

$vlc = (Get-ItemProperty 'HKLM:\SOFTWARE\VideoLAN\VLC' -ErrorAction SilentlyContinue).'(default)'
if (-not $vlc) { $vlc = (Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\VideoLAN\VLC' -ErrorAction SilentlyContinue).'(default)' }
if (-not $vlc -or -not (Test-Path -LiteralPath $vlc)) {
    Write-Error 'VLC not found. Install VLC, then run this again.'
    exit 1
}

$launcher = Join-Path $PSScriptRoot 'vlc-launch.ps1'
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$conhost = "$env:SystemRoot\System32\conhost.exe"
# conhost --headless keeps the PowerShell window from flashing.
$command = "`"$conhost`" --headless `"$ps`" -NoProfile -NonInteractive -ExecutionPolicy Bypass " +
           "-File `"$launcher`" -Vlc `"$vlc`" -Link `"%1`""

New-Item -Path "$key\shell\open\command" -Force | Out-Null
Set-ItemProperty -LiteralPath $key -Name '(default)' -Value 'URL:VLC stream'
Set-ItemProperty -LiteralPath $key -Name 'URL Protocol' -Value ''
Set-ItemProperty -LiteralPath "$key\shell\open\command" -Name '(default)' -Value $command

Write-Host "vlc:// registered -> $vlc"
