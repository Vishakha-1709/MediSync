import { CONFIG } from './config.js';

/**
 * Purchase recommendations from the *post-transfer* position:
 * order-up-to level = forecast demand over (lead time + review period) + safety stock.
 * Quantities round up to pack size. Urgency compares projected stock-out with lead time.
 */
export function planProcurement({ rows, medicineById }) {
  const orders = [];
  for (const row of rows) {
    const med = medicineById.get(row.medicineId);
    const horizon = med.leadTimeDays + CONFIG.REVIEW_DAYS;
    const wasteInWindow = row.after.waste
      .filter((w) => w.expiryDay <= horizon)
      .reduce((s, w) => s + w.qty, 0);
    const usable = row.after.stock - wasteInWindow;
    const gap = row.targetStock - usable;
    if (gap <= 0) continue;
    const packs = Math.ceil(gap / med.packSize);
    const qty = packs * med.packSize;
    const so = row.after.stockoutDay;
    const orderByDay = so === null ? 0 : Math.max(0, Math.floor(so - med.leadTimeDays));
    let urgency = 'scheduled';
    if (so !== null && so < med.leadTimeDays) urgency = 'expedite';
    else if (orderByDay <= 2) urgency = 'order-now';
    orders.push({
      facilityId: row.facilityId,
      medicineId: row.medicineId,
      qty,
      packs,
      orderByDay,
      urgency,
      cost: qty * med.unitCost,
      leadTimeDays: med.leadTimeDays,
      projectedStockoutDay: so,
    });
  }
  const rank = { expedite: 0, 'order-now': 1, scheduled: 2 };
  return orders.sort((a, b) => rank[a.urgency] - rank[b.urgency] || a.orderByDay - b.orderByDay);
}
