'use strict';

/**
 * Time is injected everywhere instead of calling `new Date()` directly.
 * This is a testing "seam": tests can use a FakeClock to jump forward
 * 4 hours or 24 hours without waiting, which is essential for testing the
 * dose-interval and 24-hour maximum rules.
 */

const systemClock = {
  now: () => new Date(),
};

class FakeClock {
  constructor(start = '2026-01-15T09:00:00.000Z') {
    this.current = new Date(start);
  }

  now() {
    return new Date(this.current.getTime());
  }

  set(isoString) {
    this.current = new Date(isoString);
  }

  advanceMinutes(minutes) {
    this.current = new Date(this.current.getTime() + minutes * 60 * 1000);
  }

  advanceHours(hours) {
    this.advanceMinutes(hours * 60);
  }
}

module.exports = { systemClock, FakeClock };
