/**
 * Central, documented tuning knobs. Every threshold used by the engine lives
 * here so judges (and pharmacists) can see and challenge the assumptions.
 */
export const CONFIG = Object.freeze({
  /** Fixed "today" so the simulated demo is fully reproducible. */
  SIM_TODAY: '2026-12-07',
  /** Forecast / simulation horizon in days. */
  HORIZON_DAYS: 180,
  /** Extra days of stock held beyond lead time (review cycle). */
  REVIEW_DAYS: 7,
  /** z-score for ~95% service level when sizing safety stock. */
  SERVICE_Z: 1.65,
  /** Transfers longer than this (road km) are not proposed. */
  MAX_TRANSFER_KM: 150,
  /** Average loaded-truck speed and usable driving hours per day. */
  AVG_SPEED_KMH: 40,
  DRIVING_HOURS_PER_DAY: 8,
  /** Fixed dispatch/paperwork time in days. */
  DISPATCH_DAYS: 0.5,
  /** Received stock must have at least this much shelf life left. */
  MIN_SHELF_LIFE_DAYS: 14,
  /** Do not propose trivially small transfers; procurement rounds those up instead. */
  MIN_TRANSFER_UNITS: 5,
  /** Max units moved on one donor -> recipient lane (vehicle / cold-chain cap). */
  MAX_TRANSFER_UNITS: 500,
  /** Road distance is this much longer than straight-line distance. */
  ROAD_FACTOR: 1.3,
  /** Batches expiring within this many days are shown in the expiry view. */
  EXPIRY_WATCH_DAYS: 60,
  /** Forecast model parameters. */
  FORECAST: Object.freeze({ alpha: 0.25, horizonDays: 7, damping: 0.5 }),
});

export const RISK_LEVELS = Object.freeze(['critical', 'high', 'medium', 'low']);
