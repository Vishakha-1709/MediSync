import { CONFIG } from './config.js';

export const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

export function stdDev(a) {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Ordinary least squares slope of y against 0..n-1 (units per day). */
export function olsSlope(y) {
  const n = y.length;
  const xm = (n - 1) / 2;
  const ym = mean(y);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    num += (i - xm) * (y[i] - ym);
    den += (i - xm) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

/**
 * Explainable demand forecast: exponentially-weighted level + a damped linear trend.
 * Returns the expected daily demand for the coming week plus the evidence used to
 * justify it (recent change %, volatility, confidence), so every number can be explained.
 *
 * @param {number[]} history daily consumption, oldest first (>= 7 values)
 */
export function forecastDemand(history, params = CONFIG.FORECAST) {
  if (!Array.isArray(history) || history.length < 7 || !history.every((v) => Number.isFinite(v) && v >= 0)) {
    throw new RangeError('history must contain at least 7 non-negative numbers');
  }
  const { alpha, horizonDays, damping } = params;
  let level = history[0];
  for (let i = 1; i < history.length; i += 1) level = alpha * history[i] + (1 - alpha) * level;

  const slope = olsSlope(history);
  const trendAdjustment = clamp(damping * slope * horizonDays, -0.5 * level, 0.5 * level);
  const rate = Math.max(0, level + trendAdjustment);

  const half = Math.min(14, Math.floor(history.length / 2));
  const recent = mean(history.slice(-half));
  const prior = mean(history.slice(-2 * half, -half));
  const changePct = prior > 0 ? ((recent - prior) / prior) * 100 : 0;

  const sigma = stdDev(history);
  const avg = mean(history);
  const cv = avg > 0 ? sigma / avg : 0;
  const confidence = cv < 0.5 ? 'high' : cv < 1.2 ? 'medium' : 'low';

  return { rate, level, slope, changePct, sigma, cv, confidence };
}
