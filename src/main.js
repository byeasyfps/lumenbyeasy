const { app, BrowserWindow, ipcMain, dialog, nativeImage, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.jfif', '.png', '.bmp', '.webp']);
const isWin = process.platform === 'win32';

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;
const userDir = () => app.getPath('userData');
const configPath = () => path.join(userDir(), 'config.json');
const thumbDir = () => path.join(userDir(), 'thumbs');

/* ---------- config ---------- */
function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return {};
  }
}
function writeConfig(patch) {
  const next = { ...readConfig(), ...patch };
  fs.mkdirSync(userDir(), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(next, null, 2));
  return next;
}
function getConfig() {
  const c = readConfig();
  let folders = Array.isArray(c.folders) ? c.folders : [];
  if (!folders.length && c.folder) folders = [c.folder]; // migración v1
  return {
    folders,
    favorites: Array.isArray(c.favorites) ? c.favorites : [],
    collections: Array.isArray(c.collections) ? c.collections : [],
    sortDir: c.sortDir === 'asc' ? 'asc' : 'desc',
    view: c.view === 'folders' ? 'folders' : 'all',
    autostart: c.autostart !== false,
    minutes: c.minutes || 5,
    lastApplied: c.lastApplied || null,
    lang: ['en', 'es', 'de', 'fr', 'pt'].includes(c.lang) ? c.lang : 'en',
    previewFirst: c.previewFirst !== false,
  };
}

/* ---------- autostart ---------- */
function applyAutostart(enabled) {
  if (!app.isPackaged) return; // evita registrar electron.exe en modo dev
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: process.execPath,
    args: ['--autostart'],
  });
}

/* ---------- library scan ---------- */
function scanFolder(root, dir = root, depth = 0, out = []) {
  if (depth > 4) return out;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  const rel = path.relative(root, dir);
  const group = [path.basename(root) || root, ...(rel ? rel.split(path.sep) : [])].join('  /  ');
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) scanFolder(root, full, depth + 1, out);
    else if (IMAGE_EXT.has(path.extname(e.name).toLowerCase())) {
      try {
        const st = fs.statSync(full);
        out.push({
          path: full,
          url: pathToFileURL(full).href,
          name: path.parse(e.name).name,
          mtime: Math.max(st.mtimeMs, st.birthtimeMs || 0),
          group,
          groupKey: dir.toLowerCase(),
        });
      } catch {}
    }
  }
  return out;
}

/* ---------- thumbnails (cache + concurrency queue) ---------- */
const THUMB_SIZE = { width: 640, height: 400 };
let running = 0;
const queue = [];
function runQueue() {
  while (running < 4 && queue.length) {
    const job = queue.shift();
    running++;
    job().finally(() => {
      running--;
      runQueue();
    });
  }
}
function makeThumb(file) {
  return new Promise((resolve) => {
    queue.push(async () => {
      try {
        const st = await fs.promises.stat(file);
        const key = crypto.createHash('md5').update(file + st.mtimeMs).digest('hex');
        const out = path.join(thumbDir(), key + '.jpg');
        if (fs.existsSync(out)) return resolve(pathToFileURL(out).href);
        fs.mkdirSync(thumbDir(), { recursive: true });
        // miniatura nativa de Windows (rápida, sin decodificar la imagen completa)
        const img = await nativeImage.createThumbnailFromPath(file, THUMB_SIZE);
        if (!img || img.isEmpty()) return resolve(null);
        await fs.promises.writeFile(out, img.toJPEG(82));
        resolve(pathToFileURL(out).href);
      } catch {
        resolve(null); // el renderer lo resuelve con su worker
      }
    });
    runQueue();
  });
}

/* ---------- cache de imágenes escaladas (worker del renderer) ---------- */
const cacheDir = () => path.join(userDir(), 'cache');
function inLibrary(file) {
  const f = path.resolve(file).toLowerCase();
  return getConfig().folders.some((root) => f.startsWith(path.resolve(root).toLowerCase() + path.sep));
}

/* ---------- wallpaper (Windows) ---------- */
const PS_SET = `
$ErrorActionPreference = 'Stop'
$p = $env:LUMEN_WALLPAPER
Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name WallpaperStyle -Value '10'
Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name TileWallpaper -Value '0'
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public static class LumenWP {
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool SystemParametersInfo(int a, int b, string c, int d);
}
"@
if (-not [LumenWP]::SystemParametersInfo(20, 0, $p, 3)) { throw 'SPI failed' }
`;

function setWallpaper(file) {
  return new Promise((resolve, reject) => {
    if (!isWin) return setTimeout(resolve, 400); // modo demo fuera de Windows
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SET],
      { env: { ...process.env, LUMEN_WALLPAPER: file }, windowsHide: true, timeout: 20000 },
      (err) => (err ? reject(err) : resolve())
    );
  });
}

function currentWallpaper() {
  return new Promise((resolve) => {
    if (!isWin) return resolve(null);
    execFile(
      'reg',
      ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallPaper'],
      { windowsHide: true },
      (err, stdout) => {
        if (err) return resolve(null);
        const m = stdout.match(/WallPaper\s+REG_SZ\s+(.+)/i);
        resolve(m ? m[1].trim() : null);
      }
    );
  });
}

