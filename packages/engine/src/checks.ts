import type { Finding, StubInput } from "./types.js";
import { type RulePack, type RuleBase, isVerified, minimumWageOn, vacationRate } from "./rules.js";
import { toCents, toDollars, mulCents, fmt } from "./money.js";
import { holidaysInRange } from "./holidays.js";

export type Ctx = { pack: RulePack; staleRules: string[]; ruleReasons: Record<string, string> };

/*
 * Wording rule (information, not advice): every finding says what the numbers entered show, what the ESA
 * formula gives, and the calculated difference. It never says a person is owed money, that an employer broke
 * the law, or what legal step to take.
 */

function off(id: string, title: string, ctx: Ctx, ruleId: string, rule: RuleBase): Finding | null {
  if (!isVerified(rule)) {
    return { id, title, status: "refused", text: "This check is switched off because its rule has not been verified against the law's own text. It will not guess.", section: "", sourceUrl: "" };
  }
  if (ctx.staleRules.includes(ruleId)) {
    return { id, title, status: "refused", text: `This check is switched off until its rule is re-checked. ${ctx.ruleReasons[ruleId] ?? ""}`.trim(), section: rule.section, sourceUrl: rule.source_url };
  }
  return null;
}

/** Jobs outside the pay parts of the ESA (regulated professionals, and other special-rule jobs this tool does not model). */
function specialRefusal(input: StubInput, ctx: Ctx, id: string, title: string, part: string): Finding | null {
  const ex = ctx.pack.rules.overtime_exemptions;
  const ids = ex.refuse_all_pay_checks ?? ["regulated_professional"];
  const hit = ex.roles.find((r) => ids.includes(r.id) && (input.role?.exemptions ?? []).includes(r.id));
  if (!hit) return null;
  if (hit.id === "regulated_professional" && !(ex.parts_exempt_for_professionals ?? []).includes(part)) return null;
  const text = hit.id === "regulated_professional"
    ? `This part of the ESA does not apply to ${hit.label.toLowerCase()} (${hit.section}).`
    : `These jobs have their own rules or exemptions (${hit.section}), which this tool does not check.`;
  return { id, title, status: "refused", section: hit.section, sourceUrl: ex.source_url, text };
}

/** The hourly rate as printed. Overtime and premium pay need it; a rate derived over a whole pay period can be wrong. */
function statedRateCents(input: StubInput): number | null {
  return input.rates?.regularHourly ? toCents(input.rates.regularHourly) : null;
}

