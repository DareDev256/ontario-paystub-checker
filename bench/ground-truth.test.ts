import { describe, it, expect } from "vitest";
import { writeFileSync } from "node:fs";
import { checkPaystub, ontarioRules } from "../packages/engine/src/index";
import { SPECS, type Spec } from "./spec";

// Run: BENCH=1 npx vitest run --config bench/vitest.config.ts bench/ground-truth.test.ts
const run = process.env.BENCH === "1" ? describe : describe.skip;
const TODAY = "2026-11-15";
const cents = (n: number) => Math.round(n * 100) / 100;

function engineAnswer(s: Spec): number | "yes" | "no" {
  const results = s.stubs.map((st) => checkPaystub(st, ontarioRules, { today: TODAY }));
  for (const r of results) if (r.refused) throw new Error(`${s.id} refused: ${r.refusalReason}`);
  const find = (r: (typeof results)[number], pred: (id: string) => boolean) => r.findings.find((f) => pred(f.id));
  switch (s.extract) {
    case "ot_required": { const f = find(results[0], (i) => i === "overtime")!; return f.status === "refused" ? 0 : (f.required ?? 0); }
    case "ot_diff": return find(results[0], (i) => i === "overtime")!.difference ?? 0;
    case "mw_diff": return find(results[0], (i) => i === "minimum_wage")!.difference ?? 0;
    case "mw_required_sum": return cents(results.reduce((a, r) => a + (find(r, (i) => i === "minimum_wage")!.required ?? 0), 0));
    case "vac_required": return find(results[0], (i) => i === "vacation_pay")!.required ?? 0;
    case "ph_required": return find(results[0], (i) => i.startsWith("public_holiday_"))!.required ?? 0;
    case "deduction_allowed": return find(results[0], (i) => i === "deduction_0")!.status === "ok" ? "yes" : "no";
  }
}

run("ground truth", () => {
  it("encodes every question and compares engine with hand", () => {
    const rows = SPECS.map((s) => {
      const engine = engineAnswer(s);
      const agree = typeof engine === "number" ? Math.abs(engine - (s.hand as number)) <= 0.005 : engine === s.hand;
      let note: string | undefined;
      if (s.singleStubNote) {
        const r = checkPaystub(s.singleStubNote, ontarioRules, { today: TODAY });
        const f = r.findings.find((x) => x.id === "minimum_wage")!;
        note = `Engine limitation: one stub covering the whole period uses the rate in force at the period start, giving ${f.required}. Legal answer needs each rate applied to the hours worked under it, so the two sides of Oct 1 were run as two stubs.`;
      }
      return { id: s.id, topic: s.topic, kind: s.kind, question: s.question, engine_answer: engine, hand_answer: s.hand, working: s.working, agree, ...(note ? { engine_note: note } : {}) };
    });
    writeFileSync("bench/questions.json", JSON.stringify(rows, null, 2) + "\n");
    const dis = rows.filter((r) => !r.agree);
    console.log(`questions=${rows.length} disagreements=${dis.length}`, JSON.stringify(dis.map((d) => [d.id, d.engine_answer, d.hand_answer])));
    expect(rows.length).toBe(40);
  });
});
