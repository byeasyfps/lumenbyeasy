const { app, BrowserWindow, ipcMain, dialog, nativeImage, shell, screen, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');

const api = require('./lib/api');
const { createSessionStore } = require('./lib/session');
const { nextShuffle } = require('./lib/shuffle');
const { currentPeriod } = require('./lib/daynight');
const { extractZip } = require('./lib/unzip');
const { IMAGE_EXT, isInside, classifyWallpaper, walkImages, isDesktopWallpaper, isPhoneDirectoryName, readImageSize } = require('./lib/paths');
const { sanitizePro, mergePro } = require('./lib/pro-config');
const { sanitizeUpsell, recordLaunch, shouldAutoShow, markShown, markDismissed } = require('./lib/upsell');
const winWp = require('./lib/win-wallpaper');

const isWin = process.platform === 'win32';
const LUMEN_SITE = 'https://www.byeasy.tech/lumen';
const BILLING_FALLBACK = 'https://polar.sh/byeasy/portal';

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;
const userDir = () => app.getPath('userData');
const configPath = () => path.join(userDir(), 'config.json');
const thumbDir = () => path.join(userDir(), 'thumbs');
const cacheDir = () => path.join(userDir(), 'cache');
const coverDir = () => path.join(userDir(), 'pro-covers');
const publicCoverDir = () => path.join(userDir(), 'public-covers');
const defaultDropsDir = () => path.join(userDir(), 'pro-drops');

let sessionStore = null;
let proState = {
  mode: 'free',
  email: null,
  subscriber: null,
  drops: [],
  billingPortalUrl: BILLING_FALLBACK,
  appDownloadUrl: '',
  offline: false,
  verifiedAt: null,
};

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
    view: c.view === 'folders' || c.view === 'pro' ? c.view : 'all',
    autostart: c.autostart !== false,
    minutes: c.minutes || 5,
    lastApplied: c.lastApplied || null,
    lang: ['en', 'es', 'de', 'fr', 'pt'].includes(c.lang) ? c.lang : 'en',
    previewFirst: c.previewFirst !== false,
    pro: sanitizePro(c.pro),
    upsell: sanitizeUpsell(c.upsell),
  };
}

function dropsRoot() {
  return getConfig().pro.dropsDir || defaultDropsDir();
}

function dropDir(id) {
  return path.join(dropsRoot(), String(id).replace(/[^a-zA-Z0-9._-]/g, '_'));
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
    if (e.isDirectory()) {
      if (isPhoneDirectoryName(e.name)) continue;
      scanFolder(root, full, depth + 1, out);
    } else if (IMAGE_EXT.has(path.extname(e.name).toLowerCase())) {
      try {
        if (!isDesktopWallpaper(full)) continue;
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

function imageSize(file) {
  const header = readImageSize(file);
  if (header.width && header.height) return header;
  try {
    const img = nativeImage.createFromPath(file);
    if (!img || img.isEmpty()) return { width: 0, height: 0 };
    return img.getSize();
  } catch {
    return { width: 0, height: 0 };
  }
}

function scanDrop(id) {
  const root = dropDir(id);
  const files = walkImages(root);
  const desktop = [];
  const phone = [];
  for (const full of files) {
    try {
      const st = fs.statSync(full);
      const size = imageSize(full);
      const kind = classifyWallpaper(full, size.width, size.height);
      const item = {
        path: full,
        url: pathToFileURL(full).href,
        name: path.parse(full).name,
        mtime: Math.max(st.mtimeMs, st.birthtimeMs || 0),
        group: `Pro drop  /  ${id}`,
        groupKey: root.toLowerCase(),
        kind,
        dropId: String(id),
        width: size.width,
        height: size.height,
      };
      (kind === 'phone' ? phone : desktop).push(item);
    } catch {}
  }
  return { id: String(id), root, desktop, phone, downloaded: files.length > 0 };
}

function listLocalDrops() {
  const root = dropsRoot();
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => scanDrop(e.name));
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
        const img = await nativeImage.createThumbnailFromPath(file, THUMB_SIZE);
        if (!img || img.isEmpty()) return resolve(null);
        await fs.promises.writeFile(out, img.toJPEG(82));
        resolve(pathToFileURL(out).href);
      } catch {
        resolve(null);
      }
    });
    runQueue();
  });
}

function inLibrary(file) {
  const f = path.resolve(file);
  if (getConfig().folders.some((root) => isInside(f, root))) return true;
  if (isInside(f, dropsRoot())) return true;
  return false;
}