/* ---------- 1. Minimum wage (ESA s.23, s.23.1) ---------- */
export function checkMinimumWage(input: StubInput, ctx: Ctx): Finding {
  const r = ctx.pack.rules.minimum_wage;
  const title = "Minimum wage";
  const o = off("minimum_wage", title, ctx, "minimum_wage", r) ?? specialRefusal(input, ctx, "minimum_wage", title, "minimum_wage");
  if (o) return o;
  const base = { id: "minimum_wage", title, section: r.section, sourceUrl: r.source_url };
  if (input.role?.commissionOrPiece) {
    return { ...base, status: "refused", text: "Commission, piece work and production bonuses change how the minimum wage is worked out. This tool does not check those." };
  }
  const hours = input.hours?.regular;
  const regular = input.earnings.regular;
  if (!hours || hours <= 0 || regular === null || regular === undefined) {
    return { ...base, status: "needs_info", text: "To check the minimum wage, the regular (non-overtime) hours and regular pay for this period are needed.", needs: ["regular hours", "regular pay"] };
  }
  const startRow = minimumWageOn(r, input.payPeriod.start);
  const endRow = minimumWageOn(r, input.payPeriod.end);
  if (!startRow) return { ...base, status: "refused", text: "This pay period is older than the minimum wage rates this tool holds." };
  const kind = input.role?.homeworker ? "homeworker" : input.role?.student ? "student" : "general";
  // Conservative: the rate in force at the START of the period, so a difference is never over-stated.
  const minRate = startRow[kind];
  const regCents = toCents(regular);
  const requiredCents = Math.round(toCents(minRate) * hours);
  const effective = regCents / hours;
  const label = kind === "general" ? "General" : kind === "student" ? "Student" : "Homeworker";
  const working = [
    `Regular pay ${fmt(regular)} for ${hours} regular hours = ${fmt(toDollars(effective))} an hour.`,
    `${label} minimum wage in force on ${input.payPeriod.start}: ${fmt(minRate)} an hour.`,
    `${hours} hours × ${fmt(minRate)} = ${fmt(toDollars(requiredCents))}.`,
  ];
  if (endRow && endRow.from > input.payPeriod.start) working.push(`The minimum wage changed on ${endRow.from}, inside this pay period. This used the lower, earlier rate, so any difference shown is the smallest possible.`);
  if (regCents + 1 >= requiredCents && endRow && endRow.from > input.payPeriod.start && effective + 0.5 < toCents(endRow[kind])) {
    return { ...base, status: "flag", shown: regular, required: toDollars(requiredCents), working,
      text: `The minimum wage rose to ${fmt(endRow[kind])} on ${endRow.from}, inside this pay period. Regular pay works out to ${fmt(toDollars(effective))} an hour: at or above the earlier ${fmt(minRate)} rate, but below the new one. Hours worked from ${endRow.from} are at the new rate; this tool does not split the period, so it does not give a number.` };
  }
  if (regCents + 1 >= requiredCents) {
    return { ...base, status: "ok", shown: regular, required: toDollars(requiredCents), difference: 0, working, text: `Using the numbers entered, regular pay works out to ${fmt(toDollars(effective))} an hour, at or above the ${fmt(minRate)} minimum.` };
  }
  const diff = requiredCents - regCents;
  return {
    ...base, status: "short", shown: regular, required: toDollars(requiredCents), difference: toDollars(diff), working,
    text: `Using the numbers entered, ${hours} regular hours at the ${fmt(minRate)} minimum come to ${fmt(toDollars(requiredCents))}. This stub shows ${fmt(regular)}. The calculated difference is ${fmt(toDollars(diff))}.`,
  };
}

