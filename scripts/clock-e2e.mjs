// Work clock end to end, in a real browser with a fake clock.
// 1. A live shift: the eating-period warning comes 30 minutes early, then turns into a flag.
// 2. A test log that breaks every rule on purpose: each one shows red (overtime shows as a payday note).
// 3. Payday: the paystub check fills its weekly hours from the log.
// The sent counter must read 0 bytes the whole time.
// Usage: node scripts/clock-e2e.mjs <base url> [clock path]   e.g. http://localhost:4173 /clock.html
import { mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zonedTime, addDays } from "../packages/engine/dist/index.js";

const { chromium } = await import(process.env.PW ?? "playwright");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = (process.argv[2] ?? "http://localhost:4173").replace(/\/$/, "");
const path = process.argv[3] ?? "/clock";
const shots = resolve(root, "docs/screenshots");
mkdirSync(shots, { recursive: true });
const day = "2026-11-16";
const T = { timeout: 8000 };
let fails = 0;
const ok = (cond, what) => { console.log(`${cond ? "PASS" : "FAIL"}  ${what}`); if (!cond) fails++; };
const zero = async (page, where) => ok((await page.textContent(".netchip b"))?.trim() === "0 bytes", `sent counter 0 bytes (${where})`);

const browser = await chromium.launch({ channel: "chrome" });

/* ---------- 1. live shift ---------- */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date(zonedTime("2026-11-17", "08:00")) });
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.click('[aria-label="employee"] label:has-text("Yes")', T);
  await page.click('[aria-label="over3"] label:has-text("Yes")', T);
  await page.fill("#ck-rate", "20");
  await page.click('.ck-card button:has-text("Done")', T);
  await page.click(".ck-go", T);
  ok((await page.textContent(".ck-state")).includes("On shift since 8:00"), "start tap opens a shift at 8:00");
  await page.clock.fastForward("04:35:00");
  await page.waitForSelector(".ck-alert.ck-soon", T).catch(() => null);
  const soon = await page.$(".ck-alert.ck-soon");
  ok(!!soon && (await soon.textContent()).includes("s.20(1)"), "4 h 35 in a row: yellow warning naming s.20(1)");
  await page.screenshot({ path: `${shots}/2026-11-16_clock-390-soon.png`, fullPage: false });
  await page.clock.fastForward("00:30:00");
  await page.waitForSelector(".ck-alert.ck-flag", T).catch(() => null);
  const flag = await page.$(".ck-alert.ck-flag");
  ok(!!flag && (await flag.textContent()).includes("Five hours without an eating period"), "5 h 05 in a row: red flag");
  await page.screenshot({ path: `${shots}/2026-11-16_clock-390-flag.png`, fullPage: false });
  await page.click(".ck-mid", T); // Break
  await page.clock.fastForward("00:30:00");
  await page.click('.ck-mid:has-text("Back to work")', T);
  await page.clock.fastForward("02:00:00");
  await page.click(".ck-done", T);
  await page.waitForSelector(".ck-line.ck-flag", T).catch(() => null);
  ok((await page.textContent(".ck-log")).includes("Five hours without an eating period"), "after Done: the flag stays in the log");
  ok((await page.textContent(".ck-list")).includes("7 h 5 min worked"), "shift shows 7 h 5 min worked, break not counted");
  const stored = await page.evaluate(() => localStorage.getItem("opc.clock.v1"));
  ok(!!stored && JSON.parse(stored).shifts.length === 1, "the log is kept in this browser's storage");
  await zero(page, "live shift");
  await ctx.close();
}

/* ---------- 2. every rule broken on purpose ---------- */
const at = (d, t) => zonedTime(d, t);
let n = 0;
const sh = (d, from, to, breaks = [], extra = {}) => {
  const start = at(d, from);
  let end = at(d, to);
  if (end <= start) end = at(addDays(d, 1), to);
  return { id: `t${n++}`, start, end, breaks: breaks.map(([a, b]) => ({ start: at(d, a), end: at(d, b) })), ...extra };
};
const every = (from, days) => Array.from({ length: days }, (_, i) => sh(addDays(from, i), "07:00", "17:30", [["11:00", "11:30"], ["15:00", "15:30"]]));
const testLog = {
  v: 1,
  settings: { employee: true, weekStartsOn: 0, rate: 20, usuallyOver3h: true, since: at("2026-11-01", "00:00") },
  shifts: [
    sh("2026-11-30", "08:00", "14:00"), // eating period: 6 h in a row
    sh("2026-12-01", "16:00", "00:00", [["19:00", "19:30"]]), // close...
    sh("2026-12-02", "06:00", "14:00", [["10:00", "10:30"]]), // ...then open: 6 h off (daily rest + between shifts)
    sh("2026-12-03", "09:00", "10:10", [], { sentHomeEarly: true }), // three hour rule
    ...every("2026-12-06", 21), // three weeks with no day off (weekly rest) and 66.5 h weeks (overtime)
  ],
};
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((l) => { if (!localStorage.getItem("opc.clock.v1")) localStorage.setItem("opc.clock.v1", l); }, JSON.stringify(testLog));
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date(at("2026-12-28", "12:00")) });
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.waitForSelector(".ck-log", T);
  const reds = await page.$$eval(".ck-line.ck-flag h3", (els) => els.map((e) => e.textContent));
  const want = { eating: "Five hours without an eating period", daily: "Less than 11 hours off in a day", between: "between shifts", weekly: "No 24 hours off in a work week", three: "Sent home after" };
  for (const [k, w] of Object.entries(want)) ok(reds.some((t) => t.includes(w)), `red: ${k} (${w})`);
  const notes = await page.$$eval(".ck-line.ck-note h3", (els) => els.map((e) => e.textContent));
  ok(notes.some((t) => t.includes("over 44 hours")), "payday note: overtime over 44 hours");
  ok((await page.textContent(".ck-log")).includes("$60.00"), "three hour rule shows $60.00 at $20");
  ok((await page.$$(".ck-hero")).length === 1, "one clock on the page");
  await page.screenshot({ path: `${shots}/2026-11-16_clock-390-log.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: `${shots}/2026-11-16_clock-1280-log.png`, fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok(!overflow, "no sideways scroll at 1280");
  await page.setViewportSize({ width: 390, height: 844 });
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), "no sideways scroll at 390");
  await zero(page, "test log");

  /* ---------- 3. payday handoff ---------- */
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.click("text=Type it in instead", T);
  await page.fill("#payStart", "2026-12-13");
  await page.fill("#payEnd", "2026-12-26");
  await page.click("text=Next: a few questions", T);
  await page.click("#fillClock", T);
  const w0 = await page.inputValue("#wk0");
  const w1 = await page.inputValue("#wk1");
  ok(w0 === "66.5" && w1 === "66.5", `paystub check filled weekly hours from the log (${w0}, ${w1})`);
  await page.locator("#fillClock").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/2026-11-16_clock-390-handoff.png`, fullPage: false });
  await zero(page, "paystub check");
  await ctx.close();
}

await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
