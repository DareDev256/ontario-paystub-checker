import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkClock, ontarioRules, zonedTime, addDays, workMs, hoursBetweenDates, parseLog, emptyLog,
  startShift, startBreak, endBreak, endShift, type ClockLog, type ClockShift, type ClockSettings, type RulePack,
} from "../src/index.js";

const H = 3_600_000;
const at = (date: string, hhmm: string) => zonedTime(date, hhmm);
let n = 0;
/** A shift on a date: "08:00", "14:00", breaks as [start, end] times on the same date (end "24:00" or next-day handled by +1d). */
function shift(date: string, from: string, to: string, breaks: [string, string][] = [], extra: Partial<ClockShift> = {}): ClockShift {
  const start = at(date, from);
  let end = at(date, to);
  if (end <= start) end = at(addDays(date, 1), to);
  return { id: `s${n++}`, start, end, breaks: breaks.map(([a, b]) => ({ start: at(date, a), end: at(date, b) })), ...extra };
}
const SET: ClockSettings = { employee: true, weekStartsOn: 0, rate: 20, usuallyOver3h: true, since: at("2026-10-25", "00:00") };
const log = (shifts: ClockShift[], s: Partial<ClockSettings> = {}): ClockLog => ({ v: 1, settings: { ...SET, ...s }, shifts });
const run = (l: ClockLog, now: number, pack: RulePack = ontarioRules) => checkClock(l, pack, { now });
const find = (l: ClockLog, now: number, rule: string, pack?: RulePack) => run(l, now, pack).findings.filter((f) => f.rule === rule);
const LATER = at("2026-12-20", "12:00");
const clonePack = (): RulePack => JSON.parse(JSON.stringify(ontarioRules));

describe("eating period, ESA s.20(1)", () => {
  it("flags six hours with no break", () => {
    const f = find(log([shift("2026-11-16", "08:00", "14:00")]), LATER, "eating_period");
    expect(f.map((x) => x.status)).toEqual(["flag"]);
    expect(f[0].text).toContain("6 h of work in a row");
  });
  it("is satisfied by a 30 minute break before 5 hours", () => {
    expect(find(log([shift("2026-11-16", "08:00", "14:00", [["12:00", "12:30"]])]), LATER, "eating_period")).toEqual([]);
  });
  it("allows exactly 5 hours in a row", () => {
    expect(find(log([shift("2026-11-16", "08:00", "13:30", [["13:00", "13:30"]])]), LATER, "eating_period")).toEqual([]);
  });
  it("does not let a 20 minute break reset the count, and names the two-period exception", () => {
    const f = find(log([shift("2026-11-16", "08:00", "14:00", [["11:00", "11:20"]])]), LATER, "eating_period");
    expect(f[0].status).toBe("flag");
    expect(f[0].text).toContain("s.20(2)");
  });
  it("warns 30 minutes ahead on the shift that is going now, then flags when passed", () => {
    const l = log([{ id: "live", start: at("2026-11-16", "08:00"), end: null, breaks: [] }]);
    expect(find(l, at("2026-11-16", "12:20"), "eating_period")).toEqual([]);
    const soon = find(l, at("2026-11-16", "12:35"), "eating_period");
    expect(soon.map((x) => x.status)).toEqual(["soon"]);
    expect(soon[0].at).toBe(at("2026-11-16", "13:00"));
    expect(find(l, at("2026-11-16", "13:05"), "eating_period").map((x) => x.status)).toEqual(["flag"]);
  });
});