/* ---------- wallpaper (Windows) ---------- */
function setWallpaper(file) {
  return new Promise((resolve, reject) => {
    if (!isWin) return setTimeout(resolve, 400); // modo demo fuera de Windows
    winWp.setWallpaperFill(file).then(resolve, reject);
  });
}

function assertDesktopWallpaper(file) {
  if (!isDesktopWallpaper(file)) {
    throw new Error('Phone wallpapers stay in the drop folder and are not applied as a desktop background');
  }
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

function displayList() {
  return screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    index: i,
    label: `Display ${i + 1}`,
    width: Math.round(d.size.width * d.scaleFactor),
    height: Math.round(d.size.height * d.scaleFactor),
    bounds: d.bounds,
    scaleFactor: d.scaleFactor,
    primary: !!(d.bounds && screen.getPrimaryDisplay() && d.id === screen.getPrimaryDisplay().id),
  }));
}

async function applyWallpaper(file, { monitorId = null, allMonitors = false } = {}) {
  assertDesktopWallpaper(file);
  const displays = displayList();
  const pro = isProActive();
  if (!isWin) {
    await setWallpaper(file);
    return { ok: true, mode: 'demo' };
  }
  if (!pro || displays.length < 2) {
    await setWallpaper(file);
    return { ok: true, mode: 'single' };
  }
  try {
    if (allMonitors || !monitorId) {
      await winWp.setWallpaperAllMonitors(file);
      return { ok: true, mode: 'all' };
    }
    const monitors = await winWp.listMonitors();
    const display = displays.find((d) => d.id === String(monitorId)) || displays[0];
    const match = winWp.matchMonitor(monitors, display) || monitors[display.index] || monitors[0];
    if (!match) {
      await setWallpaper(file);
      return { ok: true, mode: 'fallback' };
    }
    await winWp.setWallpaperMonitor(match.id, file);
    const cfg = getConfig();
    writeConfig({ pro: mergePro(cfg.pro, { monitorAssign: { ...cfg.pro.monitorAssign, [display.id]: file } }) });
    return { ok: true, mode: 'monitor', monitorId: display.id };
  } catch {
    await setWallpaper(file);
    return { ok: true, mode: 'fallback' };
  }
}

/* ---------- Pro session ---------- */
function isProActive() {
  return proState.mode === 'pro';
}

function publicProState() {
  return {
    mode: proState.mode,
    email: proState.email,
    subscriber: proState.subscriber,
    drops: proState.drops,
    billingPortalUrl: proState.billingPortalUrl || BILLING_FALLBACK,
    appDownloadUrl: proState.appDownloadUrl || '',
    offline: !!proState.offline,
    verifiedAt: proState.verifiedAt,
    siteUrl: LUMEN_SITE,
  };
}

function persistSession(token, payload) {
  const saved = sessionStore.write({
    token,
    email: (payload.subscriber && payload.subscriber.email) || payload.email || '',
    subscriber: payload.subscriber || null,
    billingPortalUrl: payload.billingPortalUrl || BILLING_FALLBACK,
    appDownloadUrl: payload.appDownloadUrl || '',
    drops: Array.isArray(payload.drops) ? payload.drops : [],
    verifiedAt: Date.now(),
  });
  return saved;
}

function applyFree({ keepCache = false } = {}) {
  proState = {
    mode: 'free',
    email: null,
    subscriber: null,
    drops: keepCache ? proState.drops : [],
    billingPortalUrl: BILLING_FALLBACK,
    appDownloadUrl: '',
    offline: false,
    verifiedAt: null,
  };
}

function applyProFromPayload(payload, { offline = false } = {}) {
  proState = {
    mode: 'pro',
    email: (payload.subscriber && payload.subscriber.email) || payload.email || null,
    subscriber: payload.subscriber || null,
    drops: Array.isArray(payload.drops) ? payload.drops : [],
    billingPortalUrl: payload.billingPortalUrl || BILLING_FALLBACK,
    appDownloadUrl: payload.appDownloadUrl || '',
    offline,
    verifiedAt: payload.verifiedAt || Date.now(),
  };
}

