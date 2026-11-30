import type { ISODate } from "./types.js";
import type { DailyRestRule, BetweenShiftsRule, WeeklyRestRule, EatingPeriodRule, ThreeHourRule, HoursExemptionsRule } from "./clock.js";

export type RuleStatus = "VERIFIED" | "UNVERIFIED";

export interface RuleBase {
  status: RuleStatus;
  section: string;
  source_url: string;
  quote: string;
  verified_on: ISODate | "";
}

export interface MinimumWageRule extends RuleBase {
  values: { from: ISODate; general: number; student: number; homeworker: number }[];
}
export interface OvertimeRule extends RuleBase {
  threshold_hours: number; multiplier: number;
  time_off_in_lieu_section?: string; averaging_section?: string; mixed_duties_section?: string; mixed_duties_text?: string; work_week_note?: string; max_week_hours?: number;
  special_thresholds?: { id: string; label: string; threshold: number; section: string }[];
}
export interface OvertimeExemptionsRule extends RuleBase { roles: { id: string; label: string; section: string }[]; parts_exempt_for_professionals?: string[]; refuse_all_pay_checks?: string[] }
export interface PublicHolidayPayRule extends RuleBase {
  divisor: number; lookback_weeks: number; premium_multiplier: number;
  premium_section?: string; exception_section?: string; worked_section?: string; non_working_day_section?: string;
  substitute_day_months?: number; exempt_roles?: string[]; non_working_day_text?: string; reprisal_section?: string; exempt_industries?: string[]; mixed_duties_text?: string; worked_options_text?: string;
}
export interface VacationPayRule extends RuleBase { rates: { min_years: number; rate: number }[]; each_cheque_section?: string; wages_excludes?: string }
export interface WageStatementRule extends RuleBase { required: { id: string; label: string; section?: string; when?: string }[]; not_required?: string }
export interface DeductionsRule extends RuleBase {
  prohibited: { keywords: string[]; label: string; section: string; conditional?: boolean }[];
  needs_written_authorization: { keywords: string[]; label: string }[];
  statutory: string[];
  tips?: { keywords: string[]; section: string; quote: string };
  statutory_match?: "whole_label" | "word";
}
export interface CoverageRule extends RuleBase { federal_examples: string[]; contractor_url?: string; reprisal_quote?: string; reprisal_section?: string }
export interface PayrollYear { cpp_rate: number; cpp_basic_exemption: number; ympe: number; cpp_max: number; cpp2_rate?: number; yampe?: number; cpp2_max?: number; ei_rate: number; ei_max_insurable: number; ei_max: number; note?: string }
export interface PayrollRule extends RuleBase { cpp_source_url?: string; years: Record<string, PayrollYear> }
export interface ClaimsRule extends RuleBase { limitation_years: number; union_section: string; portal_url?: string }

export interface RulePack {
  pack: string;
  version: string;
  verified_on: ISODate;
  review_by: ISODate;
  verified_against?: string;
  known_changes: { date: ISODate; what: string; rules: string[] }[];
  rules: {
    minimum_wage: MinimumWageRule;
    overtime: OvertimeRule;
    overtime_exemptions: OvertimeExemptionsRule;
    public_holiday_pay: PublicHolidayPayRule;
    vacation_pay: VacationPayRule;
    wage_statement: WageStatementRule;
    deductions: DeductionsRule;
    coverage: CoverageRule;
    payroll?: PayrollRule;
    claims: ClaimsRule;
    /** Hours rules the work clock checks against a worker's own log. */
    eating_period?: EatingPeriodRule;
    daily_rest?: DailyRestRule;
    between_shifts?: BetweenShiftsRule;
    weekly_rest?: WeeklyRestRule;
    three_hour?: ThreeHourRule;
    hours_exemptions?: HoursExemptionsRule;
  };
}

export type RuleId = keyof RulePack["rules"];

/**
 * Pack-level staleness: today is past review_by. A stale pack blocks every check: it never guesses.
 * Rule-level staleness: a known scheduled change has taken effect after a rule was last verified;
 * only the checks using that rule switch off.
 */
export function staleness(pack: RulePack, today: ISODate): { stale: boolean; reason?: string; staleRules: string[]; ruleReasons: Record<string, string> } {
  const staleRules: string[] = [];
  const ruleReasons: Record<string, string> = {};
  for (const ch of pack.known_changes) {
    if (ch.date <= today) {
      for (const id of ch.rules) {
        const r = (pack.rules as Record<string, RuleBase | undefined>)[id];
        if (!r || !r.verified_on || r.verified_on < ch.date) {
          if (!staleRules.includes(id)) staleRules.push(id);
          ruleReasons[id] = `${ch.what} took effect on ${ch.date}, and this rule has not been re-checked since.`;
        }
      }
    }
  }
  if (!pack.review_by || today > pack.review_by) {
    return { stale: true, reason: `These rules were last checked on ${pack.verified_on} and were due for review by ${pack.review_by}.`, staleRules, ruleReasons };
  }
  return { stale: false, staleRules, ruleReasons };
}

export function isVerified(r: RuleBase): boolean {
  return r.status === "VERIFIED" && !!r.section && !!r.source_url && !!r.verified_on;
}

/** The minimum wage row in force on a date (the latest row whose `from` is on or before it). */
export function minimumWageOn(rule: MinimumWageRule, date: ISODate) {
  const rows = [...rule.values].sort((a, b) => a.from.localeCompare(b.from));
  let found: (typeof rows)[number] | undefined;
  for (const r of rows) if (r.from <= date) found = r;
  return found;
}

export function vacationRate(rule: VacationPayRule, years: number): number {
  const rows = [...rule.rates].sort((a, b) => a.min_years - b.min_years);
  let rate = rows[0]?.rate ?? 0;
  for (const r of rows) if (years >= r.min_years) rate = r.rate;
  return rate;
}
