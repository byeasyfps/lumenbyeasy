'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { nextShuffle } = require('../src/lib/shuffle');

describe('smart shuffle', () => {
  it('does not repeat until the pool is cycled', () => {
    const pool = ['a.jpg', 'b.jpg', 'c.jpg'];
    let seen = [];
    const picks = [];
    let i = 0;
    const rng = () => 0; // always pick the first remaining item
    for (let n = 0; n < 3; n++) {
      const r = nextShuffle(pool, seen, rng);
      picks.push(r.pick);
      seen = r.seen;
    }
    assert.deepEqual(picks, ['a.jpg', 'b.jpg', 'c.jpg']);
    const again = nextShuffle(pool, seen, rng);
    assert.equal(again.reset, true);
    assert.equal(again.pick, 'a.jpg');
  });

  it('returns null for an empty pool', () => {
    const r = nextShuffle([], []);
    assert.equal(r.pick, null);
  });
});
