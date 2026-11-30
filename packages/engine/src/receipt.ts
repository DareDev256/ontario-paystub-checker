import type { CheckResult, StubInput } from "./types.js";
import { fmt } from "./money.js";

const MARK: Record<string, string> = { ok: "OK", short: "DIFFERS", missing: "NOT SHOWN", flag: "CHECK", needs_info: "NEED INFO", refused: "NOT CHECKED" };

/** A plain-text receipt the person can copy, print, or show a worker centre or clinic. */
export function receiptText(input: StubInput, result: CheckResult): string {
  const w = 64;
  const rule = "-".repeat(w);
  const out: string[] = [];
  out.push("ONTARIO PAYSTUB CHECK");
  out.push(`Pay period ${input.payPeriod.start} to ${input.payPeriod.end}`);
  out.push(`Rules: ${result.rules.pack} ${result.rules.version}, verified ${result.rules.verifiedOn}`);
  out.push(rule);
  if (result.refused) {
    out.push("NOT CHECKED");
    out.push(result.refusalReason ?? "");
    return out.join("\n");
  }
  for (const f of result.findings) {
    out.push(`[${MARK[f.status]}] ${f.title}${f.section ? `  (${f.section})` : ""}`);
    out.push(`  ${f.text}`);
    for (const l of f.working ?? []) out.push(`    ${l}`);
    if (f.needs?.length) out.push(`    Needed: ${f.needs.join("; ")}`);
    if (f.sourceUrl) out.push(`    Source: ${f.sourceUrl}`);
  }
  out.push(rule);
  const core = (id: string) => id === "minimum_wage" || id === "overtime" || id === "vacation_pay" || id.startsWith("public_holiday");
  const notDone = result.findings.filter((f) => core(f.id) && f.status === "needs_info").map((f) => f.title.toLowerCase());
  if (notDone.length) out.push(`Not checked: ${notDone.join(", ")}. No result of "no difference" can be given for these.`);
  if (result.totalDifference > 0) out.push(`Calculated difference${notDone.length ? " so far" : ""}: ${fmt(result.totalDifference)}`);
  else if (!notDone.length) out.push("No calculated differences in the checks done. This compares only the numbers entered.");
  for (const n of result.notes) out.push(n);
  return out.join("\n");
}
