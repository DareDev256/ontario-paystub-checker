import { describe, it, expect } from "vitest";
import { checkPaystub, ontarioRules, isVerified, staleness } from "../src/index.js";
import type { StubInput } from "../src/types.js";

const TODAY = "2026-11-15";
const stub = (over: Partial<StubInput> = {}): StubInput => ({
  province: "ON", isEmployee: true, employer: {}, role: {}, employment: { yearsOfService: 1 },
  payPeriod: { start: "2026-11-02", end: "2026-11-15", payDate: "2026-11-20", frequency: "biweekly" },
  hours: { regular: 80, weekly: [40, 40] }, rates: { regularHourly: 18 },
  earnings: { regular: 1440, overtime: 0, vacation: 57.6 }, vacationPaidEachCheque: true,
  gross: 1497.6, deductions: [{ label: "CPP", amount: 81.09 }, { label: "EI", amount: 24.41 }, { label: "Income Tax", amount: 140 }], net: 1252.1,
  ...over,
});

describe("real Ontario rule pack", () => {
  it("every rule is verified with a section, source and date", () => {
    for (const [id, r] of Object.entries(ontarioRules.rules)) {
      expect(isVerified(r as any), id).toBe(true);
      expect((r as any).quote.length, id).toBeGreaterThan(20);
    }
  });
  it("is not stale today", () => {
    const s = staleness(ontarioRules, TODAY);
    expect(s.stale).toBe(false);
    expect(s.staleRules).toEqual([]);
  });
  it("switches off only CPP/EI after 2028-01-01 and only minimum wage after 2027-10-01 (until re-verified)", () => {
    expect(staleness(ontarioRules, "2027-01-02").staleRules).toEqual([]); // 2027 CPP/EI already in the pack
    expect(staleness(ontarioRules, "2027-10-02").staleRules).toEqual(["minimum_wage"]);
    expect(staleness(ontarioRules, "2028-01-02").staleRules).toEqual(["minimum_wage", "payroll"]);
    expect(staleness(ontarioRules, "2027-01-02").stale).toBe(false);
    expect(staleness(ontarioRules, "2027-02-16").stale).toBe(true); // past review_by: whole tool blocks
  });
  it("uses $17.95 general minimum wage from 2026-10-01", () => {
    const r = checkPaystub(stub({ rates: { regularHourly: 17.5 }, earnings: { regular: 1400, vacation: 56 }, gross: 1456, net: null, deductions: [] }), ontarioRules, { today: TODAY });
    const f = r.findings.find((x) => x.id === "minimum_wage")!;
    expect(f.status).toBe("short");
    expect(f.required).toBe(1436); // 80 x 17.95
    expect(f.difference).toBe(36);
  });
  it("passes a clean $18/h stub with every check ok", () => {
    const r = checkPaystub(stub(), ontarioRules, { today: TODAY });
    const bad = r.findings.filter((f) => !["ok", "needs_info"].includes(f.status));
    expect(bad.map((b) => `${b.id}:${b.status}:${b.text}`)).toEqual([]);
    expect(r.totalDifference).toBe(0);
  });
  it("applies the 60-hour threshold for highway truck drivers", () => {
    const r = checkPaystub(stub({ role: { overtimeIndustry: "highway_transport" }, hours: { regular: 110, weekly: [55, 55] }, earnings: { regular: 1980, overtime: 0, vacation: 79.2 }, gross: 2059.2, net: null, deductions: [] }), ontarioRules, { today: TODAY });
    expect(r.findings.find((x) => x.id === "overtime")!.status).toBe("ok");
  });
  it("refuses minimum wage, overtime, holiday and vacation for regulated professionals, but still checks deductions", () => {
    const r = checkPaystub(stub({ role: { exemptions: ["regulated_professional"] }, deductions: [{ label: "Till shortage", amount: 20 }] }), ontarioRules, { today: TODAY });
    for (const id of ["minimum_wage", "overtime", "vacation_pay"]) expect(r.findings.find((x) => x.id === id)!.status, id).toBe("refused");
    expect(r.findings.find((x) => x.id === "deduction_0")!.status).toBe("flag");
  });
  it("vacation pay is 4% at 4 completed years and 6% at exactly 5 (s.35.2 boundary)", () => {
    const at = (years: number) => checkPaystub(stub({ employment: { yearsOfService: years }, vacationPaidEachCheque: true, earnings: { regular: 1440, vacation: 0 }, gross: null, net: null, deductions: [] }), ontarioRules, { today: TODAY }).findings.find((x) => x.id === "vacation_pay")!;
    expect(at(4).required).toBe(57.6);
    expect(at(5).required).toBe(86.4);
  });
  it("flags a dine-and-dash deduction under s.13(6)", () => {
    const r = checkPaystub(stub({ deductions: [{ label: "Table 12 walkout", amount: 64.5 }] }), ontarioRules, { today: TODAY });
    expect(r.findings.find((x) => x.id === "deduction_0")!.section).toBe("ESA s.13(6)");
  });
  it("does not require hours worked on the wage statement", () => {
    const r = checkPaystub(stub({ statementHas: { pay_period: true, wage_rate: true, gross: true, deductions_itemized: true, net: true, vacation_pay: true } }), ontarioRules, { today: TODAY });
    expect(r.findings.find((x) => x.id === "wage_statement")!.status).toBe("ok");
  });
  it("names the federal examples from ontario.ca when refusing", () => {
    const r = checkPaystub(stub({ employer: { federallyRegulated: true } }), ontarioRules, { today: TODAY });
    expect(r.refusalReason).toMatch(/airlines, banks/);
  });

  it("tips follow s.14.2 to s.14.4, not written authorization", () => {
    const f = checkPaystub(stub({ deductions: [{ label: "Tip out", amount: 30 }] }), ontarioRules, { today: TODAY }).findings.find((x) => x.id === "deduction_0")!;
    expect(f.section).toBe("ESA s.14.2 to s.14.4");
  });
  it("a damage deduction is a written-authorization deduction, not a banned one (s.13(5)(b)(ii) has no damage)", () => {
    const f = checkPaystub(stub({ deductions: [{ label: "Damaged equipment", amount: 40 }] }), ontarioRules, { today: TODAY }).findings.find((x) => x.id === "deduction_0")!;
    expect(f.section).toBe("ESA s.13");
    expect(f.text).toMatch(/written authorization/);
  });
  it("a cash shortage is banned only when someone else had access", () => {
    const f = checkPaystub(stub({ deductions: [{ label: "Cash shortage", amount: 20 }] }), ontarioRules, { today: TODAY }).findings.find((x) => x.id === "deduction_0")!;
    expect(f.section).toBe("ESA s.13(5)(b)(ii)");
    expect(f.text).toMatch(/someone other than you also had access/);
  });
  it("a holiday on a non-working day is a substitute-day flag, not a pay gap (s.29)", () => {
    const r = checkPaystub(stub({ payPeriod: { start: "2026-10-05", end: "2026-10-18" }, earnings: { regular: 1440, vacation: 57.6 }, gross: null, net: null, deductions: [],
      publicHolidays: { "2026-10-12": { worked: false, ordinarilyWorkingDay: false, prior4WeeksWages: 3200, prior4WeeksVacationPay: 0 } } }), ontarioRules, { today: TODAY });
    const f = r.findings.find((x) => x.id === "public_holiday_2026-10-12")!;
    expect(f.status).toBe("flag");
    expect(r.totalDifference).toBe(0);
  });
  it("commission or piece work switches off the minimum wage check", () => {
    const r = checkPaystub(stub({ role: { commissionOrPiece: true }, rates: { regularHourly: 10 }, earnings: { regular: 800, vacation: 32 } }), ontarioRules, { today: TODAY });
    expect(r.findings.find((x) => x.id === "minimum_wage")!.status).toBe("refused");
  });
  it("other special-rule jobs refuse the pay checks", () => {
    const r = checkPaystub(stub({ role: { exemptions: ["other_special_rules"] } }), ontarioRules, { today: TODAY });
    for (const id of ["minimum_wage", "overtime", "vacation_pay"]) expect(r.findings.find((x) => x.id === id)!.status, id).toBe("refused");
  });
  it("overtime needs the stated hourly rate, not one derived over the pay period", () => {
    const r = checkPaystub(stub({ rates: {}, hours: { regular: 80, weekly: [50, 30] } }), ontarioRules, { today: TODAY });
    expect(r.findings.find((x) => x.id === "overtime")!.status).toBe("needs_info");
  });
});

