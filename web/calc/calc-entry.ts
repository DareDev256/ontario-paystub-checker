// Inline calculators for the static landing pages. They run the SAME engine as the checker (bundled), so no rule lives twice.
import { checkPaystub, ontarioRules, fmt, type StubInput, type Finding } from "../../packages/engine/src/index";

/** Money: "1,440.00" is 1440. Hours: "48,5" is 48.5. Anything else unreadable is null. */
const n = (el: HTMLInputElement | null, kind: "money" | "hours" = "money") => {
  if (!el || el.value.trim() === "") return null;
  let t = el.value.trim();
  t = kind === "hours" ? t.replace(/^(\d+),(\d{1,2})$/, "$1.$2") : t.replace(/[$,\s]/g, "");
  if (!/^-?\d*\.?\d+$/.test(t)) return NaN;
  const v = Number(t);
  return Number.isFinite(v) ? v : NaN;
};
const MW = [...ontarioRules.rules.minimum_wage.values].sort((a, b) => b.from.localeCompare(a.from))[0];
class Bad extends Error {}
const need = (v: number | null, what: string) => { if (v === null) throw new Bad(`Add ${what} to see the result.`); if (Number.isNaN(v) || v < 0) throw new Bad(`Check ${what}: it needs to be a number of 0 or more.`); return v; };
const base = (over: Partial<StubInput>): StubInput => ({
  province: "ON", isEmployee: true, employer: { federallyRegulated: false, unionized: false }, role: {}, employment: { yearsOfService: 1 },
  payPeriod: { start: "2026-11-02", end: "2026-11-15" }, rates: {}, hours: {}, earnings: {}, vacationPaidEachCheque: false, ...over,
});
function show(out: HTMLElement, f: Finding | undefined, note?: string) {
  out.textContent = "";
  if (!f) { out.textContent = "Fill in the boxes to see the result."; return; }
  if (note) { const w = document.createElement("p"); w.textContent = note; w.style.fontWeight = "700"; out.appendChild(w); }
  const p = document.createElement("p"); p.textContent = f.text; out.appendChild(p);
  if (f.working?.length) { const ul = document.createElement("ul"); for (const w of f.working) { const li = document.createElement("li"); li.textContent = w; ul.appendChild(li); } out.appendChild(ul); }
  const s = document.createElement("p"); s.className = "meta"; s.textContent = `${f.section} · rules checked ${ontarioRules.verified_on}`; out.appendChild(s);
}
type Out = { f?: Finding; note?: string };
const rateNote = (rate: number) => rate < MW.general ? `The rate entered is below the general minimum wage of ${fmt(MW.general)} an hour (since ${MW.from}). The overtime below uses the rate entered.` : undefined;
const calcs: Record<string, (f: HTMLFormElement) => Out> = {
  overtime(f) {
    const q = (k: string, kind: "money" | "hours" = "money") => n(f.querySelector<HTMLInputElement>(`[name=${k}]`), kind);
    const rate = need(q("rate"), "your hourly rate"), w1 = need(q("w1", "hours"), "your hours for week 1");
    const w2raw = q("w2", "hours"); const w2 = w2raw === null ? null : need(w2raw, "your hours for week 2");
    const paid = q("paid") === null ? 0 : need(q("paid"), "the overtime pay on your stub");
    for (const w of [w1, w2]) if (w !== null && w > 168) throw new Bad("A week has 168 hours. Check the hours entered.");
    const weekly = w2 === null ? [w1] : [w1, w2];
    const r = checkPaystub(base({ rates: { regularHourly: rate }, hours: { weekly }, earnings: { overtime: paid } }), ontarioRules);
    return { f: r.findings.find((x) => x.id === "overtime"), note: rateNote(rate) };
  },
  vacation(f) {
    const q = (k: string) => n(f.querySelector<HTMLInputElement>(`[name=${k}]`));
    const wages = need(q("wages"), "your wages this period"), years = need(q("years"), "your full years with this employer");
    const paid = q("paid") === null ? 0 : need(q("paid"), "the vacation pay on your stub");
    const r = checkPaystub(base({ vacationPaidEachCheque: true, employment: { yearsOfService: years }, earnings: { regular: wages, vacation: paid } }), ontarioRules);
    return { f: r.findings.find((x) => x.id === "vacation_pay") };
  },
  holiday(f) {
    const q = (k: string, kind: "money" | "hours" = "money") => n(f.querySelector<HTMLInputElement>(`[name=${k}]`), kind);
    const prior = need(q("prior"), "your regular pay in the 4 work weeks before");
    const vac = q("vac") === null ? 0 : need(q("vac"), "the vacation pay on those weeks");
    const hraw = q("hours", "hours"); const hours = hraw === null ? null : need(hraw, "the hours you worked on the holiday");
    if (hours !== null && hours > 24) throw new Bad("A day has 24 hours. Check the hours worked on the holiday.");
    const worked = !!hours && hours > 0;
    const rate = worked ? need(q("rate"), "your hourly rate (needed because you worked the holiday)") : (q("rate") ?? null);
    const paid = q("paid") === null ? 0 : need(q("paid"), "the holiday pay on your stub");
    const r = checkPaystub(base({ payPeriod: { start: "2026-10-05", end: "2026-10-18" }, rates: { regularHourly: rate }, earnings: { publicHoliday: paid },
      publicHolidays: { "2026-10-12": { worked, hoursWorked: hours, ordinarilyWorkingDay: true, substituteDay: false, prior4WeeksWages: prior, prior4WeeksVacationPay: vac, missedAdjacentDayWithoutCause: false } } }), ontarioRules);
    const x = r.findings.find((y) => y.id === "public_holiday_2026-10-12");
    return { f: x ? { ...x, text: x.text.replace(/Thanksgiving Day/g, "the holiday") } : undefined };
  },
};
for (const form of Array.from(document.querySelectorAll<HTMLFormElement>("form[data-calc]"))) {
  const fn = calcs[form.dataset.calc ?? ""];
  const out = form.querySelector<HTMLElement>(".calc-out");
  if (!fn || !out) continue;
  const run = () => {
    try { const r = fn(form); show(out, r.f, r.note); }
    catch (e) { out.textContent = e instanceof Bad ? e.message : "Something went wrong reading the numbers."; }
  };
  form.addEventListener("input", run);
  form.addEventListener("submit", (e) => { e.preventDefault(); run(); });
  run();
}
export { fmt };
