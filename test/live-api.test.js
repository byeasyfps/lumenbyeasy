'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

describe('live production API contract', () => {
  it('GET /api/me without a cookie returns 401 unauthenticated', async () => {
    const res = await fetch('https://www.byeasy.tech/api/me', { headers: { Accept: 'application/json' } });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.authenticated, false);
  });

  it('POST /api/auth/request-code returns 404 for an email without a subscription', async () => {
    const res = await fetch('https://www.byeasy.tech/api/auth/request-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: 'nobody-lumen-v2-test@example.invalid' }),
    });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(typeof body.error, 'string');
  });

  it('GET /api/drops/public returns a catalog or a graceful missing endpoint', async () => {
    const res = await fetch('https://www.byeasy.tech/api/drops/public', { headers: { Accept: 'application/json' } });
    if (res.status === 200) {
      const body = await res.json();
      assert.equal(Array.isArray(body.drops), true);
      return;
    }
    assert.equal(res.status, 404);
  });
});
