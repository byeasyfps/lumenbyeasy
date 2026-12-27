'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { currentPeriod } = require('../src/lib/daynight');

describe('day and night collections', () => {
  it('uses day between 07:00 and 20:00', () => {
    assert.equal(currentPeriod({ now: new Date('2026-12-26T10:00:00') }), 'day');
    assert.equal(currentPeriod({ now: new Date('2026-12-26T07:00:00') }), 'day');
    assert.equal(currentPeriod({ now: new Date('2026-12-26T19:59:00') }), 'day');
  });

  it('uses night outside the day window', () => {
    assert.equal(currentPeriod({ now: new Date('2026-12-26T20:00:00') }), 'night');
    assert.equal(currentPeriod({ now: new Date('2026-12-26T06:59:00') }), 'night');
  });
});
