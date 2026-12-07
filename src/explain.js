import { addDays } from './dates.js';

const fmt = (n, d = 1) => Number(n).toFixed(d);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Turn the numbers behind one facility/medicine pair into a plain-language explanation:
 * WHY it may run out, WHO is affected and WHICH action reduces the risk.
 * Every sentence is generated from computed evidence - nothing is invented.
 */
export function explainRow(row, plan) {
  const med = plan.medicineById.get(row.medicineId);
  const fac = plan.facilityById.get(row.facilityId);
  const lead = med.leadTimeDays;
  const f = row.forecast;

  const why = [];
  const trend =
    Math.abs(f.changePct) >= 10
      ? ` Demand is ${f.changePct > 0 ? 'up' : 'down'} ${fmt(Math.abs(f.changePct), 0)}% versus the previous fortnight.`
      : '';
  why.push(`Forecast demand is ${fmt(row.rate)} ${med.unit}/day.${trend}`);
  why.push(
    `${row.stock} ${med.unit} on hand covers about ${fmt(row.coverDays, 0)} days at that rate` +
      (row.stockoutDay !== null
        ? `, and the day-by-day simulation shows stock running out in ${fmt(row.stockoutDay)} days (${addDays(plan.today, row.stockoutDay)}).`
        : ' and the simulation shows no stock-out within 180 days.'),
  );
  if (row.stockoutDay !== null) {
    const gap = lead - row.stockoutDay;
    why.push(
      gap > 0
        ? `A new order takes ${lead} days to arrive, so there would be a gap of about ${fmt(gap)} days without stock.`
        : `A new order arrives in ${lead} days, which is before the projected stock-out - ordering now is enough.`,
    );
  }
  if (row.wasteUnits > 0) {
    why.push(`${row.wasteUnits} ${med.unit} will expire before they can be used, so usable stock is lower than it looks.`);
  }
  why.push(
    `Forecast confidence is ${f.confidence} (daily demand varies by ${fmt(f.cv * 100, 0)}% around its average).`,
  );

  const affected = plan.rows
    .filter((r) => r.medicineId === row.medicineId && (r.risk === 'critical' || r.risk === 'high' || r.risk === 'medium'))
    .map((r) => `${plan.facilityById.get(r.facilityId).name}: ${r.risk} risk (${r.stockoutDay === null ? 'n/a' : fmt(r.stockoutDay) + ' days'})`);

  const actions = [];
  for (const t of plan.transfers.filter((x) => x.toFacilityId === row.facilityId && x.medicineId === row.medicineId)) {
    const from = plan.facilityById.get(t.fromFacilityId).name;
    actions.push(
      `Approve ${t.id}: move ${t.qty} ${med.unit} from ${from} (${t.distanceKm} km, arrives in ~${t.etaDays} days).` +
        (t.wasteAvoided > 0 ? ` ${t.wasteAvoided} of those would otherwise expire.` : ''),
    );
  }
  for (const t of plan.transfers.filter((x) => x.fromFacilityId === row.facilityId && x.medicineId === row.medicineId)) {
    const to = plan.facilityById.get(t.toFacilityId).name;
    actions.push(`${t.id}: this facility is the donor, sending ${t.qty} ${med.unit} to ${to}.`);
  }
  const order = plan.orders.find((o) => o.facilityId === row.facilityId && o.medicineId === row.medicineId);
  if (order) {
    actions.push(
      order.urgency === 'expedite'
        ? `Expedite a purchase of ${order.qty} ${med.unit}: standard delivery would arrive after the projected stock-out.`
        : `Order ${order.qty} ${med.unit} (${plural(order.packs, 'pack')}) ${order.orderByDay <= 1 ? 'now' : `by ${addDays(plan.today, order.orderByDay)}`}.`,
    );
  }
  if (actions.length === 0) actions.push('No action needed - stock comfortably covers lead time plus the review period.');

  const outcome =
    row.after.stockoutDay === null
      ? 'After the plan: no stock-out expected within 180 days.'
      : `After the plan: first stock-out moves from ${row.stockoutDay === null ? 'none' : fmt(row.stockoutDay) + ' days'} to ${fmt(row.after.stockoutDay)} days.`;

  return {
    headline: `${med.name} at ${fac.name}: ${row.risk} risk`,
    why,
    affected,
    actions,
    outcome,
  };
}

/** One-paragraph executive summary of the whole plan. */
export function summarizePlan(plan) {
  const k = plan.kpis;
  const parts = [
    `${plural(k.atRiskCount, 'facility-medicine pair')} ${k.atRiskCount === 1 ? 'is' : 'are'} likely to run out before a new order could arrive.`,
    `${plural(k.transfers, 'transfer')} proposed; ${k.averted} of the ${k.atRiskCount} at-risk pairs are covered once approved.`,
  ];
  if (k.wasteUnitsSaved > 0) parts.push(`${k.wasteUnitsSaved} units that would have expired are put to use.`);
  if (k.unmet > 0) parts.push(`${plural(k.unmet, 'shortfall')} cannot be solved by transfers and need external procurement.`);
  return parts.join(' ');
}
