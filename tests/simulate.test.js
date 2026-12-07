import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRisk, simulateInventory } from '../src/simulate.js';

test('stock-out day is stock divided by demand', () => {
  const sim = simulateInventory({ batches: [{ id: 'a', qty: 20, expiryDay: 100 }], ratePerDay: 5 });
  assert.equal(sim.stockoutDay, 4);
  assert.equal(sim.trajectory[0], 20);
  assert.equal(sim.trajectory[4], 0);
});

test('never runs out when demand is zero', () => {
  const sim = simulateInventory({ batches: [{ id: 'a', qty: 5, expiryDay: 500 }], ratePerDay: 0 });
  assert.equal(sim.stockoutDay, null);
});

test('FEFO: earliest-expiring lot is consumed first and leftovers are wasted', () => {
  const sim = simulateInventory({
    batches: [{ id: 'late', qty: 50, expiryDay: 200 }, { id: 'soon', qty: 50, expiryDay: 10 }],
    ratePerDay: 1,
  });
  const wasted = sim.waste.find((w) => w.batchId === 'soon');
  assert.equal(Math.round(wasted.qty), 40);
});

test('expiry shortens effective cover', () => {
  const sim = simulateInventory({ batches: [{ id: 'x', qty: 100, expiryDay: 10 }], ratePerDay: 1 });
  assert.equal(Math.round(sim.stockoutDay), 10);
});

test('inbound stock arriving in time prevents the stock-out', () => {
  const batches = [{ id: 'a', qty: 5, expiryDay: 100 }];
  const without = simulateInventory({ batches, ratePerDay: 1 });
  const withIn = simulateInventory({ batches, ratePerDay: 1, inbound: [{ id: 'in', qty: 60, expiryDay: 100, arriveDay: 2 }] });
  assert.equal(without.stockoutDay, 5);
  assert.ok(withIn.stockoutDay > 60);
});

test('risk bands scale with lead time', () => {
  assert.equal(classifyRisk(null, 7), 'low');
  assert.equal(classifyRisk(2, 7), 'critical');
  assert.equal(classifyRisk(6, 7), 'high');
  assert.equal(classifyRisk(12, 7), 'medium');
  assert.equal(classifyRisk(30, 7), 'low');
});
