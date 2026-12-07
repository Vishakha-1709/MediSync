import { CONFIG } from './config.js';
import { addDays, daysBetween, parseISODate } from './dates.js';

/** Stable key for a facility/medicine pair. */
export const pairKey = (facilityId, medicineId) => `${facilityId}|${medicineId}`;

/** Small deterministic PRNG (mulberry32) so the simulated data never changes between runs. */
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Knuth Poisson sampler: realistic integer daily consumption counts. */
export function poisson(lambda, rng) {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rng();
  } while (p > limit);
  return k - 1;
}

const FACILITIES = [
  { id: 'FAC-A', name: 'Facility A - Sunrise PHC', type: 'Primary Health Centre', x: 0, y: 0 },
  { id: 'FAC-B', name: 'Facility B - Lakeside District Hospital', type: 'District Hospital', x: 40, y: 30 },
  { id: 'FAC-C', name: 'Facility C - Hillview CHC', type: 'Community Health Centre', x: -60, y: 45 },
  { id: 'FAC-D', name: 'Facility D - Riverbend CHC', type: 'Community Health Centre', x: 90, y: -20 },
  { id: 'FAC-E', name: 'Facility E - Greenfield PHC', type: 'Primary Health Centre', x: 30, y: -80 },
];

const MEDICINES = [
  { id: 'MED-X', name: 'Medicine X (Amoxicillin 500 mg)', unit: 'strips', leadTimeDays: 7, packSize: 10, unitCost: 40 },
  { id: 'MED-Y', name: 'Medicine Y (Oral Rehydration Salts)', unit: 'sachets', leadTimeDays: 5, packSize: 20, unitCost: 5 },
  { id: 'MED-Z', name: 'Medicine Z (Paracetamol 500 mg)', unit: 'strips', leadTimeDays: 5, packSize: 50, unitCost: 3 },
  { id: 'MED-W', name: 'Medicine W (Metformin 500 mg)', unit: 'strips', leadTimeDays: 10, packSize: 30, unitCost: 12 },
];

/**
 * [facility, medicine, [[qty, expiresInDays], ...], baseDailyDemand, demandTrendPct]
 * The first three facilities reproduce the example in the problem statement.
 */
const STOCK_TABLE = [
  ['FAC-A', 'MED-X', [[5, 200]], 1.25, 10],
  ['FAC-A', 'MED-Y', [[40, 25], [40, 150]], 0.6, 0],
  ['FAC-A', 'MED-Z', [[20, 120]], 1.5, 5],
  ['FAC-A', 'MED-W', [[60, 180]], 1.0, 0],
  ['FAC-B', 'MED-X', [[50, 25], [50, 240]], 1.0, -5],
  ['FAC-B', 'MED-Y', [[10, 90]], 2.0, 20],
  ['FAC-B', 'MED-Z', [[15, 150]], 1.0, 0],
  ['FAC-B', 'MED-W', [[40, 30]], 0.8, 0],
  ['FAC-C', 'MED-X', [[20, 150]], 0.9, 0],
  ['FAC-C', 'MED-Y', [[15, 100]], 1.0, 0],
  ['FAC-C', 'MED-Z', [[70, 20], [50, 200]], 1.2, 0],
  ['FAC-C', 'MED-W', [[10, 120]], 1.1, 10],
  ['FAC-D', 'MED-X', [[8, 180]], 1.0, 20],
  ['FAC-D', 'MED-Y', [[60, 120]], 0.8, 0],
  ['FAC-D', 'MED-Z', [[30, 100]], 1.5, 0],
  ['FAC-D', 'MED-W', [[90, 200]], 0.9, 0],
  ['FAC-E', 'MED-X', [[60, 200]], 0.7, 0],
  ['FAC-E', 'MED-Y', [[25, 12]], 0.5, 0],
  ['FAC-E', 'MED-Z', [[12, 120]], 1.0, 10],
  ['FAC-E', 'MED-W', [[5, 200]], 0.4, 0],
];

