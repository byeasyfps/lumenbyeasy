'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;

function findEocd(buf) {
  const min = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  throw new Error('Invalid zip: end of central directory not found');
}

function safeJoin(root, name) {
  const cleaned = String(name || '').replace(/\\/g, '/');
  if (!cleaned || cleaned.endsWith('/')) return null;
  const dest = path.resolve(root, cleaned);
  const base = path.resolve(root) + path.sep;
  if (dest !== path.resolve(root) && !dest.startsWith(base)) {
    throw new Error('Zip entry escaped destination');
  }
  return dest;
}

function inflate(method, data) {
  if (method === 0) return data;
  if (method === 8) return zlib.inflateRawSync(data);
  throw new Error(`Unsupported zip compression method ${method}`);
}

function extractZip(zipPath, destDir, { maxBytes = 2 * 1024 * 1024 * 1024 } = {}) {
  const buf = fs.readFileSync(zipPath);
  const eocd = findEocd(buf);
  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  fs.mkdirSync(destDir, { recursive: true });
  const written = [];
  let total = 0;

  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(offset) !== SIG_CENTRAL) throw new Error('Invalid zip central directory');
    const method = buf.readUInt16LE(offset + 10);
    const compSize = buf.readUInt32LE(offset + 20);
    const uncompSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOff = buf.readUInt32LE(offset + 42);
    const name = buf.slice(offset + 46, offset + 46 + nameLen).toString('utf8');
    offset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) {
      const dir = safeJoin(destDir, name.slice(0, -1) + '/x');
      if (dir) fs.mkdirSync(path.dirname(dir), { recursive: true });
      continue;
    }

    if (buf.readUInt32LE(localOff) !== SIG_LOCAL) throw new Error('Invalid zip local header');
    const localNameLen = buf.readUInt16LE(localOff + 26);
    const localExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const compressed = buf.slice(dataStart, dataStart + compSize);
    const raw = inflate(method, compressed);
    if (uncompSize && raw.length !== uncompSize) {
      // Some writers leave size 0 with a data descriptor; accept the inflated length.
      if (uncompSize !== 0) throw new Error('Zip entry size mismatch');
    }
    total += raw.length;
    if (total > maxBytes) throw new Error('Zip extract exceeded size limit');
    const dest = safeJoin(destDir, name);
    if (!dest) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, raw);
    written.push(dest);
  }
  return written;
}

module.exports = { extractZip, safeJoin };