/* ---------- 2. Overtime (ESA s.22) ---------- */
export function checkOvertime(input: StubInput, ctx: Ctx): Finding {
  const r = ctx.pack.rules.overtime;
  const ex = ctx.pack.rules.overtime_exemptions;
  const title = "Overtime pay";
  const o = off("overtime", title, ctx, "overtime", r) ?? specialRefusal(input, ctx, "overtime", title, "overtime");
  if (o) return o;
  const base = { id: "overtime", title, section: r.section, sourceUrl: r.source_url };
  const special = ex.refuse_all_pay_checks ?? ["regulated_professional"];
  const exemptions = (input.role?.exemptions ?? []).filter((x) => !special.includes(x));
  if (exemptions.length) {
    const exOff = off("overtime", title, ctx, "overtime_exemptions", ex);
    if (exOff) return exOff;
    const hit = ex.roles.find((x) => exemptions.includes(x.id));
    if (hit) {
      return {
        ...base, status: "refused", section: hit.section, sourceUrl: ex.source_url,
        text: `ESA overtime does not apply to ${hit.label.toLowerCase()} (${hit.section}). ${r.mixed_duties_text ?? ""}`.trim(),
      };
    }
  }
  if (input.role?.overtimeAveraging) {
    return { ...base, status: "refused", section: r.averaging_section ?? r.section, text: "An overtime averaging agreement changes how overtime is counted, and its terms are not on the stub. This tool does not check overtime under an averaging agreement." };
  }
  let threshold = r.threshold_hours;
  let thresholdNote = "";
  if (input.role?.overtimeIndustry) {
    const sp = (r.special_thresholds ?? []).find((x) => x.id === input.role!.overtimeIndustry);
    if (!sp) return { ...base, status: "refused", text: "This industry is not one this tool knows the overtime threshold for." };
    threshold = sp.threshold;
    thresholdNote = `${sp.label}: overtime starts after ${sp.threshold} hours a week (${sp.section}).`;
  }
  const weekly = input.hours?.weekly;
  if (!weekly || weekly.length === 0 || weekly.some((h) => h === null || h === undefined || Number.isNaN(h))) {
    return { ...base, status: "needs_info", text: `Ontario counts overtime work week by work week, after ${threshold} hours. A paystub shows the whole pay period, so the hours worked in each work week are needed. ${r.work_week_note ?? ""}`.trim(), needs: ["hours worked in each work week ending in this pay period"] };
  }
  const maxWeek = r.max_week_hours ?? 168;
  if (weekly.some((h) => h < 0 || h > maxWeek)) {
    return { ...base, status: "needs_info", text: `A week's hours entered are below 0 or above ${maxWeek}, the hours in a week. Check the hours entered for each week.`, needs: ["hours worked in each work week, between 0 and 168"] };
  }
  const expected = input.hours?.expectedWeeks;
  if (expected && weekly.length !== expected) {
    return { ...base, status: "needs_info", text: `This pay period has ${expected} work weeks ending in it, but hours were given for ${weekly.length}. Each work week is needed.`, needs: ["hours worked in each work week ending in this pay period"] };
  }
  const rate = statedRateCents(input);
  if (rate === null) return { ...base, status: "needs_info", text: "Your regular hourly rate is needed to work out overtime pay. If you are paid a salary, the rate depends on each week's pay and hours, which this tool does not work out.", needs: ["regular hourly rate"] };
  let otHours = 0;
  let requiredCents = 0;
  const working: string[] = thresholdNote ? [thresholdNote] : [];
  weekly.forEach((h, i) => {
    const over = Math.max(0, Math.round((h - threshold) * 100) / 100);
    if (over > 0) {
      const c = Math.round(rate * r.multiplier * over);
      requiredCents += c;
      otHours += over;
      working.push(`Week ${i + 1}: ${h} hours, ${over} over ${threshold}. ${over} × ${fmt(toDollars(rate))} × ${r.multiplier} = ${fmt(toDollars(c))}.`);
    } else {
      working.push(`Week ${i + 1}: ${h} hours, none over ${threshold}.`);
    }
  });
  const shownCents = toCents(input.earnings.overtime ?? 0);
  if (otHours === 0) {
    return { ...base, status: "ok", shown: toDollars(shownCents), required: 0, difference: 0, working, text: `On the hours entered, no work week reached the ${threshold}-hour threshold.` };
  }
  if (shownCents + 1 >= requiredCents) {
    return { ...base, status: "ok", shown: toDollars(shownCents), required: toDollars(requiredCents), difference: 0, working, text: `This stub shows ${fmt(toDollars(shownCents))} of overtime pay. On the hours entered, the ESA formula gives ${fmt(toDollars(requiredCents))}, so the stub is at or above it.` };
  }
  if (input.role?.overtimeTimeOffInLieu) {
    return {
      ...base, status: "flag", section: r.time_off_in_lieu_section ?? r.section, working, required: toDollars(requiredCents), shown: toDollars(shownCents),
      text: `This stub shows less overtime pay than ${otHours} overtime hours give under the ESA formula. With a time-off-in-lieu agreement, the ESA allows 1.5 hours of paid time off per overtime hour instead, taken within 3 months, or 12 with your agreement (ESA s.22(7)). This tool does not track that time off.`,
    };
  }
  const diff = requiredCents - shownCents;
  return {
    ...base, status: "short", shown: toDollars(shownCents), required: toDollars(requiredCents), difference: toDollars(diff), working,
    text: `Using the hours entered, the ESA formula gives at least ${fmt(toDollars(requiredCents))} of overtime pay for ${otHours} hours over ${threshold} in a work week. This stub shows ${fmt(toDollars(shownCents))}. The calculated difference is ${fmt(toDollars(diff))}.`,
  };
}

