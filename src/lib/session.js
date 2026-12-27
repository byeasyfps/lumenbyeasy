'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function sessionPath(userDir) {
  return path.join(userDir, 'session.bin');
}

function fallbackKey(userDir) {
  return crypto.createHash('sha256').update(`lumen-session-fallback:${userDir}`).digest();
}

function encryptFallback(plain, userDir) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', fallbackKey(userDir), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('LF1'), iv, tag, enc]);
}

function decryptFallback(buf, userDir) {
  if (!buf || buf.length < 3 + 12 + 16) throw new Error('bad session');
  if (buf.slice(0, 3).toString() !== 'LF1') throw new Error('bad session magic');
  const iv = buf.slice(3, 15);
  const tag = buf.slice(15, 31);
  const enc = buf.slice(31);
  const decipher = crypto.createDecipheriv('aes-256-gcm', fallbackKey(userDir), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

function createSessionStore({ userDir, safeStorage } = {}) {
  if (!userDir) throw new Error('userDir required');

  function canSafe() {
    try {
      return !!(safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  function encode(obj) {
    const json = JSON.stringify(obj);
    if (canSafe()) {
      const enc = safeStorage.encryptString(json);
      return Buffer.concat([Buffer.from('LS1'), Buffer.from(enc)]);
    }
    return encryptFallback(json, userDir);
  }

  function decode(buf) {
    if (!buf || !buf.length) return null;
    const magic = buf.slice(0, 3).toString();
    let json;
    if (magic === 'LS1') {
      if (!canSafe()) throw new Error('safeStorage unavailable');
      json = safeStorage.decryptString(buf.slice(3));
    } else {
      json = decryptFallback(buf, userDir);
    }
    return JSON.parse(json);
  }

  function read() {
    try {
      const buf = fs.readFileSync(sessionPath(userDir));
      const data = decode(buf);
      if (!data || typeof data.token !== 'string' || !data.token) return null;
      return data;
    } catch {
      return null;
    }
  }

  function write(data) {
    fs.mkdirSync(userDir, { recursive: true });
    const payload = {
      token: data.token,
      email: data.email || '',
      subscriber: data.subscriber || null,
      billingPortalUrl: data.billingPortalUrl || 'https://polar.sh/byeasy/portal',
      appDownloadUrl: data.appDownloadUrl || '',
      drops: Array.isArray(data.drops) ? data.drops : [],
      verifiedAt: data.verifiedAt || Date.now(),
      encryption: canSafe() ? 'safeStorage' : 'fallback',
    };
    fs.writeFileSync(sessionPath(userDir), encode(payload));
    return payload;
  }

  function clear() {
    try {
      fs.unlinkSync(sessionPath(userDir));
    } catch {}
  }

  return { read, write, clear, canSafe, path: () => sessionPath(userDir) };
}

module.exports = { createSessionStore, sessionPath };
