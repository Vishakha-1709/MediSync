const MS_PER_DAY = 86_400_000;

/** Parse a strict YYYY-MM-DD string as a UTC date. Throws RangeError if invalid. */
export function parseISODate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
  if (!m) throw new RangeError(`Invalid ISO date: ${iso}`);
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (date.toISOString().slice(0, 10) !== iso) throw new RangeError(`Invalid calendar date: ${iso}`);
  return date;
}

export function addDays(iso, days) {
  return new Date(parseISODate(iso).getTime() + Math.round(days) * MS_PER_DAY).toISOString().slice(0, 10);
}

export function daysBetween(fromIso, toIso) {
  return Math.round((parseISODate(toIso) - parseISODate(fromIso)) / MS_PER_DAY);
}

export function formatShort(iso) {
  return parseISODate(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
