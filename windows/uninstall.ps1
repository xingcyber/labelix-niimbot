<#
  Удаляет виртуальные принтеры NIIMBOT, их порты и автозапуск моста.
  Размеры этикеток ("Niimbot 50x30" и т. п.) остаются: они ничему не мешают.
  Запуск (от имени администратора):
    powershell -ExecutionPolicy Bypass -File windows\uninstall.ps1
#>
#Requires -RunAsAdministrator
param(
  [string]$ConfigPath = (Join-Path $PSScriptRoot "..\config.json")
)
$ErrorActionPreference = "Stop"

$config = Get-Content -Raw -Encoding UTF8 (Resolve-Path $ConfigPath).Path | ConvertFrom-Json
foreach ($p in $config.printers) {
  $port = Join-Path $config.spoolDir ("{0}.ps" -f $p.id)
  if (Get-Printer -Name $p.windowsName -ErrorAction SilentlyContinue) {
    Remove-Printer -Name $p.windowsName
    Write-Host "Удалён принтер: $($p.windowsName)"
  }
  if (Get-PrinterPort -Name $port -ErrorAction SilentlyContinue) {
    Remove-PrinterPort -Name $port
    Write-Host "Удалён порт: $port"
  }
}
if (Get-ScheduledTask -TaskName "Niimbot Bridge" -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName "Niimbot Bridge" -Confirm:$false
  Write-Host "Автозапуск отключён"
}
Write-Host "Готово."
