import type { CheckResult, Finding, ISODate, StubInput } from "./types.js";
import { type RulePack, staleness, isVerified } from "./rules.js";
import { toCents, toDollars } from "./money.js";
import {
  checkMinimumWage, checkOvertime, checkVacationPay, checkPublicHolidays,
  checkWageStatement, checkDeductions, checkArithmetic, checkPayroll,
} from "./checks.js";

function today(): ISODate {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Check a paystub against the Ontario ESA rule pack.
 * Refuses the whole check (no numbers at all) when: the province is not Ontario, the employer is federally
 * regulated, the person is not an employee, or the rule pack is stale. Never guesses.
 */
export function checkPaystub(input: StubInput, pack: RulePack, opts: { today?: ISODate } = {}): CheckResult {
  const now = opts.today ?? today();
  const meta = { pack: pack.pack, version: pack.version, verifiedOn: pack.verified_on, reviewBy: pack.review_by };
  const refuse = (reason: string): CheckResult => ({ refused: true, refusalReason: reason, findings: [], totalDifference: 0, rules: meta, notes: [] });

  const stale = staleness(pack, now);
  if (stale.stale) return refuse(`The rules in this tool are out of date, so it will not check anything until they are re-verified. ${stale.reason}`);
  if (input.province !== "ON") return refuse("This tool only knows Ontario's Employment Standards Act. Each province has its own law.");
  if (input.employer?.federallyRegulated) {
    const ex = pack.rules.coverage.federal_examples.join(", ");
    return refuse(`The ESA does not apply to employers under federal jurisdiction (for example ${ex}). Federal employment law covers them, and this tool does not check it.`);
  }
  if (input.isEmployee === false) {
    return refuse("The ESA covers employees, not independent contractors. Whether someone is an employee depends on the facts of the work, not the label in a contract. Community legal clinics give advice on that.");
  }
  if (!input.payPeriod?.start || !input.payPeriod?.end || input.payPeriod.start > input.payPeriod.end) {
    return refuse("The pay period start and end dates are needed to know which rules applied.");
  }

  const nums: (number | null | undefined)[] = [
    input.rates?.regularHourly, input.hours?.regular, ...(input.hours?.weekly ?? []), input.gross, input.net,
    input.earnings.regular, input.earnings.overtime, input.earnings.publicHoliday, input.earnings.publicHolidayPremium, input.earnings.vacation,
    ...(input.earnings.other ?? []).map((o) => o.amount), ...(input.deductions ?? []).map((d) => d.amount), input.employment?.yearsOfService,
    input.hours?.overtime, input.hours?.expectedWeeks,
    ...Object.values(input.publicHolidays ?? {}).flatMap((h) => [h.hoursWorked, h.prior4WeeksWages, h.prior4WeeksVacationPay]),
  ];
  if (nums.some((v) => typeof v === "number" && (v < 0 || !Number.isFinite(v)))) {
    return refuse("A number entered is negative or not a number. Check the entries against the stub.");
  }

  const ctx = { pack, staleRules: stale.staleRules, ruleReasons: stale.ruleReasons };
  const findings: Finding[] = [];
  findings.push(checkMinimumWage(input, ctx));
  findings.push(checkOvertime(input, ctx));
  findings.push(...checkPublicHolidays(input, ctx));
  findings.push(checkVacationPay(input, ctx));
  findings.push(checkWageStatement(input, ctx));
  findings.push(...checkDeductions(input, ctx));
  findings.push(...checkPayroll(input, ctx));
  const arith = checkArithmetic(input);
  if (arith) findings.push(arith);

  const totalCents = findings.filter((f) => f.status === "short").reduce((s, f) => s + toCents(f.difference ?? 0), 0);
  const notes: string[] = [
    "This is information about what the law says, not legal advice. It compares only the numbers entered with the ESA's minimum standards; it is not a finding that the stub is correct or incorrect.",
    "Not checked by this tool: commission, piece work and bonuses, tips you were paid, room and board, the three-hour rule, and termination or severance pay.",
  ];
  if (input.isEmployee === null || input.isEmployee === undefined) notes.push("This assumes you are an employee, not an independent contractor.");
  const rv = pack.rules.coverage;
  if (rv.reprisal_section) notes.push(`The ESA prohibits an employer from penalizing an employee for asking about their rights under it (${rv.reprisal_section}).`);
  if (input.employer?.unionized) {
    const c = pack.rules.claims;
    notes.push(`If a collective agreement covers you, ESA claims go through your union's grievance process${isVerified(c) && c.union_section ? ` (${c.union_section})` : ""}, and the agreement may give more than these minimums.`);
  }

  return { refused: false, findings, totalDifference: toDollars(totalCents), rules: meta, notes };
}
