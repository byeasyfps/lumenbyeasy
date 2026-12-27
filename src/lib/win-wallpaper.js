'use strict';

const { execFile } = require('child_process');

// Windows Fill: scale until the screen is covered, then crop overflow.
// Same mode the Settings app uses by default, so 16:9 / 4K files stay uncropped
// on a 16:9 monitor and are never rewritten or downscaled by Lumen.
const WALLPAPER_STYLE_FILL = '10';
const TILE_WALLPAPER_OFF = '0';
const JPEG_IMPORT_QUALITY = 100;
const DWPOS_FILL = 4;
const SPI_SETDESKWALLPAPER = 20;
const SPIF_UPDATE_AND_SEND = 3;

const PS_SET = `
$ErrorActionPreference = 'Stop'
$p = $env:LUMEN_WALLPAPER
if (-not $p) { throw 'Missing wallpaper path' }
if (-not (Test-Path -LiteralPath $p)) { throw 'Wallpaper file not found' }
Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name WallpaperStyle -Value '${WALLPAPER_STYLE_FILL}'
Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name TileWallpaper -Value '${TILE_WALLPAPER_OFF}'
New-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name JPEGImportQuality -Value ${JPEG_IMPORT_QUALITY} -PropertyType DWord -Force | Out-Null
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public static class LumenWP {
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool SystemParametersInfo(int a, int b, string c, int d);
}
"@
if (-not [LumenWP]::SystemParametersInfo(${SPI_SETDESKWALLPAPER}, 0, $p, ${SPIF_UPDATE_AND_SEND})) { throw 'SPI failed' }
`;

const PS_COM = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential)]
public struct LumenRECT { public int Left; public int Top; public int Right; public int Bottom; }

[ComImport, Guid("B92B56A9-8B55-4E14-9A89-0199BBB6F93B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDesktopWallpaper {
  void SetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitorID, [MarshalAs(UnmanagedType.LPWStr)] string wallpaper);
  [return: MarshalAs(UnmanagedType.LPWStr)] string GetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitorID);
  [return: MarshalAs(UnmanagedType.LPWStr)] string GetMonitorDevicePathAt(uint monitorIndex);
  uint GetMonitorDevicePathCount();
  LumenRECT GetMonitorRECT([MarshalAs(UnmanagedType.LPWStr)] string monitorID);
  void SetBackgroundColor(uint color);
  uint GetBackgroundColor();
  void SetPosition(int position);
  int GetPosition();
  void SetSlideshow(IntPtr items);
  IntPtr GetSlideshow();
  void SetSlideshowOptions(int options, uint slideshowTick);
  void GetSlideshowOptions(out int options, out uint slideshowTick);
  void AdvanceSlideshow([MarshalAs(UnmanagedType.LPWStr)] string monitorID, int direction);
  int GetStatus();
  void Enable([MarshalAs(UnmanagedType.Bool)] bool enable);
}

[ComImport, Guid("C2CF3110-460E-4fc1-B9D0-8A1C0C9CC4BD")]
public class DesktopWallpaperClass {}

public static class LumenDW {
  static IDesktopWallpaper Api() {
    return (IDesktopWallpaper)new DesktopWallpaperClass();
  }
  public static string[] List() {
    var api = Api();
    uint n = api.GetMonitorDevicePathCount();
    var list = new string[n];
    for (uint i = 0; i < n; i++) {
      string id = api.GetMonitorDevicePathAt(i);
      LumenRECT r = api.GetMonitorRECT(id);
      list[i] = id + "\\t" + r.Left + "\\t" + r.Top + "\\t" + r.Right + "\\t" + r.Bottom;
    }
    return list;
  }
  public static void SetFill(string file) {
    var api = Api();
    api.SetPosition(${DWPOS_FILL}); // DWPOS_FILL
    api.SetWallpaper(null, file);
  }
  public static void SetOne(string monitorId, string file) {
    var api = Api();
    api.SetPosition(${DWPOS_FILL}); // DWPOS_FILL
    api.SetWallpaper(monitorId, file);
  }
  public static void SetAll(string file) {
    var api = Api();
    api.SetPosition(${DWPOS_FILL});
    uint n = api.GetMonitorDevicePathCount();
    if (n == 0) {
      api.SetWallpaper(null, file);
      return;
    }
    for (uint i = 0; i < n; i++) {
      api.SetWallpaper(api.GetMonitorDevicePathAt(i), file);
    }
  }
}
"@
`;

function wallpaperApplySpec(file) {
  return {
    file,
    style: WALLPAPER_STYLE_FILL,
    tile: TILE_WALLPAPER_OFF,
    jpegQuality: JPEG_IMPORT_QUALITY,
    position: DWPOS_FILL,
    spiAction: SPI_SETDESKWALLPAPER,
    spiFlags: SPIF_UPDATE_AND_SEND,
    rewriteImage: false,
  };
}

function runPs(command, env = {}, timeout = 25000) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
      { env: { ...process.env, ...env }, windowsHide: true, timeout },
      (err, stdout, stderr) => {
        if (err) reject(new Error((stderr || err.message || 'PowerShell failed').trim()));
        else resolve(String(stdout || ''));
      }
    );
  });
}

function prepareDesktopKeys() {
  return runPs(
    `
