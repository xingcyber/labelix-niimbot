<#
  Добавляет в Windows размеры бумаги для этикеток NIIMBOT ("Niimbot 50x30" и т. д.),
  чтобы их можно было выбрать в Word, Excel, Billz и в настройках принтера.
  Запускать от имени администратора.
  Ширина — поперёк принтера (вдоль печатающей головки), высота — длина этикетки.
#>
#Requires -RunAsAdministrator
param(
  # Свои размеры можно передать так: -Sizes "50x30","40x30"
  [string[]]$Sizes = @(
    "30x15", "30x20", "40x20", "40x30", "40x40", "40x60",
    "50x20", "50x30", "50x40", "50x50", "50x70", "50x80",
    "60x40", "70x40", "75x50", "80x50"
  )
)
$ErrorActionPreference = "Stop"

if (-not ("LabelForms" -as [type])) {
  Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class LabelForms {
  [StructLayout(LayoutKind.Sequential)] public struct SIZEL { public int cx; public int cy; }
  [StructLayout(LayoutKind.Sequential)] public struct RECTL { public int left; public int top; public int right; public int bottom; }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct FORM_INFO_1 {
    public uint Flags;
    [MarshalAs(UnmanagedType.LPWStr)] public string pName;
    public SIZEL Size;
    public RECTL ImageableArea;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct PRINTER_DEFAULTS { public IntPtr pDatatype; public IntPtr pDevMode; public uint DesiredAccess; }

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, ref PRINTER_DEFAULTS pDefault);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool AddForm(IntPtr hPrinter, uint Level, ref FORM_INFO_1 pForm);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool SetForm(IntPtr hPrinter, string pFormName, uint Level, ref FORM_INFO_1 pForm);

  const uint SERVER_ACCESS_ADMINISTER = 0x1;
  const int ERROR_FILE_EXISTS = 80;
  const int ERROR_ALREADY_EXISTS = 183;

  // Sizes are in millimetres; Windows stores forms in thousandths of a millimetre.
  public static string AddOrUpdate(string name, int widthMm, int heightMm) {
    var defaults = new PRINTER_DEFAULTS { DesiredAccess = SERVER_ACCESS_ADMINISTER };
    IntPtr server;
    if (!OpenPrinter(null, out server, ref defaults)) throw new Win32Exception(Marshal.GetLastWin32Error());
    try {
      var form = new FORM_INFO_1 {
        Flags = 0, // FORM_USER
        pName = name,
        Size = new SIZEL { cx = widthMm * 1000, cy = heightMm * 1000 },
        ImageableArea = new RECTL { left = 0, top = 0, right = widthMm * 1000, bottom = heightMm * 1000 }
      };
      if (AddForm(server, 1, ref form)) return "добавлен";
      int err = Marshal.GetLastWin32Error();
      if (err == ERROR_FILE_EXISTS || err == ERROR_ALREADY_EXISTS) {
        if (SetForm(server, name, 1, ref form)) return "обновлён";
        err = Marshal.GetLastWin32Error();
      }
      throw new Win32Exception(err);
    } finally {
      ClosePrinter(server);
    }
  }
}
"@
}

foreach ($s in $Sizes) {
  if ($s -notmatch '^(\d+)x(\d+)$') { Write-Warning "Пропускаю '$s': нужен формат 50x30"; continue }
  $w = [int]$Matches[1]; $h = [int]$Matches[2]
  $name = "Niimbot ${w}x${h}"
  try {
    $result = [LabelForms]::AddOrUpdate($name, $w, $h)
    Write-Host "  $name — $result"
  } catch {
    Write-Warning "  $name — ошибка: $($_.Exception.Message)"
  }
}