/** Build the reproducible simulated dataset: inventory batches + 30 days of consumption. */
export function buildSampleDataset({ today = CONFIG.SIM_TODAY, historyDays = 30, seed = 10 } = {}) {
  const rng = makeRng(seed);
  const inventory = [];
  const consumption = {};
  STOCK_TABLE.forEach(([facilityId, medicineId, lots, base, trendPct]) => {
    inventory.push({
      facilityId,
      medicineId,
      batches: lots.map(([qty, days], i) => ({
        id: `${facilityId.slice(-1)}-${medicineId.slice(-1)}-B${i + 1}`,
        qty,
        expiry: addDays(today, days),
      })),
    });
    const series = [];
    for (let t = 0; t < historyDays; t += 1) {
      const factor = 1 + (trendPct / 100) * (t / (historyDays - 1) - 0.5);
      series.push(poisson(Math.max(0.05, base * factor), rng));
    }
    consumption[pairKey(facilityId, medicineId)] = series;
  });
  return { today, facilities: FACILITIES, medicines: MEDICINES, inventory, consumption };
}

/**
 * Strict schema validation. Anything that fails throws a descriptive Error, so bad or
 * malicious input (negative stock, NaN, unknown ids, invalid dates) never reaches the engine.
 */
export function validateDataset(ds) {
  const fail = (msg) => {
    throw new Error(`Invalid dataset: ${msg}`);
  };
  if (!ds || typeof ds !== 'object') fail('expected an object');
  parseISODate(ds.today);
  const ids = (list, label) => {
    if (!Array.isArray(list) || list.length === 0) fail(`${label} must be a non-empty array`);
    const seen = new Set();
    for (const item of list) {
      if (typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(item.id)) fail(`${label} has a bad id`);
      if (seen.has(item.id)) fail(`${label} id ${item.id} is duplicated`);
      seen.add(item.id);
    }
    return seen;
  };
  const facilityIds = ids(ds.facilities, 'facilities');
  const medicineIds = ids(ds.medicines, 'medicines');
  for (const f of ds.facilities) {
    if (typeof f.name !== 'string' || !f.name.trim()) fail(`facility ${f.id} needs a name`);
    if (!Number.isFinite(f.x) || !Number.isFinite(f.y)) fail(`facility ${f.id} needs numeric coordinates`);
  }
  for (const m of ds.medicines) {
    if (typeof m.name !== 'string' || !m.name.trim()) fail(`medicine ${m.id} needs a name`);
    if (typeof m.unit !== 'string' || !m.unit.trim()) fail(`medicine ${m.id} needs a unit`);
    for (const field of ['leadTimeDays', 'packSize', 'unitCost']) {
      if (!Number.isFinite(m[field]) || m[field] <= 0) fail(`medicine ${m.id} has invalid ${field}`);
    }
  }
  if (!Array.isArray(ds.inventory)) fail('inventory must be an array');
  if (!ds.consumption || typeof ds.consumption !== 'object' || Array.isArray(ds.consumption)) {
    fail('consumption must be an object');
  }
  const seenPairs = new Set();
  const seenBatches = new Set();
  for (const row of ds.inventory) {
    if (!row || typeof row !== 'object') fail('inventory entry must be an object');
    if (!facilityIds.has(row.facilityId) || !medicineIds.has(row.medicineId)) fail('inventory references unknown ids');
    const key = pairKey(row.facilityId, row.medicineId);
    if (seenPairs.has(key)) fail(`duplicate inventory row ${key}`);
    seenPairs.add(key);
    if (!Array.isArray(row.batches)) fail(`inventory ${key} batches must be an array`);
    for (const b of row.batches) {
      if (!b || typeof b !== 'object') fail(`inventory ${key} has invalid batch`);
      if (typeof b.id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(b.id)) fail('batch has a bad id');
      if (seenBatches.has(b.id)) fail(`duplicate batch id ${b.id}`);
      seenBatches.add(b.id);
      if (!Number.isInteger(b.qty) || b.qty < 0 || b.qty > 1_000_000) fail(`batch ${b.id} has invalid quantity`);
      parseISODate(b.expiry);
    }
    const history = ds.consumption[key];
    if (!Array.isArray(history) || history.length < 14) fail(`consumption history for ${key} needs >= 14 days`);
    if (!history.every((v) => Number.isFinite(v) && v >= 0)) fail(`consumption history for ${key} has invalid values`);
  }
  return ds;
}

/** Convert a batch's ISO expiry to "days from today". */
export const expiryInDays = (ds, batch) => daysBetween(ds.today, batch.expiry);
