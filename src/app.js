import { stockChart } from './chart.js';
import { CONFIG } from './config.js';
import { buildSampleDataset } from './data.js';
import { addDays, formatShort } from './dates.js';
import { h } from './dom.js';
import { analyze } from './engine.js';
import { explainRow, summarizePlan } from './explain.js';
import { verifyTransfer } from './verify.js';

const RISK_LABEL = { critical: '▲ Critical', high: '◆ High', medium: '● Medium', low: '✓ Low' };
const dataset = buildSampleDataset();
const state = {
  surgePct: 0,
  surgeMedicine: '',
  medicineFilter: '',
  riskFilter: '',
  selectedKey: null,
  decisions: new Map(),
  audit: [],
  plan: null,
};

const $ = (id) => document.getElementById(id);
const num = (n, d = 0) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
const day = (d) => formatShort(addDays(state.plan.today, d));
const inr = (n) => `₹${num(n)}`;

function announce(message) {
  $('status').textContent = '';
  requestAnimationFrame(() => {
    $('status').textContent = message;
  });
}

const badge = (risk) => h('span', { class: `badge risk-${risk}` }, RISK_LABEL[risk]);
const facName = (id) => state.plan.facilityById.get(id).name;
const medName = (id) => state.plan.medicineById.get(id).name;
const unitOf = (id) => state.plan.medicineById.get(id).unit;

