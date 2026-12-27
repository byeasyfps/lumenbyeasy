'use strict';

const DEFAULT_PRO = {
  shuffleOnStartup: false,
  shuffleIncludeFolders: true,
  shuffleIncludeDrops: true,
  shuffleSeen: [],
  dayNightEnabled: false,
  dayStart: '07:00',
  nightStart: '20:00',
  daySource: null,
  nightSource: null,
  dropsDir: null,
  monitorAssign: {},
};

function sanitizeSource(src) {
  if (!src || typeof src !== 'object') return null;
  const type = src.type;
  if (!['folder', 'collection', 'drop', 'favorites', 'all'].includes(type)) return null;
  return { type, id: src.id == null ? '' : String(src.id) };
}

function sanitizePro(raw = {}) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const seen = Array.isArray(p.shuffleSeen) ? p.shuffleSeen.filter((x) => typeof x === 'string').slice(-5000) : [];
  const assign = {};
  if (p.monitorAssign && typeof p.monitorAssign === 'object') {
    for (const [k, v] of Object.entries(p.monitorAssign)) {
      if (typeof v === 'string' && v) assign[String(k)] = v;
    }
  }
  return {
    shuffleOnStartup: p.shuffleOnStartup === true,
    shuffleIncludeFolders: p.shuffleIncludeFolders !== false,
    shuffleIncludeDrops: p.shuffleIncludeDrops !== false,
    shuffleSeen: seen,
    dayNightEnabled: p.dayNightEnabled === true,
    dayStart: /^\d{1,2}:\d{2}$/.test(p.dayStart) ? p.dayStart : DEFAULT_PRO.dayStart,
    nightStart: /^\d{1,2}:\d{2}$/.test(p.nightStart) ? p.nightStart : DEFAULT_PRO.nightStart,
    daySource: sanitizeSource(p.daySource),
    nightSource: sanitizeSource(p.nightSource),
    dropsDir: typeof p.dropsDir === 'string' && p.dropsDir ? p.dropsDir : null,
    monitorAssign: assign,
  };
}

function mergePro(current, patch = {}) {
  return sanitizePro({ ...sanitizePro(current), ...patch });
}

module.exports = { DEFAULT_PRO, sanitizePro, mergePro, sanitizeSource };