describe("11 hours off each day, ESA s.18(1)", () => {
  it("flags a 14 hour shift (10 hours off in the 24 from its start)", () => {
    const f = find(log([shift("2026-11-16", "07:00", "21:00", [["12:00", "12:30"]])]), LATER, "daily_rest");
    expect(f.map((x) => x.status)).toEqual(["flag"]);
    expect(f[0].text).toContain("10 h");
  });
  it("does not flag 12 hour shifts with 12 hours off between them", () => {
    const l = log([0, 1, 2].map((i) => shift(addDays("2026-11-16", i), "07:00", "19:00", [["12:00", "12:30"]])));
    expect(find(l, LATER, "daily_rest")).toEqual([]);
  });
  it("does not flag a 13 hour shift (exactly 11 off)", () => {
    expect(find(log([shift("2026-11-16", "07:00", "20:00", [["12:00", "12:30"]])]), LATER, "daily_rest")).toEqual([]);
  });
  it("flags a close-then-open", () => {
    const l = log([shift("2026-11-16", "16:00", "00:00", [["19:00", "19:30"]]), shift("2026-11-17", "06:00", "14:00", [["10:00", "10:30"]])]);
    expect(find(l, LATER, "daily_rest").length).toBeGreaterThan(0);
  });
  it("speaks up at the start of an opening shift after a late close", () => {
    const l = log([shift("2026-11-16", "16:00", "00:00"), { id: "open", start: at("2026-11-17", "06:00"), end: null, breaks: [] }]);
    const f = find(l, at("2026-11-17", "06:05"), "daily_rest");
    expect(f.map((x) => x.status)).toEqual(["flag"]);
    expect(f[0].live).toBe(true);
  });
  it("warns 30 minutes before a long shift passes 13 hours", () => {
    const l = log([{ id: "long", start: at("2026-11-16", "07:00"), end: null, breaks: [{ start: at("2026-11-16", "12:00"), end: at("2026-11-16", "12:30") }] }]);
    expect(find(l, at("2026-11-16", "19:20"), "daily_rest")).toEqual([]);
    const f = find(l, at("2026-11-16", "19:40"), "daily_rest");
    expect(f.map((x) => x.status)).toEqual(["soon"]);
    expect(f[0].at).toBe(at("2026-11-16", "20:00"));
  });
  it("does not apply when on call and called in (s.18(2))", () => {
    const l = log([shift("2026-11-16", "07:00", "21:00", [["12:00", "12:30"]], { onCallCalledIn: true })]);
    expect(find(l, LATER, "daily_rest")).toEqual([]);
  });
});

describe("8 hours between shifts, ESA s.18(3)", () => {
  it("flags 6 hours off when the two shifts total more than 13 hours", () => {
    const l = log([shift("2026-11-16", "16:00", "00:00"), shift("2026-11-17", "06:00", "14:00")]);
    const f = find(l, LATER, "between_shifts");
    expect(f.map((x) => x.status)).toEqual(["flag"]);
    expect(f[0].text).toContain("6 h off");
  });
  it("leaves split shifts alone (total 13 hours or less)", () => {
    const l = log([shift("2026-11-16", "06:00", "11:00"), shift("2026-11-16", "14:00", "19:00")]);
    expect(find(l, LATER, "between_shifts")).toEqual([]);
  });
  it("flags 7.5 hours off between two 8 hour shifts", () => {
    const l = log([shift("2026-11-16", "14:00", "22:00"), shift("2026-11-17", "05:30", "13:30")]);
    expect(find(l, LATER, "between_shifts").map((x) => x.status)).toEqual(["flag"]);
  });
  it("allows exactly 8 hours off", () => {
    const l = log([shift("2026-11-16", "14:00", "22:00"), shift("2026-11-17", "06:00", "14:00")]);
    expect(find(l, LATER, "between_shifts")).toEqual([]);
  });
});

describe("weekly rest, ESA s.18(4)", () => {
  // Sunday weeks: Nov 8-14, Nov 15-21, Nov 22-28. Every day 07:00 to 18:30 leaves 12.5 h off a night: no 24 h stretch.
  const everyDay = (from: string, days: number) => Array.from({ length: days }, (_, i) => shift(addDays(from, i), "07:00", "18:30", [["12:00", "12:30"]]));
  it("flags three straight weeks with no day off", () => {
    const l = log(everyDay("2026-11-08", 21));
    const f = find(l, LATER, "weekly_rest");
    expect(f.find((x) => x.id === "weekly_rest:2026-11-15")?.status).toBe("flag");
  });
  it("accepts the two-week option: 48 hours off in the week before", () => {
    const shifts = [...everyDay("2026-11-08", 5), ...everyDay("2026-11-15", 14)]; // Nov 13-14 off
    const f = find(log(shifts), LATER, "weekly_rest");
    expect(f.find((x) => x.id === "weekly_rest:2026-11-15")).toBeUndefined();
  });
  it("flags 23.5 hours off when neither two-week period has 48", () => {
    // Wednesday Nov 18 becomes a half hour at 18:00: off from Tue 18:30 to Wed 18:00 is 23.5 h.
    const shifts = everyDay("2026-11-08", 21).map((s) => (s.start === at("2026-11-18", "07:00") ? shift("2026-11-18", "18:00", "18:30") : s));
    const f = find(log(shifts), LATER, "weekly_rest").find((x) => x.id === "weekly_rest:2026-11-15");
    expect(f?.status).toBe("flag");
    expect(f?.text).toContain("23 h 30 min");
  });
  it("waits for more log when a neighbouring week is missing", () => {
    const l = log(everyDay("2026-11-08", 21), { since: at("2026-11-09", "00:00") });
    expect(find(l, LATER, "weekly_rest").find((x) => x.id === "weekly_rest:2026-11-08")).toBeUndefined(); // started mid-week: not judged
    expect(find(l, LATER, "weekly_rest").find((x) => x.id === "weekly_rest:2026-11-15")?.status).toBe("needs_info");
    const l2 = log(everyDay("2026-11-08", 14), { since: at("2026-11-01", "00:00") });
    expect(find(l2, at("2026-11-22", "10:00"), "weekly_rest").find((x) => x.id === "weekly_rest:2026-11-15")?.status).toBe("needs_info");
  });
});

