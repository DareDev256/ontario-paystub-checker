import { describe, it, expect } from "vitest";
import { checkPaystub, ontarioPublicHolidays, holidaysInRange, staleness, receiptText } from "../src/index.js";
import type { StubInput } from "../src/types.js";
import { fixturePack } from "./fixture-pack.js";

const TODAY = "2026-11-15";
const base = (over: Partial<StubInput> = {}): StubInput => ({
  province: "ON", isEmployee: true, employer: {}, role: {}, employment: { yearsOfService: 2 },
  payPeriod: { start: "2026-11-02", end: "2026-11-15" },
  hours: { regular: 80, weekly: [40, 40] }, rates: { regularHourly: 20 },
  earnings: { regular: 1600, overtime: 0, vacation: 64 }, vacationPaidEachCheque: true,
  gross: 1664, deductions: [{ label: "CPP", amount: 80 }, { label: "EI", amount: 27 }, { label: "Income tax", amount: 180 }], net: 1377,
  ...over,
});

describe("holidays", () => {
  it("knows the 2026 Ontario public holidays", () => {
    const d = Object.fromEntries(ontarioPublicHolidays(2026).map((h) => [h.name, h.date]));
    expect(d["Family Day"]).toBe("2026-02-16");
    expect(d["Good Friday"]).toBe("2026-04-03");
    expect(d["Victoria Day"]).toBe("2026-05-18");
    expect(d["Labour Day"]).toBe("2026-09-07");
    expect(d["Thanksgiving Day"]).toBe("2026-10-12");
  });
  it("knows 2027 Good Friday and Victoria Day", () => {
    const d = Object.fromEntries(ontarioPublicHolidays(2027).map((h) => [h.name, h.date]));
    expect(d["Good Friday"]).toBe("2027-03-26");
    expect(d["Victoria Day"]).toBe("2027-05-24");
  });
  it("finds holidays in a range spanning new year", () => {
    expect(holidaysInRange("2026-12-20", "2027-01-02").map((h) => h.date)).toEqual(["2026-12-25", "2026-12-26", "2027-01-01"]);
  });
});

describe("refusals", () => {
  it("refuses everything when the pack is past review", () => {
    const r = checkPaystub(base(), fixturePack({ review_by: "2026-11-01" }), { today: TODAY });
    expect(r.refused).toBe(true);
    expect(r.findings).toHaveLength(0);
  });
  it("refuses when a known change has passed without re-verification", () => {
    const p = fixturePack({ known_changes: [{ date: "2026-11-10", what: "A minimum wage change", rules: ["minimum_wage"] }] });
    expect(staleness(p, TODAY).stale).toBe(false); // verified 11-15, after the change
    p.rules.minimum_wage.verified_on = "2026-11-01"; // verified before the change
    expect(staleness(p, TODAY).staleRules).toEqual(["minimum_wage"]);
    const r = checkPaystub(base(), p, { today: TODAY });
    expect(r.refused).toBe(false); // only the affected check switches off
    expect(r.findings.find((x) => x.id === "minimum_wage")!.status).toBe("refused");
    expect(r.findings.find((x) => x.id === "overtime")!.status).not.toBe("refused");
  });
  it("refuses federally regulated employers", () => {
    expect(checkPaystub(base({ employer: { federallyRegulated: true } }), fixturePack(), { today: TODAY }).refused).toBe(true);
  });
  it("refuses contractors", () => {
    expect(checkPaystub(base({ isEmployee: false }), fixturePack(), { today: TODAY }).refused).toBe(true);
  });
  it("refuses other provinces", () => {
    expect(checkPaystub(base({ province: "BC" }), fixturePack(), { today: TODAY }).refused).toBe(true);
  });
  it("switches a check off when its rule is unverified", () => {
    const p = fixturePack();
    p.rules.overtime.status = "UNVERIFIED";
    const f = checkPaystub(base(), p, { today: TODAY }).findings.find((x) => x.id === "overtime")!;
    expect(f.status).toBe("refused");
    expect(f.difference ?? null).toBeNull();
  });
});