/* ---------- 3. Vacation pay (ESA s.35.2, s.36) ---------- */
export function vacationableWagesCents(input: StubInput): number {
  const e = input.earnings;
  let c = toCents(e.regular) + toCents(e.overtime) + toCents(e.publicHoliday) + toCents(e.publicHolidayPremium);
  for (const o of e.other ?? []) if (o.isWage !== false) c += toCents(o.amount);
  return c;
}

export function checkVacationPay(input: StubInput, ctx: Ctx): Finding {
  const r = ctx.pack.rules.vacation_pay;
  const title = "Vacation pay";
  const o = off("vacation_pay", title, ctx, "vacation_pay", r) ?? specialRefusal(input, ctx, "vacation_pay", title, "vacation_pay");
  if (o) return o;
  const base = { id: "vacation_pay", title, section: r.section, sourceUrl: r.source_url };
  if (input.vacationPaidEachCheque === false) {
    return { ...base, status: "flag", text: "Vacation pay on this job is saved up rather than paid on each cheque, so one stub cannot show it. Under the ESA it is at least 4% (6% from five years) of your wages, excluding vacation pay, paid when you take vacation or when the job ends. The employer's records would show how much has built up." };
  }
  if (input.vacationPaidEachCheque !== true) {
    return { ...base, status: "needs_info", text: "Is vacation pay paid on each cheque, or saved up for when you take vacation?", needs: ["whether vacation pay is paid on each cheque"] };
  }
  const years = input.employment?.yearsOfService;
  if (years === null || years === undefined) {
    return { ...base, status: "needs_info", text: "The vacation pay rate depends on how long you have worked for this employer: 4% under five years, 6% from five years.", needs: ["years worked for this employer"] };
  }
  const rate = vacationRate(r, years);
  const wages = vacationableWagesCents(input);
  const requiredCents = mulCents(wages, rate);
  const shownCents = toCents(input.earnings.vacation ?? 0);
  const pct = `${(rate * 100).toFixed(0)}%`;
  const working = [
    `Wages this period (regular, overtime, public holiday and other wage lines; not vacation pay, tips or expense money): ${fmt(toDollars(wages))}.`,
    `${years} completed years with this employer: ${pct}.`,
    `${fmt(toDollars(wages))} × ${pct} = ${fmt(toDollars(requiredCents))}.`,
  ];
  if (shownCents + 1 >= requiredCents) {
    return { ...base, status: "ok", shown: toDollars(shownCents), required: toDollars(requiredCents), difference: 0, working, text: `This stub shows ${fmt(toDollars(shownCents))} of vacation pay, at or above ${pct} of the wages entered.` };
  }
  const diff = requiredCents - shownCents;
  return {
    ...base, status: "short", shown: toDollars(shownCents), required: toDollars(requiredCents), difference: toDollars(diff), working,
    text: `Using the numbers entered, ${pct} of ${fmt(toDollars(wages))} in wages is ${fmt(toDollars(requiredCents))}. This stub shows ${fmt(toDollars(shownCents))} of vacation pay. The calculated difference is ${fmt(toDollars(diff))}.`,
  };
}

