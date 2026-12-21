$ErrorActionPreference = 'Stop'
$corePath = if ($PSScriptRoot) { Join-Path $PSScriptRoot 'install-windows-core.ps1' } else { $null }
if ($corePath -and (Test-Path -LiteralPath $corePath -PathType Leaf)) {
    $source = [IO.File]::ReadAllText($corePath, [Text.Encoding]::UTF8)
} else {
    $source = Invoke-RestMethod 'https://raw.githubusercontent.com/RegentsVoice/AlexandriaLib/main/scripts/install-windows-core.ps1'
}
Invoke-Expression ($source.TrimStart([char]0xFEFF))
