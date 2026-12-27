'use strict';

function parseSetCookie(header) {
  if (!header) return [];
  const list = Array.isArray(header) ? header : [header];
  const out = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'string') continue;
    const parts = raw.split(';').map((p) => p.trim()).filter(Boolean);
    if (!parts.length) continue;
    const eq = parts[0].indexOf('=');
    if (eq < 1) continue;
    const cookie = {
      name: parts[0].slice(0, eq).trim(),
      value: parts[0].slice(eq + 1).trim(),
      path: '/',
      httpOnly: false,
      secure: false,
      sameSite: '',
      maxAge: null,
    };
    for (const attr of parts.slice(1)) {
      const i = attr.indexOf('=');
      const key = (i < 0 ? attr : attr.slice(0, i)).trim().toLowerCase();
      const val = i < 0 ? '' : attr.slice(i + 1).trim();
      if (key === 'path') cookie.path = val || '/';
      else if (key === 'httponly') cookie.httpOnly = true;
      else if (key === 'secure') cookie.secure = true;
      else if (key === 'samesite') cookie.sameSite = val;
      else if (key === 'max-age') {
        const n = Number(val);
        cookie.maxAge = Number.isFinite(n) ? n : null;
      }
    }
    out.push(cookie);
  }
  return out;
}

function collectSetCookie(headers) {
  if (!headers) return [];
  if (typeof headers.getSetCookie === 'function') {
    const got = headers.getSetCookie();
    if (got && got.length) return parseSetCookie(got);
  }
  if (typeof headers.get === 'function') {
    return parseSetCookie(headers.get('set-cookie'));
  }
  return parseSetCookie(headers['set-cookie'] || headers['Set-Cookie']);
}

function lumenSessionFromHeaders(headers) {
  const cookies = collectSetCookie(headers);
  const hit = cookies.find((c) => c.name === 'lumen_session' && c.value);
  return hit ? hit.value : null;
}

function cookieHeader(token) {
  return token ? `lumen_session=${token}` : '';
}

module.exports = {
  parseSetCookie,
  collectSetCookie,
  lumenSessionFromHeaders,
  cookieHeader,
};
