import type { RulePack } from "../src/rules.js";

/** A logic-test fixture. Its numbers are deliberately round and are NOT the law; the real pack is tested in real-pack.test.ts. */
export function fixturePack(over: Partial<RulePack> = {}): RulePack {
  const v = { status: "VERIFIED" as const, section: "ESA s.X", source_url: "https://example.test", quote: "q", verified_on: "2026-11-15" };
  return {
    pack: "fixture", version: "0", verified_on: "2026-11-15", review_by: "2027-02-15", known_changes: [],
    rules: {
      minimum_wage: { ...v, section: "ESA s.23", values: [{ from: "2025-10-01", general: 17.6, student: 16.6, homeworker: 19.35 }, { from: "2026-10-01", general: 17.95, student: 16.9, homeworker: 19.75 }] },
      overtime: { ...v, section: "ESA s.22", threshold_hours: 44, multiplier: 1.5 },
      overtime_exemptions: { ...v, roles: [{ id: "manager_supervisor", label: "Managers and supervisors", section: "O. Reg. 285/01 s.8(b)" }] },
      public_holiday_pay: { ...v, section: "ESA s.24", divisor: 20, lookback_weeks: 4, premium_multiplier: 1.5 },
      vacation_pay: { ...v, section: "ESA s.35.2", rates: [{ min_years: 0, rate: 0.04 }, { min_years: 5, rate: 0.06 }] },
      wage_statement: { ...v, section: "ESA s.12", required: [{ id: "pay_period", label: "The pay period" }, { id: "wage_rate", label: "The wage rate" }, { id: "gross", label: "Gross wages" }, { id: "deductions_itemized", label: "Each deduction and its purpose", when: "deductions" }, { id: "net", label: "Net wages" }, { id: "vacation_pay", label: "Vacation pay paid", when: "vacation_paid" }] },
      deductions: { ...v, section: "ESA s.13", prohibited: [{ keywords: ["shortage", "till"], label: "Cash shortages", section: "ESA s.13(5)" }, { keywords: ["breakage", "damage"], label: "Faulty work or damaged property", section: "ESA s.13(5)" }], needs_written_authorization: [{ keywords: ["uniform"], label: "Uniforms" }], statutory: ["cpp", "ei", "income tax", "tax", "federal tax", "provincial tax"] },
      coverage: { ...v, federal_examples: ["banks"] },
      claims: { ...v, section: "ESA s.96(3)", limitation_years: 2, union_section: "ESA s.99" },
    },
    ...over,
  };
}
