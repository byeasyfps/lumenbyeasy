'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const api = require('../src/lib/api');

function json(res, status, body, extra = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', ...extra });
  res.end(data);
}

describe('auth API client', () => {
  let server;
  let base;
  const sessions = new Map();

  before(async () => {
    server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString() || '{}') : {};
        const cookie = String(req.headers.cookie || '');
        const token = (cookie.match(/lumen_session=([^;]+)/) || [])[1];

        if (req.method === 'POST' && req.url === '/api/auth/request-code') {
          if (body.email === 'pro@example.com') return json(res, 200, { ok: true, delivery: 'email' });
          return json(res, 404, { error: 'No Lumen Pro subscription found for this email. Use the email from your Polar purchase.' });
        }
        if (req.method === 'POST' && req.url === '/api/auth/verify-code') {
          if (body.email === 'pro@example.com' && body.code === '123456') {
            sessions.set('live-token', { email: body.email });
            return json(res, 200, { ok: true, email: body.email }, {
              'Set-Cookie': 'lumen_session=live-token; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=1209600',
            });
          }
          return json(res, 401, { error: 'Invalid or expired code' });
        }
        if (req.method === 'GET' && req.url === '/api/me') {
          if (token === 'live-token') {
            return json(res, 200, {
              authenticated: true,
              subscriber: {
                email: 'pro@example.com',
                plan: 'pro',
                status: 'active',
                subscribedSinceMonth: '2026-01',
                activeMonths: 12,
                renewsAt: '2027-01-01',
              },
              appDownloadUrl: 'https://www.byeasy.tech/lumen',
              billingPortalUrl: 'https://polar.sh/byeasy/portal',
              drops: [],
            });
          }
          if (token === 'expired') {
            return json(res, 200, {
              authenticated: true,
              subscriber: { email: 'pro@example.com', plan: 'pro', status: 'canceled' },
              drops: [],
            });
          }
          return json(res, 401, { authenticated: false });
        }
        if (req.method === 'POST' && req.url === '/api/auth/logout') {
          sessions.delete(token);
          return json(res, 200, { ok: true });
        }
        json(res, 404, { error: 'not found' });
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    base = `http://127.0.0.1:${port}`;
    process.env.LUMEN_API_BASE = base;
  });

  after(async () => {
    await new Promise((r) => server.close(r));
    delete process.env.LUMEN_API_BASE;
  });

  it('requests a code for an active subscriber email', async () => {
    const r = await api.requestCode('pro@example.com');
    assert.equal(r.ok, true);
    assert.equal(r.delivery, 'email');
  });

  it('returns 404 when no Polar subscription exists', async () => {
    await assert.rejects(() => api.requestCode('nobody@example.com'), (err) => {
      assert.equal(err.status, 404);
      assert.match(err.message, /No Lumen Pro subscription/);
      return true;
    });
  });

  it('captures the lumen_session cookie after verify-code', async () => {
    const r = await api.verifyCode('pro@example.com', '123456');
    assert.equal(r.ok, true);
    assert.equal(r.token, 'live-token');
    const me = await api.me(r.token);
    assert.equal(api.isActiveSubscriber(me), true);
    assert.equal(me.subscriber.email, 'pro@example.com');
    assert.equal(me.billingPortalUrl, 'https://polar.sh/byeasy/portal');
  });

  it('treats inactive subscriptions as not Pro', async () => {
    const me = await api.me('expired');
    assert.equal(me.authenticated, true);
    assert.equal(api.isActiveSubscriber(me), false);
  });

  it('returns unauthenticated for missing or bad cookies', async () => {
    const me = await api.me('nope');
    assert.equal(me.authenticated, false);
    assert.equal(api.isActiveSubscriber(me), false);
  });

  it('logs out with the session cookie', async () => {
    const r = await api.logout('live-token');
    assert.equal(r.ok, true);
  });
});
