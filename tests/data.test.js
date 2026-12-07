import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleDataset, makeRng, validateDataset } from '../src/data.js';
import { addDays, daysBetween, parseISODate } from '../src/dates.js';

const clone = () => structuredClone(buildSampleDataset());

test('sample data is deterministic and valid', () => {
  assert.deepEqual(buildSampleDataset(), buildSampleDataset());
  assert.doesNotThrow(() => validateDataset(buildSampleDataset()));
});

test('sample data reproduces the problem-statement inventory', () => {
  const ds = buildSampleDataset();
  const qty = (f, m) => ds.inventory.find((i) => i.facilityId === f && i.medicineId === m).batches.reduce((s, b) => s + b.qty, 0);
  assert.deepEqual([qty('FAC-A', 'MED-X'), qty('FAC-B', 'MED-X'), qty('FAC-C', 'MED-X')], [5, 100, 20]);
  assert.deepEqual([qty('FAC-A', 'MED-Y'), qty('FAC-B', 'MED-Y'), qty('FAC-C', 'MED-Y')], [80, 10, 15]);
  assert.deepEqual([qty('FAC-A', 'MED-Z'), qty('FAC-B', 'MED-Z'), qty('FAC-C', 'MED-Z')], [20, 15, 120]);
});

test('validation rejects malformed or hostile input', () => {
  let ds = clone(); ds.inventory[0].batches[0].qty = -5;
  assert.throws(() => validateDataset(ds), /quantity/);
  ds = clone(); ds.inventory[0].batches[0].expiry = '2026-13-45';
  assert.throws(() => validateDataset(ds), RangeError);
  ds = clone(); ds.inventory[0].facilityId = 'FAC-NOPE';
  assert.throws(() => validateDataset(ds), /unknown ids/);
  ds = clone(); ds.facilities[0].id = '<script>alert(1)</script>';
  assert.throws(() => validateDataset(ds), /bad id/);
  ds = clone(); ds.consumption['FAC-A|MED-X'][3] = NaN;
  assert.throws(() => validateDataset(ds), /invalid values/);
  ds = clone(); ds.consumption['FAC-A|MED-X'] = [1, 2, 3];
  assert.throws(() => validateDataset(ds), />= 14 days/);
  ds = clone(); ds.facilities[0].name = '   ';
  assert.throws(() => validateDataset(ds), /needs a name/);
  ds = clone(); ds.medicines[0].unit = '';
  assert.throws(() => validateDataset(ds), /needs a unit/);
  ds = clone(); ds.inventory = null;
  assert.throws(() => validateDataset(ds), /inventory must be an array/);
  ds = clone(); ds.inventory[1].batches[0].id = ds.inventory[0].batches[0].id;
  assert.throws(() => validateDataset(ds), /duplicate batch id/);
  assert.throws(() => validateDataset(null), /expected an object/);
});

test('date helpers are strict', () => {
  assert.equal(addDays('2026-12-07', 4), '2026-12-11');
  assert.equal(daysBetween('2026-12-07', '2027-01-06'), 30);
  assert.throws(() => parseISODate('2026-02-30'), RangeError);
  assert.throws(() => parseISODate('tomorrow'), RangeError);
});

test('PRNG is reproducible', () => {
  const a = makeRng(1); const b = makeRng(1);
  assert.equal(a(), b());
});