describe("checks", () => {
  it("passes a correct stub with zero total", () => {
    const r = checkPaystub(base(), fixturePack(), { today: TODAY });
    expect(r.refused).toBe(false);
    expect(r.totalDifference).toBe(0);
    expect(r.findings.filter((f) => f.status === "short")).toHaveLength(0);
  });
  it("finds a minimum wage gap with the start-of-period rate", () => {
    const r = checkPaystub(base({ rates: { regularHourly: 16 }, earnings: { regular: 1280, vacation: 51.2 }, gross: 1331.2, net: null }), fixturePack(), { today: TODAY });
    const f = r.findings.find((x) => x.id === "minimum_wage")!;
    expect(f.status).toBe("short");
    expect(f.difference).toBe(156); // 80 x 17.95 = 1436.00 - 1280
  });
  it("uses the lower rate when the wage rose mid-period", () => {
    const r = checkPaystub(base({ payPeriod: { start: "2026-09-28", end: "2026-10-11" }, earnings: { regular: 1400 }, rates: {}, vacationPaidEachCheque: false, gross: null }), fixturePack(), { today: TODAY });
    const f = r.findings.find((x) => x.id === "minimum_wage")!;
    expect(f.required).toBe(1408); // 80 x 17.60, not 17.95
    expect(f.difference).toBe(8);
  });
  it("needs weekly hours for overtime", () => {
    const r = checkPaystub(base({ hours: { regular: 80 } }), fixturePack(), { today: TODAY });
    expect(r.findings.find((x) => x.id === "overtime")!.status).toBe("needs_info");
  });
  it("finds unpaid overtime week by week", () => {
    const r = checkPaystub(base({ hours: { regular: 88, weekly: [50, 38] }, earnings: { regular: 1760, overtime: 0, vacation: 70.4 }, gross: 1830.4, net: null }), fixturePack(), { today: TODAY });
    const f = r.findings.find((x) => x.id === "overtime")!;
    expect(f.status).toBe("short");
    expect(f.difference).toBe(180); // 6h x 20 x 1.5
  });
  it("does not average two weeks into overtime", () => {
    // 46 + 42 = 88 over two weeks: only 2 hours of overtime, in week 1
    const r = checkPaystub(base({ hours: { regular: 88, weekly: [46, 42] }, earnings: { regular: 1760, overtime: 60, vacation: 72.8 }, gross: 1892.8, net: null }), fixturePack(), { today: TODAY });
    expect(r.findings.find((x) => x.id === "overtime")!.status).toBe("ok");
  });
  it("refuses overtime for an exempt manager", () => {
    const r = checkPaystub(base({ role: { exemptions: ["manager_supervisor"] }, hours: { regular: 80, weekly: [50, 50] } }), fixturePack(), { today: TODAY });
    expect(r.findings.find((x) => x.id === "overtime")!.status).toBe("refused");
  });
  it("applies 6% vacation pay at 5 years", () => {
    const r = checkPaystub(base({ employment: { yearsOfService: 5 } }), fixturePack(), { today: TODAY });
    const f = r.findings.find((x) => x.id === "vacation_pay")!;
    expect(f.status).toBe("short");
    expect(f.required).toBe(96);
    expect(f.difference).toBe(32);
  });
  it("computes public holiday pay with the divide-by-20 formula", () => {
    const r = checkPaystub(base({
      payPeriod: { start: "2026-10-05", end: "2026-10-18" },
      earnings: { regular: 1440, publicHoliday: 0, vacation: 57.6 }, hours: { regular: 72, weekly: [32, 40] }, gross: 1497.6, net: null,
      publicHolidays: { "2026-10-12": { worked: false, ordinarilyWorkingDay: true, prior4WeeksWages: 3200, prior4WeeksVacationPay: 128 } },
    }), fixturePack(), { today: TODAY });
    const f = r.findings.find((x) => x.id === "public_holiday_2026-10-12")!;
    expect(f.status).toBe("short");
    expect(f.required).toBe(166.4); // (3200 + 128) / 20
  });
  it("adds premium pay when the holiday was worked", () => {
    const r = checkPaystub(base({
      payPeriod: { start: "2026-10-05", end: "2026-10-18" },
      earnings: { regular: 1600, publicHoliday: 160, publicHolidayPremium: 240, vacation: 80 }, gross: 2080, net: null,
      publicHolidays: { "2026-10-12": { worked: true, hoursWorked: 8, prior4WeeksWages: 3200, prior4WeeksVacationPay: 0 } },
    }), fixturePack(), { today: TODAY });
    const f = r.findings.find((x) => x.id === "public_holiday_2026-10-12")!;
    expect(f.required).toBe(400); // 160 + 8 x 20 x 1.5
    expect(f.status).toBe("ok");
  });
  it("flags a till shortage deduction", () => {
    const r = checkPaystub(base({ deductions: [{ label: "Till shortage", amount: 25 }] }), fixturePack(), { today: TODAY });
    const f = r.findings.find((x) => x.id === "deduction_0")!;
    expect(f.status).toBe("flag");
    expect(f.section).toBe("ESA s.13(5)");
  });
  it("flags a stub whose own math does not add up", () => {
    const r = checkPaystub(base({ net: 1500 }), fixturePack(), { today: TODAY });
    expect(r.findings.find((x) => x.id === "arithmetic")!.status).toBe("flag");
  });
  it("never uses advice wording", () => {
    const r = checkPaystub(base({ employment: { yearsOfService: 6 }, hours: { regular: 88, weekly: [50, 38] } }), fixturePack(), { today: TODAY });
    const all = r.findings.map((f) => f.text).join(" ") + receiptText(base(), r);
    expect(all).not.toMatch(/you are owed|you should sue|file a claim now|your employer broke/i);
  });
});
