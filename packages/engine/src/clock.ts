/**
 * Work clock: a worker's own log of shifts, checked against the Ontario ESA hours rules.
 *
 * Pure functions over a log the person keeps on their own phone. Times are epoch milliseconds;
 * dates and work weeks are counted in Ontario time (America/Toronto), so a daylight saving night
 * is 23 or 25 hours long, as it really is.
 *
 * Wording rule: information, never advice. A finding says what the log shows and what the Act
 * says, with the section. A worker's own log is their notes, not proof, and nothing here calls it evidence.
 */
import type { ISODate } from "./types.js";
import { staleness, isVerified, type RulePack, type RuleBase } from "./rules.js";

export const ONTARIO_TZ = "America/Toronto";
const MIN = 60_000;
const HOUR = 3_600_000;

export interface ClockBreak { start: number; end: number | null }
export interface ClockShift {
  id: string;
  start: number;
  /** null while the shift is still going. */
  end: number | null;
  breaks: ClockBreak[];
  /** ESA s.18(2): on call and called in when not otherwise expected to work. */
  onCallCalledIn?: boolean | null;
  /** ESA s.21.2: told to come in, then worked under 3 hours while available to stay longer. */
  sentHomeEarly?: boolean | null;
  /** ESA s.21.2(2): no work because of fire, lightning, power failure, storms or similar. */
  beyondControl?: boolean | null;
}
export interface ClockSettings {
  /** Confirmed: an employee (not a contractor) of an Ontario employer covered by the ESA (not federally regulated). */
  employee?: boolean | null;
  /** An id from the pack's hours_exemptions.roles, or null for none. */
  role?: string | null;
  /** 0 = Sunday. The employer's work week; Sunday to Saturday if none was set (ESA s.1(1)). */
  weekStartsOn?: number | null;
  /** Regular hourly rate in dollars, only used to show amounts. */
  rate?: number | null;
  /** ESA s.21.2 applies to someone who regularly works more than three hours a day. */
  usuallyOver3h?: boolean | null;
  /** An id from overtime.special_thresholds. */
  overtimeIndustry?: string | null;
  /** A written agreement to average overtime over several weeks (ESA s.22(2)). */
  averaging?: boolean | null;
  /** When the log began (epoch ms). Weeks that started before it are not fully known. */
  since?: number | null;
}
export interface ClockLog { v: 1; settings: ClockSettings; shifts: ClockShift[] }

export type ClockRuleId = "eating_period" | "daily_rest" | "between_shifts" | "weekly_rest" | "three_hour" | "overtime";
export const CLOCK_RULES: ClockRuleId[] = ["eating_period", "daily_rest", "between_shifts", "weekly_rest", "three_hour", "overtime"];

export type ClockStatus =
  /** Coming up soon on the shift that is going now. */
  | "soon"
  /** The log shows the rule's limit was passed. */
  | "flag"
  /** Worth knowing for payday (overtime hours, three hour pay). */
  | "note"
  /** A question has to be answered before the check can run. */
  | "needs_info"
  /** The check does not apply to this job, or cannot run safely. */
  | "refused";

export interface ClockFinding {
  /** Stable per rule and anchor, so the screen can tell a new alert from one it already showed. */
  id: string;
  rule: ClockRuleId;
  section: string;
  status: ClockStatus;
  title: string;
  text: string;
  /** When it happened or will happen (epoch ms). */
  at: number;
  shiftId?: string;
  amount?: number | null;
  live?: boolean;
}

export interface ClockWeek { from: ISODate; to: ISODate; start: number; end: number; hours: number; complete: boolean; covered: boolean }
export interface ClockLive {
  state: "off" | "working" | "break";
  shiftId?: string;
  shiftMs: number;
  workMs: number;
  /** Time since the last eating period of 30 minutes or more (or since the shift began). */
  runMs: number;
  breakMs: number;
  weekMs: number;
  week?: ClockWeek;
  threshold: number;
}
export interface ClockResult {
  refused: boolean;
  reason?: string;
  findings: ClockFinding[];
  live: ClockLive;
  weeks: ClockWeek[];
  rules: { pack: string; version: string; verifiedOn: ISODate; reviewBy: ISODate };
}

