'use strict';

const DAY_MS = 7 * 24 * 60 * 60 * 1000;
const FIRST_SHOW_LAUNCH = 3;
const RELAUNCH_GAP = 5;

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

module.exports = {
  DAY_MS,
  FIRST_SHOW_LAUNCH,
  RELAUNCH_GAP,
  sanitizeUpsell,
  recordLaunch,
  shouldAutoShow,
  markShown,
  markDismissed,
};
