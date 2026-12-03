'use strict';

/**
 * In-process metrics registry (counters + timing summaries).
 *
 * Instrumentation purpose: lets tests and the performance script observe
 * things that are not visible in API responses, e.g. how many safety blocks
 * fired per rule, how many logins failed, and request latency percentiles.
 * Exposed to admins at GET /api/metrics.
 */

const MAX_SAMPLES = 5000; // keep memory bounded: only the most recent samples

function createMetrics() {
  const counters = new Map();
  const timings = new Map();

  function key(name, labels) {
    const parts = Object.keys(labels)
      .sort()
      .map((k) => `${k}=${labels[k]}`);
    return parts.length ? `${name}{${parts.join(',')}}` : name;
  }

  function increment(name, labels = {}, by = 1) {
    const k = key(name, labels);
    counters.set(k, (counters.get(k) || 0) + by);
  }

  function getCounter(name, labels = {}) {
    return counters.get(key(name, labels)) || 0;
  }

  function observe(name, valueMs, labels = {}) {
    const k = key(name, labels);
    if (!timings.has(k)) timings.set(k, []);
    const samples = timings.get(k);
    samples.push(valueMs);
    if (samples.length > MAX_SAMPLES) samples.shift();
  }

  function percentile(sorted, p) {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
    return sorted[Math.max(0, idx)];
  }

  function summarise(samples) {
    const sorted = [...samples].sort((a, b) => a - b);
    const sum = sorted.reduce((a, b) => a + b, 0);
    return {
      count: sorted.length,
      mean: sorted.length ? +(sum / sorted.length).toFixed(3) : 0,
      p50: +percentile(sorted, 50).toFixed(3),
      p95: +percentile(sorted, 95).toFixed(3),
      p99: +percentile(sorted, 99).toFixed(3),
      max: sorted.length ? +sorted[sorted.length - 1].toFixed(3) : 0,
    };
  }

  function snapshot() {
    const timingSummary = {};
    for (const [k, samples] of timings) timingSummary[k] = summarise(samples);
    return { counters: Object.fromEntries(counters), timings: timingSummary };
  }

  function reset() {
    counters.clear();
    timings.clear();
  }

  return { increment, getCounter, observe, snapshot, reset };
}

module.exports = { createMetrics };
