$ErrorActionPreference = 'Stop'

$AlRepo = if ($env:ALEXANDRIA_REPO) { $env:ALEXANDRIA_REPO } else { 'https://github.com/RegentsVoice/AlexandriaLib.git' }
$AlSteps = @('Git', 'Node.js', 'Python', 'Компоненты', 'Проект', 'Пакеты Node.js', 'Окружение Python', 'Пакеты TTS', 'Модели TTS')
$AlStep = 0
$AlExpectedSeconds = @(1, 2, 2, 120, 15, 45, 15, 600, 300)
$AlWatch = $null
$AlPercent = 0
$AlLog = Join-Path ([IO.Path]::GetTempPath()) ('AlexandriaLib-install-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + $PID + '.log')
$AlInteractive = [Environment]::UserInteractive
try { $AlInteractive = $AlInteractive -and -not [Console]::IsOutputRedirected } catch { $AlInteractive = $false }
$AlColor = $AlInteractive -and -not (Test-Path Env:NO_COLOR)
$AlCancelled = $false

function Write-AlStatus([string]$Kind, [string]$Message) {
    $colors = @{ Info = 'Gray'; OK = 'Green'; Warning = 'Yellow'; Error = 'Red'; Step = 'Cyan' }
    Write-AlText ('  [' + $Kind + '] ' + $Message) ($colors[$Kind])
}

function Select-AlAction([string]$Action) {
    $label = switch ($Action) {
        'Install' { 'Установить библиотеку' }
        default { 'Проверить и восстановить окружение' }
    }
    if (-not $AlInteractive) { return ($Action -ne 'Update') }
    Write-Host ''
    Write-AlText ('  1. ' + $label) 'Cyan'
    Write-Host '  0. Выход'
    $choice = Read-Host '  Выберите действие [1]'
    return ([string]::IsNullOrWhiteSpace($choice) -or $choice.Trim() -eq '1')
}

function Write-AlText([string]$Message, [string]$Color = 'Gray', [switch]$NoNewline) {
    if ($AlColor) { Write-Host $Message -ForegroundColor $Color -NoNewline:$NoNewline }
    else { Write-Host $Message -NoNewline:$NoNewline }
}

function Write-AlLog([string]$Message) {
    Add-Content -LiteralPath $AlLog -Value $Message -Encoding UTF8
}
function Write-AlBar([int]$Percent, [string]$Label, [string]$Elapsed = '', [bool]$Estimated = $false) {
    $script:AlPercent = $Percent
    $width = 20
    $filled = [int][Math]::Floor($width * $Percent / 100)
    $bar = ('=' * $filled) + ('-' * ($width - $filled))
    $number = '[' + ($AlStep + 1) + '/' + $AlSteps.Count + ']'
    $prefix = if ($Estimated) { '~' } else { ' ' }
    $line = $number + ' ' + $Label.PadRight(18) + ' [' + $bar + '] ' + $prefix + $Percent.ToString().PadLeft(3) + '%'
    if ($Elapsed) { $line += '  ' + $Elapsed }
    $color = if ($Percent -eq 100) { 'Green' } else { 'Cyan' }
    if ($AlInteractive) {
        Write-AlText ("`r" + $line + '  ') $color -NoNewline
    } else {
        Write-AlText $line $color
    }
}
function Start-AlStep([string]$Detail) {
    $script:AlWatch = [Diagnostics.Stopwatch]::StartNew()
    Write-AlStatus Step $Detail
    Write-AlBar 0 $AlSteps[$AlStep]
    if ($AlInteractive) { Write-Host '' -NoNewline }
    Write-AlLog ('--- ' + $AlSteps[$AlStep] + ': ' + $Detail + ' ---')
}
function Complete-AlStep([string]$Detail, [string]$Kind = 'OK') {
    if ($AlWatch) { $AlWatch.Stop() }
    if ($AlInteractive) {
        for ($p = $AlPercent + 10; $p -lt 100; $p += 10) {
            Write-AlBar $p $AlSteps[$AlStep]
            Start-Sleep -Milliseconds 20
        }
    }
    $elapsed = if ($AlWatch) { '{0:00}:{1:00}' -f [int][Math]::Floor($AlWatch.Elapsed.TotalSeconds / 60), [int][Math]::Floor($AlWatch.Elapsed.TotalSeconds % 60) } else { '' }
    Write-AlBar 100 $AlSteps[$AlStep] $elapsed
    if ($AlInteractive) { Write-Host '' }
    Write-AlStatus $Kind $Detail
    $script:AlStep++
    Write-AlLog ($Kind + ' ' + $Detail)
}
function Find-AlCommand([string]$Name) {
    $cmd = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return $cmd.Source }
    return $null
}
function Refresh-AlPath {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = $machine + ';' + $user + ';' + $env:Path
}
function Invoke-AlTask([string]$Exe, [string[]]$Arguments, [string]$Directory) {

    $job = Start-Job -ScriptBlock {
        param($exe, $nativeArgs, $dir, $logFile)
        $ErrorActionPreference = 'Continue'
        try {
            if ($dir) { Set-Location -LiteralPath $dir -ErrorAction Stop }
            & $exe @nativeArgs 2>&1 | Out-File -LiteralPath $logFile -Append -Encoding UTF8
            $code = $LASTEXITCODE
            if ($null -eq $code) { $code = 1 }
            [pscustomobject]@{ ExitCode = [int]$code }
        } catch {
            Add-Content -LiteralPath $logFile -Value $_.Exception.Message
            [pscustomobject]@{ ExitCode = 1 }
        }
    } -ArgumentList $Exe, (,$Arguments), $Directory, $AlLog
    try {
        while ($job.State -eq 'Running' -or $job.State -eq 'NotStarted') {
            if ($AlInteractive) {
                $seconds = $AlWatch.Elapsed.TotalSeconds
                $expected = $AlExpectedSeconds[$AlStep]
                $percent = [int][Math]::Floor(95 * $seconds / ($seconds + $expected / 3))
                $elapsed = '{0:00}:{1:00}' -f [int][Math]::Floor($seconds / 60), [int][Math]::Floor($seconds % 60)
                Write-AlBar $percent $AlSteps[$AlStep] $elapsed $true
            }
            Start-Sleep -Milliseconds 250
        }
        $result = Receive-Job -Job $job
        if ($job.State -ne 'Completed' -or -not $result -or $result.ExitCode -ne 0) {
            throw ('Команда завершилась с ошибкой: ' + $Exe)
        }
    } finally {
        if ($job.State -eq 'Running') { Stop-Job $job }
        Remove-Job $job -Force
    }
}
function Install-AlWinget([string]$Id) {
    $winget = Find-AlCommand 'winget'
    if (-not $winget) { throw ('Установите ' + $Id + ' вручную или установите Windows Package Manager (winget).') }
    Invoke-AlTask $winget @('install', '--id', $Id, '-e', '--accept-package-agreements', '--accept-source-agreements', '--silent') ''
    Refresh-AlPath
}
function Test-AlNode {
    $node = Find-AlCommand 'node'
    if (-not $node -or -not (Find-AlCommand 'npm.cmd')) { return $false }
    try {
        & $node --no-warnings -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<13)) process.exit(1); require('node:sqlite')" 2>$null
        return ($LASTEXITCODE -eq 0)
    } catch { return $false }
}
function Find-AlPython {
    $candidates = @()
    foreach ($version in @('312', '311', '310', '39')) {
        foreach ($base in @($env:LOCALAPPDATA, $env:ProgramFiles)) {
            if ($base) {
                $candidates += (Join-Path $base ('Programs\Python\Python' + $version + '\python.exe'))
                $candidates += (Join-Path $base ('Python' + $version + '\python.exe'))
            }
        }
    }
    foreach ($name in @('python', 'python3', 'py')) {
        $command = Find-AlCommand $name
        if ($command -and $command -notlike '*\WindowsApps\*') { $candidates += $command }
    }
    foreach ($exe in $candidates) {
        if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { continue }
        try {
            $value = & $exe -c "import sys; sys.exit(1) if not ((3,9) <= sys.version_info < (3,13)) else print(sys.executable)" 2>$null
            if ($LASTEXITCODE -eq 0 -and $value -and (Test-Path -LiteralPath $value)) { return [string]$value }
        } catch {}
    }
    return $null
}
function Test-AlProject([string]$Dir) {
    if (-not $Dir) { return $false }
    $pkg = Join-Path $Dir 'package.json'
    if (-not (Test-Path -LiteralPath $pkg -PathType Leaf)) { return $false }
    try { return ((Get-Content -LiteralPath $pkg -Raw | ConvertFrom-Json).name -eq 'alexandria-lib') }
    catch { return $false }
}