$ErrorActionPreference = 'Stop'
Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name WallpaperStyle -Value '${WALLPAPER_STYLE_FILL}'
Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name TileWallpaper -Value '${TILE_WALLPAPER_OFF}'
New-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name JPEGImportQuality -Value ${JPEG_IMPORT_QUALITY} -PropertyType DWord -Force | Out-Null
`,
    {},
    12000
  );
}

function setWallpaperSpi(file) {
  return runPs(PS_SET, { LUMEN_WALLPAPER: file }, 20000);
}

async function setWallpaperFill(file) {
  try {
    await prepareDesktopKeys();
    await runPs(PS_COM + '\n[LumenDW]::SetFill($env:LUMEN_WALLPAPER)', { LUMEN_WALLPAPER: file });
  } catch {
    await setWallpaperSpi(file);
  }
}

async function listMonitors() {
  const out = await runPs(PS_COM + '\n[LumenDW]::List() | ForEach-Object { $_ }');
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i) => {
      const [id, left, top, right, bottom] = line.split('\t');
      return {
        id,
        index: i,
        left: Number(left) || 0,
        top: Number(top) || 0,
        right: Number(right) || 0,
        bottom: Number(bottom) || 0,
      };
    });
}

async function setWallpaperMonitor(monitorId, file) {
  try {
    await prepareDesktopKeys();
    await runPs(PS_COM + '\n[LumenDW]::SetOne($env:LUMEN_MONITOR, $env:LUMEN_WALLPAPER)', {
      LUMEN_MONITOR: monitorId,
      LUMEN_WALLPAPER: file,
    });
  } catch {
    await setWallpaperSpi(file);
  }
}

async function setWallpaperAllMonitors(file) {
  try {
    await prepareDesktopKeys();
    await runPs(PS_COM + '\n[LumenDW]::SetAll($env:LUMEN_WALLPAPER)', { LUMEN_WALLPAPER: file });
  } catch {
    await setWallpaperSpi(file);
  }
}

function matchMonitor(monitors, display) {
  if (!monitors.length) return null;
  const b = display.bounds || display;
  const scale = display.scaleFactor || 1;
  const left = Math.round((b.x || 0) * scale);
  const top = Math.round((b.y || 0) * scale);
  const right = left + Math.round((b.width || 0) * scale);
  const bottom = top + Math.round((b.height || 0) * scale);
  let best = null;
  let bestScore = Infinity;
  for (const m of monitors) {
    const score = Math.abs(m.left - left) + Math.abs(m.top - top) + Math.abs(m.right - right) + Math.abs(m.bottom - bottom);
    if (score < bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

module.exports = {
  WALLPAPER_STYLE_FILL,
  TILE_WALLPAPER_OFF,
  JPEG_IMPORT_QUALITY,
  DWPOS_FILL,
  SPI_SETDESKWALLPAPER,
  SPIF_UPDATE_AND_SEND,
  PS_SET,
  PS_COM,
  wallpaperApplySpec,
  setWallpaperSpi,
  setWallpaperFill,
  listMonitors,
  setWallpaperMonitor,
  setWallpaperAllMonitors,
  matchMonitor,
};