/* ---------------- rule pack parts this module reads ---------------- */

export interface DailyRestRule extends RuleBase { hours: number; exception_section: string; day_note: string }
export interface BetweenShiftsRule extends RuleBase { hours: number; combined_limit_hours: number }
export interface WeeklyRestRule extends RuleBase { week_hours: number; two_week_hours: number }
export interface EatingPeriodRule extends RuleBase { minutes: number; max_hours: number; split_section: string; unpaid_section: string }
export interface ThreeHourRule extends RuleBase { hours: number; exception_section: string }
export interface HoursExemptionsRule extends RuleBase { roles: { id: string; label: string; section: string; off: ClockRuleId[] }[] }

/* ---------------- time in Ontario ---------------- */

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsAt(ms: number, tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    fmtCache.set(tz, f);
  }
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour === 24 ? 0 : o.hour, mi: o.minute, s: o.second };
}
function offsetAt(ms: number, tz: string): number {
  const p = partsAt(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}
/** The calendar date in Ontario at an instant. */
export function localDate(ms: number, tz = ONTARIO_TZ): ISODate {
  const p = partsAt(ms, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}
/** The instant of a wall-clock time in Ontario ("2026-11-16", "08:30"). */
export function zonedTime(date: ISODate, hhmm = "00:00", tz = ONTARIO_TZ): number {
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetAt(guess, tz);
  t = guess - offsetAt(t, tz);
  return t;
}
export function addDays(date: ISODate, n: number): ISODate {
  const t = new Date(date + "T12:00:00Z").getTime() + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
const dow = (date: ISODate) => new Date(date + "T12:00:00Z").getUTCDay();

/** First day of the work week that contains a date. */
export function weekStartFor(date: ISODate, weekStartsOn: number): ISODate {
  const back = (dow(date) - weekStartsOn + 7) % 7;
  return addDays(date, -back);
}

/* ---------------- intervals ---------------- */

type Iv = [number, number];

function merge(ivs: Iv[]): Iv[] {
  const s = ivs.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Iv[] = [];
  for (const iv of s) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

const shiftEnd = (s: ClockShift, now: number) => (s.end ?? Math.max(s.start, now));

/** Breaks inside a shift, clipped to the shift, an open break running to now. */
export function breaksOf(s: ClockShift, now: number): Iv[] {
  const end = shiftEnd(s, now);
  return merge(s.breaks.map((b) => [Math.max(s.start, b.start), Math.min(end, b.end ?? now)] as Iv));
}

/** Time actually working: the shift minus its breaks. */
export function workIntervals(s: ClockShift, now: number): Iv[] {
  const end = shiftEnd(s, now);
  if (end <= s.start) return [];
  const out: Iv[] = [];
  let cur = s.start;
  for (const [a, b] of breaksOf(s, now)) {
    if (a > cur) out.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (end > cur) out.push([cur, end]);
  return out;
}

const total = (ivs: Iv[]) => ivs.reduce((n, [a, b]) => n + (b - a), 0);
export const workMs = (s: ClockShift, now: number) => total(workIntervals(s, now));

function clip(ivs: Iv[], a: number, b: number): Iv[] {
  return ivs.map(([x, y]) => [Math.max(x, a), Math.min(y, b)] as Iv).filter(([x, y]) => y > x);
}

/** Longest stretch with no work inside [a, b). */
function longestFree(work: Iv[], a: number, b: number): number {
  let cur = a;
  let best = 0;
  for (const [x, y] of clip(work, a, b)) {
    best = Math.max(best, x - cur);
    cur = Math.max(cur, y);
  }
  return Math.max(best, b - cur);
}

/** Work time inside [a, b). */
export function workBetween(shifts: ClockShift[], a: number, b: number, now: number): number {
  return total(clip(merge(shifts.flatMap((s) => workIntervals(s, now))), a, b));
}

/** Hours worked on the Ontario dates from..to (inclusive), from the log. */
export function hoursBetweenDates(shifts: ClockShift[], from: ISODate, to: ISODate, now: number, tz = ONTARIO_TZ): number {
  return round2(workBetween(shifts, zonedTime(from, "00:00", tz), zonedTime(addDays(to, 1), "00:00", tz), now) / HOUR);
}

/* ---------------- words ---------------- */

const round2 = (n: number) => Math.round(n * 100) / 100;
export function dur(ms: number): string {
  const m = Math.max(0, Math.round(ms / MIN));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}
const money = (n: number) => `$${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
function when(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(ms));
}
function clock(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(ms));
}
function dayName(date: ISODate): string {
  return new Intl.DateTimeFormat("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(date + "T12:00:00Z"));
}

/* ---------------- the check ---------------- */

type Gate = { on: true } | { on: false; status: "refused" | "needs_info"; why: string };

function gates(pack: RulePack, settings: ClockSettings, today: ISODate): Record<ClockRuleId, Gate> & { _refused?: string } {
  const st = staleness(pack, today);
  const rules = pack.rules as unknown as Record<string, RuleBase | undefined>;
  const ex = rules.hours_exemptions as HoursExemptionsRule | undefined;
  const role = settings.role ? ex?.roles.find((r) => r.id === settings.role) : undefined;
  const out = {} as Record<ClockRuleId, Gate> & { _refused?: string };
  if (st.stale) out._refused = `${st.reason} The clock still keeps your hours, but it does not check them against rules that may have changed.`;
  else if (settings.employee === false) out._refused = "These checks are for employees of Ontario employers covered by the Employment Standards Act. Independent contractors and federally regulated jobs (banks, airlines, telecom, interprovincial trucking) have other rules. The clock still keeps your hours.";
  for (const id of CLOCK_RULES) {
    const r = rules[id];
    if (out._refused) out[id] = { on: false, status: "refused", why: out._refused };
    else if (!r || !isVerified(r)) out[id] = { on: false, status: "refused", why: "This rule has not been checked against the law's text, so it is switched off." };
    else if (st.staleRules.includes(id)) out[id] = { on: false, status: "refused", why: st.ruleReasons[id] ?? "This rule changed and has not been re-checked." };
    else if (settings.employee == null) out[id] = { on: false, status: "needs_info", why: "Answer who you work for first." };
    else if (role && role.off.includes(id)) out[id] = { on: false, status: "refused", why: `Jobs like yours (${role.label.toLowerCase()}) have different rules here (${role.section}).` };
    else if (id === "overtime" && settings.averaging) out[id] = { on: false, status: "refused", why: "You have an averaging agreement, so overtime is counted over several weeks, not one (ESA s.22(2))." };
    else out[id] = { on: true };
  }
  if (!ex || !isVerified(ex)) for (const id of CLOCK_RULES) if (out[id].on) out[id] = { on: false, status: "refused", why: "The list of jobs with different hours rules has not been checked, so the hours checks are off." };
  return out;
}

export function overtimeThreshold(pack: RulePack, settings: ClockSettings): number {
  const ot = pack.rules.overtime;
  const special = settings.overtimeIndustry ? ot.special_thresholds?.find((s) => s.id === settings.overtimeIndustry) : undefined;
  return special?.threshold ?? ot.threshold_hours;
}

/** Every work week from the first logged shift to now, oldest first. */
export function workWeeks(log: ClockLog, now: number, tz = ONTARIO_TZ): ClockWeek[] {
  const ws = log.settings.weekStartsOn ?? 0;
  const firstAt = Math.min(now, ...log.shifts.map((s) => s.start));
  const since = log.settings.since ?? firstAt;
  let from = weekStartFor(localDate(Math.min(firstAt, since), tz), ws);
  const last = weekStartFor(localDate(now, tz), ws);
  const out: ClockWeek[] = [];
  while (from <= last && out.length < 520) {
    const start = zonedTime(from, "00:00", tz);
    const end = zonedTime(addDays(from, 7), "00:00", tz);
    out.push({ from, to: addDays(from, 6), start, end, hours: round2(workBetween(log.shifts, start, end, now) / HOUR), complete: end <= now, covered: since <= start });
    from = addDays(from, 7);
  }
  return out;
}

export interface ClockOptions { now: number; tz?: string; today?: ISODate }

export function checkClock(log: ClockLog, pack: RulePack, opts: ClockOptions): ClockResult {
  const now = opts.now;
  const tz = opts.tz ?? ONTARIO_TZ;
  const today = opts.today ?? localDate(now, tz);
  const settings = log.settings;
  const shifts = [...log.shifts].filter((s) => Number.isFinite(s.start)).sort((a, b) => a.start - b.start);
  const g = gates(pack, settings, today);
  const R = pack.rules as unknown as Record<string, any>;
  const findings: ClockFinding[] = [];
  const threshold = overtimeThreshold(pack, settings);
  const allWork = merge(shifts.flatMap((s) => workIntervals(s, now)));
  const weeks = workWeeks({ ...log, shifts }, now, tz);
  const open = shifts.find((s) => s.end === null);
  const workingNow = !!open && !open.breaks.some((b) => b.end === null);

  const push = (f: ClockFinding) => findings.push(f);
  const gated = (id: ClockRuleId, at: number): boolean => {
    const x = g[id];
    if (x.on) return true;
    if (!findings.some((f) => f.id === `${id}:gate`)) push({ id: `${id}:gate`, rule: id, section: R[id]?.section ?? "", status: x.status, title: TITLES[id], text: x.why, at });
    return false;
  };

  /* --- s.20(1) eating period: no more than 5 hours in a row without 30 minutes --- */
  const ep = R.eating_period as EatingPeriodRule | undefined;
  for (const s of shifts) {
    if (!ep) break;
    const eatMs = ep.minutes * MIN;
    const limit = ep.max_hours * HOUR;
    const end = shiftEnd(s, now);
    const brs = breaksOf(s, now);
    let runStart = s.start;
    let worst = 0;
    let passedAt = 0;
    let short = 0;
    const consider = (upto: number) => {
      const run = upto - runStart;
      if (run > worst) worst = run;
      if (run > limit && !passedAt) passedAt = runStart + limit;
    };
    for (const [a, b] of brs) {
      const isOpen = s.breaks.some((x) => x.end === null) && b >= now;
      if (b - a >= eatMs) { consider(a); runStart = b; }
      else if (isOpen) { consider(a); }
      else short += b - a;
    }
    const onBreakNow = s.end === null && s.breaks.some((x) => x.end === null);
    if (!onBreakNow) consider(end);
    const live = s.end === null;
    const run = live && !onBreakNow ? now - runStart : 0;
    if (passedAt) {
      if (!gated("eating_period", s.start)) continue;
      push({
        id: `eating_period:${s.id}`, rule: "eating_period", section: ep.section, status: "flag", live, shiftId: s.id, at: passedAt,
        title: "Five hours without an eating period",
        text: `Your log shows ${dur(worst)} of work in a row on ${when(s.start, tz)} without a break of ${ep.minutes} minutes. The ESA says an employer gives an eating period of at least ${ep.minutes} minutes so that no one works more than ${ep.max_hours} hours in a row without one (${ep.section}).${short > 0 ? ` Shorter breaks were logged: if you and your employer agreed to two eating periods that add up to at least ${ep.minutes} minutes in each ${ep.max_hours} hours, ${ep.split_section} applies instead.` : ""} Eating periods do not have to be paid (${ep.unpaid_section}).`,
      });
    } else if (live && run >= limit - 30 * MIN) {
      if (!gated("eating_period", s.start)) continue;
      push({
        id: `eating_period:${s.id}:soon`, rule: "eating_period", section: ep.section, status: "soon", live: true, shiftId: s.id, at: runStart + limit,
        title: `${dur(run)} in a row`,
        text: `At ${clock(runStart + limit, tz)} this passes ${ep.max_hours} hours of work in a row. The ESA says a ${ep.minutes} minute eating period comes before that (${ep.section}).`,
      });
    }
  }

  /* --- s.18(1) 11 hours off in each day, counted over the 24 hours from each shift's start --- */
  const dr = R.daily_rest as DailyRestRule | undefined;
  for (const s of shifts) {
    if (!dr) break;
    const need = dr.hours * HOUR;
    const a = s.start;
    const b = a + 24 * HOUR;
    if (a > now) continue;
    const inWindow = shifts.filter((x) => x.start < b && shiftEnd(x, now) > a);
    if (inWindow.some((x) => x.onCallCalledIn)) continue;
    let status: ClockStatus | null = null;
    let at = a;
    let free = 0;
    if (b <= now) {
      free = longestFree(allWork, a, b);
      if (free < need) status = "flag";
    } else {
      // Window still open. A full stretch already logged settles it; otherwise ask what is still possible.
      const known = longestFree(allWork, a, now);
      const before = allWork.filter(([x]) => x < now);
      const lastEnd = before.length ? Math.max(a, Math.min(now, before[before.length - 1][1])) : a;
      const possible = workingNow ? b - now : b - lastEnd;
      free = Math.max(known, possible);
      if (known >= need) status = null;
      else if (possible < need) { status = "flag"; at = workingNow ? b - need : lastEnd; }
      else if (workingNow && b - need - now <= 30 * MIN) { status = "soon"; at = b - need; }
    }
    if (!status) continue;
    if (!gated("daily_rest", a)) continue;
    const live = b > now;
    push({
      id: `daily_rest:${s.id}${status === "soon" ? ":soon" : ""}`, rule: "daily_rest", section: dr.section, status, live, shiftId: s.id, at,
      title: status === "soon" ? "11 hours off today" : "Less than 11 hours off in a day",
      text: status === "soon"
        ? `If work goes past ${clock(at, tz)}, there cannot be ${dr.hours} hours in a row off in the 24 hours from when this shift started. The ESA says an employer gives at least ${dr.hours} consecutive hours free from work in each day (${dr.section}).`
        : `In the 24 hours from the start of your shift on ${when(a, tz)}, ${live ? `your log leaves no way to get ${dr.hours} hours in a row off` : `the longest time off in your log is ${dur(free)}`}. The ESA says an employer gives at least ${dr.hours} consecutive hours free from work in each day (${dr.section}). ${dr.day_note} It does not apply if you were on call and called in (${dr.exception_section}).`,
    });
  }

  /* --- s.18(3) 8 hours between shifts, unless both shifts total 13 hours or less, or agreed otherwise --- */
  const bs = R.between_shifts as BetweenShiftsRule | undefined;
  for (let i = 1; i < shifts.length && bs; i++) {
    const A = shifts[i - 1];
    const B = shifts[i];
    if (A.end === null || B.start < A.end) continue;
    const gap = B.start - A.end;
    if (gap >= bs.hours * HOUR) continue;
    const both = workMs(A, now) + workMs(B, now);
    const limit = bs.combined_limit_hours * HOUR;
    const live = B.end === null;
    let status: ClockStatus | null = null;
    let at = B.start;
    if (both > limit) { status = "flag"; at = live ? now - (both - limit) : B.end!; }
    else if (live && both >= limit - 30 * MIN) { status = "soon"; at = now + (limit - both); }
    if (!status) continue;
    if (!gated("between_shifts", B.start)) continue;
    push({
      id: `between_shifts:${B.id}${status === "soon" ? ":soon" : ""}`, rule: "between_shifts", section: bs.section, status, live, shiftId: B.id, at,
      title: status === "soon" ? `${dur(gap)} off since the last shift` : `Only ${dur(gap)} off between shifts`,
      text: status === "soon"
        ? `You had ${dur(gap)} off before this shift. At ${clock(at, tz)} the two shifts pass ${bs.combined_limit_hours} hours of work together. The ESA says ${bs.hours} hours off between shifts, unless the two shifts total ${bs.combined_limit_hours} hours or less, or you and your employer agreed otherwise (${bs.section}).`
        : `Your log shows ${dur(gap)} off between the shift ending ${when(A.end, tz)} and the next one, and ${dur(both)} of work on the two shifts together. The ESA says an employer gives at least ${bs.hours} hours off between shifts, unless the two shifts total ${bs.combined_limit_hours} hours or less, or the employer and employee agree otherwise (${bs.section}).`,
    });
  }

  /* --- s.18(4) 24 hours off each work week, or 48 hours in every two consecutive work weeks --- */
  const wr = R.weekly_rest as WeeklyRestRule | undefined;
  for (let i = 0; i < weeks.length && wr; i++) {
    const W = weeks[i];
    if (!W.complete || !W.covered || W.hours === 0) continue;
    if (longestFree(allWork, W.start, W.end) >= wr.week_hours * HOUR) continue;
    const prev = weeks[i - 1];
    const next = weeks[i + 1];
    const pairs: [number, number][] = [];
    let unknown = false;
    if (prev && prev.covered) pairs.push([prev.start, W.end]); else unknown = true;
    if (next && next.complete) pairs.push([W.start, next.end]); else unknown = true;
    if (pairs.some(([a, b]) => longestFree(allWork, a, b) >= wr.two_week_hours * HOUR)) continue;
    if (!gated("weekly_rest", W.end)) continue;
    const free = longestFree(allWork, W.start, W.end);
    push({
      id: `weekly_rest:${W.from}`, rule: "weekly_rest", section: wr.section, status: unknown ? "needs_info" : "flag", at: W.end,
      title: unknown ? "No full day off this week" : "No 24 hours off in a work week",
      text: `In the work week ${dayName(W.from)} to ${dayName(W.to)}, the longest time off in your log is ${dur(free)}. The ESA says an employer gives at least ${wr.week_hours} consecutive hours off in every work week, or at least ${wr.two_week_hours} consecutive hours in every two consecutive work weeks (${wr.section}).${unknown ? " The two-week option needs the log for the week before and the week after, which it does not have yet." : " Your log shows neither."}`,
    });
  }

  /* --- s.21.2 three hour rule --- */
  const th = R.three_hour as ThreeHourRule | undefined;
  for (const s of shifts) {
    if (!th || s.end === null) continue;
    const w = workMs(s, now);
    if (w <= 0 || w >= th.hours * HOUR) continue;
    if (s.sentHomeEarly === false) continue;
    if (!gated("three_hour", s.start)) continue;
    const base = { id: `three_hour:${s.id}`, rule: "three_hour" as const, section: th.section, shiftId: s.id, at: s.end };
    if (s.sentHomeEarly == null) {
      push({ ...base, status: "needs_info", title: `A ${dur(w)} shift`, text: `Your shift on ${when(s.start, tz)} was ${dur(w)}. Were you told to come in, then sent home before ${th.hours} hours while you could have stayed? Answer on the shift and the three hour rule (${th.section}) is checked.` });
    } else if (s.beyondControl) {
      continue; // s.21.2(2): fire, lightning, power failure, storms or similar
    } else if (settings.usuallyOver3h == null) {
      push({ ...base, status: "needs_info", title: "Sent home early", text: `The three hour rule (${th.section}) is for people who regularly work more than ${th.hours} hours a day. Answer that once in Settings and this shift is checked.` });
    } else if (settings.usuallyOver3h) {
      const rate = settings.rate && settings.rate > 0 ? settings.rate : null;
      push({
        ...base, status: "flag", title: `Sent home after ${dur(w)}`, amount: rate ? round2(rate * th.hours) : null,
        text: `Your log shows you were sent home after ${dur(w)} (shift on ${when(s.start, tz)}). When someone who regularly works more than ${th.hours} hours a day is required to come in and works less than ${th.hours} hours despite being available, the ESA sets pay for ${th.hours} hours: the greater of your pay for the time worked plus your regular rate for the rest, or ${th.hours} hours at your regular rate${rate ? ` (${money(rate * th.hours)} at ${money(rate)} an hour)` : ""} (${th.section}). It does not apply when work stopped because of fire, lightning, power failure, storms or similar causes beyond the employer's control (${th.exception_section}).`,
      });
    }
  }

  /* --- s.22 overtime after 44 hours (or the job's threshold) in a work week --- */
  const ot = pack.rules.overtime;
  for (const W of weeks) {
    const hrs = W.hours;
    const isNow = W.start <= now && now < W.end;
    if (hrs > threshold) {
      if (!gated("overtime", W.end)) continue;
      const over = round2(hrs - threshold);
      const rate = settings.rate && settings.rate > 0 ? settings.rate : null;
      push({
        id: `overtime:${W.from}`, rule: "overtime", section: ot.section, status: "note", live: isNow, at: Math.min(W.end, now), amount: rate ? round2(over * rate * ot.multiplier) : null,
        title: `${dur(over * HOUR)} over ${threshold} hours`,
        text: `Your log shows ${dur(hrs * HOUR)} of work in the work week ${dayName(W.from)} to ${dayName(W.to)}. The ESA sets overtime pay of at least ${ot.multiplier} times the regular rate for each hour over ${threshold} in a work week (${ot.section})${rate ? `: ${money(over * rate * ot.multiplier)} for ${dur(over * HOUR)} at ${money(rate)} an hour` : ""}. Breaks are not counted as work here; if your breaks are paid, your hours may be higher. On payday, the paystub check can use these hours.`,
      });
    } else if (isNow && open && hrs >= threshold - 4) {
      if (!gated("overtime", now)) continue;
      push({
        id: `overtime:${W.from}:soon`, rule: "overtime", section: ot.section, status: "soon", live: true, at: now + (threshold - hrs) * HOUR,
        title: `${dur(hrs * HOUR)} this week`,
        text: `Overtime starts after ${threshold} hours in a work week (${ot.section}). ${dur((threshold - hrs) * HOUR)} to go this week.`,
      });
    }
  }

  /* --- live summary --- */
  const week = weeks.find((w) => w.start <= now && now < w.end);
  let live: ClockLive = { state: "off", shiftMs: 0, workMs: 0, runMs: 0, breakMs: 0, weekMs: week ? week.hours * HOUR : 0, week, threshold };
  if (open) {
    const onBreak = open.breaks.find((b) => b.end === null);
    let runStart = open.start;
    for (const [a, b] of breaksOf(open, now)) if (b - a >= (ep?.minutes ?? 30) * MIN && !(onBreak && b >= now)) runStart = b;
    live = {
      ...live, state: onBreak ? "break" : "working", shiftId: open.id, shiftMs: now - open.start, workMs: workMs(open, now),
      runMs: onBreak ? onBreak.start - runStart : now - runStart, breakMs: onBreak ? now - onBreak.start : 0,
    };
  }

  const order: Record<ClockStatus, number> = { flag: 0, soon: 1, note: 2, needs_info: 3, refused: 4 };
  findings.sort((x, y) => order[x.status] - order[y.status] || y.at - x.at);
  return {
    refused: !!g._refused, reason: g._refused, findings, live, weeks,
    rules: { pack: pack.pack, version: pack.version, verifiedOn: pack.verified_on, reviewBy: pack.review_by },
  };
}