/* ---------- window ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 820,
    minHeight: 560,
    frame: false,
    transparent: true,
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    roundedCorners: true,
    show: false,
    title: 'Lumen by easy',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(() => {
  const raw = readConfig();
  if (raw.autostart === undefined) writeConfig({ autostart: true });
  // se vuelve a registrar en cada arranque: si mueves la carpeta, la ruta se actualiza sola
  applyAutostart(getConfig().autostart);
  createWindow();
});

app.on('window-all-closed', () => app.quit());

/* ---------- IPC ---------- */
ipcMain.handle('state', async () => ({
  ...getConfig(),
  current: await currentWallpaper(),
  launchedAtLogin: process.argv.includes('--autostart'),
  platform: process.platform,
}));

ipcMain.handle('add-folders', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, {
    title: typeof title === 'string' ? title : 'Add wallpaper folders',
    properties: ['openDirectory', 'multiSelections'],
  });
  if (r.canceled || !r.filePaths.length) return getConfig().folders;
  const folders = getConfig().folders;
  for (const f of r.filePaths) {
    if (!folders.some((x) => x.toLowerCase() === f.toLowerCase())) folders.push(f);
  }
  return writeConfig({ folders, folder: undefined }).folders;
});

ipcMain.handle('remove-folder', (_e, f) => {
  const folders = getConfig().folders.filter((x) => x !== f);
  return writeConfig({ folders, folder: undefined }).folders;
});

ipcMain.handle('list', async () => {
  const { folders } = getConfig();
  const seen = new Set();
  const items = [];
  for (const root of folders) {
    if (!fs.existsSync(root)) continue;
    for (const it of scanFolder(root)) {
      const k = it.path.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(it);
    }
  }
  return { folders, items };
});

ipcMain.handle('toggle-favorite', (_e, file) => {
  const favs = getConfig().favorites;
  const i = favs.indexOf(file);
  if (i >= 0) favs.splice(i, 1);
  else favs.push(file);
  writeConfig({ favorites: favs });
  return i < 0;
});

ipcMain.handle('thumb', (_e, file) => makeThumb(file));

ipcMain.handle('cache-get', async (_e, file, tag) => {
  try {
    const st = await fs.promises.stat(file);
    const key = crypto.createHash('md5').update(file + st.mtimeMs + String(tag)).digest('hex');
    const out = path.join(cacheDir(), key + '.jpg');
    if (fs.existsSync(out)) return { url: pathToFileURL(out).href };
    return { key };
  } catch {
    return {};
  }
});

ipcMain.handle('cache-put', async (_e, key, bytes) => {
  if (!/^[a-f0-9]{32}$/.test(key) || !(bytes instanceof Uint8Array)) return null;
  fs.mkdirSync(cacheDir(), { recursive: true });
  const out = path.join(cacheDir(), key + '.jpg');
  await fs.promises.writeFile(out, bytes);
  return pathToFileURL(out).href;
});

// lectura asíncrona: no bloquea la ventana aunque el archivo pese 50 MB
ipcMain.handle('read-image', async (_e, file) => {
  if (!inLibrary(file) || !IMAGE_EXT.has(path.extname(file).toLowerCase())) return null;
  try {
    return await fs.promises.readFile(file);
  } catch {
    return null;
  }
});

ipcMain.handle('preview-size', () => {
  const d = screen.getDisplayMatching(win.getBounds());
  let w = Math.round(d.size.width * d.scaleFactor);
  let h = Math.round(d.size.height * d.scaleFactor);
  if (w > 3840) {
    h = Math.round((h * 3840) / w);
    w = 3840;
  }
  return { w, h };
});

let savedBounds = null;
ipcMain.handle('preview-mode', (_e, on) => {
  if (!win) return false;
  if (on && !savedBounds) {
    savedBounds = win.getBounds();
    const d = screen.getDisplayMatching(savedBounds);
    win.setResizable(true);
    win.setBounds(d.bounds);
    win.setAlwaysOnTop(true, 'screen-saver');
  } else if (!on && savedBounds) {
    win.setAlwaysOnTop(false);
    win.setBounds(savedBounds);
    win.setResizable(false);
    savedBounds = null;
  }
  return true;
});

ipcMain.handle('apply', async (_e, file) => {
  await setWallpaper(file);
  writeConfig({ lastApplied: file });
  return true;
});

ipcMain.handle('settings', (_e, patch) => {
  const allowed = {};
  if (typeof patch.autostart === 'boolean') {
    allowed.autostart = patch.autostart;
    applyAutostart(patch.autostart);
  }
  if (Number.isFinite(patch.minutes)) allowed.minutes = Math.max(1, Math.min(30, patch.minutes));
  if (patch.sortDir === 'asc' || patch.sortDir === 'desc') allowed.sortDir = patch.sortDir;
  if (patch.view === 'all' || patch.view === 'folders') allowed.view = patch.view;
  if (['en', 'es', 'de', 'fr', 'pt'].includes(patch.lang)) allowed.lang = patch.lang;
  if (typeof patch.previewFirst === 'boolean') allowed.previewFirst = patch.previewFirst;
  if (Array.isArray(patch.collections)) {
    allowed.collections = patch.collections
      .filter((c) => c && typeof c.name === 'string' && Array.isArray(c.items))
      .map((c) => ({
        id: String(c.id),
        name: c.name.trim().slice(0, 60) || 'Sin nombre',
        items: c.items.filter((x) => typeof x === 'string'),
      }));
  }
  return writeConfig(allowed);
});

ipcMain.on('open-folder', (_e, f) => {
  if (f && getConfig().folders.includes(f)) shell.openPath(f);
});
ipcMain.on('minimize', () => win && win.minimize());
ipcMain.on('quit', () => app.quit());
