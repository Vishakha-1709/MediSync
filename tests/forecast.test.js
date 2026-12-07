import test from 'node:test';
import assert from 'node:assert/strict';
import { forecastDemand, olsSlope, stdDev } from '../src/forecast.js';

test('flat demand forecasts the same level with no trend', () => {
  const f = forecastDemand(Array(30).fill(4));
  assert.equal(f.rate, 4);
  assert.equal(f.changePct, 0);
  assert.equal(f.confidence, 'high');
});

test('rising demand forecasts above the average and reports % change', () => {
  const history = Array.from({ length: 30 }, (_, i) => 2 + i * 0.1);
  const f = forecastDemand(history);
  assert.ok(f.rate > 3.5, `rate ${f.rate}`);
  assert.ok(f.changePct > 20);
  assert.ok(f.slope > 0);
});

test('falling demand never forecasts a negative rate', () => {
  const f = forecastDemand([10, 8, 6, 4, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.ok(f.rate >= 0);
});

test('volatile sparse demand is labelled low confidence', () => {
  const f = forecastDemand([0, 0, 9, 0, 0, 0, 8, 0, 0, 0, 0, 7, 0, 0, 0, 0]);
  assert.equal(f.confidence, 'low');
});

test('rejects invalid history', () => {
  assert.throws(() => forecastDemand([1, 2, 3]), RangeError);
  assert.throws(() => forecastDemand([1, 2, 3, 4, 5, 6, -1]), RangeError);
  assert.throws(() => forecastDemand([1, 2, 3, 4, 5, 6, NaN]), RangeError);
  assert.throws(() => forecastDemand('nope'), RangeError);
});

test('statistics helpers', () => {
  assert.equal(olsSlope([1, 2, 3, 4, 5]), 1);
  assert.equal(stdDev([2]), 0);
  assert.ok(Math.abs(stdDev([2, 4, 4, 4, 5, 5, 7, 9]) - 2.138) < 0.001);
});
