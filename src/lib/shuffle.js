'use strict';

function normalizePath(p) {
  return String(p || '').replace(/\//g, '\\').toLowerCase();
}

function uniquePool(paths) {
  const seen = new Set();
  const out = [];
  for (const p of paths || []) {
    if (!p) continue;
    const k = normalizePath(p);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

function nextShuffle(pool, seen, rng = Math.random) {
  const items = uniquePool(pool);
  if (!items.length) return { pick: null, seen: [], reset: false };
  const seenSet = new Set((seen || []).map(normalizePath));
  let remaining = items.filter((p) => !seenSet.has(normalizePath(p)));
  let reset = false;
  if (!remaining.length) {
    remaining = items.slice();
    reset = true;
  }
  const pick = remaining[Math.floor(rng() * remaining.length)];
  const nextSeen = reset ? [pick] : [...(seen || []).filter((p) => items.some((x) => normalizePath(x) === normalizePath(p))), pick];
  return { pick, seen: nextSeen, reset, remaining: remaining.length - 1, poolSize: items.length };
}

module.exports = { uniquePool, nextShuffle, normalizePath };
