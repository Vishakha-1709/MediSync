import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleDataset } from '../src/data.js';
import { analyze } from '../src/engine.js';
import { CONFIG } from '../src/config.js';
import { distanceKm, transitDays } from '../src/redistribute.js';
import { verifyTransfer } from '../src/verify.js';
import { explainRow, summarizePlan } from '../src/explain.js';

const ds = buildSampleDataset();
const plan = analyze(ds);
const row = (f, m) => plan.rows.find((r) => r.facilityId === f && r.medicineId === m);

test('worked example: Facility A runs out of Medicine X in about four days', () => {
  const a = row('FAC-A', 'MED-X');
  assert.equal(a.risk, 'critical');
  assert.ok(a.stockoutDay > 3 && a.stockoutDay < 5, `stockoutDay ${a.stockoutDay}`);
});

test('worked example: Facility B is flagged as holding stock that will expire', () => {
  const b = row('FAC-B', 'MED-X');
  assert.equal(b.risk, 'low');
  assert.ok(b.wasteUnits > 0);
});

test('worked example: a transfer from B to A is proposed and fixes the shortage', () => {
  const t = plan.transfers.find((x) => x.fromFacilityId === 'FAC-B' && x.toFacilityId === 'FAC-A' && x.medicineId === 'MED-X');
  assert.ok(t, 'B -> A transfer missing');
  assert.ok(t.qty > 0);
  assert.ok(row('FAC-A', 'MED-X').after.stockoutDay > 7, 'A still at risk after plan');
});

test('every proposed transfer passes every safety check', () => {
  for (const t of plan.transfers) {
    for (const c of verifyTransfer(t, plan)) assert.ok(c.pass, `${t.id} failed: ${c.label} (${c.detail})`);
  }
});

test('constraints: distance, quantity cap, shelf life, no self-transfer', () => {
  for (const t of plan.transfers) {
    assert.ok(t.distanceKm <= CONFIG.MAX_TRANSFER_KM);
    assert.ok(t.qty <= CONFIG.MAX_TRANSFER_UNITS);
    assert.notEqual(t.fromFacilityId, t.toFacilityId);
    for (const l of t.lines) assert.ok(l.expiryDay - t.arrivalDay >= CONFIG.MIN_SHELF_LIFE_DAYS);
  }
});

test('stock is conserved: no batch ships more than it holds', () => {
  const shipped = new Map();
  for (const t of plan.transfers) for (const l of t.lines) shipped.set(l.batchId, (shipped.get(l.batchId) ?? 0) + l.qty);
  const held = new Map(plan.rows.flatMap((r) => r.batches.map((b) => [b.id, b.qty])));
  for (const [id, qty] of shipped) assert.ok(qty <= held.get(id), `${id} over-shipped`);
});

test('donors are never pushed into stock-out risk', () => {
  for (const t of plan.transfers) {
    const donor = row(t.fromFacilityId, t.medicineId);
    const lead = plan.medicineById.get(t.medicineId).leadTimeDays;
    assert.ok(donor.after.stockoutDay === null || donor.after.stockoutDay > lead);
  }
});

test('procurement quantities are whole packs and exclude covered shortages', () => {
  for (const o of plan.orders) {
    const pack = plan.medicineById.get(o.medicineId).packSize;
    assert.equal(o.qty % pack, 0);
    assert.ok(o.qty > 0);
  }
  assert.ok(!plan.orders.some((o) => o.facilityId === 'FAC-A' && o.medicineId === 'MED-X'));
});

test('what-if: a demand surge increases risk and never lowers it', () => {
  const surged = analyze(ds, { surgePct: 100 });
  assert.ok(surged.kpis.atRiskCount >= plan.kpis.atRiskCount);
  assert.ok(surged.kpis.orderCost >= plan.kpis.orderCost);
});

test('what-if: scenario inputs are clamped and sanitised', () => {
  assert.equal(analyze(ds, { surgePct: 99999 }).scenario.surgePct, 200);
  assert.equal(analyze(ds, { surgePct: -50 }).scenario.surgePct, 0);
  assert.equal(analyze(ds, { surgePct: 'abc' }).scenario.surgePct, 0);
});

test('analysis does not mutate the dataset', () => {
  const before = JSON.stringify(ds);
  analyze(ds, { surgePct: 50 });
  assert.equal(JSON.stringify(ds), before);
});

test('analysis refuses invalid data', () => {
  const bad = structuredClone(ds);
  bad.inventory[0].batches[0].qty = -1;
  assert.throws(() => analyze(bad));
});