describe("three hour rule, ESA s.21.2", () => {
  const short = (extra: Partial<ClockShift>) => log([shift("2026-11-16", "09:00", "10:10", [], extra)]);
  it("asks whether a short shift was a send-home", () => {
    expect(find(short({}), LATER, "three_hour")[0].status).toBe("needs_info");
  });
  it("flags a send-home with pay for 3 hours at the regular rate", () => {
    const f = find(short({ sentHomeEarly: true }), LATER, "three_hour")[0];
    expect(f.status).toBe("flag");
    expect(f.amount).toBe(60);
  });
  it("applies below 3 hours only", () => {
    expect(find(log([shift("2026-11-16", "09:00", "11:30", [], { sentHomeEarly: true })]), LATER, "three_hour")[0].status).toBe("flag");
    expect(find(log([shift("2026-11-16", "09:00", "12:00", [], { sentHomeEarly: true })]), LATER, "three_hour")).toEqual([]);
  });
  it("does not apply for a storm or power failure (s.21.2(2))", () => {
    expect(find(short({ sentHomeEarly: true, beyondControl: true }), LATER, "three_hour")).toEqual([]);
  });
  it("only applies to people who regularly work more than 3 hours a day", () => {
    expect(find(log([shift("2026-11-16", "09:00", "10:10", [], { sentHomeEarly: true })], { usuallyOver3h: false }), LATER, "three_hour")).toEqual([]);
    expect(find(log([shift("2026-11-16", "09:00", "10:10", [], { sentHomeEarly: true })], { usuallyOver3h: null }), LATER, "three_hour")[0].status).toBe("needs_info");
  });
});

describe("overtime, ESA s.22", () => {
  // Mon to Fri Nov 16-20, 9.7 h of work a day (07:00 to 17:12 with a 30 min break) = 48.5 h? keep it simple: 46 h.
  const week46 = () => [
    ...["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"].map((d) => shift(d, "07:00", "17:30", [["12:00", "12:30"]])), // 10 h each
    shift("2026-11-20", "08:00", "14:00"), // 6 h
  ];
  it("notes 46 hours in a week: 2 hours over 44, $60.00 at $20", () => {
    const f = find(log(week46()), LATER, "overtime");
    expect(f.map((x) => x.status)).toEqual(["note"]);
    expect(f[0].amount).toBe(60);
  });
  it("counts week by week, not averaged", () => {
    const shifts = [...week46(), shift("2026-11-23", "08:00", "12:00")];
    expect(find(log(shifts), LATER, "overtime").length).toBe(1);
  });
  it("uses the 60 hour threshold for highway truck drivers", () => {
    expect(find(log(week46(), { overtimeIndustry: "highway_transport" }), LATER, "overtime")).toEqual([]);
  });
  it("is switched off for managers and with an averaging agreement", () => {
    expect(find(log(week46(), { role: "manager_supervisor" }), LATER, "overtime").map((x) => x.status)).toEqual(["refused"]);
    expect(find(log(week46(), { averaging: true }), LATER, "overtime").map((x) => x.status)).toEqual(["refused"]);
  });
  it("does not count breaks as hours", () => {
    expect(hoursBetweenDates(week46(), "2026-11-15", "2026-11-21", LATER)).toBe(46);
  });
});

