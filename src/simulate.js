import { CONFIG } from './config.js';

/**
 * Day-by-day First-Expired-First-Out (FEFO) inventory simulation.
 * A lot with expiryDay = e can serve demand during days 0..e-1; whatever is left is wasted.
 *
 * @param {{id:string, qty:number, expiryDay:number}[]} batches stock on hand today
 * @param {number} ratePerDay forecast daily demand
 * @param {{id:string, qty:number, expiryDay:number, arriveDay:number}[]} inbound later arrivals
 * @returns {{stockoutDay:number|null, waste:{batchId:string, qty:number, expiryDay:number}[], trajectory:number[]}}
 */
export function simulateInventory({ batches, ratePerDay, inbound = [], horizonDays = CONFIG.HORIZON_DAYS }) {
  const lots = batches.filter((b) => b.qty > 0).map((b) => ({ ...b, remaining: b.qty }));
  const pending = inbound
    .filter((b) => b.qty > 0)
    .map((b) => ({ ...b, remaining: b.qty }))
    .sort((a, b) => a.arriveDay - b.arriveDay);
  const waste = [];
  const total = () => lots.reduce((s, l) => s + l.remaining, 0);
  const trajectory = [total()];
  let stockoutDay = null;

  for (let day = 1; day <= horizonDays; day += 1) {
    const start = day - 1;
    while (pending.length && pending[0].arriveDay <= start) lots.push(pending.shift());
    for (const lot of lots) {
      if (lot.remaining > 1e-6 && lot.expiryDay <= start) {
        waste.push({ batchId: lot.id, qty: lot.remaining, expiryDay: lot.expiryDay });
        lot.remaining = 0;
      }
    }
    lots.sort((a, b) => a.expiryDay - b.expiryDay);
    let demand = ratePerDay;
    for (const lot of lots) {
      if (demand <= 1e-9) break;
      const take = Math.min(lot.remaining, demand);
      lot.remaining -= take;
      demand -= take;
    }
    if (demand > 1e-9 && stockoutDay === null && ratePerDay > 0) {
      stockoutDay = start + (ratePerDay - demand) / ratePerDay;
    }
    trajectory.push(total());
  }
  return { stockoutDay, waste, trajectory };
}

/** Risk band relative to how long a replenishment order takes to arrive. */
export function classifyRisk(stockoutDay, leadTimeDays) {
  if (stockoutDay === null) return 'low';
  if (stockoutDay <= Math.max(3, 0.6 * leadTimeDays)) return 'critical';
  if (stockoutDay <= leadTimeDays) return 'high';
  if (stockoutDay <= 2 * leadTimeDays) return 'medium';
  return 'low';
}
