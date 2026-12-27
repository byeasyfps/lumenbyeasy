'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT = Number(process.env.MOCK_PORT || 8787);
const COVER = fs.readFileSync('/tmp/lumen-walls/Neon Tokyo.png');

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
  for (const { name, data } of entries) {
    const raw = Buffer.from(data);
    const payload = zlib.deflateRawSync(raw);
    const nameBuf = Buffer.from(name);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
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
    central.writeUInt16LE(8, 10);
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

const dropZip = makeZip([
  { name: 'desktop/Chrome Flow.png', data: fs.readFileSync('/tmp/lumen-walls/Glacier.png') },
  { name: 'desktop/Night Glass.png', data: fs.readFileSync('/tmp/lumen-walls/Deep Ocean.png') },
  { name: 'phone/Chrome Flow Mobile.png', data: fs.readFileSync('/tmp/lumen-walls/Forest Mist.png') },
]);

const drops = [
  {
    id: '2026-12',
    dropMonth: 'December 2026',
    title: 'Night Architecture',
    description: 'Cinematic glass, steel and low light. Desktop and phone versions included.',
    tags: ['4K', '8K', 'architecture'],
    coverUrl: '/covers/2026-12.png',
    downloadUrl: '/drops/2026-12.zip',
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '2026-11',
    dropMonth: 'November 2026',
    title: 'Quiet Chrome',
    description: 'Soft metal gradients for wide displays.',
    tags: ['4K', 'minimal'],
    coverUrl: '/covers/2026-11.png',
    downloadUrl: '/drops/2026-11.zip',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
];

function json(res, status, body, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...extra });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString() || '{}') : {};
    const cookie = String(req.headers.cookie || '');
    const token = (cookie.match(/lumen_session=([^;]+)/) || [])[1];

    if (req.method === 'POST' && req.url === '/api/auth/request-code') {
      if (!body.email) return json(res, 400, { error: 'Email required' });
      return json(res, 200, { ok: true, delivery: 'email' });
    }
    if (req.method === 'POST' && req.url === '/api/auth/verify-code') {
      if (String(body.code) !== '123456') return json(res, 401, { error: 'Invalid or expired code' });
      return json(res, 200, { ok: true, email: body.email }, {
        'Set-Cookie': 'lumen_session=preview-token; Path=/; HttpOnly; SameSite=Lax; Max-Age=1209600',
      });
    }
    if (req.method === 'GET' && req.url === '/api/me') {
      if (token !== 'preview-token') return json(res, 401, { authenticated: false });
      return json(res, 200, {
        authenticated: true,
        subscriber: {
          email: 'jorge@byeasy.tech',
          plan: 'pro',
          status: 'active',
          subscribedSinceMonth: '2026-01',
          activeMonths: 12,
          renewsAt: '2027-01-01',
        },
        appDownloadUrl: 'https://www.byeasy.tech/lumen',
        billingPortalUrl: 'https://polar.sh/byeasy/portal',
        drops,
      });
    }
    if (req.method === 'POST' && req.url === '/api/auth/logout') return json(res, 200, { ok: true });
    if (req.method === 'GET' && req.url === '/api/drops/public') {
      return json(res, 200, {
        drops: drops.map((d) => ({
          id: d.id,
          dropMonth: d.dropMonth,
          title: d.title,
          description: d.description,
          tags: d.tags,
          coverUrl: d.coverUrl,
          createdAt: d.createdAt,
        })),
      });
    }
    if (req.method === 'GET' && req.url.startsWith('/covers/')) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(COVER);
    }
    if (req.method === 'GET' && req.url.startsWith('/drops/')) {
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      return res.end(dropZip);
    }
    json(res, 404, { error: 'not found' });
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock pro api on http://127.0.0.1:${PORT}`);
});
