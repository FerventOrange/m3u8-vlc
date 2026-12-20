# Handles vlc://play/?<encoded url> links: decodes the stream URL and opens it
# in VLC as a network stream. Only http(s) URLs are accepted.
param(
    [Parameter(Mandatory)][string]$Vlc,
    [Parameter(Mandatory)][string]$Link
)

function Get-StreamUrl([string]$Link) {
    $i = $Link.IndexOf('?')
    if (-not $Link.StartsWith('vlc:', 'OrdinalIgnoreCase') -or $i -lt 0) { return $null }
    $raw = [Uri]::UnescapeDataString($Link.Substring($i + 1))
    $uri = $null
    if (-not [Uri]::TryCreate($raw, [UriKind]::Absolute, [ref]$uri)) { return $null }
    if ($uri.Scheme -ne 'http' -and $uri.Scheme -ne 'https') { return $null }
    # AbsoluteUri percent-encodes quotes and spaces, so it is safe inside one quoted argument.
    return $uri.AbsoluteUri
}

if ($MyInvocation.InvocationName -eq '.') { return } # dot-sourced for testing

$url = Get-StreamUrl $Link
if (-not $url -or -not (Test-Path -LiteralPath $Vlc)) { exit 1 }
Start-Process -FilePath $Vlc -ArgumentList "`"$url`""
