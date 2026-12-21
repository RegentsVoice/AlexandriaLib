param(
    [switch]$Start,
    [switch]$CreateLauncher,
    [switch]$OfferShortcuts
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$scriptPath = Join-Path $PSScriptRoot 'launch-windows.ps1'

function New-AlShortcut([string]$Path) {
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($Path)
    $link.TargetPath = (Get-Command powershell.exe -ErrorAction Stop).Source
    $link.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $scriptPath + '" -Start'
    $link.WorkingDirectory = $root
    $link.IconLocation = (Join-Path $root 'public/logo.ico') + ',0'
    $link.Description = 'AlexandriaLib'
    $link.Save()
}

function Set-AlDesktopShortcut {
    $folder = [Environment]::GetFolderPath('DesktopDirectory')
    if ([string]::IsNullOrWhiteSpace($folder)) { throw 'Не удалось определить рабочий стол.' }
    $path = Join-Path $folder 'AlexandriaLib.lnk'
    New-AlShortcut $path
    Write-Host ('  Ярлык создан: ' + $path)
}

if ($CreateLauncher) {
    New-AlShortcut (Join-Path $root 'AlexandriaLib.lnk')
    return
}

if ($OfferShortcuts) {
    $choice = Read-Host '  Создать ярлык на рабочем столе? [д/Н]'
    if ($choice -match '^(д|да|y|yes)$') { Set-AlDesktopShortcut }
    return
}

Set-Location -LiteralPath $root
& npm.cmd start -- --open-browser
exit $LASTEXITCODE