async function validateSession({ silent = true } = {}) {
  const stored = sessionStore.read();
  if (!stored || !stored.token) {
    applyFree();
    return publicProState();
  }
  const result = await api.me(stored.token);
  if (result.offline) {
    if (api.isActiveSubscriber({ authenticated: true, subscriber: stored.subscriber })) {
      applyProFromPayload(stored, { offline: true });
    } else {
      applyFree();
    }
    return publicProState();
  }
  if (!api.isActiveSubscriber(result)) {
    sessionStore.clear();
    applyFree();
    return publicProState();
  }
  persistSession(stored.token, result);
  applyProFromPayload({ ...result, verifiedAt: Date.now() });
  return publicProState();
}

function poolForSource(source) {
  const cfg = getConfig();
  if (!source || source.type === 'all') {
    const items = [];
    for (const root of cfg.folders) {
      if (fs.existsSync(root)) items.push(...scanFolder(root).map((i) => i.path));
    }
    return items.filter((p) => isDesktopWallpaper(p));
  }
  if (source.type === 'favorites') return cfg.favorites.filter((p) => fs.existsSync(p) && isDesktopWallpaper(p));
  if (source.type === 'folder') {
    const root = cfg.folders.find((f) => f === source.id) || source.id;
    return fs.existsSync(root) ? scanFolder(root).map((i) => i.path).filter((p) => isDesktopWallpaper(p)) : [];
  }
  if (source.type === 'collection') {
    const col = cfg.collections.find((c) => c.id === source.id);
    return col ? col.items.filter((p) => fs.existsSync(p) && isDesktopWallpaper(p)) : [];
  }
  if (source.type === 'drop') {
    return scanDrop(source.id).desktop.map((i) => i.path);
  }
  return [];
}

function shufflePool() {
  const cfg = getConfig();
  const paths = [];
  if (cfg.pro.shuffleIncludeFolders) {
    for (const root of cfg.folders) {
      if (fs.existsSync(root)) paths.push(...scanFolder(root).map((i) => i.path).filter((p) => isDesktopWallpaper(p)));
    }
  }
  if (cfg.pro.shuffleIncludeDrops) {
    for (const drop of listLocalDrops()) {
      paths.push(...drop.desktop.map((i) => i.path));
    }
  }
  return paths;
}

async function runShuffle() {
  if (!isProActive()) throw new Error('Pro required');
  const cfg = getConfig();
  let pool = shufflePool();
  if (cfg.pro.dayNightEnabled) {
    const period = currentPeriod({ dayStart: cfg.pro.dayStart, nightStart: cfg.pro.nightStart });
    const source = period === 'night' ? cfg.pro.nightSource : cfg.pro.daySource;
    const scoped = poolForSource(source);
    if (scoped.length) pool = scoped;
  }
  const { pick, seen } = nextShuffle(pool, cfg.pro.shuffleSeen);
  if (!pick) throw new Error('Shuffle pool is empty');
  await applyWallpaper(pick, { allMonitors: true });
  writeConfig({ lastApplied: pick, pro: mergePro(cfg.pro, { shuffleSeen: seen }) });
  return { path: pick, seen: seen.length, pool: pool.length };
}

async function runDayNight() {
  if (!isProActive()) throw new Error('Pro required');
  const cfg = getConfig();
  if (!cfg.pro.dayNightEnabled) return null;
  const period = currentPeriod({ dayStart: cfg.pro.dayStart, nightStart: cfg.pro.nightStart });
  const source = period === 'night' ? cfg.pro.nightSource : cfg.pro.daySource;
  const pool = poolForSource(source);
  if (!pool.length) return { period, path: null };
  const pick = pool[Math.floor(Math.random() * pool.length)];
  await applyWallpaper(pick, { allMonitors: true });
  writeConfig({ lastApplied: pick });
  return { period, path: pick };
}

async function maybeStartupProActions() {
  if (!isProActive()) return;
  const cfg = getConfig();
  try {
    if (cfg.pro.shuffleOnStartup) await runShuffle();
    else if (cfg.pro.dayNightEnabled) await runDayNight();
  } catch {
    // Keep the picker usable even if an automatic apply fails.
  }
}

let publicDropCache = { drops: [], offline: false, fetchedAt: 0 };

async function loadPublicDrops() {
  try {
    publicDropCache = { ...(await api.publicDrops()), fetchedAt: Date.now() };
  } catch {
    publicDropCache = { drops: [], offline: true, fetchedAt: Date.now() };
  }
  return publicDropCache;
}