test('no donor available -> reported as unmet, not silently dropped', () => {
  const lonely = structuredClone(ds);
  lonely.facilities.forEach((f) => { f.x += f.id === 'FAC-A' ? 5000 : 0; });
  const p = analyze(lonely);
  assert.ok(p.unmet.some((u) => u.facilityId === 'FAC-A' && u.medicineId === 'MED-X'));
});

test('geometry helpers', () => {
  assert.equal(distanceKm({ x: 0, y: 0 }, { x: 30, y: 40 }), 65);
  assert.equal(transitDays(65), 0.7);
});

test('explanations cite computed evidence and recommend an action', () => {
  const ex = explainRow(row('FAC-A', 'MED-X'), plan);
  assert.match(ex.headline, /critical risk/);
  assert.ok(ex.why.some((s) => /stock running out in/.test(s)));
  assert.ok(ex.actions.some((s) => /Approve T-\d+/.test(s)));
  assert.ok(ex.affected.length >= 1);
  assert.match(summarizePlan(plan), /transfers? proposed/);
});

test('rows with ample stock get an explicit "no action" explanation', () => {
  const ex = explainRow(row('FAC-D', 'MED-W'), plan);
  assert.ok(ex.actions[0].startsWith('No action needed'));
});

test('donor with unshippable expiring stock keeps enough long-dated cover', () => {
  const custom = {
    today: '2026-12-07',
    facilities: [
      { id: 'A', name: 'A', x: 0, y: 0 },
      { id: 'B', name: 'B', x: 10, y: 0 },
    ],
    medicines: [{ id: 'M', name: 'Med', unit: 'u', leadTimeDays: 10, packSize: 10, unitCost: 10 }],
    inventory: [
      { facilityId: 'A', medicineId: 'M', batches: [{ id: 'A-1', qty: 1, expiry: '2027-06-25' }] },
      {
        facilityId: 'B',
        medicineId: 'M',
        batches: [
          { id: 'B-short', qty: 40, expiry: '2026-12-12' },
          { id: 'B-long', qty: 20, expiry: '2027-06-25' },
        ],
      },
    ],
    consumption: {
      'A|M': Array(14).fill(1),
      'B|M': Array(14).fill(1),
    },
  };
  const p = analyze(custom);
  for (const t of p.transfers) {
    for (const c of verifyTransfer(t, p)) assert.ok(c.pass, `${t.id} failed: ${c.label} (${c.detail})`);
  }
  const bRow = p.rows.find((r) => r.facilityId === 'B');
  assert.ok(bRow.after.stockoutDay === null || bRow.after.stockoutDay > 10);
});

test('FEFO inbound transfer does not induce new waste on recipient batches', () => {
  const custom = {
    today: '2026-12-07',
    facilities: [
      { id: 'A', name: 'A', x: 0, y: 0 },
      { id: 'B', name: 'B', x: 10, y: 0 },
    ],
    medicines: [{ id: 'M', name: 'Med', unit: 'u', leadTimeDays: 40, packSize: 10, unitCost: 10 }],
    inventory: [
      { facilityId: 'A', medicineId: 'M', batches: [{ id: 'A-1', qty: 30, expiry: '2027-01-11' }] },
      { facilityId: 'B', medicineId: 'M', batches: [{ id: 'B-1', qty: 50, expiry: '2027-01-01' }] },
    ],
    consumption: {
      'A|M': Array(14).fill(1),
      'B|M': Array(14).fill(0.5),
    },
  };
  const p = analyze(custom);
  const aRow = p.rows.find((r) => r.facilityId === 'A');
  assert.equal(aRow.after.waste.length, 0);
});

test('recipient need accounts for expiring stock on hand', () => {
  const custom = {
    today: '2026-12-07',
    facilities: [
      { id: 'A', name: 'A', x: 0, y: 0 },
      { id: 'B', name: 'B', x: 10, y: 0 },
    ],
    medicines: [{ id: 'M', name: 'Med', unit: 'u', leadTimeDays: 10, packSize: 10, unitCost: 10 }],
    inventory: [
      { facilityId: 'A', medicineId: 'M', batches: [{ id: 'A-short', qty: 25, expiry: '2026-12-12' }] },
      { facilityId: 'B', medicineId: 'M', batches: [{ id: 'B-long', qty: 100, expiry: '2027-06-25' }] },
    ],
    consumption: {
      'A|M': Array(14).fill(1),
      'B|M': Array(14).fill(1),
    },
  };
  const p = analyze(custom);
  assert.ok(p.transfers.length >= 1);
  const aRow = p.rows.find((r) => r.facilityId === 'A');
  assert.ok(aRow.after.stockoutDay > 10);
});