function table({ caption, headers, rows }) {
  return h(
    'div',
    { class: 'table-wrap', role: 'region', 'aria-label': `${caption} (scrollable)`, tabindex: '0' },
    h(
      'table',
      null,
      h('caption', null, caption),
      h('thead', null, h('tr', null, headers.map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, rows),
    ),
  );
}

/* ---------- Sections ---------- */

function renderKpis() {
  const k = state.plan.kpis;
  const cards = [
    ['At-risk pairs', k.atRiskCount, `${k.criticalCount} critical - will stock out before an order can arrive`],
    ['Stock-outs prevented', `${k.averted} of ${k.atRiskCount}`, 'once proposed transfers are approved'],
    ['Units saved from expiry', k.wasteUnitsSaved, `of ${k.wasteUnits} projected to expire (${inr(k.wasteValueSaved)} of ${inr(k.wasteValue)})`],
    ['Purchase plan', inr(k.orderCost), `${k.orders} orders after transfers are counted`],
  ];
  $('kpis').replaceChildren(
    ...cards.map(([label, value, note]) =>
      h('li', { class: 'kpi' }, h('span', { class: 'kpi-label' }, label), h('strong', { class: 'kpi-value' }, String(value)), h('span', { class: 'kpi-note' }, note)),
    ),
  );
  $('summary').textContent = summarizePlan(state.plan);
}

function renderRisk() {
  const { rows } = state.plan;
  const shown = rows.filter((r) => (!state.medicineFilter || r.medicineId === state.medicineFilter) && (!state.riskFilter || r.risk === state.riskFilter));
  const body = shown.map((r) =>
    h(
      'tr',
      { 'aria-current': r.key === state.selectedKey ? 'true' : false },
      h('th', { scope: 'row' }, facName(r.facilityId)),
      h('td', null, medName(r.medicineId)),
      h('td', { class: 'num' }, `${r.stock} ${unitOf(r.medicineId)}`),
      h('td', { class: 'num' }, `${num(r.rate, 1)}/day`),
      h('td', { class: 'num' }, r.stockoutDay === null ? 'None in 180 days' : `${num(r.stockoutDay, 1)} days (${day(r.stockoutDay)})`),
      h('td', null, badge(r.risk)),
      h('td', null, r.forecast.confidence),
      h(
        'td',
        null,
        h('button', { type: 'button', class: 'btn btn-small', 'aria-label': `Explain ${medName(r.medicineId)} at ${facName(r.facilityId)}`, onclick: () => selectRow(r.key, true) }, 'Explain'),
      ),
    ),
  );
  $('risk-table').replaceChildren(
    shown.length
      ? table({ caption: `Stock-out predictions, most urgent first (${shown.length} shown)`, headers: ['Facility', 'Medicine', 'On hand', 'Forecast demand', 'Runs out in', 'Risk', 'Forecast confidence', 'Details'], rows: body })
      : h('p', { class: 'empty' }, 'No pairs match these filters.'),
  );
}

function renderExplain() {
  const row = state.plan.rows.find((r) => r.key === state.selectedKey) ?? state.plan.rows[0];
  state.selectedKey = row.key;
  const ex = explainRow(row, state.plan);
  const med = state.plan.medicineById.get(row.medicineId);
  const sample = [0, 3, 6, 9, 12, 15, 20, 25, 30, 35, 40, 45].map((d) =>
    h('tr', null, h('th', { scope: 'row' }, String(d)), h('td', { class: 'num' }, num(row.trajectory[d])), h('td', { class: 'num' }, num(row.after.trajectory[d]))),
  );
  $('explain').replaceChildren(
    h('h3', { id: 'explain-title', tabindex: '-1' }, ex.headline),
    h('div', { class: 'grid-2' },
      h('div', null,
        h('h4', null, 'Why this may happen'),
        h('ul', null, ex.why.map((t) => h('li', null, t))),
        h('h4', null, 'Facilities affected'),
        h('ul', null, ex.affected.length ? ex.affected.map((t) => h('li', null, t)) : h('li', null, 'No other facility is at elevated risk for this medicine.')),
        h('h4', null, 'Recommended action'),
        h('ul', null, ex.actions.map((t) => h('li', null, t))),
        h('p', { class: 'outcome' }, ex.outcome),
      ),
      h('figure', null,
        stockChart({ row, leadTimeDays: med.leadTimeDays, titleId: 'chart-title', descId: 'chart-desc' }),
        h('figcaption', null, 'Solid line: projected stock without action. Dashed line: with the proposed transfers.'),
        h('details', null,
          h('summary', null, 'View chart data as a table'),
          table({ caption: 'Projected units on hand', headers: ['Day', 'Before plan', 'After plan'], rows: sample }),
        ),
      ),
    ),
  );
}

function renderExpiry() {
  const items = state.plan.expiryItems.filter((i) => i.expiryDay <= CONFIG.EXPIRY_WATCH_DAYS);
  if (!items.length) {
    $('expiry').replaceChildren(h('p', { class: 'empty' }, `No stock is projected to expire unused within ${CONFIG.EXPIRY_WATCH_DAYS} days.`));
    return;
  }
  const rows = items.map((i) => {
    let action;
    if (i.residualQty === 0) action = `Fully rebalanced by ${i.transferIds.join(', ')}.`;
    else if (i.coveredQty > 0) action = `${i.coveredQty} covered by ${i.transferIds.join(', ')}; for the other ${i.residualQty}: ${i.expiryDay <= 14 ? 'return to the district store or use in outreach camps now' : 'dispense first (FEFO) and re-check weekly'}.`;
    else action = i.expiryDay <= 14 ? 'Escalate now: no recipient can use it in time - return to the district store or use in outreach camps.' : 'Dispense this batch first (FEFO); no recipient needs it, so re-check weekly.';
    return h('tr', null,
      h('th', { scope: 'row' }, facName(i.facilityId)),
      h('td', null, `${medName(i.medicineId)} (batch ${i.batchId})`),
      h('td', { class: 'num' }, `${i.qty} ${unitOf(i.medicineId)}`),
      h('td', null, `${day(i.expiryDay)} (in ${i.expiryDay} days)`),
      h('td', { class: 'num' }, inr(i.value)),
      h('td', null, action),
    );
  });
  $('expiry').replaceChildren(table({ caption: `Units projected to expire unused within ${CONFIG.EXPIRY_WATCH_DAYS} days, soonest first`, headers: ['Facility', 'Medicine and batch', 'Wasted if no action', 'Expires', 'Value', 'Recommended action'], rows }));
}

function decide(id, decision) {
  if (decision === null) state.decisions.delete(id);
  else state.decisions.set(id, decision);
  const label = { approved: 'approved', rejected: 'rejected' }[decision] ?? 'reset to pending';
  state.audit.unshift(`${new Date().toLocaleTimeString('en-IN')} - ${id} ${label} by pharmacy in-charge (demo)`);
  renderTransfers();
  renderAudit();
  $(`heading-${id}`)?.focus();
  announce(`Transfer ${id} ${label}.`);
}

function renderTransfers() {
  const { transfers, unmet } = state.plan;
  const cards = transfers.map((t) => {
    const status = state.decisions.get(t.id) ?? 'pending';
    const checks = verifyTransfer(t, state.plan);
    return h('li', { class: `transfer status-${status}` },
      h('h3', { id: `heading-${t.id}`, tabindex: '-1' }, `${t.id}: ${t.qty} ${unitOf(t.medicineId)} of ${medName(t.medicineId)}`),
      h('p', { class: 'route' }, `${facName(t.fromFacilityId)} → ${facName(t.toFacilityId)} · ${t.distanceKm} km · arrives in ~${t.etaDays} days`),
      h('p', null, `Batches: ${t.lines.map((l) => `${l.batchId} (${l.qty}, expires ${day(l.expiryDay)})`).join('; ')}. ${t.wasteAvoided} units would otherwise expire.`),
      h('ul', { class: 'checks', 'aria-label': 'Safety checks' }, checks.map((c) => h('li', null, h('span', { class: c.pass ? 'pass' : 'fail' }, c.pass ? '✓ Pass' : '✕ Fail'), ` ${c.label}: ${c.detail}`))),
      h('p', { class: 'status-line' }, h('strong', null, 'Status: '), status === 'pending' ? 'Awaiting approval by authorised personnel' : status === 'approved' ? 'Approved - ready for dispatch' : 'Rejected'),
      h('div', { class: 'actions' },
        status === 'pending'
          ? [
              h('button', { type: 'button', class: 'btn', onclick: () => decide(t.id, 'approved') }, `Approve ${t.id}`),
              h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => decide(t.id, 'rejected') }, `Reject ${t.id}`),
            ]
          : h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => decide(t.id, null) }, `Undo decision for ${t.id}`),
      ),
    );
  });
  $('transfers').replaceChildren(
    transfers.length ? h('ol', { class: 'cards' }, cards) : h('p', { class: 'empty' }, 'No transfers needed in this scenario.'),
    ...(unmet.length ? [h('div', { class: 'warn', role: 'note' }, h('strong', null, 'Not solvable by transfers: '), unmet.map((u) => `${medName(u.medicineId)} at ${facName(u.facilityId)} (short ${u.shortfall}). `))] : []),
  );
}