/* ---------- 4. Public holiday pay (ESA s.24 to s.30) ---------- */
export function checkPublicHolidays(input: StubInput, ctx: Ctx): Finding[] {
  const r = ctx.pack.rules.public_holiday_pay;
  const holidays = holidaysInRange(input.payPeriod.start, input.payPeriod.end);
  if (holidays.length === 0) return [];
  const o = off("public_holiday_pay", "Public holiday pay", ctx, "public_holiday_pay", r) ?? specialRefusal(input, ctx, "public_holiday_pay", "Public holiday pay", "public_holiday_pay");
  if (o) return [o];
  const exemptHit = (input.role?.exemptions ?? []).find((x) => (r.exempt_roles ?? []).includes(x)) ?? ((r.exempt_industries ?? []).includes(input.role?.overtimeIndustry ?? "") ? input.role?.overtimeIndustry : undefined);
  if (exemptHit) {
    return [{ id: "public_holiday_pay", title: "Public holiday pay", status: "refused", section: "O. Reg. 285/01 s.9", sourceUrl: "https://www.ontario.ca/laws/regulation/010285", text: `The ESA's public holiday rules do not apply to the kind of work you selected (O. Reg. 285/01 s.9), so this tool does not check them. ${r.mixed_duties_text ?? ""}`.trim() }];
  }
  const out: Finding[] = [];
  let shownLeftCents = toCents(input.earnings.publicHoliday ?? 0) + toCents(input.earnings.publicHolidayPremium ?? 0);
  const rate = statedRateCents(input);
  const months = r.substitute_day_months ?? 3;
  for (const h of holidays) {
    const facts = input.publicHolidays?.[h.date];
    const base = { id: `public_holiday_${h.date}`, title: `${h.name} (${h.date})`, section: r.section, sourceUrl: r.source_url };
    if (!facts || facts.worked === null || facts.worked === undefined) {
      out.push({ ...base, status: "needs_info", text: `${h.name} falls in this pay period. Did you work that day?`, needs: [`whether you worked on ${h.name}`] });
      continue;
    }
    if (facts.missedAdjacentDayWithoutCause) {
      out.push({ ...base, status: "flag", section: r.exception_section ?? r.section, text: `Missing all of your last scheduled shift before ${h.name}, or your first one after, without reasonable cause can remove public holiday pay (${r.exception_section ?? "ESA s.26(2)"}). Whether a cause counts as reasonable is not something this tool decides.` });
      continue;
    }
    if (facts.substituteDay) {
      out.push({ ...base, status: "refused", section: facts.worked ? (r.worked_section ?? r.section) : (r.non_working_day_section ?? r.section), text: `For ${h.name} you are getting a substitute paid day off instead. Under the ESA it is scheduled within ${months} months (12 with your agreement), paid as public holiday pay, with a written statement of the date. That day's pay shows on a later stub, so it is not checked here.` });
      continue;
    }
    if (!facts.worked && (facts.ordinarilyWorkingDay === null || facts.ordinarilyWorkingDay === undefined)) {
      out.push({ ...base, status: "needs_info", text: `${h.name}: would it normally have been a working day for you? The ESA treats a holiday on a day you would not normally work differently (ESA s.29).`, needs: [`whether ${h.name} would normally have been a working day for you`] });
      continue;
    }
    if (!facts.worked && facts.ordinarilyWorkingDay === false) {
      out.push({ ...base, status: "flag", section: r.non_working_day_section ?? r.section, text: `${h.name}: ${r.non_working_day_text ?? "it fell on a day you would not normally work (ESA s.29)."}` });
      continue;
    }
    const w = facts.prior4WeeksWages;
    if (w === null || w === undefined) {
      out.push({ ...base, status: "needs_info", text: `Public holiday pay is the regular wages earned plus vacation pay payable in the ${r.lookback_weeks} work weeks before the week of ${h.name}, divided by ${r.divisor}. Those earlier wages are on your previous paystubs.`, needs: [`regular wages in the ${r.lookback_weeks} work weeks before ${h.name} (not overtime)`, "vacation pay payable on those wages (0 if none)"] });
      continue;
    }
    const phCents = Math.round((toCents(w) + toCents(facts.prior4WeeksVacationPay ?? 0)) / r.divisor);
    const working = [`(${fmt(w)} regular wages + ${fmt(facts.prior4WeeksVacationPay ?? 0)} vacation pay) ÷ ${r.divisor} = ${fmt(toDollars(phCents))} public holiday pay.`];
    let requiredCents = phCents;
    if (facts.worked) {
      if (!facts.hoursWorked || rate === null) {
        out.push({ ...base, status: "needs_info", text: `You worked ${h.name}. The hours worked that day and your regular hourly rate are needed to work out premium pay.`, needs: [`hours worked on ${h.name}`, "regular hourly rate"] });
        continue;
      }
      const prem = Math.round(rate * r.premium_multiplier * facts.hoursWorked);
      requiredCents += prem;
      working.push(`Worked ${facts.hoursWorked} hours: ${facts.hoursWorked} × ${fmt(toDollars(rate))} × ${r.premium_multiplier} = ${fmt(toDollars(prem))} premium pay (${r.premium_section ?? "ESA s.24(2)"}).`);
    }
    const shown = Math.min(shownLeftCents, requiredCents);
    shownLeftCents -= shown;
    if (shown + 1 >= requiredCents) {
      out.push({ ...base, status: "ok", shown: toDollars(shown), required: toDollars(requiredCents), difference: 0, working, text: `This stub shows ${fmt(toDollars(requiredCents))} or more of public holiday pay for ${h.name}, matching the ESA formula on the numbers entered.` });
    } else {
      const diff = requiredCents - shown;
      const cond = facts.worked ? ` ${r.worked_options_text ?? ""} This uses the public holiday pay plus premium pay option.` : " If a substitute day off was arranged instead, this does not apply.";
      out.push({ ...base, status: "short", shown: toDollars(shown), required: toDollars(requiredCents), difference: toDollars(diff), working, text: `Using the numbers entered, the ESA formula for ${h.name} gives ${fmt(toDollars(requiredCents))}. This stub shows ${fmt(toDollars(shown))} for it. The calculated difference is ${fmt(toDollars(diff))}.${cond}` });
    }
  }
  return out;
}

