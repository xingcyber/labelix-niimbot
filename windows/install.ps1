<#
  Создаёт виртуальные принтеры Windows для принтеров NIIMBOT из config.json.

  Как это работает: каждый виртуальный принтер ("Niimbot B21 Pro (Bluetooth)") использует
  встроенный в Windows PostScript-драйвер и сохраняет задание в файл <spoolDir>\<id>.ps.
  Программа-мост (npm start) забирает файл, превращает его в картинку и отправляет на NIIMBOT.

  Запуск (PowerShell от имени администратора, из папки проекта):
    powershell -ExecutionPolicy Bypass -File windows\install.ps1
    powershell -ExecutionPolicy Bypass -File windows\install.ps1 -AutoStart   # + автозапуск моста при входе в Windows
#>
#Requires -RunAsAdministrator
param(
  [string]$ConfigPath = (Join-Path $PSScriptRoot "..\config.json"),
  [switch]$SkipLabelSizes,
  [switch]$AutoStart
)
$ErrorActionPreference = "Stop"

$ConfigPath = (Resolve-Path $ConfigPath).Path
$config = Get-Content -Raw -Encoding UTF8 $ConfigPath | ConvertFrom-Json
$spool = $config.spoolDir
Write-Host "Настройки: $ConfigPath"
Write-Host "Папка заданий: $spool"

# 1. Папка заданий: пишет служба печати Windows, читает мост от имени пользователя
New-Item -ItemType Directory -Force -Path $spool | Out-Null
# S-1-5-32-545 = группа "Пользователи" (на любом языке Windows)
& icacls $spool /grant "*S-1-5-32-545:(OI)(CI)M" | Out-Null

# 2. Встроенный PostScript-драйвер (поддерживает любые размеры бумаги)
$driver = $null
foreach ($candidate in @("MS Publisher Imagesetter", "Microsoft PS Class Driver")) {
  try {
    if (-not (Get-PrinterDriver -Name $candidate -ErrorAction SilentlyContinue)) {
      Add-PrinterDriver -Name $candidate
    }
    $driver = $candidate
    break
  } catch {
    Write-Warning "Драйвер '$candidate' недоступен: $($_.Exception.Message)"
  }
}
if (-not $driver) { throw "Не найден встроенный PostScript-драйвер Windows." }
Write-Host "Драйвер: $driver"

# 3. Порт-файл и принтер для каждого NIIMBOT из настроек
foreach ($p in $config.printers) {
  $port = Join-Path $spool ("{0}.ps" -f $p.id)
  if (-not (Get-PrinterPort -Name $port -ErrorAction SilentlyContinue)) {
    Add-PrinterPort -Name $port
  }
  if (Get-Printer -Name $p.windowsName -ErrorAction SilentlyContinue) {
    Set-Printer -Name $p.windowsName -DriverName $driver -PortName $port
    Write-Host "Обновлён принтер: $($p.windowsName) -> $port"
  } else {
    Add-Printer -Name $p.windowsName -DriverName $driver -PortName $port
    Write-Host "Добавлен принтер: $($p.windowsName) -> $port"
  }
}

# 4. Размеры этикеток
if (-not $SkipLabelSizes) {
  Write-Host "Размеры этикеток:"
  & (Join-Path $PSScriptRoot "add-label-sizes.ps1")
}

# 5. Автозапуск моста при входе в Windows (необязательно)
if ($AutoStart) {
  $node = (Get-Command node -ErrorAction Stop).Source
  $root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
  $cli = Join-Path $root "dist\src\cli.js"
  if (-not (Test-Path $cli)) { throw "Не найден $cli. Сначала выполните: npm install; npm run build" }
  $action = New-ScheduledTaskAction -Execute $node -Argument "`"$cli`" serve -c `"$ConfigPath`"" -WorkingDirectory $root
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName "Niimbot Bridge" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Write-Host "Автозапуск включён (Планировщик заданий → 'Niimbot Bridge')."
}

Write-Host ""
Write-Host "Готово. Дальше:"
Write-Host "  1) Запустите мост:  npm start"
Write-Host "  2) В Word/Excel/Billz выберите принтер 'Niimbot ...' и размер бумаги 'Niimbot 50x30' (или ваш размер)."
