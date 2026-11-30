/** Integer-cent arithmetic. Floats never touch a rule. */

export function toCents(d: number | null | undefined): number {
  if (d === null || d === undefined || Number.isNaN(d)) return 0;
  return Math.round(d * 100);
}

export function toDollars(c: number): number {
  return Math.round(c) / 100;
}

/** Round half away from zero to the nearest cent, for a value already in cents (may be fractional). */
export function roundCents(c: number): number {
  return Math.sign(c) * Math.round(Math.abs(c));
}

/** cents * rate (e.g. 0.04, 1.5), rounded to a cent. */
export function mulCents(cents: number, rate: number): number {
  return roundCents(cents * rate);
}

export function fmt(d: number | null | undefined): string {
  if (d === null || d === undefined) return "n/a";
  const neg = d < 0;
  const s = Math.abs(d).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${neg ? "-" : ""}$${s}`;
}