describe("round 2 audit guards", () => {
  const T2 = "2026-11-15";
  const ded = (label: string) => checkPaystub(stub({ deductions: [{ label, amount: 25 }] }), ontarioRules, { today: T2 }).findings.find((x) => x.id === "deduction_0")!;
  it("a banned deduction with 'tax' in its label is still flagged, not passed as statutory", () => {
    for (const l of ["Till shortage tax", "Dine and dash - tax", "Cash short (garnish)", "Faulty work - fit"]) expect(ded(l).status, l).toBe("flag");
  });
  it("statutory deductions match whole labels only", () => {
    for (const l of ["CPP", "CPP2", "EI", "EI premium", "Income Tax", "Federal Tax", "Union dues"]) expect(ded(l).status, l).toBe("ok");
    for (const l of ["Staff tax", "Meal tax", "Equipment tax"]) expect(ded(l).status, l).toBe("flag");
  });
  it("a pay period spanning a wage increase flags pay that only meets the old rate", () => {
    const r = checkPaystub(stub({ payPeriod: { start: "2026-09-28", end: "2026-10-11" }, rates: { regularHourly: 17.6 }, earnings: { regular: 1408, vacation: 56.32 }, gross: null, net: null, deductions: [] }), ontarioRules, { today: T2 });
    expect(r.findings.find((x) => x.id === "minimum_wage")!.status).toBe("flag");
  });
  it("refuses a week over 168 hours and a wrong number of weeks", () => {
    expect(checkPaystub(stub({ hours: { regular: 80, weekly: [200, 40] } }), ontarioRules, { today: T2 }).findings.find((x) => x.id === "overtime")!.status).toBe("needs_info");
    expect(checkPaystub(stub({ hours: { regular: 80, weekly: [40], expectedWeeks: 2 } }), ontarioRules, { today: T2 }).findings.find((x) => x.id === "overtime")!.status).toBe("needs_info");
  });
  it("refuses negative numbers", () => {
    expect(checkPaystub(stub({ earnings: { regular: 1440, vacation: -64 } }), ontarioRules, { today: T2 }).refused).toBe(true);
  });
  it("a worked holiday with a substitute day is not checked on this stub", () => {
    const r = checkPaystub(stub({ payPeriod: { start: "2026-10-05", end: "2026-10-18" }, publicHolidays: { "2026-10-12": { worked: true, hoursWorked: 8, substituteDay: true } } }), ontarioRules, { today: T2 });
    expect(r.findings.find((x) => x.id === "public_holiday_2026-10-12")!.status).toBe("refused");
  });
  it("a holiday not worked with the working-day question unanswered needs info", () => {
    const r = checkPaystub(stub({ payPeriod: { start: "2026-10-05", end: "2026-10-18" }, publicHolidays: { "2026-10-12": { worked: false, prior4WeeksWages: 3200 } } }), ontarioRules, { today: T2 });
    expect(r.findings.find((x) => x.id === "public_holiday_2026-10-12")!.status).toBe("needs_info");
  });
  it("seasonal hotel and restaurant work with room and board refuses public holiday checks (O. Reg. 285/01 s.9(1)(j))", () => {
    const r = checkPaystub(stub({ role: { overtimeIndustry: "seasonal_hospitality" }, payPeriod: { start: "2026-10-05", end: "2026-10-18" }, publicHolidays: { "2026-10-12": { worked: false, ordinarilyWorkingDay: true, prior4WeeksWages: 3200 } } }), ontarioRules, { today: T2 });
    expect(r.findings.find((x) => x.id === "public_holiday_pay")!.status).toBe("refused");
  });
  it("a partly marked wage statement is not reported OK", () => {
    const r = checkPaystub(stub({ statementHas: { pay_period: true } }), ontarioRules, { today: T2 });
    expect(r.findings.find((x) => x.id === "wage_statement")!.status).toBe("needs_info");
  });
});

