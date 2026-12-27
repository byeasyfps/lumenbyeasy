'use strict';

const { lumenSessionFromHeaders, cookieHeader } = require('./cookies');

const DEFAULT_BASE = 'https://www.byeasy.tech';

function apiBase() {
  const raw = (process.env.LUMEN_API_BASE || DEFAULT_BASE).replace(/\/+$/, '');
  return raw || DEFAULT_BASE;
}

function absUrl(pathOrUrl) {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = apiBase();
  return pathOrUrl.startsWith('/') ? base + pathOrUrl : `${base}/${pathOrUrl}`;
}

class ApiError extends Error {
  constructor(message, { status = 0, body = null, offline = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.offline = offline;
  }
}

async function parseBody(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function request(path, { method = 'GET', body, token, timeoutMs = 20000 } = {}) {
  const url = absUrl(path);
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Cookie = cookieHeader(token);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual',
      signal: ctrl.signal,
    });
  } catch (err) {
    const offline = err && (err.name === 'AbortError' || err.cause || err.code || true);
    throw new ApiError(err && err.name === 'AbortError' ? 'Request timed out' : 'Network error', {
      status: 0,
      offline: !!offline,
    });
  } finally {
    clearTimeout(timer);
  }

  const data = await parseBody(res);
  return { res, data, status: res.status, token: lumenSessionFromHeaders(res.headers) };
}

async function requestCode(email) {
  const { status, data } = await request('/api/auth/request-code', {
    method: 'POST',
    body: { email },
  });
  if (status === 200 && data && data.ok) return { ok: true, delivery: data.delivery || 'email' };
  throw new ApiError((data && data.error) || 'Could not send a sign-in code', { status, body: data });
}

async function verifyCode(email, code) {
  const { status, data, token } = await request('/api/auth/verify-code', {
    method: 'POST',
    body: { email, code },
  });
  if (status === 200 && data && data.ok) {
    if (!token) throw new ApiError('Sign-in succeeded but no session cookie was returned', { status, body: data });
    return { ok: true, email: data.email || email, token };
  }
  throw new ApiError((data && data.error) || 'Invalid or expired code', { status, body: data });
}

async function me(token) {
  if (!token) {
    return { authenticated: false, status: 401 };
  }
  try {
    const { status, data } = await request('/api/me', { token });
    if (status === 200 && data && data.authenticated) {
      return { ...data, statusCode: 200 };
    }
    return { authenticated: false, statusCode: status, body: data };
  } catch (err) {
    if (err instanceof ApiError && err.offline) {
      return { authenticated: false, offline: true, statusCode: 0 };
    }
    throw err;
  }
}

async function logout(token) {
  if (!token) return { ok: true };
  try {
    await request('/api/auth/logout', { method: 'POST', token });
  } catch {
    // Local sign-out still proceeds if the network is down.
  }
  return { ok: true };
}

async function fetchAuthed(pathOrUrl, token, { timeoutMs = 60000 } = {}) {
  const url = absUrl(pathOrUrl);
  const headers = { Accept: '*/*' };
  if (token) headers.Cookie = cookieHeader(token);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, redirect: 'follow', signal: ctrl.signal });
    if (!res.ok) {
      throw new ApiError(`Download failed (${res.status})`, { status: res.status });
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { buf, contentType: res.headers.get('content-type') || '', url };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(err && err.name === 'AbortError' ? 'Download timed out' : 'Network error', {
      offline: true,
    });
  } finally {
    clearTimeout(timer);
  }
}

function isActiveSubscriber(payload) {
  return !!(
    payload &&
    payload.authenticated &&
    payload.subscriber &&
    String(payload.subscriber.status || '').toLowerCase() === 'active'
  );
}

function normalizePublicDrop(drop) {
  if (!drop || typeof drop !== 'object') return null;
  const id = drop.id == null ? '' : String(drop.id);
  if (!id) return null;
  return {
    id,
    dropMonth: drop.dropMonth ? String(drop.dropMonth) : '',
    title: drop.title ? String(drop.title) : id,
    description: drop.description ? String(drop.description) : '',
    tags: Array.isArray(drop.tags) ? drop.tags.map((x) => String(x)) : [],
    coverUrl: drop.coverUrl ? absUrl(String(drop.coverUrl)) : '',
    createdAt: drop.createdAt ? String(drop.createdAt) : '',
  };
}

async function publicDrops() {
  try {
    const { status, data } = await request('/api/drops/public');
    if (status === 200 && data && Array.isArray(data.drops)) {
      const drops = data.drops.map(normalizePublicDrop).filter(Boolean);
      return {
        drops,
        offline: false,
        status,
        empty: drops.length === 0,
      };
    }
    return { drops: [], offline: false, status, empty: true };
  } catch (err) {
    if (err instanceof ApiError && err.offline) {
      return { drops: [], offline: true, status: 0, empty: true };
    }
    throw err;
  }
}

async function fetchPublic(pathOrUrl, { timeoutMs = 30000 } = {}) {
  return fetchAuthed(pathOrUrl, null, { timeoutMs });
}

module.exports = {
  DEFAULT_BASE,
  apiBase,
  absUrl,
  ApiError,
  request,
  requestCode,
  verifyCode,
  me,
  logout,
  fetchAuthed,
  fetchPublic,
  publicDrops,
  normalizePublicDrop,
  isActiveSubscriber,
};
