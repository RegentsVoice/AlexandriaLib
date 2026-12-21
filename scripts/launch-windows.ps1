param(
    [switch]$Start,
    [switch]$CreateLauncher,
    [switch]$OfferShortcuts
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$scriptPath = Join-Path $PSScriptRoot 'launch-windows.ps1'

function New-AlShortcut([string]$Path, [bool]$StartDirectly) {
    $parent = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($Path)
    $link.TargetPath = Join-Path $PSHOME 'powershell.exe'
    if (-not (Test-Path -LiteralPath $link.TargetPath)) {
        $link.TargetPath = (Get-Command powershell.exe -ErrorAction Stop).Source
    }
    $link.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $scriptPath + '"'
    if ($StartDirectly) { $link.Arguments += ' -Start' }
    $link.WorkingDirectory = $root
    $link.Description = 'AlexandriaLib'
    $link.Save()
}

function Set-AlUserShortcut([string]$Location) {
    $folder = if ($Location -eq 'desktop') {
        [Environment]::GetFolderPath('DesktopDirectory')
    } else {
        [Environment]::GetFolderPath('Programs')
    }
    if ([string]::IsNullOrWhiteSpace($folder)) { throw 'Не удалось определить системную папку.' }
    $path = Join-Path $folder 'AlexandriaLib.lnk'
    New-AlShortcut $path $true
    Write-Host ('  Ярлык создан: ' + $path)
}

if ($CreateLauncher) {
    New-AlShortcut (Join-Path $root 'AlexandriaLib.lnk') $false
    return
}

if ($Start) {
    Set-Location -LiteralPath $root
    & npm.cmd start
    exit $LASTEXITCODE
}

if ($OfferShortcuts) {
    Write-Host ''
    Write-Host '  Создать системные ярлыки?'
    Write-Host '  1  Рабочий стол'
    Write-Host '  2  Меню Пуск'
    Write-Host '  3  Оба ярлыка'
    Write-Host '  0  Пропустить'
    $choice = Read-Host '  Выберите действие'
    switch ($choice) {
        '1' { Set-AlUserShortcut 'desktop' }
        '2' { Set-AlUserShortcut 'programs' }
        '3' { Set-AlUserShortcut 'desktop'; Set-AlUserShortcut 'programs' }
    }
    return
}

while ($true) {
    Write-Host ''
    Write-Host '  AlexandriaLib'
    Write-Host '  1  Запустить библиотеку'
    Write-Host '  2  Создать ярлык на рабочем столе'
    Write-Host '  3  Добавить в меню Пуск'
    Write-Host '  4  Создать оба ярлыка'
    Write-Host '  0  Выход'
    $choice = Read-Host '  Выберите действие'
    try {
        switch ($choice) {
            '1' { Set-Location -LiteralPath $root; & npm.cmd start; exit $LASTEXITCODE }
            '2' { Set-AlUserShortcut 'desktop' }
            '3' { Set-AlUserShortcut 'programs' }
            '4' { Set-AlUserShortcut 'desktop'; Set-AlUserShortcut 'programs' }
            '0' { return }
            default { Write-Host '  Выберите пункт от 0 до 4.' }
        }
    } catch { Write-Warning $_.Exception.Message }
}
