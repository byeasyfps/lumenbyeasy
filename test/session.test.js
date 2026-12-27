'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSessionStore } = require('../src/lib/session');

describe('session store', () => {
  let dir;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-session-'));
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('round-trips a session with the safeStorage fallback', () => {
    const store = createSessionStore({ userDir: dir, safeStorage: { isEncryptionAvailable: () => false } });
    store.write({
      token: 'abc123',
      email: 'pro@example.com',
      subscriber: { email: 'pro@example.com', status: 'active', plan: 'pro' },
      drops: [{ id: '2026-12' }],
    });
    const read = store.read();
    assert.equal(read.token, 'abc123');
    assert.equal(read.email, 'pro@example.com');
    assert.equal(read.encryption, 'fallback');
    assert.equal(read.drops[0].id, '2026-12');
    const raw = fs.readFileSync(store.path());
    assert.equal(raw.includes(Buffer.from('abc123')), false);
  });

  it('uses Electron safeStorage when encryption is available', () => {
    const store = createSessionStore({
      userDir: dir,
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.from(`enc:${s}`),
        decryptString: (b) => Buffer.from(b).toString().slice(4),
      },
    });
    store.write({ token: 'safe-token', email: 'pro@example.com', subscriber: { status: 'active' } });
    const read = store.read();
    assert.equal(read.token, 'safe-token');
    assert.equal(read.encryption, 'safeStorage');
  });

  it('clears the remembered session', () => {
    const store = createSessionStore({ userDir: dir, safeStorage: null });
    store.write({ token: 'x', email: 'a@b.c' });
    store.clear();
    assert.equal(store.read(), null);
  });
});
