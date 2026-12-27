'use strict';

function parseHm(value, fallback) {
  const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return h * 60 + min;
}

function minutesNow(date = new Date()) {
  return date.getHours() * 60 + date.getMinutes();
}

function currentPeriod({ dayStart = '07:00', nightStart = '20:00', now = new Date() } = {}) {
  const day = parseHm(dayStart, 7 * 60);
  const night = parseHm(nightStart, 20 * 60);
  const t = minutesNow(now);
  if (day === night) return 'day';
  if (day < night) return t >= day && t < night ? 'day' : 'night';
  // Night wraps past midnight, e.g. day 20:00, night 07:00
  return t >= day || t < night ? 'day' : 'night';
}

function periodLabel(period) {
  return period === 'night' ? 'Night' : 'Day';
}

module.exports = { parseHm, minutesNow, currentPeriod, periodLabel };
