import { CONFIG } from './config.js';
import { expiryInDays, pairKey, validateDataset } from './data.js';
import { forecastDemand } from './forecast.js';
import { planProcurement } from './procurement.js';
import { planTransfers } from './redistribute.js';
import { classifyRisk, simulateInventory } from './simulate.js';

const sum = (list, pick) => list.reduce((s, x) => s + pick(x), 0);

function buildRow(ds, inv, med, surgeFactor) {
  const key = pairKey(inv.facilityId, inv.medicineId);
  const fc = forecastDemand(ds.consumption[key]);
  const rate = fc.rate * surgeFactor;
  const sigma = fc.sigma * surgeFactor;
  const batches = inv.batches.map((b) => ({ id: b.id, qty: b.qty, expiryDay: expiryInDays(ds, b) }));
  const stock = sum(batches, (b) => b.qty);
  const sim = simulateInventory({ batches, ratePerDay: rate });
  const safety = Math.ceil(CONFIG.SERVICE_Z * sigma * Math.sqrt(med.leadTimeDays));
  return {
    key,
    facilityId: inv.facilityId,
    medicineId: inv.medicineId,
    batches,
    stock,
    rate,
    forecast: { ...fc, rate, sigma },
    coverDays: rate > 0 ? stock / rate : Infinity,
    stockoutDay: sim.stockoutDay,
    risk: classifyRisk(sim.stockoutDay, med.leadTimeDays),
    waste: sim.waste,
    wasteUnits: sum(sim.waste, (w) => Math.floor(w.qty)),
    trajectory: sim.trajectory,
    safetyStock: safety,
    targetStock: Math.ceil(rate * (med.leadTimeDays + CONFIG.REVIEW_DAYS) + safety),
    inbound: [],
  };
}

/** Re-simulate every pair after the proposed transfers so the plan is verified, not assumed. */
function applyTransfers(rows, transfers) {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const outgoing = new Map();
  for (const t of transfers) {
    const rec = byKey.get(pairKey(t.toFacilityId, t.medicineId));
    for (const line of t.lines) {
      outgoing.set(line.batchId, (outgoing.get(line.batchId) ?? 0) + line.qty);
      rec.inbound.push({
        id: `${line.batchId}>${t.toFacilityId}`,
        qty: line.qty,
        expiryDay: line.expiryDay,
        arriveDay: t.arrivalDay,
      });
    }
  }
  for (const row of rows) {
    const batches = row.batches.map((b) => ({ ...b, qty: b.qty - (outgoing.get(b.id) ?? 0) }));
    const sim = simulateInventory({ batches, ratePerDay: row.rate, inbound: row.inbound });
    row.after = {
      stock: sum(batches, (b) => b.qty) + sum(row.inbound, (l) => l.qty),
      stockoutDay: sim.stockoutDay,
      waste: sim.waste,
      trajectory: sim.trajectory,
    };
  }
}

function buildExpiryItems(rows, transfers, medicineById) {
  const shipped = new Map();
  for (const t of transfers) {
    for (const line of t.lines) {
      const list = shipped.get(line.batchId) ?? [];
      list.push({ transferId: t.id, qty: line.qty });
      shipped.set(line.batchId, list);
    }
  }
  const items = [];
  for (const row of rows) {
    const med = medicineById.get(row.medicineId);
    for (const w of row.waste) {
      const qty = Math.floor(w.qty);
      if (qty <= 0) continue;
      const moves = shipped.get(w.batchId) ?? [];
      const covered = Math.min(qty, sum(moves, (m) => m.qty));
      items.push({
        facilityId: row.facilityId,
        medicineId: row.medicineId,
        batchId: w.batchId,
        qty,
        expiryDay: w.expiryDay,
        value: qty * med.unitCost,
        coveredQty: covered,
        residualQty: qty - covered,
        transferIds: moves.map((m) => m.transferId),
      });
    }
  }
  return items.sort((a, b) => a.expiryDay - b.expiryDay);
}

/**
 * Full decision pipeline: forecast -> stock-out risk -> expiry waste -> transfers ->
 * verification -> procurement. Pure function of (dataset, scenario).
 *
 * @param {object} ds dataset (validated here)
 * @param {{surgePct?:number, medicineId?:string|null}} [scenario] what-if demand surge
 */
export function analyze(ds, scenario = {}) {
  validateDataset(ds);
  const surgePct = Math.min(200, Math.max(0, Number(scenario.surgePct) || 0));
  const surgeMedicine = scenario.medicineId ?? null;
  const medicineById = new Map(ds.medicines.map((m) => [m.id, m]));
  const facilityById = new Map(ds.facilities.map((f) => [f.id, f]));

  const rows = ds.inventory.map((inv) => {
    const applies = surgeMedicine === null || surgeMedicine === inv.medicineId;
    return buildRow(ds, inv, medicineById.get(inv.medicineId), applies ? 1 + surgePct / 100 : 1);
  });

  const { transfers, unmet } = planTransfers({ rows, medicines: ds.medicines, facilities: ds.facilities });
  applyTransfers(rows, transfers);
  const orders = planProcurement({ rows, medicineById });
  const expiryItems = buildExpiryItems(rows, transfers, medicineById);

  const rank = { critical: 0, high: 1, medium: 2, low: 3 };
  rows.sort((a, b) => rank[a.risk] - rank[b.risk] || (a.stockoutDay ?? 1e9) - (b.stockoutDay ?? 1e9));

  const atRisk = rows.filter((r) => r.risk === 'critical' || r.risk === 'high');
  const averted = atRisk.filter((r) => {
    const lead = medicineById.get(r.medicineId).leadTimeDays;
    return r.after.stockoutDay === null || r.after.stockoutDay > lead;
  });
  const wasteBefore = sum(expiryItems, (i) => i.qty);
  const wasteResidual = sum(expiryItems, (i) => i.residualQty);
  const kpis = {
    atRiskCount: atRisk.length,
    criticalCount: rows.filter((r) => r.risk === 'critical').length,
    averted: averted.length,
    transfers: transfers.length,
    unmet: unmet.length,
    wasteUnits: wasteBefore,
    wasteUnitsSaved: wasteBefore - wasteResidual,
    wasteValue: sum(expiryItems, (i) => i.value),
    wasteValueSaved: sum(expiryItems, (i) => (i.coveredQty / i.qty) * i.value),
    orders: orders.length,
    orderCost: sum(orders, (o) => o.cost),
  };

  return {
    today: ds.today,
    scenario: { surgePct, medicineId: surgeMedicine },
    facilityById,
    medicineById,
    rows,
    transfers,
    unmet,
    orders,
    expiryItems,
    kpis,
  };
}
