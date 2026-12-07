import { CONFIG } from './config.js';
import { simulateInventory } from './simulate.js';

/** Road distance in km between two facilities. */
export function distanceKm(a, b) {
  return Math.round(Math.hypot(a.x - b.x, a.y - b.y) * CONFIG.ROAD_FACTOR);
}

/** Door-to-door transit time in days (dispatch + driving). */
export function transitDays(km) {
  const driving = km / (CONFIG.AVG_SPEED_KMH * CONFIG.DRIVING_HOURS_PER_DAY);
  return Math.round((CONFIG.DISPATCH_DAYS + driving) * 10) / 10;
}

/**
 * How many units a donor can give without hurting itself:
 * units that would expire unused anyway, plus stock above its own target level.
 */
export function donorBudget(row) {
  const waste = row.wasteUnits;
  return waste + Math.max(0, row.stock - waste - row.targetStock);
}

/** Largest quantity <= hi of the candidate lot that the recipient can fully use without increasing waste. */
function maxUsableQty(recipient, accepted, candidate, hi) {
  const ids = new Set([...accepted.map((l) => l.id), candidate.id]);
  const baseWaste = recipient.waste.reduce((s, w) => s + w.qty, 0);
  const usable = (qty) => {
    const sim = simulateInventory({
      batches: recipient.batches,
      ratePerDay: recipient.rate,
      inbound: [...accepted, { ...candidate, qty }],
    });
    if (sim.waste.some((w) => ids.has(w.batchId))) return false;
    const totalWaste = sim.waste.reduce((s, w) => s + w.qty, 0);
    return totalWaste <= baseWaste + 1e-6;
  };
  if (usable(hi)) return hi;
  if (!usable(1)) return 0;
  let lo = 1;
  let up = hi;
  while (lo < up - 1) {
    const mid = Math.floor((lo + up) / 2);
    if (usable(mid)) lo = mid;
    else up = mid;
  }
  return lo;
}

/**
 * Match facilities that will run out before an order could arrive with donors that hold
 * surplus or soon-to-expire stock. Honours: distance cap, arrival before stock-out, minimum
 * remaining shelf life, recipient's ability to consume before expiry, donor's own safety stock
 * and per-lane vehicle capacity. Donors holding expiring stock are preferred, then the nearest.
 */
export function planTransfers({ rows, medicines, facilities }) {
  const facilityById = new Map(facilities.map((f) => [f.id, f]));
  const transfers = [];
  const unmet = [];

  for (const med of medicines) {
    const medRows = rows.filter((r) => r.medicineId === med.id);
    const recipients = medRows
      .filter((r) => r.stockoutDay !== null && r.stockoutDay <= med.leadTimeDays)
      .sort((a, b) => a.stockoutDay - b.stockoutDay);
    if (recipients.length === 0) continue;
    const recipientKeys = new Set(recipients.map((r) => r.key));

    const donors = medRows
      .filter((r) => !recipientKeys.has(r.key))
      .map((row) => {
        const wasteByBatch = new Map(row.waste.map((w) => [w.batchId, Math.floor(w.qty)]));
        return {
          row,
          surplusBudget: Math.max(0, row.stock - row.wasteUnits - row.targetStock),
          lots: row.batches
            .map((b) => ({ ...b, left: b.qty, wasteLeft: wasteByBatch.get(b.id) ?? 0 }))
            .sort((a, b) => a.expiryDay - b.expiryDay),
        };
      });

    for (const rec of recipients) {
      const usableStock = rec.stock - rec.wasteUnits;
      let need = Math.max(0, rec.targetStock - usableStock);
      const accepted = [];
      const recFacility = facilityById.get(rec.facilityId);

      const candidates = donors
        .map((d) => {
          const km = distanceKm(facilityById.get(d.row.facilityId), recFacility);
          const eta = transitDays(km);
          const arrival = Math.ceil(eta);
          const shippableWaste = d.lots.reduce(
            (s, l) => s + (l.expiryDay - arrival >= CONFIG.MIN_SHELF_LIFE_DAYS ? Math.min(l.left, l.wasteLeft) : 0),
            0,
          );
          return { d, km, eta, arrival, shippableWaste };
        })
        .filter(
          ({ d, km, arrival, shippableWaste }) =>
            d.surplusBudget + shippableWaste >= CONFIG.MIN_TRANSFER_UNITS &&
            km <= CONFIG.MAX_TRANSFER_KM &&
            arrival < rec.stockoutDay,
        )
        .sort((x, y) => {
          const xw = x.shippableWaste > 0 ? 0 : 1;
          const yw = y.shippableWaste > 0 ? 0 : 1;
          return xw - yw || x.km - y.km;
        });

      for (const { d, km, eta, arrival } of candidates) {
        if (need <= 0 || (need < CONFIG.MIN_TRANSFER_UNITS && accepted.length > 0)) break;
        const lines = [];
        let sent = 0;
        let wasteAvoided = 0;
        for (const lot of d.lots) {
          const lotCap = Math.min(lot.left, lot.wasteLeft + d.surplusBudget);
          if (need <= 0 || lotCap <= 0) continue;
          if (lot.expiryDay - arrival < CONFIG.MIN_SHELF_LIFE_DAYS) continue;
          const hi = Math.min(need, lotCap, CONFIG.MAX_TRANSFER_UNITS - sent);
          if (hi <= 0) continue;
          const candidate = { id: `${lot.id}>${rec.facilityId}`, expiryDay: lot.expiryDay, arriveDay: arrival };
          const qty = maxUsableQty(rec, accepted, candidate, hi);
          if (qty <= 0) continue;
          accepted.push({ ...candidate, qty });
          lines.push({ batchId: lot.id, qty, expiryDay: lot.expiryDay });
          const saved = Math.min(qty, lot.wasteLeft);
          wasteAvoided += saved;
          lot.wasteLeft -= saved;
          d.surplusBudget -= qty - saved;
          lot.left -= qty;
          need -= qty;
          sent += qty;
        }
        if (lines.length > 0) {
          transfers.push({
            id: `T-${transfers.length + 1}`,
            medicineId: med.id,
            fromFacilityId: d.row.facilityId,
            toFacilityId: rec.facilityId,
            qty: sent,
            distanceKm: km,
            etaDays: eta,
            arrivalDay: arrival,
            lines,
            wasteAvoided,
          });
        }
      }
      if (need >= CONFIG.MIN_TRANSFER_UNITS || (need > 0 && accepted.length === 0)) {
        unmet.push({
          facilityId: rec.facilityId,
          medicineId: med.id,
          shortfall: need,
          reason: 'No donor within range has spare, usable stock - procure externally.',
        });
      }
    }
  }
  return { transfers, unmet };
}