async function cachePublicCover(drop) {
  if (!drop || !drop.coverUrl) return null;
  const key = crypto.createHash('md5').update(String(drop.id) + drop.coverUrl).digest('hex');
  const out = path.join(publicCoverDir(), key + '.img');
  if (fs.existsSync(out)) return pathToFileURL(out).href;
  try {
    const { buf } = await api.fetchPublic(drop.coverUrl, { timeoutMs: 30000 });
    fs.mkdirSync(publicCoverDir(), { recursive: true });
    fs.writeFileSync(out, buf);
    return pathToFileURL(out).href;
  } catch {
    return null;
  }
}

async function cacheCover(drop) {
  if (!drop || !drop.coverUrl) return null;
  const stored = sessionStore.read();
  const token = stored && stored.token;
  if (!token) return null;
  const key = crypto.createHash('md5').update(String(drop.id) + drop.coverUrl).digest('hex');
  const out = path.join(coverDir(), key + '.img');
  if (fs.existsSync(out)) return pathToFileURL(out).href;
  try {
    const { buf } = await api.fetchAuthed(drop.coverUrl, token, { timeoutMs: 30000 });
    fs.mkdirSync(coverDir(), { recursive: true });
    fs.writeFileSync(out, buf);
    return pathToFileURL(out).href;
  } catch {
    return null;
  }
}

