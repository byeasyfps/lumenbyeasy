const api = window.lumen;
const $ = (id) => document.getElementById(id);

const shell = $('shell');
const grid = $('grid');
const empty = $('empty');
const library = $('library');
const btnRandom = $('btnRandom');

const HEART = '<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.3a4.4 4.4 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/></svg>';
const FOLDER = '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const CLOSE = '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24"><path d="M6 12.5l4 4L18 8"/></svg>';
const BACK = '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>';
const PEN = '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
const TRASH = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
const IMAGES = '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/></svg>';

let items = [];
let byPath = new Map();
let cards = new Map();
let favs = new Set();
let folders = [];
let collections = [];
let openCol = null;   // id de la carpeta abierta
let selecting = null; // { id, set }
let modalOpen = false;
let current = null;
let sortDir = 'desc';
let view = 'all';
let favOnly = false;
let busy = false;
let minutes = 5;
let remaining = 0;
let tick = null;
let emptyAction = null;
let previewFirst = true;
let previewing = null; // { list, i }
let pvSize = { w: 1920, h: 1080 };
let holdTimer = false;
let applyOpts = null;
let dayNightPeriod = 'day';
let proSettings = {};

/* ---------- utils ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (p) => (p || '').replace(/\//g, '\\').toLowerCase();
const baseName = (p) => (p || '').split(/[\\/]/).filter(Boolean).pop() || p;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const col = (id) => collections.find((c) => c.id === id);
const plural = (n, a, b) => `${n} ${n === 1 ? t(a) : t(b)}`;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2600);
}
const saveCollections = () => api.settings({ collections });

/* ---------- escalado de imágenes en workers (4K, 8K, 20 MB+) ---------- */
const workers = { thumb: new Worker('resize-worker.js'), preview: new Worker('resize-worker.js') };
const chains = { thumb: Promise.resolve(), preview: Promise.resolve() };
const pending = new Map();
let jobId = 0;
for (const w of Object.values(workers)) {
  w.onmessage = ({ data }) => {
    const p = pending.get(data.id);
    pending.delete(data.id);
    if (p) data.error ? p.reject(new Error(data.error)) : p.resolve(data.buf);
  };
}
function resizeIn(kind, buf, w, h) {
  const run = () =>
    new Promise((resolve, reject) => {
      const id = ++jobId;
      pending.set(id, { resolve, reject });
      workers[kind].postMessage({ id, buf, w, h }, [buf]);
    });
  const p = chains[kind].then(run, run);
  chains[kind] = p.catch(() => {});
  return p;
}
async function scaled(file, w, h, kind) {
  const c = await api.cacheGet(file, `${kind}-${w}x${h}`);
  if (c.url) return c.url;
  if (!c.key) return null;
  const bytes = await api.readImage(file);
  if (!bytes) return null;
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const out = await resizeIn(kind, buf, w, h);
  return api.cachePut(c.key, new Uint8Array(out));
}
// imagen del tamaño de la pantalla: nunca se carga el original en la interfaz
function previewUrl(item) {
  if (!item.preview) item.preview = scaled(item.path, pvSize.w, pvSize.h, 'preview').catch(() => null);
  return item.preview;
}
function decoded(url) {
  return new Promise((resolve) => {
    const im = new Image();
    im.src = url;
    im.decode().then(() => resolve(true), () => resolve(false));
  });
}