/* ---------- 5. Wage statement contents (ESA s.12(1), s.36(3)) ---------- */
export function checkWageStatement(input: StubInput, ctx: Ctx): Finding {
  const r = ctx.pack.rules.wage_statement;
  const title = "What a paystub must show";
  const o = off("wage_statement", title, ctx, "wage_statement", r);
  if (o) return o;
  const base = { id: "wage_statement", title, section: r.section, sourceUrl: r.source_url };
  const has = input.statementHas ?? {};
  const hourly = !!(input.rates?.regularHourly || input.hours?.regular);
  const applicable = r.required.filter((it) => {
    if (it.when === "vacation_paid") return input.vacationPaidEachCheque === true || !!(input.earnings.vacation && input.earnings.vacation > 0);
    if (it.when === "deductions") return !!(input.deductions && input.deductions.length);
    if (it.when === "hourly") return hourly;
    if (it.when === "room_board") return false; // not asked in this version
    return true;
  });
  const missing = applicable.filter((it) => has[it.id] === false);
  const unknown = applicable.filter((it) => has[it.id] === undefined);
  if (missing.length === 0 && unknown.length === applicable.length) {
    return { ...base, status: "needs_info", text: "Mark which of these your paystub shows, to compare it with the items the ESA lists for wage statements.", needs: applicable.map((x) => x.label) };
  }
  if (missing.length === 0 && unknown.length > 0) {
    return { ...base, status: "needs_info", text: `Not every item was marked, so this is not checked. Still to mark: ${unknown.map((u) => u.label.toLowerCase()).join("; ")}.`, needs: unknown.map((x) => x.label) };
  }
  if (missing.length === 0) return { ...base, status: "ok", text: "The stub shows each item on the ESA's list, as you marked it. Hours worked are not on the list, though the employer must keep a record of them." };
  return {
    ...base, status: "missing", section: missing.map((m) => m.section ?? r.section).join(", "),
    text: `The ESA lists these items for wage statements. Items you marked as not shown: ${missing.map((m) => m.label.toLowerCase()).join("; ")}.`,
  };
}

/* ---------- 6. Deductions (ESA s.13, s.14.2 to s.14.4) ---------- */
function norm(s: string) { return ` ${s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()} `; }
function hasWord(n: string, k: string) { return n.includes(` ${k} `) || (k.includes(" ") && n.includes(k)); }

