import type { ISODate } from "./types.js";

/** Easter Sunday (Gregorian), anonymous algorithm. */
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=March, 4=April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function nthWeekday(year: number, month: number, weekday: number, n: number): Date {
  // month 0-based, weekday 0=Sun..6=Sat
  const first = new Date(Date.UTC(year, month, 1));
  const offset = (weekday - first.getUTCDay() + 7) % 7;
  return new Date(Date.UTC(year, month, 1 + offset + (n - 1) * 7));
}

function iso(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export interface Holiday {
  date: ISODate;
  name: string;
}

/** The nine Ontario public holidays under the ESA for a year. */
export function ontarioPublicHolidays(year: number): Holiday[] {
  const e = easter(year);
  const goodFriday = new Date(e.getTime() - 2 * 86400000);
  // Victoria Day: the Monday before May 25 (i.e. last Monday on or before May 24)
  const may24 = new Date(Date.UTC(year, 4, 24));
  const victoria = new Date(may24.getTime() - ((may24.getUTCDay() + 6) % 7) * 86400000);
  return [
    { date: `${year}-01-01`, name: "New Year's Day" },
    { date: iso(nthWeekday(year, 1, 1, 3)), name: "Family Day" },
    { date: iso(goodFriday), name: "Good Friday" },
    { date: iso(victoria), name: "Victoria Day" },
    { date: `${year}-07-01`, name: "Canada Day" },
    { date: iso(nthWeekday(year, 8, 1, 1)), name: "Labour Day" },
    { date: iso(nthWeekday(year, 9, 1, 2)), name: "Thanksgiving Day" },
    { date: `${year}-12-25`, name: "Christmas Day" },
    { date: `${year}-12-26`, name: "Boxing Day" },
  ];
}

export function holidaysInRange(start: ISODate, end: ISODate): Holiday[] {
  const y0 = Number(start.slice(0, 4));
  const y1 = Number(end.slice(0, 4));
  const out: Holiday[] = [];
  for (let y = y0; y <= y1; y++) {
    for (const h of ontarioPublicHolidays(y)) if (h.date >= start && h.date <= end) out.push(h);
  }
  return out;
}
