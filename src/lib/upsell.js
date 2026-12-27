(function (root) {
  'use strict';

  const DAY_MS = 7 * 24 * 60 * 60 * 1000;
  const FIRST_SHOW_LAUNCH = 1;
  const RELAUNCH_GAP = 5;
  const AUTO_DISMISS_MS = 10000;
  const STARTUP_DELAY_MS = 300;

  function sanitizeUpsell(raw = {}) {
    const u = raw && typeof raw === 'object' ? raw : {};
    const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);
    return {
      launchCount: num(u.launchCount),
      lastShownLaunch: num(u.lastShownLaunch),
      lastShownAt: num(u.lastShownAt),
      dismissedAt: num(u.dismissedAt),
      dismissedLaunch: num(u.dismissedLaunch),
    };
  }

  function recordLaunch(raw) {
    const u = sanitizeUpsell(raw);
    return { ...u, launchCount: u.launchCount + 1 };
  }

  function lastEvent(u) {
    return {
      launch: Math.max(u.lastShownLaunch, u.dismissedLaunch),
      at: Math.max(u.lastShownAt, u.dismissedAt),
    };
  }

  function shouldAutoShow(raw, { isPro = false, now = Date.now() } = {}) {
    if (isPro) return false;
    const u = sanitizeUpsell(raw);
    if (u.launchCount < FIRST_SHOW_LAUNCH) return false;
    const last = lastEvent(u);
    if (!last.launch && !last.at) return true;
    const launchesSince = u.launchCount - last.launch;
    const elapsed = last.at ? now - last.at : DAY_MS;
    return launchesSince >= RELAUNCH_GAP || elapsed >= DAY_MS;
  }

  function markShown(raw, now = Date.now()) {
    const u = sanitizeUpsell(raw);
    return { ...u, lastShownLaunch: u.launchCount, lastShownAt: now };
  }

  function markDismissed(raw, now = Date.now()) {
    const u = sanitizeUpsell(raw);
    return {
      ...u,
      dismissedAt: now,
      dismissedLaunch: u.launchCount,
      lastShownLaunch: u.lastShownLaunch || u.launchCount,
      lastShownAt: u.lastShownAt || now,
    };
  }

  function createDismissTimer({
    durationMs = AUTO_DISMISS_MS,
    now = () => Date.now(),
    schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = (id) => clearTimeout(id),
    onTick,
    onExpire,
  } = {}) {
    let remaining = durationMs;
    let running = false;
    let paused = false;
    let lastTick = 0;
    let handle = null;

    function progress() {
      return durationMs <= 0 ? 0 : Math.max(0, remaining) / durationMs;
    }

    function emit() {
      if (typeof onTick === 'function') onTick(progress(), remaining);
    }

    function stopClock() {
      if (handle != null) {
        cancel(handle);
        handle = null;
      }
    }

    function arm() {
      stopClock();
      if (!running || paused) return;
      lastTick = now();
      handle = schedule(tick, 50);
    }

    function tick() {
      handle = null;
      if (!running || paused) return;
      const t = now();
      remaining -= Math.max(0, t - lastTick);
      lastTick = t;
      emit();
      if (remaining <= 0) {
        running = false;
        remaining = 0;
        emit();
        if (typeof onExpire === 'function') onExpire();
        return;
      }
      arm();
    }

    return {
      durationMs,
      start() {
        remaining = durationMs;
        running = true;
        paused = false;
        emit();
        arm();
      },
      pause() {
        if (!running || paused) return;
        remaining -= Math.max(0, now() - lastTick);
        paused = true;
        stopClock();
        emit();
      },
      resume() {
        if (!running || !paused) return;
        paused = false;
        emit();
        if (remaining <= 0) {
          running = false;
          remaining = 0;
          emit();
          if (typeof onExpire === 'function') onExpire();
          return;
        }
        arm();
      },
      stop() {
        running = false;
        paused = false;
        stopClock();
      },
      isPaused: () => paused,
      isRunning: () => running,
      remaining: () => remaining,
      progress,
    };
  }

  const exported = {
    DAY_MS,
    FIRST_SHOW_LAUNCH,
    RELAUNCH_GAP,
    AUTO_DISMISS_MS,
    STARTUP_DELAY_MS,
    sanitizeUpsell,
    recordLaunch,
    shouldAutoShow,
    markShown,
    markDismissed,
    createDismissTimer,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  root.LumenUpsell = exported;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