export function checkDeductions(input: StubInput, ctx: Ctx): Finding[] {
  const r = ctx.pack.rules.deductions;
  const ds = input.deductions ?? [];
  if (ds.length === 0) return [];
  const o = off("deductions", "Deductions", ctx, "deductions", r);
  if (o) return [o];
  const out: Finding[] = [];
  const statutory = (n: string) => {
    const label = n.trim().replace(/\b(contribution|contributions|premium|premiums|deduction|withholding|current)\b/g, "").replace(/\s+/g, " ").trim();
    return r.statutory_match === "word" ? r.statutory.some((k) => hasWord(n, k)) : r.statutory.includes(label);
  };
  ds.forEach((d, i) => {
    const n = norm(d.label);
    const base = { id: `deduction_${i}`, title: `Deduction: ${d.label}`, sourceUrl: r.source_url };
    const proh = r.prohibited.find((p) => p.keywords.some((k) => hasWord(n, k) || n.includes(k)));
    if (proh) {
      out.push({
        ...base, status: "flag", section: proh.section, shown: d.amount,
        text: proh.conditional
          ? `This stub deducts ${fmt(d.amount)} for "${d.label}". The ESA does not allow a deduction for ${proh.label.toLowerCase()} when someone other than you also had access to the cash or property, even with a written agreement (${proh.section}). Whether that applies depends on facts a stub does not show.`
          : `This stub deducts ${fmt(d.amount)} for "${d.label}". The ESA does not allow a deduction for ${proh.label.toLowerCase()}, even with a written agreement (${proh.section}).`,
      });
      return;
    }
    if (r.tips && r.tips.keywords.some((k) => hasWord(n, k))) {
      out.push({ ...base, status: "flag", section: r.tips.section, shown: d.amount, text: `This stub takes ${fmt(d.amount)} for "${d.label}". Under the ESA, an employer may only take part of your tips if a law or court order requires it, or to share them in a tip pool among employees (${r.tips.section}).` });
      return;
    }
    if (statutory(n)) {
      out.push({ ...base, status: "ok", section: r.section, shown: d.amount, text: `"${d.label}" looks like a deduction required by law or a court order. This tool cannot confirm the amount is right.` });
      return;
    }
    const auth = r.needs_written_authorization.find((p) => p.keywords.some((k) => n.includes(k)));
    out.push({
      ...base, status: "flag", section: r.section, shown: d.amount,
      text: auth
        ? `This stub deducts ${fmt(d.amount)} for "${d.label}". Under the ESA, ${auth.label.toLowerCase()} can only be deducted with your written authorization that states the amount or how it is worked out (ESA s.13(3), s.13(5)(a)).`
        : `This stub deducts ${fmt(d.amount)} for "${d.label}". Apart from deductions required by law or a court order, the ESA only allows a deduction you authorized in writing that states the amount or how it is worked out (ESA s.13(3), s.13(5)(a)).`,
    });
  });
  return out;
}

/* ---------- 7. CPP and EI (federal; information only) ---------- */
const PERIODS: Record<string, number> = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };

