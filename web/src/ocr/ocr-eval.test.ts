// Field-level accuracy of the on-device reader on the 30 rendered corpus stubs.
// Run explicitly: OCR_EVAL=1 npx vitest run web/src/ocr/ocr-eval.test.ts  (writes corpus/ocr-eval.json)
import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createWorker } from "tesseract.js";
import { parseStub, missingKeys, mergeRead } from "./parse";

const root = resolve(__dirname, "../../..");
const run = process.env.OCR_EVAL === "1";
const FIELDS = ["payPeriodStart", "payPeriodEnd", "rate", "regularHours", "regular", "overtime", "publicHoliday", "publicHolidayPremium", "vacation", "gross", "net"] as const;

describe.runIf(run)("OCR field accuracy on the corpus images", () => {
  it("reads the corpus and reports per-field accuracy", async () => {
    const truthRaw = JSON.parse(readFileSync(join(root, "corpus/ocr-truth.json"), "utf8"));
    const truth: Record<string, any> = Array.isArray(truthRaw) ? Object.fromEntries(truthRaw.map((t: any) => [t.image ?? t.id, t])) : truthRaw;
    const worker = await createWorker("eng", 1, { langPath: join(root, "web/public/tesseract"), gzip: true, cachePath: join(root, "node_modules/.cache/tess") });
    if (process.env.OCR_PSM) await worker.setParameters({ tessedit_pageseg_mode: process.env.OCR_PSM as any, preserve_interword_spaces: "1" });
    const images = readdirSync(join(root, "corpus/images")).filter((f) => f.endsWith(".png")).sort();
    const per: Record<string, { right: number; total: number }> = {};
    const rows: any[] = [];
    let dedRight = 0, dedTotal = 0;
    for (const img of images) {
      const key = Object.keys(truth).find((k) => k.includes(img.replace(".png", ""))) ?? img;
      const t = truth[key] ?? truth[img];
      if (!t) continue;
      const file = join(root, "corpus/images", img);
      let r: any = parseStub((await worker.recognize(file)).data.text);
      if (process.env.OCR_TWO_PASS === "1" && missingKeys(r) >= 2) {
        await worker.setParameters({ tessedit_pageseg_mode: "4" as any, preserve_interword_spaces: "1" });
        r = mergeRead(r, parseStub((await worker.recognize(file)).data.text));
        await worker.setParameters({ tessedit_pageseg_mode: "6" as any, preserve_interword_spaces: "0" });
      }
      const row: any = { img, layout: t.layout };
      for (const f of FIELDS) {
        const want = t[f];
        if (want === undefined || want === null || want === 0) continue;
        per[f] ??= { right: 0, total: 0 };
        per[f].total++;
        const got = r[f];
        const ok = typeof want === "number" ? typeof got === "number" && Math.abs(got - want) < 0.005 : got === want;
        if (ok) per[f].right++;
        row[f] = ok ? "ok" : `got ${got ?? "-"} want ${want}`;
      }
      for (const d of t.deductions ?? []) {
        dedTotal++;
        if (r.deductions.some((x: any) => Math.abs(x.amount - d.amount) < 0.005)) dedRight++;
      }
      rows.push(row);
    }
    await worker.terminate();
    const summary = Object.fromEntries(Object.entries(per).map(([k, v]) => [k, `${v.right}/${v.total}`]));
    const right = Object.values(per).reduce((s, v) => s + v.right, 0) + dedRight;
    const total = Object.values(per).reduce((s, v) => s + v.total, 0) + dedTotal;
    writeFileSync(join(root, `corpus/ocr-eval${process.env.OCR_PSM ? "-psm" + process.env.OCR_PSM : ""}${process.env.OCR_TWO_PASS === "1" ? "-twopass" : ""}.json`), JSON.stringify({ date: new Date().toISOString(), overall: `${right}/${total}`, perField: summary, deductions: `${dedRight}/${dedTotal}`, rows }, null, 2));
    console.log("OCR overall", `${right}/${total}`, summary, "deductions", `${dedRight}/${dedTotal}`);
    expect(total).toBeGreaterThan(100);
  }, 600000);
});