describe("refuter guards", () => {
  it("refuses negative overtime hours and negative holiday facts", () => {
    expect(checkPaystub(stub({ hours: { regular: 80, overtime: -4, weekly: [40, 40] } }), ontarioRules, { today: "2026-11-15" }).refused).toBe(true);
    const h = (f: any) => checkPaystub(stub({ payPeriod: { start: "2026-12-14", end: "2026-12-27" }, publicHolidays: { "2026-12-25": { worked: false, ordinarilyWorkingDay: true, ...f }, "2026-12-26": { worked: false, ordinarilyWorkingDay: false } } }), ontarioRules, { today: "2026-11-15" });
    expect(h({ prior4WeeksWages: -3000, prior4WeeksVacationPay: 0 }).refused).toBe(true);
    expect(h({ prior4WeeksWages: 3000, prior4WeeksVacationPay: -10 }).refused).toBe(true);
    expect(checkPaystub(stub({ payPeriod: { start: "2026-10-05", end: "2026-10-18" }, publicHolidays: { "2026-10-12": { worked: true, hoursWorked: -8, prior4WeeksWages: 3200 } } }), ontarioRules, { today: "2026-11-15" }).refused).toBe(true);
  });
  it("generic tax and union labels are not passed as statutory", () => {
    for (const l of ["Tax", "Employee tax", "Union", "Staff tax", "Parking CPP", "Uniform EI", "Shortage income tax"]) {
      const f = checkPaystub(stub({ deductions: [{ label: l, amount: 25 }] }), ontarioRules, { today: "2026-11-15" }).findings.find((x) => x.id === "deduction_0")!;
      expect(f.status, l).toBe("flag");
    }
  });
});