export function checkPayroll(input: StubInput, ctx: Ctx): Finding[] {
  const r = ctx.pack.rules.payroll;
  if (!r) return [];
  const ds = input.deductions ?? [];
  const cppLine = ds.find((d) => hasWord(norm(d.label), "cpp"));
  const eiLine = ds.find((d) => hasWord(norm(d.label), "ei"));
  if (!cppLine && !eiLine) return [];
  const o = off("payroll", "CPP and EI", ctx, "payroll", r);
  if (o) return [o];
  const year = (input.payPeriod.payDate ?? input.payPeriod.end).slice(0, 4);
  const y = r.years[year];
  const base = { id: "payroll", title: "CPP and EI deductions", section: r.section, sourceUrl: r.source_url };
  if (!y) return [{ ...base, status: "refused", text: `This tool does not hold the ${year} CPP and EI rates.` }];
  const freq = input.payPeriod.frequency;
  if (!freq || !PERIODS[freq] || input.gross === null || input.gross === undefined) {
    return [{ ...base, status: "needs_info", text: "To compare CPP and EI with the published rates, the gross pay and how often you are paid are needed.", needs: ["gross pay", "pay frequency (weekly, every two weeks, twice a month, monthly)"] }];
  }
  const gross = toCents(input.gross);
  const per = PERIODS[freq];
  const cppExp = Math.max(0, Math.round((gross - toCents(y.cpp_basic_exemption) / per) * y.cpp_rate));
  const eiExp = Math.round(gross * y.ei_rate);
  const out: Finding[] = [];
  const tol = (c: number) => Math.max(100, Math.round(c * 0.02));
  const say = (name: string, line: { label: string; amount: number }, exp: number, rateLabel: string) => {
    const shown = toCents(line.amount);
    const delta = shown - exp;
    const working = [`${rateLabel} = ${fmt(toDollars(exp))} for this period (before any yearly maximum is reached).`, `The stub shows ${fmt(line.amount)}: ${delta >= 0 ? "" : "-"}${fmt(Math.abs(toDollars(delta)))} from that.`];
    const N = name.toUpperCase();
    if (delta > tol(exp)) {
      out.push({ ...base, id: `payroll_${name}`, title: `${N} deduction`, status: "flag", shown: line.amount, required: toDollars(exp), working, text: `This stub deducts ${fmt(line.amount)} for ${N}, more than the ${fmt(toDollars(exp))} the ${year} rate gives on this gross. This is federal, not the ESA; CRA can explain how a deduction that is too high is corrected.` });
    } else if (delta < -tol(exp)) {
      out.push({ ...base, id: `payroll_${name}`, title: `${N} deduction`, status: "ok", shown: line.amount, required: toDollars(exp), working, text: `The ${N} deduction is lower than the ${year} rate gives on this gross (${fmt(toDollars(exp))}). That happens once the yearly maximum is reached or in some exempt situations. This is federal, not the ESA.` });
    } else {
      out.push({ ...base, id: `payroll_${name}`, title: `${N} deduction`, status: "ok", shown: line.amount, required: toDollars(exp), working, text: `The ${N} deduction is within ${fmt(toDollars(tol(exp)))} of what the ${year} rate gives on this gross (${fmt(toDollars(exp))}). Small differences come from how payroll software rounds.` });
    }
  };
  if (cppLine) say("cpp", cppLine, cppExp, `(${fmt(toDollars(gross))} − ${fmt(y.cpp_basic_exemption)} ÷ ${per}) × ${(y.cpp_rate * 100).toFixed(2)}%`);
  if (eiLine) say("ei", eiLine, eiExp, `${fmt(toDollars(gross))} × ${(y.ei_rate * 100).toFixed(2)}%`);
  return out;
}

/* ---------- 8. The stub's own arithmetic ---------- */
export function checkArithmetic(input: StubInput): Finding | null {
  const lines: string[] = [];
  const e = input.earnings;
  const earnCents = toCents(e.regular) + toCents(e.overtime) + toCents(e.publicHoliday) + toCents(e.publicHolidayPremium) + toCents(e.vacation) + (e.other ?? []).reduce((s, o) => s + toCents(o.amount), 0);
  const dedCents = (input.deductions ?? []).reduce((s, d) => s + toCents(d.amount), 0);
  if (input.gross === null || input.gross === undefined) return null;
  let bad = false;
  const g = toCents(input.gross);
  lines.push(`Earnings lines entered add to ${fmt(toDollars(earnCents))}; the gross entered is ${fmt(input.gross)}.`);
  if (Math.abs(g - earnCents) > 2) bad = true;
  if (input.net !== null && input.net !== undefined) {
    const n = toCents(input.net);
    lines.push(`Gross ${fmt(input.gross)} minus deductions entered ${fmt(toDollars(dedCents))} = ${fmt(toDollars(g - dedCents))}; the net entered is ${fmt(input.net)}.`);
    if (Math.abs(g - dedCents - n) > 2) bad = true;
  }
  return {
    id: "arithmetic", title: "The stub's own math", section: "Arithmetic", sourceUrl: "",
    status: bad ? "flag" : "ok", working: lines,
    text: bad ? "The numbers entered do not add up. A line may have been read or typed wrong, or a line on the stub may be missing here; check each one against the stub." : "The earnings, deductions and net entered add up.",
  };
}