describe("refusals", () => {
  const bad = () => log([shift("2026-11-16", "07:00", "21:00")]);
  it("refuses for non-employees and federal jobs", () => {
    const r = run(bad(), LATER, ontarioRules);
    expect(r.refused).toBe(false);
    const r2 = checkClock({ ...bad(), settings: { ...SET, employee: false } }, ontarioRules, { now: LATER });
    expect(r2.refused).toBe(true);
    expect(r2.findings.every((f) => f.status === "refused")).toBe(true);
  });
  it("asks before checking when coverage is unanswered", () => {
    const r = checkClock({ ...bad(), settings: { ...SET, employee: null } }, ontarioRules, { now: LATER });
    expect(r.findings.length).toBeGreaterThan(0);
    expect(r.findings.every((f) => f.status === "needs_info")).toBe(true);
  });
  it("refuses every check when the pack is past review", () => {
    const p = clonePack();
    p.review_by = "2026-11-01";
    const r = run(bad(), LATER, p);
    expect(r.refused).toBe(true);
    expect(r.findings.some((f) => f.status === "flag")).toBe(false);
  });
  it("switches one rule off when it is unverified", () => {
    const p = clonePack();
    p.rules.daily_rest!.status = "UNVERIFIED";
    expect(find(bad(), LATER, "daily_rest", p).map((f) => f.status)).toEqual(["refused"]);
    expect(find(bad(), LATER, "eating_period", p).map((f) => f.status)).toEqual(["flag"]);
  });
  it("switches every hours check off when the job exemption list is unverified", () => {
    const p = clonePack();
    p.rules.hours_exemptions!.status = "UNVERIFIED";
    const r = run(bad(), LATER, p);
    expect(r.findings.length).toBeGreaterThan(0);
    expect(r.findings.every((f) => f.status === "refused")).toBe(true);
  });
  it("switches the rest rules off for construction, but not the eating period", () => {
    const l = log([shift("2026-11-16", "07:00", "21:00")], { role: "construction" });
    expect(find(l, LATER, "daily_rest").map((f) => f.status)).toEqual(["refused"]);
    expect(find(l, LATER, "eating_period").map((f) => f.status)).toEqual(["flag"]);
  });
});

describe("the log", () => {
  it("start, break, back, done", () => {
    let l = emptyLog();
    l = startShift(l, at("2026-11-16", "08:00"));
    l = startShift(l, at("2026-11-16", "08:01")); // a second tap does not open a second shift
    l = startBreak(l, at("2026-11-16", "12:00"));
    l = endBreak(l, at("2026-11-16", "12:30"));
    l = endShift(l, at("2026-11-16", "16:30"));
    expect(l.shifts).toHaveLength(1);
    expect(workMs(l.shifts[0], LATER)).toBe(8 * H);
    expect(l.settings.since).toBe(at("2026-11-16", "08:00"));
  });
  it("counts real hours across the November clock change", () => {
    // DST ends Sun Nov 1 2026 at 2:00: 22:00 Sat to 06:00 Sun is 9 real hours.
    const s = shift("2026-10-31", "22:00", "06:00");
    expect(workMs(s, LATER)).toBe(9 * H);
    expect(hoursBetweenDates([s], "2026-10-25", "2026-10-31", LATER)).toBe(2);
    expect(hoursBetweenDates([s], "2026-11-01", "2026-11-07", LATER)).toBe(7);
  });
  it("rejects a damaged log instead of guessing", () => {
    expect(parseLog({ v: 1, settings: {}, shifts: [{ id: "x", start: "monday", end: null, breaks: [] }] })).toBeNull();
    expect(parseLog({ v: 2, settings: {}, shifts: [] })).toBeNull();
    expect(parseLog({ v: 1, settings: {}, shifts: [{ id: "a", start: 1, end: null, breaks: [] }, { id: "b", start: 2, end: null, breaks: [] }] })).toBeNull();
    expect(parseLog(JSON.parse(JSON.stringify(log([shift("2026-11-16", "08:00", "12:00")]))))?.shifts).toHaveLength(1);
  });
});

describe("wording and sources", () => {
  it("never uses advice or proof wording", () => {
    const l = log([shift("2026-11-16", "16:00", "00:00"), shift("2026-11-17", "06:00", "21:00"), shift("2026-11-18", "09:00", "10:00", [], { sentHomeEarly: true })]);
    const all = run(l, LATER).findings.map((f) => f.title + " " + f.text).join(" ");
    expect(all.length).toBeGreaterThan(200);
    expect(all).not.toMatch(/you are owed|you should|file a claim|your employer broke|illegal|violat|evidence|proof/i);
  });
  it("every clock rule quotes the saved law text word for word", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const norm = (t: string) => t.replace(/\s+/g, " ");
    const esa = norm(readFileSync(resolve(here, "../../../docs/sources/esa-2000-elaws-2026-11-11.txt"), "utf8"));
    const reg = norm(readFileSync(resolve(here, "../../../docs/sources/o-reg-285-01-elaws-2026-11-11.txt"), "utf8"));
    const R = ontarioRules.rules as any;
    for (const id of ["eating_period", "daily_rest", "between_shifts", "weekly_rest", "three_hour", "hours_exemptions"]) {
      const src = R[id].source_url.includes("regulation") ? reg : esa;
      expect(src.includes(norm(R[id].quote)), id).toBe(true);
    }
  });
});
