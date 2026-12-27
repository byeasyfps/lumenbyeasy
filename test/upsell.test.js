'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  recordLaunch,
  shouldAutoShow,
  markShown,
  markDismissed,
  DAY_MS,
} = require('../src/lib/upsell');

describe('upsell cadence', () => {
  it('does not auto-show before the 3rd launch', () => {
    let u = {};
    u = recordLaunch(u);
    u = recordLaunch(u);
    assert.equal(u.launchCount, 2);
    assert.equal(shouldAutoShow(u, { isPro: false }), false);
    u = recordLaunch(u);
    assert.equal(shouldAutoShow(u, { isPro: false }), true);
  });

  it('never auto-shows while Pro is active', () => {
    const u = { launchCount: 3 };
    assert.equal(shouldAutoShow(u, { isPro: true }), false);
  });

  it('waits 5 launches or 7 days after a show or dismiss', () => {
    const now = Date.parse('2026-12-27T00:00:00Z');
    let u = { launchCount: 3 };
    u = markShown(u, now);
    u = { ...u, launchCount: 6 };
    assert.equal(shouldAutoShow(u, { isPro: false, now: now + 2 * 24 * 60 * 60 * 1000 }), false);
    u = { ...u, launchCount: 8 };
    assert.equal(shouldAutoShow(u, { isPro: false, now: now + 2 * 24 * 60 * 60 * 1000 }), true);

    u = markDismissed({ launchCount: 3 }, now);
    u = { ...u, launchCount: 4 };
    assert.equal(shouldAutoShow(u, { isPro: false, now: now + DAY_MS - 1000 }), false);
    assert.equal(shouldAutoShow(u, { isPro: false, now: now + DAY_MS }), true);
  });
});
