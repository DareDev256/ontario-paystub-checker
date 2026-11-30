import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkPaystub, ontarioRules } from "../packages/engine/src/index";

const dir = join(__dirname, "cases");
const cases = readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => ({ file: f, ...JSON.parse(readFileSync(join(dir, f), "utf8")) }));

describe("independent corpus (truth computed from the law by a separate agent, not by the engine)", () => {
  it("has 30 cases", () => expect(cases.length).toBe(30));
  for (const c of cases) {
    it(`${c.file}: ${c.description}`, () => {
      const r = checkPaystub(c.input, ontarioRules, { today: "2026-11-15" });
      expect(r.refused, "refused").toBe(c.expected.refused);
      for (const [id, exp] of Object.entries<any>(c.expected.findings ?? {})) {
        const f = r.findings.find((x) => x.id === id);
        expect(f, `finding ${id} present`).toBeTruthy();
        expect(f!.status, `${id} status`).toBe(exp.status);
        if (exp.difference !== undefined) expect(f!.difference, `${id} difference`).toBeCloseTo(exp.difference, 2);
      }
      expect(r.totalDifference, "total").toBeCloseTo(c.expected.totalDifference, 2);
    });
  }
});