async function downloadDrop(id) {
  if (!isProActive()) throw new Error('Pro required');
  const drop = (proState.drops || []).find((d) => String(d.id) === String(id));
  if (!drop || !drop.downloadUrl) throw new Error('Drop not found');
  const stored = sessionStore.read();
  if (!stored || !stored.token) throw new Error('Not signed in');
  const { buf } = await api.fetchAuthed(drop.downloadUrl, stored.token, { timeoutMs: 180000 });
  const dest = dropDir(drop.id);
  fs.mkdirSync(dropsRoot(), { recursive: true });
  const zipPath = path.join(dropsRoot(), `${String(drop.id).replace(/[^a-zA-Z0-9._-]/g, '_')}.zip`);
  fs.writeFileSync(zipPath, buf);
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  extractZip(zipPath, dest);
  try {
    fs.unlinkSync(zipPath);
  } catch {}
  return scanDrop(drop.id);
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

app.whenReady().then(async () => {
  sessionStore = createSessionStore({ userDir: userDir(), safeStorage });
  const raw = readConfig();
  if (raw.autostart === undefined) writeConfig({ autostart: true });
  applyAutostart(getConfig().autostart);
  writeConfig({ upsell: recordLaunch(getConfig().upsell) });
  await validateSession({ silent: true });
  await loadPublicDrops();
  await maybeStartupProActions();
  createWindow();
});

app.on('window-all-closed', () => app.quit());

/* ---------- IPC ---------- */
ipcMain.handle('state', async () => ({
  ...getConfig(),
  current: await currentWallpaper(),
  launchedAtLogin: process.argv.includes('--autostart'),
  platform: process.platform,
  proState: publicProState(),
  displays: displayList(),
  dayNightPeriod: currentPeriod({
    dayStart: getConfig().pro.dayStart,
    nightStart: getConfig().pro.nightStart,
  }),
  publicDrops: publicDropCache.drops || [],
  publicDropsOffline: !!publicDropCache.offline,
  showUpsell: shouldAutoShow(getConfig().upsell, { isPro: isProActive() }),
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

ipcMain.handle('apply', async (_e, file, opts) => {
  if (!inLibrary(file)) throw new Error('File is not in the library');
  assertDesktopWallpaper(file);
  const options = opts && typeof opts === 'object' ? opts : {};
  await applyWallpaper(file, {
    monitorId: options.monitorId || null,
    allMonitors: options.allMonitors === true || (!options.monitorId && isProActive() && displayList().length > 1),
  });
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
  if (patch.view === 'all' || patch.view === 'folders' || patch.view === 'pro') allowed.view = patch.view;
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
  if (patch.pro && typeof patch.pro === 'object') {
    allowed.pro = mergePro(getConfig().pro, patch.pro);
  }
  return writeConfig(allowed);
});

ipcMain.on('open-folder', (_e, f) => {
  if (!f) return;
  if (getConfig().folders.includes(f) || isInside(f, dropsRoot()) || f === dropsRoot()) shell.openPath(f);
});
ipcMain.on('minimize', () => win && win.minimize());
ipcMain.on('quit', () => app.quit());

ipcMain.handle('open-external', async (_e, url) => {
  const allowed = [
    LUMEN_SITE,
    'https://www.byeasy.tech/lumen',
    'https://byeasy.tech/lumen',
    BILLING_FALLBACK,
    proState.billingPortalUrl,
    proState.appDownloadUrl,
  ].filter(Boolean);
  if (typeof url !== 'string') return false;
  const ok = allowed.some((a) => url === a || url.startsWith('https://www.byeasy.tech/') || url.startsWith('https://polar.sh/'));
  if (!ok) return false;
  await shell.openExternal(url);
  return true;
});

ipcMain.handle('auth-request-code', async (_e, email) => {
  const clean = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: false, error: 'Enter a valid email' };
  try {
    const r = await api.requestCode(clean);
    return { ok: true, delivery: r.delivery, email: clean };
  } catch (err) {
    return { ok: false, error: err.message, status: err.status || 0, offline: !!err.offline };
  }
});

ipcMain.handle('auth-verify-code', async (_e, email, code) => {
  const clean = String(email || '').trim().toLowerCase();
  const digits = String(code || '').replace(/\D/g, '');
  if (digits.length !== 6) return { ok: false, error: 'Enter the 6-digit code' };
  try {
    const verified = await api.verifyCode(clean, digits);
    const profile = await api.me(verified.token);
    if (profile.offline) {
      persistSession(verified.token, { email: verified.email, subscriber: { email: verified.email, status: 'active', plan: 'pro' }, drops: [] });
      applyProFromPayload({ email: verified.email, subscriber: { email: verified.email, status: 'active', plan: 'pro' }, drops: [] }, { offline: true });
      return { ok: true, proState: publicProState() };
    }
    if (!api.isActiveSubscriber(profile)) {
      sessionStore.clear();
      applyFree();
      return { ok: false, error: 'This email does not have an active Lumen Pro subscription' };
    }
    persistSession(verified.token, profile);
    applyProFromPayload(profile);
    return { ok: true, proState: publicProState() };
  } catch (err) {
    return { ok: false, error: err.message, status: err.status || 0, offline: !!err.offline };
  }
});

ipcMain.handle('auth-logout', async () => {
  const stored = sessionStore.read();
  if (stored && stored.token) await api.logout(stored.token);
  sessionStore.clear();
  applyFree();
  return publicProState();
});

ipcMain.handle('auth-refresh', async () => validateSession({ silent: true }));

ipcMain.handle('pro-status', async () => publicProState());

ipcMain.handle('pro-covers', async () => {
  if (!isProActive()) return {};
  const map = {};
  for (const drop of proState.drops || []) {
    map[drop.id] = await cacheCover(drop);
  }
  return map;
});

ipcMain.handle('public-drops', async () => {
  if (!publicDropCache.fetchedAt) await loadPublicDrops();
  const drops = publicDropCache.drops || [];
  const covers = {};
  for (const drop of drops) {
    covers[drop.id] = await cachePublicCover(drop);
  }
  return { drops, covers, offline: !!publicDropCache.offline };
});

ipcMain.handle('upsell-shown', async () => {
  const upsell = markShown(getConfig().upsell);
  writeConfig({ upsell });
  return upsell;
});

ipcMain.handle('upsell-dismissed', async () => {
  const upsell = markDismissed(getConfig().upsell);
  writeConfig({ upsell });
  return upsell;
});

ipcMain.handle('pro-local-drops', async () => (isProActive() ? listLocalDrops() : []));

ipcMain.handle('pro-download-drop', async (_e, id) => {
  try {
    const scanned = await downloadDrop(id);
    return { ok: true, drop: scanned };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('pro-choose-drops-dir', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose Pro Drops folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths[0]) return getConfig().pro.dropsDir;
  writeConfig({ pro: mergePro(getConfig().pro, { dropsDir: r.filePaths[0] }) });
  return r.filePaths[0];
});

ipcMain.handle('pro-shuffle', async () => {
  try {
    const r = await runShuffle();
    return { ok: true, ...r };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('pro-daynight-apply', async () => {
  try {
    const r = await runDayNight();
    return { ok: true, ...(r || {}) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('displays', async () => displayList());

ipcMain.handle('export-files', async (_e, files) => {
  const list = Array.isArray(files) ? files.filter((f) => typeof f === 'string' && inLibrary(f)) : [];
  if (!list.length) return { ok: false };
  const r = await dialog.showOpenDialog(win, {
    title: 'Export wallpapers',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const dest = r.filePaths[0];
  for (const file of list) {
    fs.copyFileSync(file, path.join(dest, path.basename(file)));
  }
  return { ok: true, dest, count: list.length };
});
