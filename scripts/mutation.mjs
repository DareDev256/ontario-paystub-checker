// Mutation check: break each rule or guard on purpose and confirm the test suite goes RED.
// A mutation that stays green means the tests cannot see that failure. Restores every file afterwards.
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PACK = resolve(root, "packages/engine/src/rules/on-esa.json");
const HOL = resolve(root, "packages/engine/src/holidays.ts");
const CHECKS = resolve(root, "packages/engine/src/checks.ts");
const CLOCK = resolve(root, "packages/engine/src/clock.ts");

const json = (f) => (obj) => { const p = JSON.parse(readFileSync(PACK, "utf8")); f(p); return JSON.stringify(p, null, 2); };
const text = (from, to) => (s) => { if (!s.includes(from)) throw new Error(`mutation anchor not found: ${from}`); return s.replace(from, to); };

const mutations = [
  { name: "overtime threshold 44 -> 40", file: PACK, apply: json((p) => { p.rules.overtime.threshold_hours = 40; }) },
  { name: "overtime multiplier 1.5 -> 1.4", file: PACK, apply: json((p) => { p.rules.overtime.multiplier = 1.4; }) },
  { name: "general minimum wage 17.95 -> 17.94", file: PACK, apply: json((p) => { p.rules.minimum_wage.values.find((v) => v.from === "2026-10-01").general = 17.94; }) },
  { name: "public holiday divisor 20 -> 21", file: PACK, apply: json((p) => { p.rules.public_holiday_pay.divisor = 21; }) },
  { name: "public holiday premium 1.5 -> 1.0", file: PACK, apply: json((p) => { p.rules.public_holiday_pay.premium_multiplier = 1.0; }) },
  { name: "vacation 4% -> 5%", file: PACK, apply: json((p) => { p.rules.vacation_pay.rates[0].rate = 0.05; }) },
  { name: "vacation 6% starts at 6 years, not 5", file: PACK, apply: json((p) => { p.rules.vacation_pay.rates[1].min_years = 6; }) },
  { name: "dine-and-dash (s.13(6)) rule removed", file: PACK, apply: json((p) => { p.rules.deductions.prohibited = p.rules.deductions.prohibited.filter((x) => x.section !== "ESA s.13(6)"); }) },
  { name: "highway transport threshold 60 -> 50", file: PACK, apply: json((p) => { p.rules.overtime.special_thresholds.find((x) => x.id === "highway_transport").threshold = 50; }) },
  { name: "rule pack review date passed", file: PACK, apply: json((p) => { p.review_by = "2026-11-01"; }) },
  { name: "minimum wage rule marked unverified", file: PACK, apply: json((p) => { p.rules.minimum_wage.status = "UNVERIFIED"; }) },
  { name: "Thanksgiving = first Monday of October", file: HOL, apply: text("iso(nthWeekday(year, 9, 1, 2))", "iso(nthWeekday(year, 9, 1, 1))") },
  { name: "overtime averaged across weeks (not week by week)", file: CHECKS, apply: text("const over = Math.max(0, Math.round((h - threshold) * 100) / 100);", "const avg = weekly.reduce((a, b) => a + b, 0) / weekly.length; const over = Math.max(0, Math.round((avg - threshold) * 100) / 100);") },
  { name: "minimum wage uses end-of-period rate", file: CHECKS, apply: text("const minRate = startRow[kind];", "const minRate = (endRow ?? startRow)[kind];") },
  { name: "tips rule removed", file: PACK, apply: json((p) => { delete p.rules.deductions.tips; }) },
  { name: "damage moved back to banned deductions", file: PACK, apply: json((p) => { p.rules.deductions.prohibited.push({ keywords: ["damage", "damaged"], label: "Damage", section: "ESA s.13(5)" }); }) },
  { name: "cash shortage made unconditional", file: PACK, apply: json((p) => { p.rules.deductions.prohibited.forEach((x) => { x.conditional = false; }); }) },
  { name: "non-working-day holiday treated as unpaid holiday", file: CHECKS, apply: text("if (!facts.worked && facts.ordinarilyWorkingDay === false) {", "if (false) {") },
  { name: "commission refusal removed", file: CHECKS, apply: text("if (input.role?.commissionOrPiece) {", "if (false) {") },
  { name: "special-rule jobs not refused", file: PACK, apply: json((p) => { p.rules.overtime_exemptions.refuse_all_pay_checks = ["regulated_professional"]; }) },
  { name: "overtime derives a rate over the pay period", file: CHECKS, apply: text("return input.rates?.regularHourly ? toCents(input.rates.regularHourly) : null;", "return input.rates?.regularHourly ? toCents(input.rates.regularHourly) : (input.hours?.regular && input.earnings.regular ? Math.round(toCents(input.earnings.regular) / input.hours.regular) : null);") },
  { name: "statutory deductions checked before banned ones (word match)", file: PACK, apply: json((p) => { p.rules.deductions.statutory_match = "word"; }) },
  { name: "wage-change flag removed", file: CHECKS, apply: text("if (regCents + 1 >= requiredCents && endRow && endRow.from > input.payPeriod.start && effective + 0.5 < toCents(endRow[kind])) {", "if (false) {") },
  { name: "168-hour week guard removed", file: CHECKS, apply: text("if (weekly.some((h) => h < 0 || h > maxWeek)) {", "if (false) {") },
  { name: "negative-number refusal removed", file: resolve(root, "packages/engine/src/check.ts"), apply: text("if (nums.some((v) => typeof v === \"number\" && (v < 0 || !Number.isFinite(v)))) {", "if (false) {") },
  { name: "unanswered working-day question assumed yes", file: CHECKS, apply: text("if (!facts.worked && (facts.ordinarilyWorkingDay === null || facts.ordinarilyWorkingDay === undefined)) {", "if (false) {") },
  { name: "negative holiday facts not refused", file: resolve(root, "packages/engine/src/check.ts"), apply: text("...Object.values(input.publicHolidays ?? {}).flatMap((h) => [h.hoursWorked, h.prior4WeeksWages, h.prior4WeeksVacationPay]),", "") },
  { name: "bare 'tax' passed as statutory", file: PACK, apply: json((p) => { p.rules.deductions.statutory.push("tax"); }) },
  { name: "federal employers not refused", file: resolve(root, "packages/engine/src/check.ts"), apply: text("if (input.employer?.federallyRegulated) {", "if (false && input.employer?.federallyRegulated) {") },
  // Work clock (ESA hours rules against a worker's own log)
  { name: "clock: eating period 30 -> 20 minutes", file: PACK, apply: json((p) => { p.rules.eating_period.minutes = 20; }) },
  { name: "clock: eating period after 6 hours, not 5", file: PACK, apply: json((p) => { p.rules.eating_period.max_hours = 6; }) },
  { name: "clock: short breaks reset the 5 hour count", file: CLOCK, apply: text("if (b - a >= eatMs) { consider(a); runStart = b; }", "if (b - a >= 0) { consider(a); runStart = b; }") },
  { name: "clock: daily rest 11 -> 10 hours", file: PACK, apply: json((p) => { p.rules.daily_rest.hours = 10; }) },
  { name: "clock: on-call exception (s.18(2)) ignored", file: CLOCK, apply: text("if (inWindow.some((x) => x.onCallCalledIn)) continue;", "") },
  { name: "clock: between shifts 8 -> 7 hours", file: PACK, apply: json((p) => { p.rules.between_shifts.hours = 7; }) },
  { name: "clock: between shifts 13 hour total -> 16", file: PACK, apply: json((p) => { p.rules.between_shifts.combined_limit_hours = 16; }) },
  { name: "clock: weekly rest 24 -> 23 hours", file: PACK, apply: json((p) => { p.rules.weekly_rest.week_hours = 23; }) },
  { name: "clock: two-week option (48 h) not checked", file: CLOCK, apply: text("if (pairs.some(([a, b]) => longestFree(allWork, a, b) >= wr.two_week_hours * HOUR)) continue;", "") },
  { name: "clock: weeks before the log began are judged", file: CLOCK, apply: text("if (!W.complete || !W.covered || W.hours === 0) continue;", "if (!W.complete || W.hours === 0) continue;") },
  { name: "clock: three hour rule 3 -> 2 hours", file: PACK, apply: json((p) => { p.rules.three_hour.hours = 2; }) },
  { name: "clock: storm exception (s.21.2(2)) ignored", file: CLOCK, apply: text("} else if (s.beyondControl) {", "} else if (false) {") },
  { name: "clock: breaks counted as hours worked", file: CLOCK, apply: text("  for (const [a, b] of breaksOf(s, now)) {\n    if (a > cur) out.push([cur, a]);", "  for (const [a, b] of [] as Iv[]) {\n    if (a > cur) out.push([cur, a]);") },
  { name: "clock: job exemptions ignored", file: CLOCK, apply: text("else if (role && role.off.includes(id))", "else if (false)") },
  { name: "clock: unanswered coverage treated as yes", file: CLOCK, apply: text("else if (settings.employee == null) out[id]", "else if (false) out[id]") },
  { name: "clock: hours_exemptions unverified does not stop checks", file: CLOCK, apply: text("if (!ex || !isVerified(ex)) for", "if (false) for") },
  { name: "clock: work weeks start Monday whatever the setting", file: CLOCK, apply: text("const ws = log.settings.weekStartsOn ?? 0;", "const ws = 1;") },
];

let red = 0;
const results = [];
for (const m of mutations) {
  const orig = readFileSync(m.file, "utf8");
  let status;
  try {
    writeFileSync(m.file, m.apply(orig));
    try {
      execSync("npx vitest run --reporter=dot", { cwd: root, stdio: "pipe" });
      status = "GREEN (not caught)";
    } catch {
      status = "RED (caught)";
      red++;
    }
  } finally {
    writeFileSync(m.file, orig);
  }
  results.push([m.name, status]);
  console.log(`${status.padEnd(20)} ${m.name}`);
}
console.log(`\n${red}/${mutations.length} mutations caught.`);
process.exit(red === mutations.length ? 0 : 1);