try {
    Write-Host ''
    Write-AlText '  ALEXANDRIA / LIB' 'Cyan'
    Write-AlText '  Установка · Windows' 'DarkGray'
    Write-AlText '  ~ Процент оценивается по времени' 'DarkGray'
    Write-Host ''
    Write-AlLog 'AlexandriaLib installer'

    $root = $null
    $target = if ($env:ALEXANDRIA_DIR) {
        [IO.Path]::GetFullPath($env:ALEXANDRIA_DIR)
    } else {
        Join-Path (Get-Location).Path 'AlexandriaLib'
    }
    if ($env:ALEXANDRIA_DIR) {
        if (Test-AlProject $target) { $root = $target }
    }
    elseif (Test-AlProject (Get-Location).Path) { $root = (Get-Location).Path }
    elseif (Test-AlProject $target) { $root = $target }
    elseif ($PSScriptRoot) {
        $candidate = Join-Path $PSScriptRoot '..'
        if (Test-AlProject $candidate) { $root = (Resolve-Path -LiteralPath $candidate).Path }
    }

    Start-AlStep 'Проверка Git'
    $git = Find-AlCommand 'git'
    $needGit = -not $git -and (-not $root -or (Test-Path -LiteralPath (Join-Path $root '.git')))
    if ($needGit) { Complete-AlStep 'Git не найден, будет установлен' 'Warning' }
    elseif ($git) { Complete-AlStep ((& $git --version) -join ' ') }
    else { Complete-AlStep 'Для локальной копии Git не требуется' }

    Start-AlStep 'Проверка Node.js >= 22.13'
    $needNode = -not (Test-AlNode)
    if ($needNode) { Complete-AlStep 'Подходящий Node.js не найден, будет установлен' 'Warning' }
    else { Complete-AlStep ('Node.js ' + ((& (Find-AlCommand 'node') -v) -join ' ')) }

    Start-AlStep 'Проверка Python 3.9–3.12'
    $python = Find-AlPython
    $needPython = -not $python
    if ($needPython) { Complete-AlStep 'Подходящий Python не найден, будет установлен' 'Warning' }
    else { Complete-AlStep ((& $python -V) -join ' ') }

    Start-AlStep 'Установка недостающих компонентов'
    if ($needGit) {
        Install-AlWinget 'Git.Git'
        $git = Find-AlCommand 'git'
        if (-not $git) { throw 'Git не найден после установки. Откройте новый PowerShell.' }
    }
    if ($needNode) { Install-AlWinget 'OpenJS.NodeJS.LTS' }
    if (-not (Test-AlNode)) { throw 'Требуется Node.js 22.13+ с npm. Проверьте PATH и повторите запуск.' }
    $node = Find-AlCommand 'node'
    $npm = Find-AlCommand 'npm.cmd'
    if ($needPython) {
        Install-AlWinget 'Python.Python.3.12'
        $python = Find-AlPython
    }
    if (-not $python) { throw 'Python не найден. Установите Python 3.12 с добавлением в PATH.' }
    $env:ALEXANDRIA_PYTHON = $python
    Complete-AlStep 'Все необходимые компоненты готовы'

    $AlFresh = $false
    Start-AlStep 'Подготовка проекта'
    if ($root) {
        Complete-AlStep ('Локальная копия: ' + $root)
    } else {
        $target = [IO.Path]::GetFullPath($target)
        if (Test-Path -LiteralPath (Join-Path $target '.git')) {
            if (-not (Test-AlProject $target)) { throw 'В целевой папке находится другой проект.' }
        } else {
            Write-AlStatus Info ('Папка установки: ' + $target)
            if (-not (Select-AlAction 'Install')) { Write-AlStatus Info 'Установка отменена.'; return }
            if ((Test-Path -LiteralPath $target) -and @(Get-ChildItem -LiteralPath $target -Force).Count -gt 0) {
                throw 'Папка установки уже содержит файлы. Укажите другой путь через ALEXANDRIA_DIR.'
            }
            if (-not (Test-Path -LiteralPath $target)) {
                New-Item -ItemType Directory -Path $target -Force | Out-Null
            }
            if (-not (Test-Path -LiteralPath $target -PathType Container)) { throw ('Это не папка: ' + $target) }
            Invoke-AlTask $git @('init', '-b', 'main') $target
            Invoke-AlTask $git @('remote', 'add', 'origin', $AlRepo) $target
            Invoke-AlTask $git @('fetch', '--depth', '1', 'origin', 'main:refs/remotes/origin/main') $target
            Invoke-AlTask $git @('checkout', '--no-overwrite-ignore', '-B', 'main', '--track', 'origin/main') $target
            $AlFresh = $true
        }
        if (-not (Test-AlProject $target)) { throw 'В репозитории не найден package.json AlexandriaLib.' }
        $root = $target
        Complete-AlStep ('Проект: ' + $root)
    }

    if ($AlFresh) {
        Write-AlStatus OK 'Проект установлен.'
    } elseif (-not (Select-AlAction 'Repair')) {
        $script:AlCancelled = $true
    }
    if ($AlCancelled) { Write-AlStatus Info 'Установка отменена.'; return }
    Start-AlStep 'Установка зависимостей Node.js'
    if (Test-Path -LiteralPath (Join-Path $root 'package-lock.json')) {
        Invoke-AlTask $npm @('ci', '--no-fund', '--no-audit') $root
    } else {
        Invoke-AlTask $npm @('install', '--no-fund', '--no-audit') $root
    }
    Complete-AlStep 'Зависимости Node.js готовы'

    Start-AlStep 'Создание виртуального окружения'
    Invoke-AlTask $node @('scripts/setup-step.js', 'venv') $root
    Complete-AlStep 'Окружение Python готово'

    Start-AlStep 'Установка PyTorch и пакетов TTS'
    Invoke-AlTask $node @('scripts/setup-step.js', 'packages') $root
    Complete-AlStep 'Пакеты TTS готовы'

    Start-AlStep 'Загрузка моделей RUAccent и Silero'
    Invoke-AlTask $node @('scripts/setup-step.js', 'models') $root
    Complete-AlStep 'Модели TTS готовы'
    $launcherScript = Join-Path $root 'scripts/launch-windows.ps1'
    try {
        & $launcherScript -CreateLauncher
        if ($AlInteractive) { & $launcherScript -OfferShortcuts }
    } catch {
        Write-Warning ('Не удалось создать ярлык: ' + $_.Exception.Message)
    }
    Write-Host ''
    Write-Host '  Установка завершена' -ForegroundColor Green
    Write-Host ('  Запускатель: ' + (Join-Path $root 'AlexandriaLib.lnk')) -ForegroundColor White
    Write-Host ('  Запуск: cd "' + $root + '"; npm start') -ForegroundColor White
    Write-Host '  Адрес:  http://localhost:8766' -ForegroundColor Cyan
    Write-Host ('  Журнал: ' + $AlLog) -ForegroundColor DarkGray
} catch {
    if ($AlInteractive) { Write-Host '' }
    Write-Host ('  Ошибка: ' + $_.Exception.Message) -ForegroundColor Red
    Write-Host ('  Журнал: ' + $AlLog) -ForegroundColor Yellow
    if (Test-Path -LiteralPath $AlLog) { Get-Content -LiteralPath $AlLog -Tail 12 | ForEach-Object { Write-Host ('  ' + $_) -ForegroundColor DarkGray } }
    throw
}