function renderProcurement() {
  const { orders } = state.plan;
  const label = { expedite: '▲ Expedite', 'order-now': '◆ Order now', scheduled: '● Scheduled' };
  $('procurement').replaceChildren(
    orders.length
      ? table({
          caption: 'Recommended purchases after transfers, most urgent first',
          headers: ['Facility', 'Medicine', 'Order', 'Packs', 'Place order by', 'Lead time', 'Estimated cost', 'Urgency'],
          rows: orders.map((o) =>
            h('tr', null,
              h('th', { scope: 'row' }, facName(o.facilityId)),
              h('td', null, medName(o.medicineId)),
              h('td', { class: 'num' }, `${o.qty} ${unitOf(o.medicineId)}`),
              h('td', { class: 'num' }, String(o.packs)),
              h('td', null, o.orderByDay <= 1 ? 'Today' : day(o.orderByDay)),
              h('td', { class: 'num' }, `${o.leadTimeDays} days`),
              h('td', { class: 'num' }, inr(o.cost)),
              h('td', null, label[o.urgency]),
            ),
          ),
        })
      : h('p', { class: 'empty' }, 'No purchases needed.'),
  );
}

function renderAudit() {
  $('audit').replaceChildren(...(state.audit.length ? state.audit.slice(0, 8).map((e) => h('li', null, e)) : [h('li', null, 'No decisions yet.')]));
}

/* ---------- Wiring ---------- */

function selectRow(key, moveFocus) {
  state.selectedKey = key;
  renderRisk();
  renderExplain();
  if (moveFocus) {
    const target = $('explain-title');
    target.focus();
    target.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}

function recompute() {
  if (state.decisions.size > 0) {
    state.audit.unshift(`${new Date().toLocaleTimeString('en-IN')} - Scenario changed; previous transfer decisions reset for review`);
  }
  state.plan = analyze(dataset, { surgePct: state.surgePct, medicineId: state.surgeMedicine || null });
  state.decisions.clear();
  renderKpis();
  renderRisk();
  renderExplain();
  renderExpiry();
  renderTransfers();
  renderProcurement();
  renderAudit();
}

function fillSelect(id, options) {
  $(id).replaceChildren(...options.map(([value, text]) => h('option', { value }, text)));
}

function init() {
  const meds = dataset.medicines.map((m) => [m.id, m.name]);
  fillSelect('surge-medicine', [['', 'All medicines'], ...meds]);
  fillSelect('filter-medicine', [['', 'All medicines'], ...meds]);
  fillSelect('filter-risk', [['', 'All risk levels'], ['critical', 'Critical'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]);
  $('today').textContent = formatShort(CONFIG.SIM_TODAY);

  $('surge').addEventListener('input', (e) => {
    $('surge-out').textContent = `+${e.target.value}%`;
  });
  $('surge').addEventListener('change', (e) => {
    state.surgePct = Number(e.target.value);
    recompute();
    announce(`Scenario updated: demand surge ${state.surgePct} percent. ${state.plan.kpis.atRiskCount} pairs at risk.`);
  });
  $('surge-medicine').addEventListener('change', (e) => {
    state.surgeMedicine = e.target.value;
    recompute();
  });
  $('filter-medicine').addEventListener('change', (e) => {
    state.medicineFilter = e.target.value;
    renderRisk();
  });
  $('filter-risk').addEventListener('change', (e) => {
    state.riskFilter = e.target.value;
    renderRisk();
  });
  recompute();
}

init();