/* ---------- ascii texture ---------- */
(function ascii() {
  const cv = $('ascii');
  const ctx = cv.getContext('2d');
  const W = 520, H = 300, CW = 7, CH = 11;
  const dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr;
  cv.height = H * dpr;
  ctx.scale(dpr, dpr);
  ctx.font = '9px Consolas, "Cascadia Mono", monospace';
  ctx.textBaseline = 'top';
  const ramp = ' ..::-==++**##';
  const cols = Math.ceil(W / CW), rows = Math.ceil(H / CH);
  let t = 0;
  const cell = (c, r) => {
    const dx = (cols - c) / cols, dy = r / rows;
    const d = Math.sqrt(dx * dx * 0.9 + dy * dy * 1.6);
    const wave = Math.sin(c * 0.18 + r * 0.32 + t * 0.6) * 0.08;
    const v = Math.max(0, 1 - d * 1.15 + wave + (Math.random() - 0.5) * 0.22);
    return ramp[Math.min(ramp.length - 1, Math.floor(v * ramp.length))];
  };
  function draw(full) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!full && Math.random() > 0.06) continue;
        ctx.clearRect(c * CW, r * CH, CW, CH);
        const ch = cell(c, r);
        if (ch === ' ') continue;
        ctx.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.35})`;
        ctx.fillText(ch, c * CW, r * CH);
      }
    }
  }
  draw(true);
  setInterval(() => {
    if (document.hidden || busy) return;
    t += 0.12;
    draw(false);
  }, 110);
})();

/* ---------- auto close timer (cuenta desde que abre la app) ---------- */
const CIRC = 2 * Math.PI * 7.5;
let startedAt = Date.now();
function renderTimer() {
  const m = Math.floor(remaining / 60);
  const s = String(remaining % 60).padStart(2, '0');
  $('timerText').textContent = `${m}:${s}`;
  $('timerProg').style.strokeDashoffset = String(CIRC * (1 - remaining / (minutes * 60)));
  $('timer').classList.toggle('low', remaining <= 30);
}
function syncTimer() {
  const elapsed = Math.floor((Date.now() - startedAt) / 1000);
  remaining = Math.max(0, minutes * 60 - elapsed);
  renderTimer();
}
function startTimer() {
  startedAt = Date.now();
  syncTimer();
  clearInterval(tick);
  tick = setInterval(() => {
    // en pausa mientras aplicas un wallpaper o editas una carpeta
    if (busy || selecting || modalOpen || previewing || holdTimer || view === 'pro' || $('signinModal').classList.contains('show') || $('upsellModal').classList.contains('show')) {
      startedAt += 1000;
      return;
    }
    syncTimer();
    if (remaining <= 0) closeApp();
  }, 1000);
}

async function closeApp() {
  clearInterval(tick);
  shell.classList.add('out');
  $('preview').classList.add('out');
  await sleep(620);
  api.quit();
}

/* ---------- dialog ---------- */
function ask({ title, text = '', value = '', ok = t('continue'), input = true, danger = false }) {
  return new Promise((resolve) => {
    const modal = $('modal');
    $('mTitle').textContent = title;
    $('mText').textContent = text;
    $('mText').hidden = !text;
    const inp = $('mInput');
    inp.hidden = !input;
    inp.value = value;
    inp.placeholder = t('folderName');
    $('mOk').textContent = ok;
    $('mOk').classList.toggle('danger', danger);
    modal.classList.add('show');
    modalOpen = true;
    setTimeout(() => (input ? inp.focus() : $('mOk').focus()), 60);
    const done = (v) => {
      modal.classList.remove('show');
      modalOpen = false;
      $('mOk').onclick = null;
      inp.onkeydown = null;
      $('mCancel').onclick = null;
      resolve(v);
    };
    const submit = () => {
      if (!input) return done(true);
      const v = inp.value.trim();
      if (!v) return inp.focus();
      done(v);
    };
    $('mOk').onclick = submit;
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') submit();
    };
    $('mCancel').onclick = () => done(null);
    modal.onclick = (e) => e.target === modal && done(null);
    ask.cancel = () => done(null);
  });
}

/* ---------- data shaping ---------- */
function sortList(list) {
  const dir = sortDir === 'desc' ? -1 : 1;
  return list.sort((a, b) => (a.mtime - b.mtime) * dir || a.name.localeCompare(b.name));
}
// null = vista general de carpetas
function currentList() {
  if (view === 'pro') return [];
  if (selecting) return sortList(items.slice());
  if (view === 'folders') {
    const c = col(openCol);
    if (!c) return null;
    let list = c.items.map((p) => byPath.get(p)).filter(Boolean);
    if (favOnly) list = list.filter((i) => favs.has(i.path));
    return sortList(list);
  }
  return sortList(favOnly ? items.filter((i) => favs.has(i.path)) : items.slice());
}

/* ---------- thumbs ---------- */
const io = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      loadThumb(e.target);
    }
  },
  { root: library, rootMargin: '400px' }
);
async function loadThumb(card) {
  const item = byPath.get(card.dataset.path);
  if (!item) return;
  let url = item.thumb || (await api.thumb(item.path));
  if (!url) url = await scaled(item.path, 640, 400, 'thumb').catch(() => null);
  if (!url) return card.classList.add('loaded');
  item.thumb = url;
  const img = card.querySelector('img');
  img.onload = () => card.classList.add('loaded');
  img.src = url;
}

/* ---------- wallpaper cards ---------- */
function makeCard(it) {
  const card = document.createElement('div');
  card.className = 'card';
  card.tabIndex = 0;
  card.dataset.path = it.path;
  card.innerHTML = `
    <div class="frame"><img alt="" draggable="false" /><span class="sel">${CHECK}</span></div>
    <div class="meta"><span>${esc(it.name)}</span>
      <button class="unpin" title="${t('removeFromFolder')}">${CLOSE}</button>
      <button class="fav" title="${t('favBtn')}">${HEART}</button></div>`;
  if (favs.has(it.path)) card.classList.add('is-fav');
  if (current && norm(it.path) === norm(current)) {
    const b = document.createElement('div');
    b.className = 'badge';
    b.textContent = t('current');
    card.appendChild(b);
  }
  let clickT = null;
  card.addEventListener('click', (e) => {
    if (e.target.closest('.fav, .unpin')) return;
    if (selecting) return toggleSelect(it.path, card);
    clearTimeout(clickT);
    clickT = setTimeout(() => pick(it.path), 240);
  });
  card.addEventListener('dblclick', (e) => {
    if (selecting || e.target.closest('.fav, .unpin')) return;
    clearTimeout(clickT);
    toggleFav(it.path, true);
  });
  card.querySelector('.fav').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFav(it.path, false);
  });
  card.querySelector('.unpin').addEventListener('click', (e) => {
    e.stopPropagation();
    const c = col(openCol);
    if (!c) return;
    c.items = c.items.filter((p) => p !== it.path);
    saveCollections();
    render();
  });
  card.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    selecting ? toggleSelect(it.path, card) : pick(it.path);
  });
  card.addEventListener('animationend', (e) => e.target === card && card.classList.remove('enter'));
  io.observe(card);
  return card;
}

/* ---------- collection tiles ---------- */
function makeNewTile() {
  const el = document.createElement('button');
  el.className = 'tile new enter';
  el.innerHTML = `<div class="tile-cover"><span class="plus">${PLUS}</span></div>
    <div class="meta"><span>${t('newFolder')}</span></div>`;
  el.onclick = createCollection;
  return el;
}
function makeTile(c, i) {
  const el = document.createElement('div');
  el.className = 'tile enter';
  el.tabIndex = 0;
  el.style.animationDelay = `${Math.min((i + 1) * 40, 500)}ms`;
  const valid = c.items.filter((p) => byPath.has(p));
  const cover = valid.slice(0, 4);
  el.innerHTML = `<div class="tile-cover m${Math.max(1, cover.length)}">
      ${cover.map(() => '<img alt="" draggable="false" />').join('') || `<span class="plus faint">${IMAGES}</span>`}
    </div>
    <div class="meta"><span>${esc(c.name)}</span><em>${valid.length}</em></div>`;
  const imgs = el.querySelectorAll('img');
  cover.forEach(async (p, k) => {
    const it = byPath.get(p);
    let url = it.thumb || (await api.thumb(p));
    if (!url) url = await scaled(p, 640, 400, 'thumb').catch(() => null);
    if (!url) return;
    it.thumb = url;
    imgs[k].onload = () => imgs[k].classList.add('in');
    imgs[k].src = url;
  });
  el.onclick = () => openCollection(c.id);
  el.onkeydown = (e) => {
    if (e.key === 'Enter') openCollection(c.id);
  };
  el.addEventListener('animationend', (e) => e.target === el && el.classList.remove('enter'));
  return el;
}
function makeColHead(c) {
  const h = document.createElement('div');
  h.className = 'col-head';
  h.innerHTML = `
    <button class="back" title="${t('back')}">${BACK}</button>
    <div class="col-title"><em>${plural(c.items.filter((p) => byPath.has(p)).length, 'wallpaper', 'wallpapers')}</em></div>
    <div class="col-actions">
      <button class="tool" data-a="add">${PLUS}<span>${t('chooseWallpapers')}</span></button>
      <button class="tool icon" data-a="rename" title="${t('rename')}">${PEN}</button>
      <button class="tool icon" data-a="delete" title="${t('delete')}">${TRASH}</button>
    </div>`;
  h.querySelector('.back').onclick = () => openCollection(null);
  h.querySelector('[data-a=add]').onclick = () => startSelect(c.id);
  h.querySelector('[data-a=rename]').onclick = () => renameCollection(c.id);
  h.querySelector('[data-a=delete]').onclick = () => deleteCollection(c.id);
  return h;
}

/* ---------- render ---------- */
function render({ animate = true } = {}) {
  if (view === 'pro') {
    empty.hidden = true;
    const unlocked = window.LumenPro && window.LumenPro.isPro();
    $('count').textContent = t('proLockedTitle');
    $('sub').textContent = unlocked ? t('featDropsText') : t('proLockedSub');
    $('btnFav').hidden = true;
    $('btnSort').hidden = true;
    btnRandom.hidden = true;
    return;
  }
  $('btnFav').hidden = false;
  $('btnSort').hidden = false;
  btnRandom.hidden = false;
  const list = currentList();

  const first = new Map();
  if (animate) for (const c of grid.querySelectorAll('.card')) first.set(c, c.getBoundingClientRect());

  grid.classList.toggle('selecting', !!selecting);
  grid.classList.toggle('in-col', !!(view === 'folders' && openCol && !selecting));

  const nodes = [];
  if (list === null) {
    nodes.push(makeNewTile());
    collections.forEach((c, i) => nodes.push(makeTile(c, i)));
  } else {
    if (view === 'folders' && openCol && !selecting) nodes.push(makeColHead(col(openCol)));
    list.forEach((it, i) => {
      let card = cards.get(it.path);
      if (!card) cards.set(it.path, (card = makeCard(it)));
      card.classList.remove('dim', 'chosen', 'spot');
      card.classList.toggle('selected', !!(selecting && selecting.set.has(it.path)));
      if (!first.has(card)) {
        card.classList.add('enter');
        card.style.animationDelay = `${Math.min(i * 26, 600) + (animate ? 0 : 120)}ms`;
      }
      nodes.push(card);
    });
  }
  grid.replaceChildren(...nodes);

  for (const [card, r] of first) {
    if (!card.isConnected) continue;
    const n = card.getBoundingClientRect();
    const dx = r.left - n.left, dy = r.top - n.top;
    if (dx || dy) {
      card.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: 650,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    }
  }

  // header
  const total = list ? list.length : 0;
  const em = (n, a, b) => `${n} <em>${esc(n === 1 ? t(a) : t(b))}</em>`;
  if (selecting) {
    $('count').innerHTML = `${esc(t('chooseTitle'))} <em>${esc(t('chooseTitleEm'))}</em>`;
    $('sub').textContent = t('chooseSub', { name: col(selecting.id).name });
  } else if (view === 'folders' && !openCol) {
    $('count').innerHTML = em(collections.length, 'folder', 'folders');
    $('sub').textContent = t('foldersSub');
  } else if (favOnly) {
    $('count').innerHTML = em(total, 'favorite', 'favoritesL');
    $('sub').textContent = t('favSub');
  } else if (view === 'folders' && openCol) {
    $('count').innerHTML = esc(col(openCol).name);
    $('sub').textContent = t(previewFirst ? 'subPreview' : 'subMain');
  } else {
    $('count').innerHTML = items.length ? em(items.length, 'wallpaper', 'wallpapers') : esc(t('heroDefault'));
    $('sub').textContent = folders.length ? t(previewFirst ? 'subPreview' : 'subMain') : t('subDefault');
  }
  $('favCount').textContent = items.filter((x) => favs.has(x.path)).length;
  btnRandom.disabled = !!selecting || (list ? total < 1 : items.length < 1);
  $('toolbar').classList.toggle('locked', !!selecting);

  // empty states
  const showEmpty = list !== null && total === 0;
  empty.hidden = !showEmpty;
  empty.classList.toggle('below', !!(view === 'folders' && openCol && !selecting));
  if (showEmpty) {
    const btn = $('btnPick');
    btn.hidden = false;
    const set = (a, b, c, fn) => {
      $('emptyTitle').textContent = t(a);
      $('emptyText').textContent = t(b);
      btn.hidden = !c;
      if (c) btn.textContent = t(c);
      emptyAction = fn;
    };
    if (!folders.length) set('noSrcTitle', 'noSrcText', 'addFolders', addFolders);
    else if (favOnly) set('noFavTitle', 'noFavText', null, null);
    else if (view === 'folders' && openCol) set('emptyColTitle', 'emptyColText', 'chooseWallpapers', () => startSelect(openCol));
    else set('noImgTitle', 'noImgText', 'addFolder', addFolders);
  }
}

async function load() {
  const r = await api.list();
  items = r.items;
  folders = r.folders;
  byPath = new Map(items.map((i) => [i.path, i]));
  for (const [p] of cards) if (!byPath.has(p)) cards.delete(p);
  renderFolders();
  render({ animate: false });
}

/* ---------- collections ---------- */
function openCollection(id) {
  openCol = id;
  library.scrollTo({ top: 0 });
  render({ animate: false });
}
async function createCollection() {
  const name = await ask({ title: t('newFolder'), text: t('newFolderText') });
  if (!name) return;
  const c = { id: Date.now().toString(36), name, items: [] };
  collections.push(c);
  saveCollections();
  openCol = c.id;
  startSelect(c.id);
}
async function renameCollection(id) {
  const c = col(id);
  const name = await ask({ title: t('renameFolder'), value: c.name, ok: t('save') });
  if (!name) return;
  c.name = name;
  saveCollections();
  render({ animate: false });
}
async function deleteCollection(id) {
  const c = col(id);
  const ok = await ask({
    title: t('deleteFolder', { name: c.name }),
    text: t('deleteText'),
    ok: t('deleteBtn'),
    input: false,
    danger: true,
  });
  if (!ok) return;
  collections = collections.filter((x) => x.id !== id);
  saveCollections();
  openCollection(null);
  toast(t('deleted'));
}
function startSelect(id) {
  const c = col(id);
  selecting = { id, set: new Set(c.items) };
  favOnly = false;
  $('btnFav').classList.remove('on');
  $('selName').textContent = c.name;
  paintSelCount();
  $('selbar').classList.add('show');
  library.scrollTo({ top: 0 });
  render({ animate: false });
}
function toggleSelect(path, card) {
  const s = selecting.set;
  s.has(path) ? s.delete(path) : s.add(path);
  card.classList.toggle('selected', s.has(path));
  paintSelCount();
}
function paintSelCount() {
  const n = selecting.set.size;
  $('selCount').textContent = plural(n, 'selected1', 'selectedN');
}
function endSelect(save) {
  if (!selecting) return;
  const c = col(selecting.id);
  if (save) {
    // conserva el orden existente y añade los nuevos al final
    const keep = c.items.filter((p) => selecting.set.has(p));
    const added = [...selecting.set].filter((p) => !c.items.includes(p));
    c.items = [...keep, ...added];
    saveCollections();
  }
  openCol = c.id;
  selecting = null;
  $('selbar').classList.remove('show');
  library.scrollTo({ top: 0 });
  render({ animate: false });
  if (save) toast(t('savedCol', { name: c.name }));
}
$('selCancel').onclick = () => endSelect(false);
$('selSave').onclick = () => endSelect(true);

/* ---------- favorites ---------- */
async function toggleFav(path, burst) {
  const on = await api.toggleFavorite(path);
  on ? favs.add(path) : favs.delete(path);
  const card = cards.get(path);
  if (card) {
    card.classList.toggle('is-fav', on);
    if (burst) {
      const b = document.createElement('div');
      b.className = 'burst' + (on ? '' : ' off');
      b.innerHTML = HEART;
      card.appendChild(b);
      b.addEventListener('animationend', (e) => e.target === b && b.remove());
    }
  }
  $('favCount').textContent = items.filter((x) => favs.has(x.path)).length;
  if (!burst) toast(on ? t('favAdded') : t('favRemoved'));
  if (favOnly && !on) setTimeout(() => render(), burst ? 500 : 0);
}

/* ---------- apply ---------- */
async function choose(path, fromRandom = false) {
  if (busy || selecting) return;
  if (!applyOpts) {
    const opts = await resolveApplyOpts();
    if (opts === null && window.LumenPro && window.LumenPro.isPro()) {
      const displays = await api.displays();
      if (displays.length > 1) return;
    }
    applyOpts = opts;
  }
  busy = true;
  const item = byPath.get(path);
  const card = cards.get(path);

  if (!fromRandom && card && card.isConnected) {
    grid.querySelectorAll('.card, .tile, .col-head').forEach((c) => c !== card && c.classList.add('dim'));
    card.classList.add('chosen');
    await sleep(260);
  }

  const overlay = $('applied');
  const bg = $('appliedBg');
  bg.style.backgroundImage = item.thumb ? `url("${item.thumb}")` : 'none';
  previewUrl(item).then(async (u) => {
    if (u && (await decoded(u))) bg.style.backgroundImage = `url("${u}")`;
  });
  $('appliedTitle').textContent = t('applying');
  $('appliedName').textContent = item.name;
  overlay.classList.remove('done');
  overlay.classList.add('show');

  const started = Date.now();
  try {
    await api.apply(item.path, applyOpts || undefined);
    applyOpts = null;
    const wait = 700 - (Date.now() - started);
    if (wait > 0) await sleep(wait);
    overlay.classList.add('done');
    $('appliedTitle').textContent = t('done');
    await sleep(1700);
    await closeApp();
  } catch {
    overlay.classList.remove('show');
    grid.querySelectorAll('.dim, .chosen, .spot').forEach((c) => c.classList.remove('dim', 'chosen', 'spot'));
    toast(t('applyFail'));
    busy = false;
  }
}

/* ---------- preview ---------- */
async function resolveApplyOpts() {
  if (!window.LumenPro || !window.LumenPro.isPro()) return null;
  const choice = await window.LumenPro.chooseMonitor();
  return choice;
}
async function pick(path, list) {
  if (busy || selecting) return;
  const opts = await resolveApplyOpts();
  if (opts === null && window.LumenPro && window.LumenPro.isPro()) {
    const displays = await api.displays();
    if (displays.length > 1) return;
  }
  applyOpts = opts;
  previewFirst ? openPreview(path, list) : choose(path);
}
let pvToken = 0;
let idleT = null;
function wake() {
  const pv = $('preview');
  pv.classList.remove('idle');
  clearTimeout(idleT);
  idleT = setTimeout(() => previewing && !busy && pv.classList.add('idle'), 2400);
}
async function showPreviewItem() {
  const { list, i } = previewing;
  const item = byPath.get(list[i]);
  const token = ++pvToken;
  const low = $('pvLow'), high = $('pvHigh');
  high.classList.remove('in');
  low.style.backgroundImage = item.thumb ? `url("${item.thumb}")` : 'none';
  $('pvName').textContent = item.name;
  $('pvPos').textContent = list.length > 1 ? `${i + 1} / ${list.length}` : '';
  $('pvPrev').hidden = $('pvNext').hidden = list.length < 2;
  const url = await previewUrl(item);
  if (token !== pvToken || !url) return;
  if (!(await decoded(url)) || token !== pvToken) return;
  high.style.backgroundImage = `url("${url}")`;
  requestAnimationFrame(() => high.classList.add('in'));
  // precarga vecinos
  if (list.length > 1) {
    [i + 1, i - 1].forEach((k) => previewUrl(byPath.get(list[(k + list.length) % list.length])));
  }
}
async function openPreview(path, list) {
  if (busy || selecting || previewing) return;
  list = list || [...grid.querySelectorAll('.card')].map((c) => c.dataset.path);
  if (!list.includes(path)) list = [path];
  previewing = { list, i: list.indexOf(path) };
  togglePanel(false);
  shell.classList.add('hide');
  await sleep(260);
  await api.previewMode(true);
  showPreviewItem();
  const pv = $('preview');
  pv.classList.remove('applying', 'done', 'out');
  pv.classList.add('show');
  wake();
}
async function closePreview() {
  if (!previewing || busy) return;
  const pv = $('preview');
  pv.classList.remove('show');
  await sleep(320);
  await api.previewMode(false);
  previewing = null;
  pvToken++;
  shell.classList.remove('hide');
}
function stepPreview(d) {
  if (!previewing || busy || previewing.list.length < 2) return;
  const n = previewing.list.length;
  previewing.i = (previewing.i + d + n) % n;
  showPreviewItem();
  wake();
}
async function applyPreview() {
  if (!previewing || busy) return;
  if (!applyOpts) {
    const opts = await resolveApplyOpts();
    if (opts === null && window.LumenPro && window.LumenPro.isPro()) {
      const displays = await api.displays();
      if (displays.length > 1) return;
    }
    applyOpts = opts;
  }
  busy = true;
  const item = byPath.get(previewing.list[previewing.i]);
  const pv = $('preview');
  pv.classList.remove('idle', 'done');
  pv.classList.add('applying');
  $('pvDoneTitle').textContent = t('applying');
  const started = Date.now();
  try {
    await api.apply(item.path, applyOpts || undefined);
    applyOpts = null;
    const wait = 700 - (Date.now() - started);
    if (wait > 0) await sleep(wait);
    pv.classList.add('done');
    $('pvDoneTitle').textContent = t('done');
    await sleep(1600);
    await closeApp();
  } catch {
    pv.classList.remove('applying');
    busy = false;
    toast(t('applyFail'));
  }
}
$('pvBack').onclick = closePreview;
$('pvApply').onclick = applyPreview;
$('pvPrev').onclick = () => stepPreview(-1);
$('pvNext').onclick = () => stepPreview(1);
$('preview').addEventListener('pointermove', wake);

/* ---------- random ---------- */
function cardsInView() {
  const lib = library.getBoundingClientRect();
  return [...grid.querySelectorAll('.card')].filter((c) => {
    const r = c.getBoundingClientRect();
    return r.bottom > lib.top && r.top < lib.bottom;
  });
}
async function randomPick() {
  if (busy || selecting) return;
  const all = [...grid.querySelectorAll('.card')];
  if (!all.length) {
    // vista general de carpetas: elige entre toda la biblioteca
    if (!items.length) return;
    const p = items[Math.floor(Math.random() * items.length)].path;
    return previewFirst ? openPreview(p, items.map((i) => i.path)) : choose(p, true);
  }
  const final = all[Math.floor(Math.random() * all.length)];
  if (all.length === 1) return pick(final.dataset.path);

  busy = true;
  btnRandom.disabled = true;
  const pool = cardsInView();
  grid.querySelectorAll('.card, .col-head').forEach((c) => c.classList.add('dim'));

  let prev = null;
  const steps = 16;
  for (let s = 0; s < steps; s++) {
    let c;
    do c = pool[Math.floor(Math.random() * pool.length)];
    while (pool.length > 1 && c === prev);
    if (prev) prev.classList.replace('spot', 'dim');
    c.classList.remove('dim');
    c.classList.add('spot');
    prev = c;
    await sleep(45 + Math.pow(s / steps, 2.4) * 260);
  }
  if (prev) prev.classList.replace('spot', 'dim');

  final.scrollIntoView({ behavior: 'smooth', block: 'center' });
  await sleep(380);
  final.classList.remove('dim');
  final.classList.add('spot');
  await sleep(320);
  final.classList.replace('spot', 'chosen');
  await sleep(420);
  busy = false;
  if (previewFirst) {
    grid.querySelectorAll('.dim, .chosen, .spot').forEach((c) => c.classList.remove('dim', 'chosen', 'spot'));
    btnRandom.disabled = false;
    openPreview(final.dataset.path);
  } else choose(final.dataset.path, true);
}

/* ---------- toolbar ---------- */
function paintSeg() {
  const on = $('seg').querySelector(`[data-view="${view}"]`);
  $('seg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === on));
  const th = $('segThumb');
  th.style.width = on.offsetWidth + 'px';
  th.style.transform = `translateX(${on.offsetLeft - 3}px)`;
}
function paintSort() {
  const b = $('btnSort');
  b.classList.toggle('asc', sortDir === 'asc');
  b.classList.toggle('desc', sortDir === 'desc');
  $('sortLabel').textContent = sortDir === 'desc' ? t('sortNew') : t('sortOld');
  b.title = sortDir === 'desc' ? t('sortNewTitle') : t('sortOldTitle');
}

$('seg').onclick = (e) => {
  const v = e.target.closest('button')?.dataset.view;
  if (!v || busy || selecting) return;
  if (v === view) {
    if (v === 'folders' && openCol) openCollection(null);
    return;
  }
  view = v;
  openCol = null;
  paintSeg();
  api.settings({ view });
  library.scrollTo({ top: 0 });
  if (window.LumenPro) window.LumenPro.onView(view, { collections, folders });
  render({ animate: false });
};
$('btnSort').onclick = () => {
  if (busy || selecting) return;
  sortDir = sortDir === 'desc' ? 'asc' : 'desc';
  paintSort();
  api.settings({ sortDir });
  render();
};
$('btnFav').onclick = () => {
  if (busy || selecting) return;
  favOnly = !favOnly;
  $('btnFav').classList.toggle('on', favOnly);
  library.scrollTo({ top: 0 });
  render({ animate: false });
};

/* ---------- settings ---------- */
function togglePanel(force) {
  shell.classList.toggle('open', force);
}
function paintChips() {
  $('chips').querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.min === minutes));
}
function renderFolders() {
  const ul = $('folderList');
  if (!folders.length) {
    ul.innerHTML = `<li class="none">${esc(t('noFoldersYet'))}</li>`;
    return;
  }
  ul.innerHTML = '';
  folders.forEach((f, i) => {
    const li = document.createElement('li');
    li.style.animationDelay = `${i * 40}ms`;
    li.innerHTML = `${FOLDER}<div class="f-txt"><b>${esc(baseName(f))}</b><small>${esc(f)}</small></div>
      <button class="open" title="${t('open')}"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></button>
      <button class="rm" title="${t('remove')}">${CLOSE}</button>`;
    li.querySelector('.open').onclick = () => api.openFolder(f);
    li.querySelector('.rm').onclick = async () => {
      folders = await api.removeFolder(f);
      await load();
    };
    ul.appendChild(li);
  });
}
async function addFolders() {
  const before = folders.length;
  folders = await api.addFolders(t('pickTitle'));
  if (folders.length !== before) await load();
}

$('btnSettings').onclick = () => !selecting && togglePanel();
$('scrim').onclick = () => togglePanel(false);
$('btnClose').onclick = closeApp;
$('btnMin').onclick = () => api.minimize();
$('btnPick').onclick = () => emptyAction && emptyAction();
$('btnAdd').onclick = addFolders;
btnRandom.onclick = randomPick;
$('optLang').onchange = (e) => {
  window.lang = e.target.value;
  api.settings({ lang: window.lang });
  applyI18n();
  paintSort();
  paintSeg();
  renderFolders();
  for (const c of cards.values()) io.unobserve(c);
  cards.clear(); // las tarjetas guardan textos traducidos
  render({ animate: false });
  if (window.LumenPro) window.LumenPro.refreshI18n();
};
$('optPreview').onchange = (e) => {
  previewFirst = e.target.checked;
  api.settings({ previewFirst });
  render({ animate: false });
};
$('optAutostart').onchange = (e) => api.settings({ autostart: e.target.checked });
$('chips').onclick = (e) => {
  const m = +e.target.dataset.min;
  if (!m) return;
  minutes = m;
  paintChips();
  syncTimer();
  api.settings({ minutes: m });
};

window.addEventListener('keydown', (e) => {
  if (busy) return;
  if (previewing) {
    if (e.key === 'Escape') closePreview();
    else if (e.key === 'ArrowRight') stepPreview(1);
    else if (e.key === 'ArrowLeft') stepPreview(-1);
    else if (e.key === 'Enter') applyPreview();
    wake();
    return;
  }
  if (modalOpen) {
    if (e.key === 'Escape') ask.cancel && ask.cancel();
    return;
  }
  if ($('signinModal').classList.contains('show')) {
    if (e.key === 'Escape') $('signinClose').click();
    return;
  }
  if ($('upsellModal').classList.contains('show')) {
    if (e.key === 'Escape') $('upsellClose').click();
    return;
  }
  if ($('monitorModal').classList.contains('show')) {
    if (e.key === 'Escape') $('monitorCancel').click();
    return;
  }
  if (e.key === 'Escape') {
    if (shell.classList.contains('open')) togglePanel(false);
    else if (selecting) endSelect(false);
    else if (view === 'folders' && openCol) openCollection(null);
    else if (view === 'pro') {
      view = 'all';
      paintSeg();
      api.settings({ view });
      if (window.LumenPro) window.LumenPro.onView(view, { collections, folders });
      render({ animate: false });
    }
    else closeApp();
    return;
  }
  if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !selecting && window.LumenPro) {
    $('btnShuffle').click();
    return;
  }
  if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !selecting) randomPick();
});

/* ---------- boot ---------- */
(async () => {
  const st = await api.state();
  minutes = st.minutes;
  sortDir = st.sortDir;
  view = st.view;
  favs = new Set(st.favorites);
  collections = st.collections || [];
  current = st.current || st.lastApplied;
  dayNightPeriod = st.dayNightPeriod || 'day';
  proSettings = st.pro || {};
  window.lang = I18N[st.lang] ? st.lang : 'en';
  const sel = $('optLang');
  sel.innerHTML = Object.entries(I18N).map(([k, v]) => `<option value="${k}">${v._name}</option>`).join('');
  sel.value = window.lang;
  applyI18n();
  $('optAutostart').checked = st.autostart;
  previewFirst = st.previewFirst !== false;
  $('optPreview').checked = previewFirst;
  api.previewSize().then((z) => (pvSize = z));
  paintChips();
  paintSort();
  await document.fonts.ready;
  paintSeg();
  startTimer();
  window.LumenApp = {
    toast,
    pick,
    load,
    ingest(extra) {
      for (const it of extra || []) {
        if (!byPath.has(it.path)) {
          items.push(it);
          byPath.set(it.path, it);
        } else {
          Object.assign(byPath.get(it.path), it);
        }
      }
    },
    setView(v) {
      view = v;
      paintSeg();
      api.settings({ view });
      if (window.LumenPro) window.LumenPro.onView(view, { collections, folders });
      render({ animate: false });
    },
    setHold(on) { holdTimer = !!on; },
    period() { return dayNightPeriod; },
  };
  for (let i = 0; i < 50 && !window.LumenPro; i++) await sleep(20);
  if (window.LumenPro) await window.LumenPro.init(st);
  if (view === 'pro' && window.LumenPro) await window.LumenPro.onView('pro', { collections, folders });
  await load();
})();