const TITLES: Record<ClockRuleId, string> = {
  eating_period: "Eating periods",
  daily_rest: "11 hours off each day",
  between_shifts: "8 hours between shifts",
  weekly_rest: "A day off each week",
  three_hour: "Three hour rule",
  overtime: "Overtime",
};
export const CLOCK_TITLES = TITLES;

/* ---------------- editing helpers the screen uses ---------------- */

let seq = 0;
export const newId = (now: number) => `${now.toString(36)}${(seq++).toString(36)}`;

export function startShift(log: ClockLog, now: number): ClockLog {
  if (log.shifts.some((s) => s.end === null)) return log;
  return { ...log, settings: { ...log.settings, since: log.settings.since ?? now }, shifts: [...log.shifts, { id: newId(now), start: now, end: null, breaks: [] }] };
}
export function startBreak(log: ClockLog, now: number): ClockLog {
  return { ...log, shifts: log.shifts.map((s) => (s.end === null && !s.breaks.some((b) => b.end === null) ? { ...s, breaks: [...s.breaks, { start: now, end: null }] } : s)) };
}
export function endBreak(log: ClockLog, now: number): ClockLog {
  return { ...log, shifts: log.shifts.map((s) => (s.end === null ? { ...s, breaks: s.breaks.map((b) => (b.end === null ? { ...b, end: now } : b)) } : s)) };
}
export function endShift(log: ClockLog, now: number): ClockLog {
  return { ...log, shifts: log.shifts.map((s) => (s.end === null ? { ...s, end: now, breaks: s.breaks.map((b) => (b.end === null ? { ...b, end: now } : b)) } : s)) };
}

