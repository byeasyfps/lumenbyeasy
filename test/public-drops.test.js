'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const api = require('../src/lib/api');

describe('public drops client', () => {
  let server;
  let mode = 'ok';

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/api/drops/public') {
        if (mode === 'empty') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ drops: [] }));
        }
        if (mode === 'missing') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'not found' }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            drops: [
              {
                id: '2026-12',
                dropMonth: 'December 2026',
                title: 'Night Architecture',
                description: 'Cinematic glass.',
                tags: ['4K', '8K'],
                coverUrl: '/api/drops/cover?path=december.jpg',
                createdAt: '2026-12-01T00:00:00.000Z',
              },
            ],
          })
        );
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    process.env.LUMEN_API_BASE = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((r) => server.close(r));
    delete process.env.LUMEN_API_BASE;
  });

  it('loads public drops and resolves relative cover URLs', async () => {
    mode = 'ok';
    const r = await api.publicDrops();
    assert.equal(r.drops.length, 1);
    assert.equal(r.drops[0].title, 'Night Architecture');
    assert.equal(r.drops[0].coverUrl, `${process.env.LUMEN_API_BASE}/api/drops/cover?path=december.jpg`);
  });

  it('treats an empty catalog as a graceful empty list', async () => {
    mode = 'empty';
    const r = await api.publicDrops();
    assert.deepEqual(r.drops, []);
    assert.equal(r.empty, true);
  });

  it('treats a missing public endpoint as empty rather than throwing', async () => {
    mode = 'missing';
    const r = await api.publicDrops();
    assert.deepEqual(r.drops, []);
    assert.equal(r.status, 404);
  });
});
