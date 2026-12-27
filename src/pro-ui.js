/* Lumen Pro UI: locked upsell, email sign-in, drops, shuffle, monitors, day/night. */
(function () {
  const api = window.lumen;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LOCK = '<svg viewBox="0 0 24 24"><rect x="6" y="11" width="12" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>';

  let proState = { mode: 'free', drops: [] };
  let proCfg = {};
  let localDrops = [];
  let covers = {};
  let displays = [];
  let collections = [];
  let folders = [];
  let signinEmail = '';
  let openDropId = null;
  let dropKind = 'desktop';
  let publicCatalog = { drops: [], covers: {}, offline: false };
  let upsellOpen = false;
  let upsellAuto = false;
  let upsellTimer = null;
  let upsellHover = false;
  let upsellFocus = false;

  const isPro = () => proState && proState.mode === 'pro';

  function pause(on) {
    window.LumenApp && window.LumenApp.setHold(on);
  }

  function paintLocks() {
    document.querySelectorAll('[data-lock]').forEach((el) => {
      el.hidden = isPro();
      if (!el.innerHTML) el.innerHTML = LOCK;
    });
    $('proPill').hidden = !isPro();
    $('btnShuffle').hidden = false;
    $('btnShuffle').classList.toggle('locked-ctl', !isPro());
    const period = window.LumenApp ? window.LumenApp.period() : 'day';
    const showPeriod = isPro() && proCfg.dayNightEnabled;
    $('periodChip').hidden = !showPeriod;
    if (showPeriod) $('periodLabel').textContent = period === 'night' ? t('nightMode') : t('dayMode');
  }

  function accountHtml() {
    if (!isPro()) {
      return `<div class="account-free">
        <div><b>${esc(t('proLockedTitle'))}</b><small>${esc(t('proLockedSub'))}</small></div>
        <button class="ghost" id="acctSignIn">${esc(t('signInPro'))}</button>
      </div>`;
    }
    const sub = proState.subscriber || {};
    return `<div class="account-pro">
      <div class="acct-top">
        <div>
          <small>${esc(t('signedInAs'))}</small>
          <b>${esc(proState.email || sub.email || '')}</b>
        </div>
        <span class="status-pill">${esc(sub.status || t('proActive'))}</span>
      </div>
      <div class="acct-meta">
        <span>${esc(t('plan'))}: ${esc(sub.plan || 'Pro')}</span>
        ${proState.offline ? `<span>${esc(t('offlinePro'))}</span>` : ''}
      </div>
      <div class="acct-actions">
        <button class="ghost" id="acctBilling">${esc(t('manageBilling'))}</button>
        <button class="ghost" id="acctOut">${esc(t('signOut'))}</button>
      </div>
    </div>`;
  }

  function paintAccount() {
    const box = $('accountBox');
    box.innerHTML = accountHtml();
    const sign = $('acctSignIn');
    if (sign) sign.onclick = openSignIn;
    const bill = $('acctBilling');
    if (bill) bill.onclick = () => api.openExternal(proState.billingPortalUrl || 'https://polar.sh/byeasy/portal');
    const out = $('acctOut');
    if (out) out.onclick = signOut;
  }

  function placeholderDrops() {
    return [
      { id: 'soon', title: t('dropComingSoonTitle'), dropMonth: t('latestDrop'), description: t('dropsEmptyText'), tags: ['4K', '8K'], placeholder: true },
      { id: 'archive', title: t('archiveIncluded'), dropMonth: t('dropsTitle'), description: t('featDropsText'), tags: ['Pro'], placeholder: true },
    ];
  }

  function catalogDrops() {
    return publicCatalog.drops && publicCatalog.drops.length ? publicCatalog.drops : placeholderDrops();
  }

  function lockedDropCard(drop, { compact = false } = {}) {
    const cover = publicCatalog.covers[drop.id];
    const tags = Array.isArray(drop.tags) ? drop.tags : [];
    return `<article class="drop-card locked-drop ${compact ? 'compact' : ''} ${drop.placeholder ? 'placeholder' : ''}" data-locked-drop="${esc(drop.id)}">
      <div class="drop-cover">
        ${cover ? `<img src="${esc(cover)}" alt="" />` : '<div class="drop-ph shimmer-ph"></div>'}
        <div class="drop-lock">${LOCK}<span>${esc(t('unlockPro'))}</span></div>
      </div>
      <div class="drop-body">
        <small>${esc(drop.dropMonth || t('latestDrop'))}</small>
        <h3>${esc(drop.title || drop.id)}</h3>
        ${compact ? '' : `<p>${esc(drop.description || '')}</p>
        <div class="tags">${tags.map((x) => `<span>${esc(x)}</span>`).join('')}</div>`}
      </div>
    </article>`;
  }

  function featureCards() {
    const feats = [
      ['featDrops', 'featDropsText'],
      ['featShuffle', 'featShuffleText'],
      ['featMonitors', 'featMonitorsText'],
      ['featDayNight', 'featDayNightText'],
    ];
    const drops = catalogDrops();
    return `<div class="pro-hero">
        <div class="pro-cta">
          <button class="primary shimmer" id="proGet">${esc(t('getPro'))}</button>
          <button class="ghost" id="proSign">${esc(t('signInPro'))}</button>
        </div>
      </div>
      <section class="pro-block" id="lockedDropsBlock">
        <div class="pro-block-h">
          <div><h3>${esc(t('dropsTitle'))}</h3><p>${esc(t('featDropsText'))}</p></div>
        </div>
        <div class="drop-list">${drops.map((d) => lockedDropCard(d)).join('')}</div>
      </section>
      <div class="pro-feats">
        ${feats
          .map(
            ([a, b]) => `<article class="pro-feat locked" data-locked-feat>
            <i class="lock-badge on">${LOCK}</i>
            <h3>${esc(t(a))}</h3>
            <p>${esc(t(b))}</p>
          </article>`
          )
          .join('')}
      </div>`;
  }

  function sourceOptions(selected) {
    const opts = [
      { type: 'all', id: '', label: t('sourceAll') },
      { type: 'favorites', id: '', label: t('sourceFavs') },
      ...folders.map((f) => ({ type: 'folder', id: f, label: f.split(/[\\/]/).filter(Boolean).pop() })),
      ...collections.map((c) => ({ type: 'collection', id: c.id, label: c.name })),
      ...localDrops.filter((d) => d.downloaded).map((d) => ({ type: 'drop', id: d.id, label: d.id })),
    ];
    const cur = selected ? `${selected.type}:${selected.id || ''}` : '';
    return `<option value="">${esc(t('noneYet'))}</option>` + opts
      .map((o) => {
        const v = `${o.type}:${o.id || ''}`;
        return `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(o.label)}</option>`;
      })
      .join('');
  }

  function parseSource(v) {
    if (!v) return null;
    const i = v.indexOf(':');
    return { type: v.slice(0, i), id: v.slice(i + 1) };
  }

  function dropCard(drop) {
    const local = localDrops.find((d) => String(d.id) === String(drop.id));
    const ready = !!(local && local.downloaded);
    const cover = covers[drop.id];
    const tags = Array.isArray(drop.tags) ? drop.tags : [];
    return `<article class="drop-card" data-drop="${esc(drop.id)}">
      <div class="drop-cover">${cover ? `<img src="${esc(cover)}" alt="" />` : '<div class="drop-ph"></div>'}</div>
      <div class="drop-body">
        <small>${esc(drop.dropMonth || '')}</small>
        <h3>${esc(drop.title || drop.id)}</h3>
        <p>${esc(drop.description || '')}</p>
        <div class="tags">${tags.map((x) => `<span>${esc(x)}</span>`).join('')}</div>
        <div class="drop-actions">
          <button class="primary small" data-dl="${esc(drop.id)}">${esc(ready ? t('syncDrop') : t('downloadDrop'))}</button>
          ${ready ? `<button class="ghost" data-open="${esc(drop.id)}">${esc(t('openDrop'))}</button>` : ''}
        </div>
      </div>
    </article>`;
  }

  function dropLibrary(local) {
    const list = dropKind === 'phone' ? local.phone : local.desktop;
    return `<div class="drop-lib">
      <div class="col-head">
        <button class="back" id="dropBack">${'<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>'}</button>
        <div class="col-title"><b>${esc(local.id)}</b><em>${list.length}</em></div>
        <div class="col-actions">
          <button class="tool ${dropKind === 'desktop' ? 'on' : ''}" data-kind="desktop">${esc(t('wallpapers'))}</button>
          <button class="tool ${dropKind === 'phone' ? 'on' : ''}" data-kind="phone">${esc(t('phoneWalls'))}</button>
          ${local.phone.length ? `<button class="tool" id="exportPhone">${esc(t('exportPhone'))}</button>` : ''}
        </div>
      </div>
      <div class="grid drop-grid">
        ${list
          .map(
            (it) => `<div class="card loaded" data-path="${esc(it.path)}" tabindex="0">
            <div class="frame"><img alt="" src="${esc(it.url)}" /></div>
            <div class="meta"><span>${esc(it.name)}</span></div>
          </div>`
          )
          .join('')}
      </div>
    </div>`;
  }

  function unlockedHtml() {
    const drops = Array.isArray(proState.drops) ? proState.drops : [];
    const opened = openDropId && localDrops.find((d) => String(d.id) === String(openDropId) && d.downloaded);
    const period = window.LumenApp ? window.LumenApp.period() : 'day';
    return `
      ${accountHtml()}
      <section class="pro-block" id="dropsBlock">
        <div class="pro-block-h">
          <div><h3>${esc(t('dropsTitle'))}</h3><p>${esc(t('featDropsText'))}</p></div>
          <div class="drop-tools">
            <button class="ghost" id="changeDropsDir">${esc(t('changeFolder'))}</button>
            <button class="ghost" id="openDropsDir">${esc(t('openDrops'))}</button>
          </div>
        </div>
        ${
          opened
            ? dropLibrary(opened)
            : drops.length
              ? `<div class="drop-list">${drops.map(dropCard).join('')}</div>`
              : `<div class="pro-empty"><div class="orb small"></div><h2>${esc(t('dropsEmpty'))}</h2><p>${esc(t('dropsEmptyText'))}</p></div>`
        }
      </section>
      <section class="pro-block" id="shuffleBlock">
        <div class="pro-block-h"><div><h3>${esc(t('shuffleTitle'))}</h3><p>${esc(t('shuffleSub'))}</p></div>
          <button class="primary small" id="shuffleNow">${esc(t('shuffleNow'))}</button></div>
        <label class="row"><span>${esc(t('shuffleOnStartup'))}</span><input type="checkbox" class="switch" id="optShuffleStart" ${proCfg.shuffleOnStartup ? 'checked' : ''}/></label>
        <label class="row"><span>${esc(t('shuffleFolders'))}</span><input type="checkbox" class="switch" id="optShuffleFolders" ${proCfg.shuffleIncludeFolders !== false ? 'checked' : ''}/></label>
        <label class="row"><span>${esc(t('shuffleDrops'))}</span><input type="checkbox" class="switch" id="optShuffleDrops" ${proCfg.shuffleIncludeDrops !== false ? 'checked' : ''}/></label>
      </section>
      <section class="pro-block" id="monitorBlock">
        <div class="pro-block-h"><div><h3>${esc(t('monitorsTitle'))}</h3><p>${esc(displays.length > 1 ? t('monitorsSub') : t('monitorsSingle'))}</p></div></div>
        <div class="monitor-grid static">
          ${
            displays.length
              ? displays
                  .map(
                    (d) => `<div class="monitor-tile">
                    <div class="monitor-screen"><span>${d.width}×${d.height}</span></div>
                    <b>${esc(t('displayN', { n: d.index + 1 }))}</b>
                  </div>`
                  )
                  .join('')
              : `<div class="monitor-tile"><div class="monitor-screen"><span>—</span></div><b>${esc(t('displayN', { n: 1 }))}</b></div>`
          }
        </div>
      </section>
      <section class="pro-block" id="dayNightBlock">
        <div class="pro-block-h">
          <div><h3>${esc(t('dayNightTitle'))}</h3><p>${esc(t('dayNightSub'))}</p></div>
          <div class="period-chip on"><span class="period-dot"></span><span>${esc(period === 'night' ? t('nightMode') : t('dayMode'))}</span></div>
        </div>
        <label class="row"><span>${esc(t('dayNightEnable'))}</span><input type="checkbox" class="switch" id="optDayNight" ${proCfg.dayNightEnabled ? 'checked' : ''}/></label>
        <div class="dn-grid">
          <label>${esc(t('dayStart'))}<input type="time" id="dayStart" value="${esc(proCfg.dayStart || '07:00')}" /></label>
          <label>${esc(t('nightStart'))}<input type="time" id="nightStart" value="${esc(proCfg.nightStart || '20:00')}" /></label>
          <label>${esc(t('daySource'))}<select id="daySource">${sourceOptions(proCfg.daySource)}</select></label>
          <label>${esc(t('nightSource'))}<select id="nightSource">${sourceOptions(proCfg.nightSource)}</select></label>
        </div>
        <button class="ghost wide" id="applyPeriod">${esc(t('applyPeriod'))}</button>
      </section>`;
  }

  async function renderPro() {
    const root = $('proScroll');
    if (!root) return;
    if (!isPro()) {
      publicCatalog = await api.publicDrops();
      root.innerHTML = featureCards();
      $('proGet').onclick = () => api.openExternal('https://www.byeasy.tech/lumen');
      $('proSign').onclick = openSignIn;
      root.querySelectorAll('[data-locked-drop], [data-locked-feat]').forEach((el) => {
        el.onclick = () => openUpsell({ force: true });
      });
      return;
    }
    try {
      localDrops = await api.localDrops();
      covers = await api.proCovers();
      displays = await api.displays();
      root.innerHTML = unlockedHtml();
      bindUnlocked();
    } catch (err) {
      root.innerHTML = `<div class="pro-empty"><h2>${esc(t('proLockedTitle'))}</h2><p>${esc(err.message || 'Could not load Pro')}</p></div>`;
    }
  }

  function bindUnlocked() {
    const bill = $('proScroll').querySelector('#acctBilling');
    if (bill) bill.onclick = () => api.openExternal(proState.billingPortalUrl || 'https://polar.sh/byeasy/portal');
    const out = $('proScroll').querySelector('#acctOut');
    if (out) out.onclick = signOut;

    $('proScroll').querySelectorAll('[data-dl]').forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        const r = await api.downloadDrop(btn.dataset.dl);
        btn.disabled = false;
        if (!r.ok) return window.LumenApp.toast(r.error || t('dropFail'));
        window.LumenApp.toast(t('dropSynced'));
        await renderPro();
      };
    });
    $('proScroll').querySelectorAll('[data-open]').forEach((btn) => {
      btn.onclick = () => {
        openDropId = btn.dataset.open;
        dropKind = 'desktop';
        renderPro();
      };
    });
    const back = $('dropBack');
    if (back) back.onclick = () => {
      openDropId = null;
      renderPro();
    };
    $('proScroll').querySelectorAll('[data-kind]').forEach((btn) => {
      btn.onclick = () => {
        dropKind = btn.dataset.kind;
        renderPro();
      };
    });
    $('proScroll').querySelectorAll('.drop-grid .card').forEach((card) => {
      card.onclick = () => {
        const local = localDrops.find((d) => String(d.id) === String(openDropId));
        if (!local) return;
        const items = dropKind === 'phone' ? local.phone : local.desktop;
        window.LumenApp.ingest(items);
        if (dropKind === 'phone') {
          api.openFolder(card.dataset.path.replace(/[\\/][^\\/]+$/, ''));
          return;
        }
        window.LumenApp.pick(card.dataset.path, items.map((it) => it.path));
      };
    });
    const exp = $('exportPhone');
    if (exp) {
      exp.onclick = async () => {
        const local = localDrops.find((d) => String(d.id) === String(openDropId));
        if (!local) return;
        window.LumenApp.ingest(local.phone);
        const r = await api.exportFiles(local.phone.map((p) => p.path));
        if (r.ok) window.LumenApp.toast(t('exported', { n: r.count }));
      };
    }
    const ch = $('changeDropsDir');
    if (ch) ch.onclick = async () => {
      await api.chooseDropsDir();
      await renderPro();
    };
    const od = $('openDropsDir');
    if (od) od.onclick = () => {
      const local = localDrops[0];
      if (local) api.openFolder(local.root.replace(/[\\/][^\\/]+$/, '') || local.root);
    };
    const savePro = (patch) => api.settings({ pro: patch }).then((c) => {
      proCfg = c.pro;
      paintLocks();
    });
    const sh = $('shuffleNow');
    if (sh) sh.onclick = doShuffle;
    const s1 = $('optShuffleStart');
    if (s1) s1.onchange = (e) => savePro({ shuffleOnStartup: e.target.checked });
    const s2 = $('optShuffleFolders');
    if (s2) s2.onchange = (e) => savePro({ shuffleIncludeFolders: e.target.checked });
    const s3 = $('optShuffleDrops');
    if (s3) s3.onchange = (e) => savePro({ shuffleIncludeDrops: e.target.checked });
    const dn = $('optDayNight');
    if (dn) dn.onchange = (e) => savePro({ dayNightEnabled: e.target.checked }).then(() => paintLocks());
    const ds = $('dayStart');
    if (ds) ds.onchange = (e) => savePro({ dayStart: e.target.value || '07:00' });
    const ns = $('nightStart');
    if (ns) ns.onchange = (e) => savePro({ nightStart: e.target.value || '20:00' });
    const dsrc = $('daySource');
    if (dsrc) dsrc.onchange = (e) => savePro({ daySource: parseSource(e.target.value) });
    const nsrc = $('nightSource');
    if (nsrc) nsrc.onchange = (e) => savePro({ nightSource: parseSource(e.target.value) });
    const ap = $('applyPeriod');
    if (ap) ap.onclick = async () => {
      const r = await api.applyDayNight();
      window.LumenApp.toast(r.ok ? t('done') : r.error || t('applyFail'));
    };
  }

  async function doShuffle() {
    if (!isPro()) {
      openUpsell({ force: true });
      return;
    }
    const r = await api.shuffle();
    if (!r.ok) return window.LumenApp.toast(r.error || t('shuffleFail'));
    window.LumenApp.toast(t('shuffleDone'));
  }

  function upsellDropHtml() {
    const latest = catalogDrops()[0];
    return `<p class="eyebrow-mini">${esc(t('latestDrop'))}</p>${lockedDropCard(latest, { compact: true })}`;
  }

  async function fillUpsell() {
    publicCatalog = await api.publicDrops();
    $('upsellDrop').innerHTML = upsellDropHtml();
    const feats = [
      ['featDrops', 'featDropsText'],
      ['featShuffle', 'featShuffleText'],
      ['featMonitors', 'featMonitorsText'],
      ['featDayNight', 'featDayNightText'],
    ];
    $('upsellFeats').innerHTML = feats
      .map(
        ([a, b], i) => `<article class="upsell-feat" style="animation-delay:${80 + i * 70}ms">
          <b>${esc(t(a))}</b><span>${esc(t(b))}</span>
        </article>`
      )
      .join('');
    const locked = $('upsellDrop').querySelector('[data-locked-drop]');
    if (locked) locked.onclick = () => api.openExternal('https://www.byeasy.tech/lumen');
  }

  function upsellApi() {
    return window.LumenUpsell || {};
  }

  function paintUpsellTimer(progress) {
    const bar = $('upsellTimerBar');
    if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, progress))})`;
  }

  function stopUpsellTimer() {
    if (upsellTimer) upsellTimer.stop();
    upsellTimer = null;
    const wrap = $('upsellTimer');
    if (wrap) wrap.hidden = true;
    upsellHover = false;
    upsellFocus = false;
  }

  function syncUpsellTimerPause() {
    if (!upsellTimer || !upsellAuto) return;
    if (upsellHover || upsellFocus) upsellTimer.pause();
    else upsellTimer.resume();
  }

  function startUpsellTimer() {
    stopUpsellTimer();
    const U = upsellApi();
    if (typeof U.createDismissTimer !== 'function') return;
    const wrap = $('upsellTimer');
    if (wrap) wrap.hidden = false;
    paintUpsellTimer(1);
    upsellTimer = U.createDismissTimer({
      durationMs: U.AUTO_DISMISS_MS || 10000,
      onTick: (progress) => paintUpsellTimer(progress),
      onExpire: () => closeUpsell({ dismissed: true }),
    });
    upsellTimer.start();
    const dialog = $('upsellDialog');
    upsellHover = !!(dialog && dialog.matches(':hover'));
    upsellFocus = !!(dialog && dialog.contains(document.activeElement));
    syncUpsellTimerPause();
  }

  async function openUpsell({ force = false, auto = false } = {}) {
    if (isPro()) return;
    if (!force && !auto) return;
    await fillUpsell();
    $('upsellModal').classList.add('show');
    upsellOpen = true;
    upsellAuto = !!auto;
    pause(true);
    if (auto) {
      startUpsellTimer();
      await api.upsellShown();
    } else {
      stopUpsellTimer();
    }
  }

  async function closeUpsell({ dismissed = true } = {}) {
    if (!upsellOpen) return;
    stopUpsellTimer();
    $('upsellModal').classList.remove('show');
    upsellOpen = false;
    upsellAuto = false;
    pause(false);
    if (dismissed) await api.upsellDismissed();
  }

  function openSignIn() {
    $('signinModal').classList.add('show');
    $('signinEmailStep').hidden = false;
    $('signinCodeStep').hidden = true;
    $('signinError').hidden = true;
    $('signinEmail').value = signinEmail;
    pause(true);
    setTimeout(() => $('signinEmail').focus(), 50);
  }
  function closeSignIn() {
    $('signinModal').classList.remove('show');
    pause(false);
  }
  function showErr(msg) {
    $('signinError').hidden = !msg;
    $('signinError').textContent = msg || '';
  }
  function otpValue() {
    return [...$('otpRow').querySelectorAll('input')].map((i) => i.value).join('');
  }

  async function sendCode() {
    const email = $('signinEmail').value.trim();
    showErr('');
    $('signinSend').disabled = true;
    $('signinSend').textContent = t('sending');
    const r = await api.requestCode(email);
    $('signinSend').disabled = false;
    $('signinSend').textContent = t('sendCode');
    if (!r.ok) return showErr(r.error || t('noSub'));
    signinEmail = r.email || email;
    $('signinEmailStep').hidden = true;
    $('signinCodeStep').hidden = false;
    $('codeHint').textContent = t('codeSent', { email: signinEmail });
    const inputs = [...$('otpRow').querySelectorAll('input')];
    inputs.forEach((i) => (i.value = ''));
    inputs[0].focus();
  }

  async function verify() {
    const code = otpValue();
    showErr('');
    $('signinVerify').disabled = true;
    $('signinVerify').textContent = t('verifying');
    const r = await api.verifyCode(signinEmail, code);
    $('signinVerify').disabled = false;
    $('signinVerify').textContent = t('verifyCode');
    if (!r.ok) return showErr(r.error || t('invalidCode'));
    proState = r.proState;
    closeSignIn();
    paintLocks();
    paintAccount();
    window.LumenApp.setView('pro');
    await renderPro();
  }

  async function signOut() {
    proState = await api.logout();
    openDropId = null;
    paintLocks();
    paintAccount();
    await renderPro();
  }

  function bindOtp() {
    const inputs = [...$('otpRow').querySelectorAll('input')];
    inputs.forEach((inp, i) => {
      inp.addEventListener('input', () => {
        inp.value = inp.value.replace(/\D/g, '').slice(-1);
        if (inp.value && inputs[i + 1]) inputs[i + 1].focus();
        if (otpValue().length === 6) verify();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !inp.value && inputs[i - 1]) inputs[i - 1].focus();
      });
      inp.addEventListener('paste', (e) => {
        const text = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
        if (!text) return;
        e.preventDefault();
        text.split('').forEach((ch, k) => {
          if (inputs[k]) inputs[k].value = ch;
        });
        if (text.length === 6) verify();
      });
    });
  }

  async function chooseMonitor() {
    displays = await api.displays();
    if (!isPro() || displays.length < 2) return { allMonitors: true };
    return new Promise((resolve) => {
      const modal = $('monitorModal');
      const grid = $('monitorGrid');
      grid.innerHTML = displays
        .map(
          (d) => `<button class="monitor-tile" data-id="${esc(d.id)}">
            <div class="monitor-screen"><span>${d.width}×${d.height}</span></div>
            <b>${esc(t('displayN', { n: d.index + 1 }))}</b>
          </button>`
        )
        .join('');
      modal.classList.add('show');
      pause(true);
      const done = (v) => {
        modal.classList.remove('show');
        pause(false);
        resolve(v);
      };
      grid.onclick = (e) => {
        const btn = e.target.closest('[data-id]');
        if (btn) done({ monitorId: btn.dataset.id });
      };
      $('monitorAll').onclick = () => done({ allMonitors: true });
      $('monitorCancel').onclick = () => done(null);
      modal.onclick = (e) => e.target === modal && done(null);
    });
  }

  let uiBound = false;
  function bindUi() {
    if (uiBound) return;
    uiBound = true;
    bindOtp();
    $('signinClose').onclick = closeSignIn;
    $('signinSend').onclick = sendCode;
    $('signinVerify').onclick = verify;
    $('signinBack').onclick = () => {
      $('signinCodeStep').hidden = true;
      $('signinEmailStep').hidden = false;
    };
    $('signinEmail').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendCode();
    });
    $('signinModal').onclick = (e) => e.target === $('signinModal') && closeSignIn();
    $('btnShuffle').onclick = doShuffle;
    $('upsellClose').onclick = () => closeUpsell();
    $('upsellLater').onclick = () => closeUpsell();
    $('upsellGet').onclick = () => api.openExternal('https://www.byeasy.tech/lumen');
    $('upsellSign').onclick = () => {
      closeUpsell({ dismissed: true });
      openSignIn();
    };
    $('upsellModal').onclick = (e) => e.target === $('upsellModal') && closeUpsell();
    const dialog = $('upsellDialog');
    dialog.addEventListener('mouseenter', () => {
      upsellHover = true;
      syncUpsellTimerPause();
    });
    dialog.addEventListener('mouseleave', () => {
      upsellHover = false;
      syncUpsellTimerPause();
    });
    dialog.addEventListener('focusin', () => {
      upsellFocus = true;
      syncUpsellTimerPause();
    });
    dialog.addEventListener('focusout', (e) => {
      if (dialog.contains(e.relatedTarget)) return;
      upsellFocus = false;
      syncUpsellTimerPause();
    });
  }
  bindUi();
  paintLocks();

  window.LumenPro = {
    isPro,
    async init(st) {
      proState = st.proState || { mode: 'free', drops: [] };
      proCfg = st.pro || {};
      collections = st.collections || [];
      folders = st.folders || [];
      displays = st.displays || [];
      paintLocks();
      paintAccount();
      bindUi();
      publicCatalog = await api.publicDrops();
      if (st.view === 'pro') await renderPro();
      if (st.showUpsell && !isPro()) {
        const delay = (window.LumenUpsell && window.LumenUpsell.STARTUP_DELAY_MS) || 300;
        setTimeout(() => {
          if (!isPro()) openUpsell({ auto: true });
        }, delay);
      }
    },
    onView: async (view, ctx) => {
      if (ctx) {
        collections = ctx.collections || collections;
        folders = ctx.folders || folders;
      }
      const pro = view === 'pro';
      $('proView').hidden = !pro;
      $('library').hidden = pro;
      $('toolbar').classList.toggle('pro-mode', pro);
      document.querySelector('.hero').classList.toggle('pro-mode', pro);
      pause(pro);
      if (pro) await renderPro();
      paintLocks();
    },
    refreshI18n: async () => {
      paintLocks();
      paintAccount();
      if (!$('proView').hidden) await renderPro();
    },
    openSignIn,
    openUpsell,
    closeUpsell,
    isUpsellOpen: () => upsellOpen,
    chooseMonitor,
    paintLocks,
  };
})();
