// End to end through the real UI: upload a corpus paystub image, let the browser read it, answer the
// questions from the case file the way a person would, press Check, and compare the receipt headline with
// the independent truth. Also asserts the page sent 0 bytes and logged no errors.
// Usage: node scripts/e2e.mjs <baseUrl> [caseIds...] [--shots dir]
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pwPath = process.env.PW ?? "playwright";
const { chromium } = await import(pwPath);
const args = process.argv.slice(2);
const base = args[0] ?? "http://localhost:4317";
const shotIdx = args.indexOf("--shots");
const shots = shotIdx >= 0 ? args[shotIdx + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const ids = args.slice(1).filter((a, i, all) => a !== "--shots" && all[i - 1] !== "--shots" && !a.startsWith("--"));
const files = readdirSync(resolve(root, "corpus/cases")).filter((f) => f.endsWith(".json")).sort();
const chosen = ids.length ? files.filter((f) => ids.some((id) => f.startsWith(id))) : files;
const CORE = (k) => k === "minimum_wage" || k === "overtime" || k === "vacation_pay" || k.startsWith("public_holiday");
const T = { timeout: 8000 };

function wantHeadline(c) {
  if (c.expected.refused) return "REFUSED";
  if (c.expected.totalDifference > 0) return `$${Number(c.expected.totalDifference).toFixed(2)}`;
  const notDone = Object.entries(c.expected.findings ?? {}).some(([k, v]) => CORE(k) && v.status === "needs_info");
  return notDone ? "NOT DONE" : "NO DIFFERENCE";
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
let pass = 0, fail = 0;
for (const f of chosen) {
  const c = JSON.parse(readFileSync(resolve(root, "corpus/cases", f), "utf8"));
  const i = c.input;
  const n = f.slice(0, 2);
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  let filled = 0;
  try {
    await page.goto(base + "/", { waitUntil: "networkidle" });
    await page.setInputFiles("#pick", resolve(root, "corpus/images", `${n}.png`));
    await page.waitForSelector("text=Check what we read", { timeout: 120000 });
    // Like a person would: fill only the boxes the reader left empty (yellow), from what the stub prints.
    const printed = { payStart: i.payPeriod.start, payEnd: i.payPeriod.end, rate: i.rates?.regularHourly, regularHours: i.hours?.regular, regular: i.earnings.regular, gross: i.gross, net: i.net };
    for (const [id, val] of Object.entries(printed)) {
      if (val === undefined || val === null) continue;
      const cur = await page.$eval(`#${id}`, (el) => el.value).catch(() => null);
      if (cur === "") { await page.fill(`#${id}`, String(val)); filled++; }
    }
    if (i.payPeriod.frequency) await page.selectOption("#frequency", i.payPeriod.frequency);
    await page.click("text=Next: a few questions");
    await page.waitForSelector("text=A few things a paystub can't show");
    const pick = (group, label) => page.click(`[aria-label="${group}"] label:has-text("${label}")`, T);
    const tick = (label) => page.click(`label.tick:has-text("${label}")`, T);
    const r = i.role ?? {};
    const special = i.isEmployee === false || i.employer?.federallyRegulated || i.employer?.unionized || (r.exemptions ?? []).length || r.overtimeIndustry || r.student || r.homeworker || r.overtimeAveraging || r.overtimeTimeOffInLieu;
    await pick("special", special ? "Some apply" : "None of these apply to me");
    if (special) {
      if (i.isEmployee === false) await tick("independent contractor");
      if (i.employer?.federallyRegulated) await tick("federally regulated");
      if (i.employer?.unionized) await tick("union collective agreement");
      if (r.student) await tick("student under 18");
      if (r.homeworker) await tick("homeworker");
      if (r.overtimeAveraging) await tick("averaged over several weeks");
      if (r.overtimeTimeOffInLieu) await tick("paid time off instead");
      if (r.exemptions?.[0]) await page.selectOption("#role", r.exemptions[0]);
      if (r.overtimeIndustry) await page.selectOption("#industry", r.overtimeIndustry);
    }
    // This employer's work week starts on the pay period's first day, so its weeks line up with the stub.
    const dow = new Date(i.payPeriod.start + "T00:00:00Z").getUTCDay();
    await page.selectOption("#weekStart", String(dow));
    const weekly = i.hours?.weekly ?? null;
    if (weekly && weekly.length) { for (let k = 0; k < weekly.length; k++) if (await page.$(`#wk${k}`)) await page.fill(`#wk${k}`, String(weekly[k])); }
    else await page.click("label.tick:has(#noWeekly)", T);
    await page.fill("#years", String(i.employment?.yearsOfService ?? 0));
    const v = i.vacationPaidEachCheque; await pick("vac", v === true ? "Each cheque" : v === false ? "Saved up" : "Not sure");
    for (const [date, h] of Object.entries(i.publicHolidays ?? {})) {
      if (!(await page.$(`[aria-label="w${date}"]`))) continue;
      await pick(`w${date}`, h.worked ? "Yes" : "No");
      if (!h.worked) await pick(`o${date}`, h.ordinarilyWorkingDay === false ? "No" : "Yes");
      if (h.worked && h.hoursWorked) await page.fill(`#hh${date}`, String(h.hoursWorked));
      await pick(`s${date}`, h.substituteDay ? "Yes" : "No");
      await pick(`m${date}`, h.missedAdjacentDayWithoutCause ? "Yes" : "No");
      if (await page.$(`#p4${date}`)) {
        if (h.prior4WeeksWages !== undefined && h.prior4WeeksWages !== null) await page.fill(`#p4${date}`, String(h.prior4WeeksWages));
        await page.fill(`#p4v${date}`, String(h.prior4WeeksVacationPay ?? 0));
      }
    }
    await page.click("text=Check my paystub", T);
    await page.waitForSelector(".paper");
    await page.waitForTimeout(1200);
    const got = await page.$eval(".paper", (el) => {
      if (el.querySelector(".refused")) return "REFUSED";
      const b = el.querySelector(".big"); const t = b ? b.textContent.trim() : "";
      if (t.startsWith("$")) return t.replace(/,/g, "");
      if (/could not be done/.test(t)) return "NOT DONE";
      if (/No calculated differences/.test(t)) return "NO DIFFERENCE";
      return t;
    });
    const sent = await page.$eval(".netchip b", (el) => el.textContent);
    const want = wantHeadline(c);
    const ok = got === want && sent === "0 bytes" && errors.length === 0;
    if (ok) pass++; else fail++;
    console.log(`${ok ? "PASS" : "FAIL"} ${f.padEnd(42)} receipt ${String(got).padEnd(14)} want ${want.padEnd(14)} sent ${sent} hand-filled ${filled}${errors.length ? ` errors: ${errors.join(" | ").slice(0, 200)}` : ""}`);
    if (shots && (n === "06" || n === "21" || !ok)) await page.screenshot({ path: `${shots}/receipt-${n}.png`, fullPage: true });
  } catch (e) {
    fail++;
    console.log(`FAIL ${f} ${String(e).split("\n")[0]}`);
    if (shots) await page.screenshot({ path: `${shots}/error-${n}.png`, fullPage: true }).catch(() => {});
  }
  await page.close();
}
await browser.close();
console.log(`\n${pass}/${pass + fail} end-to-end cases match the independent truth.`);
process.exit(fail ? 1 : 0);
