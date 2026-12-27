'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { extractZip } = require('../src/lib/unzip');

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data, store } of entries) {
    const raw = Buffer.from(data);
    const payload = store ? raw : zlib.deflateRawSync(raw);
    const method = store ? 0 : 8;
    const nameBuf = Buffer.from(name);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const localFull = Buffer.concat([local, nameBuf, payload]);
    locals.push(localFull);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBuf]));
    offset += localFull.length;
  }
  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralDir, eocd]);
}

describe('zip extract', () => {
  let dir;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-zip-'));
  });
  after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('extracts stored and deflated files', () => {
    const zipPath = path.join(dir, 'drop.zip');
    fs.writeFileSync(
      zipPath,
      makeZip([
        { name: 'desktop/one.txt', data: 'hello-desktop' },
        { name: 'phone/two.txt', data: 'hello-phone', store: true },
      ])
    );
    const out = path.join(dir, 'out');
    const written = extractZip(zipPath, out);
    assert.equal(written.length, 2);
    assert.equal(fs.readFileSync(path.join(out, 'desktop/one.txt'), 'utf8'), 'hello-desktop');
    assert.equal(fs.readFileSync(path.join(out, 'phone/two.txt'), 'utf8'), 'hello-phone');
  });

  it('rejects zip slip paths', () => {
    const zipPath = path.join(dir, 'slip.zip');
    fs.writeFileSync(zipPath, makeZip([{ name: '../escape.txt', data: 'nope', store: true }]));
    assert.throws(() => extractZip(zipPath, path.join(dir, 'safe')), /escaped/);
  });
});
