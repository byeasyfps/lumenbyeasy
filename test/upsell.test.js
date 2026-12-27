'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  recordLaunch,
  shouldAutoShow,
  markShown,
  markDismissed,
  createDismissTimer,
  DAY_MS,
  AUTO_DISMISS_MS,
  FIRST_SHOW_LAUNCH,
} = require('../src/lib/upsell');

describe('upsell cadence', () => {
  it('auto-shows on the first Free launch', () => {
    assert.equal(FIRST_SHOW_LAUNCH, 1);
    let u = {};
    u = recordLaunch(u);
    assert.equal(u.launchCount, 1);
    assert.equal(shouldAutoShow(u, { isPro: false }), true);
  });

  it('never auto-shows while Pro is active', () => {
    const first = recordLaunch({});
    assert.equal(shouldAutoShow(first, { isPro: true }), false);
    const later = { launchCount: 8 };
    assert.equal(shouldAutoShow(later, { isPro: true }), false);
  });

  it('waits 5 launches or 7 days after a show or dismiss', () => {
    const now = Date.parse('2026-12-27T00:00:00Z');
    let u = { launchCount: 1 };
    u = markShown(u, now);
    u = { ...u, launchCount: 4 };
    assert.equal(shouldAutoShow(u, { isPro: false, now: now + 2 * 24 * 60 * 60 * 1000 }), false);
    u = { ...u, launchCount: 6 };
    assert.equal(shouldAutoShow(u, { isPro: false, now: now + 2 * 24 * 60 * 60 * 1000 }), true);

    u = markDismissed({ launchCount: 1 }, now);
    u = { ...u, launchCount: 2 };
    assert.equal(shouldAutoShow(u, { isPro: false, now: now + DAY_MS - 1000 }), false);
    assert.equal(shouldAutoShow(u, { isPro: false, now: now + DAY_MS }), true);
  });

  it('records a manual dismiss so the next launch stays quiet', () => {
    const now = Date.parse('2026-12-27T00:00:00Z');
    let u = recordLaunch({});
    u = markShown(u, now);
    u = markDismissed(u, now);
    assert.equal(u.dismissedLaunch, 1);
    u = recordLaunch(u);
    assert.equal(shouldAutoShow(u, { isPro: false, now: now + 1000 }), false);
  });
});

describe('upsell auto-dismiss timer', () => {
  function fakeClock() {
    let t = 0;
    const jobs = [];
    return {
      now: () => t,
      schedule(fn, ms) {
        const job = { at: t + ms, fn };
        jobs.push(job);
        return job;
      },
      cancel(job) {
        const i = jobs.indexOf(job);
        if (i >= 0) jobs.splice(i, 1);
      },
      advance(ms) {
        const end = t + ms;
        while (jobs.length) {
          jobs.sort((a, b) => a.at - b.at);
          if (jobs[0].at > end) break;
          const job = jobs.shift();
          t = job.at;
          job.fn();
        }
        t = end;
      },
    };
  }

  it('auto-dismisses after 10 seconds', () => {
    assert.equal(AUTO_DISMISS_MS, 10000);
    const clock = fakeClock();
    let expired = 0;
    const timer = createDismissTimer({
      durationMs: AUTO_DISMISS_MS,
      now: clock.now,
      schedule: clock.schedule,
      cancel: clock.cancel,
      onExpire: () => {
        expired += 1;
      },
    });
    timer.start();
    clock.advance(9999);
    assert.equal(expired, 0);
    assert.equal(timer.isRunning(), true);
    clock.advance(50);
    assert.equal(expired, 1);
    assert.equal(timer.isRunning(), false);
    assert.equal(timer.remaining(), 0);
  });

  it('pauses on hover and resumes after mouse leave', () => {
    const clock = fakeClock();
    let expired = 0;
    const timer = createDismissTimer({
      durationMs: AUTO_DISMISS_MS,
      now: clock.now,
      schedule: clock.schedule,
      cancel: clock.cancel,
      onExpire: () => {
        expired += 1;
      },
    });
    timer.start();
    clock.advance(3000);
    timer.pause();
    assert.equal(timer.isPaused(), true);
    const left = timer.remaining();
    clock.advance(8000);
    assert.equal(expired, 0);
    assert.equal(timer.remaining(), left);
    timer.resume();
    clock.advance(left + 50);
    assert.equal(expired, 1);
  });
});