/** Checks a log read from storage or a saved file; returns null when it is not one. */
export function parseLog(x: unknown): ClockLog | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (o.v !== 1 || !Array.isArray(o.shifts) || typeof o.settings !== "object" || o.settings === null) return null;
  const okNum = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  const shifts: ClockShift[] = [];
  for (const s of o.shifts as any[]) {
    if (!s || typeof s.id !== "string" || !okNum(s.start) || !(s.end === null || okNum(s.end)) || !Array.isArray(s.breaks)) return null;
    if (s.end !== null && s.end < s.start) return null;
    const breaks: ClockBreak[] = [];
    for (const b of s.breaks) {
      if (!b || !okNum(b.start) || !(b.end === null || okNum(b.end))) return null;
      breaks.push({ start: b.start, end: b.end });
    }
    shifts.push({ id: s.id, start: s.start, end: s.end, breaks, onCallCalledIn: s.onCallCalledIn ?? null, sentHomeEarly: s.sentHomeEarly ?? null, beyondControl: s.beyondControl ?? null });
  }
  if (shifts.filter((s) => s.end === null).length > 1) return null;
  const st = o.settings as Record<string, unknown>;
  const bool = (v: unknown) => (v === true || v === false ? v : null);
  const settings: ClockSettings = {
    employee: bool(st.employee), role: typeof st.role === "string" ? st.role : null,
    weekStartsOn: Number.isInteger(st.weekStartsOn) && (st.weekStartsOn as number) >= 0 && (st.weekStartsOn as number) <= 6 ? (st.weekStartsOn as number) : null,
    rate: okNum(st.rate) && (st.rate as number) > 0 ? (st.rate as number) : null,
    usuallyOver3h: bool(st.usuallyOver3h), overtimeIndustry: typeof st.overtimeIndustry === "string" ? st.overtimeIndustry : null,
    averaging: bool(st.averaging), since: okNum(st.since) ? (st.since as number) : null,
  };
  return { v: 1, settings, shifts };
}

export const emptyLog = (): ClockLog => ({ v: 1, settings: {}, shifts: [] });
