import { svg } from './dom.js';

const W = 640;
const H = 280;
const M = { top: 20, right: 110, bottom: 40, left: 52 };

/**
 * Accessible stock projection chart (inline SVG). Colour is never the only cue:
 * the two lines differ in dash pattern and are labelled directly.
 */
export function stockChart({ row, leadTimeDays, days = 45, titleId, descId }) {
  const before = row.trajectory.slice(0, days + 1);
  const after = row.after.trajectory.slice(0, days + 1);
  const lastDay = Math.max(0, before.length - 1);
  const yMax = Math.max(1, ...before, ...after, row.targetStock);
  const x = (d) => M.left + (d / days) * (W - M.left - M.right);
  const y = (v) => H - M.bottom - (v / yMax) * (H - M.top - M.bottom);
  const path = (series) => series.map((v, d) => `${d === 0 ? 'M' : 'L'}${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(' ');

  const ticksX = Array.from({ length: Math.floor(days / 5) + 1 }, (_, i) => i * 5);
  const ticksY = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * yMax));
  const yB = y(before[lastDay]);
  const yA = y(after[lastDay]);
  const tooClose = Math.abs(yB - yA) < 14;
  const beforeY = tooClose ? (yB >= yA ? yB + 10 : yB - 4) : yB + 4;
  const afterY = tooClose ? (yB >= yA ? yA - 4 : yA + 10) : yA + 4;

  const children = [
    svg('title', { id: titleId }, 'Projected stock over the next 45 days'),
    svg('desc', { id: descId }, `Stock before the plan reaches zero ${row.stockoutDay === null ? 'never within the window' : `after ${row.stockoutDay.toFixed(1)} days`}. After the plan it reaches zero ${row.after.stockoutDay === null ? 'never within the window' : `after ${row.after.stockoutDay.toFixed(1)} days`}. Replenishment lead time is ${leadTimeDays} days.`),
    ...ticksY.map((v) => svg('line', { x1: M.left, x2: W - M.right, y1: y(v), y2: y(v), stroke: '#d5dde8', 'stroke-width': 1 })),
    ...ticksY.map((v) => svg('text', { x: M.left - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }, String(v))),
    ...ticksX.map((d) => svg('text', { x: x(d), y: H - M.bottom + 18, 'text-anchor': 'middle', class: 'tick' }, String(d))),
    svg('text', { x: (M.left + W - M.right) / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }, 'Days from today'),
    svg('text', { x: 14, y: M.top + 4, class: 'axis' }, 'Units'),
    ...(leadTimeDays <= days
      ? [
          svg('line', { x1: x(leadTimeDays), x2: x(leadTimeDays), y1: M.top, y2: H - M.bottom, stroke: '#52606d', 'stroke-width': 2, 'stroke-dasharray': '2 4' }),
          svg('text', { x: x(leadTimeDays) + 5, y: M.top + 10, class: 'axis' }, `Order arrives (day ${leadTimeDays})`),
        ]
      : []),
    svg('path', { d: path(before), fill: 'none', stroke: '#b42318', 'stroke-width': 3 }),
    svg('path', { d: path(after), fill: 'none', stroke: '#0b6e4f', 'stroke-width': 3, 'stroke-dasharray': '8 5' }),
    svg('text', { x: x(lastDay) + 6, y: beforeY, class: 'lbl-before' }, 'Before plan'),
    svg('text', { x: x(lastDay) + 6, y: afterY, class: 'lbl-after' }, 'After plan'),
  ];
  return svg(
    'svg',
    { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `${titleId} ${descId}`, focusable: 'false', preserveAspectRatio: 'xMidYMid meet' },
    ...children,
  );
}
