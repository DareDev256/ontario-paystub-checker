import { useEffect, useMemo, useRef, useState } from "react";
import { checkPaystub, ontarioRules, holidaysInRange, receiptText, fmt, hoursBetweenDates, zonedTime, type StubInput, type CheckResult, type Finding } from "../../packages/engine/src/index";
import { loadClock } from "./clockStore";
import { NetChip } from "./NetChip";
import type { ReadFields } from "./ocr/parse";

type YN = "yes" | "no" | "unsure" | "";
type Step = "start" | "reading" | "fields" | "facts" | "receipt";

interface Form {
  payStart: string; payEnd: string; payDate: string; frequency: string;
  rate: string; regularHours: string; regular: string; overtime: string;
  publicHoliday: string; publicHolidayPremium: string; vacation: string;
  gross: string; net: string; deductions: { label: string; amount: string }[];
  seen: Record<string, boolean | undefined>;
}
interface HolidayFacts { worked: YN; ordinary: YN; hours: string; substitute: YN; prior4: string; prior4vac: string; missed: YN }
interface Special {
  contractor: boolean; federal: boolean; union: boolean; role: string; industry: string;
  student: boolean; homeworker: boolean; averaging: boolean; lieu: boolean; commission: boolean;
}
interface Facts {
  special: "none" | "some" | "";
  s: Special;
  years: string; vacationEachCheque: YN;
  weekStart: number; weekly: string[]; noWeekly: boolean;
  holidays: Record<string, HolidayFacts>;
}

const R = ontarioRules.rules;
const MW = [...R.minimum_wage.values].sort((a, b) => b.from.localeCompare(a.from))[0];
const pct = (r: number) => `${Math.round(r * 100)}%`;
const longDate = (s: string) => new Date(s + "T12:00:00Z").toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const EMPTY_FORM: Form = { payStart: "", payEnd: "", payDate: "", frequency: "", rate: "", regularHours: "", regular: "", overtime: "", publicHoliday: "", publicHolidayPremium: "", vacation: "", gross: "", net: "", deductions: [], seen: {} };
const NO_SPECIAL: Special = { contractor: false, federal: false, union: false, role: "", industry: "", student: false, homeworker: false, averaging: false, lieu: false, commission: false };
const EMPTY_FACTS: Facts = { special: "", s: NO_SPECIAL, years: "", vacationEachCheque: "", weekStart: -1, weekly: [], noWeekly: false, holidays: {} };
const NEW_HOLIDAY: HolidayFacts = { worked: "", ordinary: "", hours: "", substitute: "", prior4: "", prior4vac: "", missed: "" };

/** Money: "$1,440.00" is 1440. Only digits with an optional decimal point and minus sign; "4e1" is not a number here. */
const num = (s: string): number | null => { const t = s.replace(/[$,\s]/g, ""); if (t === "" || !/^-?\d*\.?\d+$/.test(t)) return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
/** Hours: accepts a decimal comma ("48,5" is 48.5). */
const hrs = (s: string): number | null => { const t = s.trim().replace(/^(-?\d+),(\d{1,2})$/, "$1.$2").replace(/\s/g, ""); if (t === "" || !/^-?\d*\.?\d+$/.test(t)) return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
const SHORT = new Intl.DateTimeFormat("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const nice = (s: string) => SHORT.format(new Date(s + "T12:00:00Z"));
const yn = (v: YN): boolean | null => (v === "yes" ? true : v === "no" ? false : null);
const day = (s: string) => new Date(s + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The employer's work weeks that END inside the pay period (ESA s.1(1): employer's 7 days, or Sunday to Saturday). */
function workWeeks(start: string, end: string, weekStart: number): { from: string; to: string; partial: boolean }[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) return [];
  const endDow = (weekStart + 6) % 7;
  let d = day(start);
  while (d.getUTCDay() !== endDow) d = new Date(d.getTime() + 86400000);
  const out: { from: string; to: string; partial: boolean }[] = [];
  while (iso(d) <= end && out.length < 6) {
    const from = new Date(d.getTime() - 6 * 86400000);
    out.push({ from: iso(from), to: iso(d), partial: iso(from) < start });
    d = new Date(d.getTime() + 7 * 86400000);
  }
  return out;
}

function toInput(f: Form, x: Facts): StubInput {
  const holidays: StubInput["publicHolidays"] = {};
  for (const [date, h] of Object.entries(x.holidays)) {
    holidays[date] = { worked: yn(h.worked), ordinarilyWorkingDay: yn(h.ordinary), hoursWorked: hrs(h.hours), substituteDay: yn(h.substitute), prior4WeeksWages: num(h.prior4), prior4WeeksVacationPay: num(h.prior4vac) ?? 0, missedAdjacentDayWithoutCause: yn(h.missed) };
  }
  const s = x.special === "some" ? x.s : NO_SPECIAL;
  const known = x.special !== "";
  const weekly = x.noWeekly ? null : x.weekly.map(hrs);
  return {
    province: "ON",
    isEmployee: known ? !s.contractor : null,
    employer: { federallyRegulated: known ? s.federal : null, unionized: known ? s.union : null },
    role: { exemptions: s.role ? [s.role] : [], student: s.student, homeworker: s.homeworker, overtimeAveraging: s.averaging, overtimeTimeOffInLieu: s.lieu, overtimeIndustry: s.industry || null, commissionOrPiece: s.commission },
    employment: { yearsOfService: num(x.years) },
    payPeriod: { start: f.payStart, end: f.payEnd, payDate: f.payDate || null, frequency: (f.frequency || null) as StubInput["payPeriod"]["frequency"] },
    rates: { regularHourly: num(f.rate) },
    hours: { regular: hrs(f.regularHours), weekly: !weekly || weekly.some((w) => w === null) ? null : (weekly as number[]), expectedWeeks: x.noWeekly ? null : x.weekly.length || null },
    earnings: { regular: num(f.regular), overtime: num(f.overtime), publicHoliday: num(f.publicHoliday), publicHolidayPremium: num(f.publicHolidayPremium), vacation: num(f.vacation) },
    gross: num(f.gross), net: num(f.net),
    deductions: f.deductions.filter((d) => d.label.trim() && num(d.amount) !== null).map((d) => ({ label: d.label.trim(), amount: num(d.amount)! })),
    vacationPaidEachCheque: yn(x.vacationEachCheque),
    publicHolidays: holidays,
    statementHas: Object.fromEntries(Object.entries(f.seen).filter(([, v]) => v !== undefined)) as Record<string, boolean>,
  };
}

function fromRead(r: ReadFields): Form {
  const s = (n?: number) => (n === undefined ? "" : n.toFixed(2));
  return {
    ...EMPTY_FORM,
    payStart: r.payPeriodStart ?? "", payEnd: r.payPeriodEnd ?? "", payDate: r.payDate ?? "",
    rate: s(r.rate), regularHours: r.regularHours !== undefined ? String(r.regularHours) : "", regular: s(r.regular),
    overtime: s(r.overtime), publicHoliday: s(r.publicHoliday), publicHolidayPremium: s(r.publicHolidayPremium), vacation: s(r.vacation),
    gross: s(r.gross), net: s(r.net),
    deductions: r.deductions.map((d) => ({ label: d.label, amount: d.amount.toFixed(2) })),
    seen: { ...r.seen },
  };
}

/** What still has to be answered before a check can run. Nothing is pre-answered for the person. */
function missingAnswers(x: Facts, weeks: { from: string }[], hols: { date: string; name: string }[]): string[] {
  const m: string[] = [];
  if (x.special === "") m.push("whether any special situation applies to you");
  if (!x.noWeekly && weeks.some((_, i) => hrs(x.weekly[i] ?? "") === null)) m.push("hours worked each work week (or tick that you don't have them)");
  if (!x.noWeekly && weeks.some((_, i) => { const v = hrs(x.weekly[i] ?? ""); return v !== null && (v < 0 || v > 168); })) m.push("a week's hours must be between 0 and 168");
  if (num(x.years) === null) m.push("years with this employer");
  if (x.vacationEachCheque === "") m.push("how vacation pay is paid");
  for (const h of hols) {
    const v = x.holidays[h.date];
    if (!v || v.worked === "") m.push(`whether you worked ${h.name}`);
    else if (v.worked === "no" && v.ordinary === "") m.push(`whether ${h.name} would normally have been a working day`);
  }
  return m;
}

/* ---------------- pieces ---------------- */

const STAMP: Record<string, string> = { ok: "OK", short: "DIFFERS", missing: "MISSING", flag: "CHECK", needs_info: "NEED INFO", refused: "NOT CHECKED" };
const ORDER: Record<string, number> = { short: 0, missing: 1, flag: 2, needs_info: 3, refused: 4, ok: 5 };

function ReceiptLine({ f, i }: { f: Finding; i: number }) {
  return (
    <li className={`rline s-${f.status}`} style={{ animationDelay: `${Math.min(i, 8) * 90}ms` }}>
      <div className="rmargin">{f.section}</div>
      <div className="rbody">
        <div className="rhead"><span className={`stamp st-${f.status}`}>{STAMP[f.status]}</span><h3>{f.title}</h3>{f.status === "short" && f.difference ? <mark className="gap">{fmt(f.difference)}</mark> : null}</div>
        <p>{f.text}</p>
        {f.needs?.length ? <p className="needs">Needed: {f.needs.join("; ")}</p> : null}
        {(f.working?.length || f.sourceUrl) ? (
          <details>
            <summary>Show the working</summary>
            <ul>{(f.working ?? []).map((w, k) => <li key={k}>{w}</li>)}</ul>
            {f.sourceUrl ? <p className="src">Source: <a href={f.sourceUrl} target="_blank" rel="noreferrer">{f.sourceUrl.replace(/^https:\/\//, "")}</a></p> : null}
          </details>
        ) : null}
      </div>
    </li>
  );
}

const CORE = (f: Finding) => f.id === "minimum_wage" || f.id === "overtime" || f.id === "vacation_pay" || f.id.startsWith("public_holiday");

function HelpBox() {
  return (
    <div className="helpbox">
      <p><b>Questions about your pay?</b> The Workers' Action Centre runs a free hotline: <a className="tel" href="tel:+14165310778">416-531-0778</a> or <a className="tel" href="tel:+18555310778">1-855-531-0778</a>.</p>
    </div>
  );
}

function Receipt({ input, result, onBack }: { input: StubInput; result: CheckResult; onBack: () => void }) {
  const [copied, setCopied] = useState("");
  const text = useMemo(() => receiptText(input, result), [input, result]);
  const preRef = useRef<HTMLPreElement>(null);
  const copy = () => {
    const fallback = () => { const r = document.createRange(); if (preRef.current) { r.selectNodeContents(preRef.current); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); } setCopied("Selected. Press copy."); };
    try { navigator.clipboard.writeText(text).then(() => setCopied("Copied."), fallback); } catch { fallback(); }
  };
  const h1Ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { h1Ref.current?.focus(); }, []);
  const sorted = [...result.findings].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const gaps = sorted.filter((f) => f.status === "short");
  const notDone = sorted.filter((f) => CORE(f) && f.status === "needs_info");
  const done = sorted.filter((f) => f.status === "ok" || f.status === "short").length;
  const toLook = sorted.filter((f) => f.status === "flag" || f.status === "missing");
  const oks = sorted.filter((f) => f.status === "ok");
  const rest = sorted.filter((f) => f.status !== "ok");
  return (
    <section className="receipt-wrap" aria-label="Your result">
      <h1 ref={h1Ref} tabIndex={-1} className="result-h1">Your paystub check</h1>
      <div className="paper">
        <div className="paper-head">
          <div className="mono small">ONTARIO PAYSTUB CHECK</div>
          <div className="mono small">Pay period {input.payPeriod.start} to {input.payPeriod.end}</div>
          <div className="mono small">Rules checked against the law on {result.rules.verifiedOn}</div>
        </div>
        {result.refused ? (
          <div className="refused"><span className="stamp st-refused">NOT CHECKED</span><p>{result.refusalReason}</p></div>
        ) : (
          <>
            <div className="total">
              {gaps.length > 0 ? (
                <>
                  <div className="mono small">Calculated difference, {gaps.length} line{gaps.length > 1 ? "s" : ""}{toLook.length ? `, plus ${toLook.length} to look at` : ""}</div>
                  <div className="big"><mark className="gap">{fmt(result.totalDifference)}</mark></div>
                  <p className="small">The difference between the numbers entered and the ESA's minimum standards. Each line below shows the section and the working.</p>
                </>
              ) : notDone.length > 0 ? (
                <div className="big words">{notDone.length} check{notDone.length > 1 ? "s" : ""} could not be done</div>
              ) : (
                <>
                  <div className="big words">No calculated differences in {done} checks</div>
                  {toLook.length > 0 && <p><b>{toLook.length} line{toLook.length > 1 ? "s" : ""} to look at:</b> {toLook.map((f) => f.title.replace(/^Deduction: /, "").toLowerCase()).join(", ")}.</p>}
                  <p className="small">This compares only what was entered. It is not a finding that the stub is correct.</p>
                </>
              )}
              {notDone.length > 0 && (
                <div className="notdone">
                  <p><b>Not checked yet:</b> {notDone.map((f) => f.title.toLowerCase()).join(", ")}. {gaps.length ? "The total above may be incomplete." : "A result of no difference cannot be given until these are answered."}</p>
                  <button type="button" onClick={onBack}>Answer the missing questions</button>
                </div>
              )}
              <HelpBox />
            </div>
            <ol className="rlines">{rest.map((f, i) => <ReceiptLine key={f.id} f={f} i={i} />)}</ol>
            {oks.length > 0 && (
              <details className="oks">
                <summary>{oks.length} check{oks.length > 1 ? "s" : ""} OK</summary>
                <ol className="rlines">{oks.map((f, i) => <ReceiptLine key={f.id} f={f} i={i} />)}</ol>
              </details>
            )}
          </>
        )}
        <div className="paper-foot">{result.notes.map((n, i) => <p key={i} className="small">{n}</p>)}</div>
      </div>

      <div className="actions">
        <button type="button" onClick={copy}>Copy the receipt</button>
        <button type="button" className="ghost" onClick={() => window.print()}>Print</button>
        <button type="button" className="ghost" onClick={onBack}>Change answers</button>
        <span className="hint" aria-live="polite">{copied}</span>
      </div>
      <pre ref={preRef} className="sr-only" aria-hidden="true">{text}</pre>

      <div className="next">
        <h2>What you can do next</h2>
        <ul className="where">
          <li>Keep this receipt: copy it or print it. It shows the numbers entered, the sections and the working.</li>
          <li>Compare it with your own record of the hours and days you worked.</li>
          <li>Ask someone who knows the law: the free hotline and clinics below give advice; this tool gives information only.</li>
        </ul>
        <h2>Where to get help with pay questions</h2>
        <ul className="where">
          <li><b>Workers' Action Centre</b>: a free hotline about pay and rights at work, <a className="tel" href="tel:+14165310778">416-531-0778</a> or <a className="tel" href="tel:+18555310778">1-855-531-0778</a>. <a href="https://workersactioncentre.org/" target="_blank" rel="noreferrer">workersactioncentre.org</a></li>
          <li><b>Community legal clinics</b> give free legal advice to people with low incomes. <a href="https://www.legalaid.on.ca/legal-clinics/" target="_blank" rel="noreferrer">Find a clinic</a>.</li>
        </ul>
        <p className="small">General information: the Ministry of Labour explains <a href="https://www.ontario.ca/document/your-guide-employment-standards-act-0/filing-claim" target="_blank" rel="noreferrer">employment standards claims</a>. This tool gives information, not legal advice.</p>
      </div>
    </section>
  );
}

/** An example result computed live by the engine from a sample stub, so the home page shows what you get. */
function ExampleReceipt() {
  const sample: StubInput = {
    province: "ON", isEmployee: true, employer: { federallyRegulated: false, unionized: false }, role: {}, employment: { yearsOfService: 2 },
    payPeriod: { start: MW.from, end: iso(new Date(day(MW.from).getTime() + 13 * 86400000)) },
    rates: { regularHourly: 19 }, hours: { regular: 88, weekly: [48, 40] },
    earnings: { regular: 1672, overtime: 0, vacation: 66.88 }, vacationPaidEachCheque: true,
  };
  const r = checkPaystub(sample, ontarioRules);
  const lines = r.findings.filter((f) => ["overtime", "minimum_wage", "vacation_pay"].includes(f.id)).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  if (r.refused || lines.length === 0) return null;
  return (
    <section className="example" aria-label="Example result">
      <div className="ex-label mono">Example: 48 and 40 hours at $19, no overtime paid</div>
      <ol className="rlines">{lines.map((f, i) => <ReceiptLine key={f.id} f={{ ...f, working: [], sourceUrl: "" }} i={i} />)}</ol>
    </section>
  );
}

function Choice({ name, value, onChange, opts }: { name: string; value: string; onChange: (v: any) => void; opts: [string, string][] }) {
  return (
    <div className="choice" role="radiogroup" aria-label={name}>
      {opts.map(([v, l]) => (
        <label key={v} className={value === v ? "on" : ""}><input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />{l}</label>
      ))}
    </div>
  );
}
const YESNO: [string, string][] = [["yes", "Yes"], ["no", "No"]];
const PLAIN: Record<string, string> = {
  pay_period: "The dates the pay is for", wage_rate: "Your hourly rate", gross: "Your pay before deductions, and how it was worked out",
  deductions_itemized: "Each deduction, with what it is for", net: "Your take-home pay", vacation_pay: "Vacation pay on its own line (if it is paid each cheque)",
};

/* ---------------- app ---------------- */

export default function App() {
  const [step, setStep] = useState<Step>("start");
  const [mode, setMode] = useState<"photo" | "typed">("typed");
  const [progress, setProgress] = useState<{ p: number; label: string }>({ p: 0, label: "" });
  const [readError, setReadError] = useState("");
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [facts, setFacts] = useState<Facts>(EMPTY_FACTS);
  const [result, setResult] = useState<{ input: StubInput; result: CheckResult } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const [clockNote, setClockNote] = useState("");
  const clockLog = useMemo(() => { const l = loadClock().log; return l.shifts.length ? l : null; }, [step]);

  const startDow = /^\d{4}-\d{2}-\d{2}$/.test(form.payStart) ? new Date(form.payStart + "T00:00:00Z").getUTCDay() : 0;
  const weekStart = facts.weekStart >= 0 ? facts.weekStart : startDow;
  const weeks = useMemo(() => workWeeks(form.payStart, form.payEnd, weekStart), [form.payStart, form.payEnd, weekStart]);
  const hols = useMemo(() => (form.payStart && form.payEnd && form.payStart <= form.payEnd ? holidaysInRange(form.payStart, form.payEnd) : []), [form.payStart, form.payEnd]);
  useEffect(() => { setFacts((x) => ({ ...x, weekly: weeks.map((_, i) => x.weekly[i] ?? "") })); }, [weeks.length]);
  useEffect(() => {
    setFacts((x) => {
      const h = { ...x.holidays };
      for (const k of Object.keys(h)) if (!hols.find((y) => y.date === k)) delete h[k];
      for (const y of hols) if (!h[y.date]) h[y.date] = { ...NEW_HOLIDAY };
      return { ...x, holidays: h };
    });
  }, [hols.map((h) => h.date).join()]);

  /** One tap: weekly hours from the work clock kept on this phone, for the exact work weeks shown. */
  function fillFromClock() {
    if (!clockLog) return;
    const ws = clockLog.settings.weekStartsOn ?? weekStart;
    const wk = workWeeks(form.payStart, form.payEnd, ws);
    const now = Date.now();
    const since = clockLog.settings.since ?? Math.min(...clockLog.shifts.map((s) => s.start));
    const partial = wk.filter((w) => zonedTime(w.from) < since).map((w) => nice(w.from));
    const weekly = wk.map((w) => String(hoursBetweenDates(clockLog.shifts, w.from, w.to, now)));
    setFacts({ ...facts, weekStart: ws, weekly, noWeekly: false });
    setClockNote(`Filled from the work clock on this phone. Breaks are not counted; if your breaks are paid, add them.${partial.length ? ` Your log starts partway through the week of ${partial.join(" and ")}: add any hours from before it.` : ""}`);
  }

  /** Move focus to the new step's heading so keyboard and screen-reader users land on it, not on a button that has vanished. */
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    if (step === "receipt") return; // Receipt moves its own focus
    const h = top.current?.querySelector<HTMLElement>("main h1");
    if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }, [step]);

  const go = (s: Step) => { setStep(s); requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" })); };

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setReadError("");
    setMode("photo");
    go("reading");
    try {
      const { readStub } = await import("./ocr/ocr");
      const r = await readStub(file, (p, label) => setProgress({ p, label }));
      setForm(fromRead(r));
      go("fields");
    } catch {
      setReadError("The photo could not be read on this device. You can type the numbers in instead.");
      setForm(EMPTY_FORM);
      go("fields");
    }
  }

  function runCheck() {
    const input = toInput(form, facts);
    setResult({ input, result: checkPaystub(input, ontarioRules) });
    go("receipt");
  }

  const setF = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const setS = (p: Partial<Special>) => setFacts({ ...facts, s: { ...facts.s, ...p } });
  const unread = (v: string) => (mode === "photo" && v === "" ? "unread" : "");
  const ex = R.overtime_exemptions.roles;
  const ind = R.overtime.special_thresholds ?? [];
  const periodOk = form.payStart !== "" && form.payEnd !== "" && form.payStart <= form.payEnd;
  const missing = missingAnswers(facts, weeks, hols);

  return (
    <div className="page" ref={top}>
      <header className="bar">
        <div className="brand"><span className="word">Ontario Paystub Checker</span><span className="beta">Beta</span></div>
        <NetChip />
      </header>

      {step === "start" && (
        <main className="start">
          <h1>Check your paystub against <mark>Ontario law</mark>.</h1>
          <p className="lede">Take a photo of your paystub. It is read on your phone and never uploaded. You get each check with the section of the Employment Standards Act it comes from.</p>
          <div className="cta">
            <label className="btn primary" htmlFor="cam">Take a photo</label>
            <input id="cam" type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0])} />
            <label className="btn" htmlFor="pick">Choose a photo</label>
            <input id="pick" type="file" accept="image/*" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0])} />
            <button type="button" className="btn ghost" onClick={() => { setMode("typed"); setForm(EMPTY_FORM); go("fields"); }}>Type it in instead</button>
          </div>
          <p className="reprisal">The ESA prohibits an employer from penalizing you for asking about your rights under it ({R.coverage.reprisal_section ?? "ESA s.74(1)"}).</p>
          <ExampleReceipt />
          <section className="ck-entry" aria-label="Work clock">
            <h2>New: the work clock</h2>
            <p>Tap when you start and when you stop. It tells you when an Ontario rule applies: eating periods, 11 hours off, 8 hours between shifts, a day off each week, the three hour rule and overtime. On payday it fills in your weekly hours here.</p>
            <a className="btn primary" href="/clock">Open the work clock</a>
          </section>
          <section className="checks" aria-label="What it checks">
            <h2>What it checks</h2>
            <ul>
              <li><b>Minimum wage</b><span>{fmt(MW.general)} an hour since {longDate(MW.from)}; {fmt(MW.student)} for students under 18 working up to 28 hours a week during school, or during a school break</span><em>{R.minimum_wage.section.replace(" and ", ", ")}</em></li>
              <li><b>Overtime pay</b><span>Time and a half after {R.overtime.threshold_hours} hours in a work week, counted week by week</span><em>{R.overtime.section}</em></li>
              <li><b>Public holiday pay</b><span>The {R.public_holiday_pay.lookback_weeks}-week formula, divided by {R.public_holiday_pay.divisor}, plus premium pay if you worked it</span><em>{R.public_holiday_pay.section}</em></li>
              <li><b>Vacation pay</b><span>{pct(R.vacation_pay.rates[0].rate)} of your wages, {pct(R.vacation_pay.rates[1].rate)} from {R.vacation_pay.rates[1].min_years} years</span><em>{R.vacation_pay.section}</em></li>
              <li><b>What a paystub must show</b><span>Pay period, rate, gross, each deduction, net</span><em>{R.wage_statement.section}</em></li>
              <li><b>Deductions</b><span>Dine-and-dash and faulty work cannot be taken from your pay; cash shortages and lost or stolen property cannot when others had access</span><em>{R.deductions.section}</em></li>
            </ul>
            <p className="small">Calculators and guides: <a href="/overtime-pay-calculator-ontario.html">overtime pay</a> · <a href="/stat-holiday-pay-calculator-ontario.html">stat holiday pay</a> · <a href="/vacation-pay-calculator-ontario.html">vacation pay</a> · <a href="/ontario-pay-stub-requirements.html">pay stub requirements</a></p>
          </section>
          <p className="small trust">Rules checked against the law's own text on {ontarioRules.verified_on}. Ontario employees only. Information, not legal advice. No account, no analytics.</p>
        </main>
      )}

      {step === "reading" && (
        <main className="reading" aria-live="polite">
          <h1>{progress.label || "Loading the reader"}</h1>
          <div className="meter"><i style={{ width: `${Math.round(progress.p * 100)}%` }} /></div>
          <p className="small">This happens on your phone. The first time, the reader itself downloads (about 5 MB) from this site.</p>
        </main>
      )}

      {step === "fields" && (
        <main className="form">
          <h1>{mode === "photo" ? "Check what we read" : "Type in your paystub"}</h1>
          {readError ? <p className="warnline">{readError}</p> : <p className="lede">{mode === "photo" ? "Fix anything that looks wrong. Yellow boxes were not found on the photo; fill them from your stub." : "Copy the numbers from your stub. Leave a box empty if your stub does not show it."}</p>}
          <fieldset><legend>Pay period</legend>
            <div className="grid2">
              <label>Start<input id="payStart" type="date" value={form.payStart} onChange={setF("payStart")} className={unread(form.payStart)} /></label>
              <label>End<input id="payEnd" type="date" value={form.payEnd} onChange={setF("payEnd")} className={unread(form.payEnd)} /></label>
              <label>Pay date<input id="payDate" type="date" value={form.payDate} onChange={setF("payDate")} /></label>
              <label>Paid<select id="frequency" value={form.frequency} onChange={setF("frequency")}><option value="">Choose</option><option value="weekly">Every week</option><option value="biweekly">Every two weeks</option><option value="semimonthly">Twice a month</option><option value="monthly">Once a month</option></select></label>
            </div>
          </fieldset>
          <fieldset><legend>Earnings this period</legend>
            <div className="grid2">
              <label>Hourly rate<input id="rate" autoComplete="off" inputMode="decimal" value={form.rate} onChange={setF("rate")} className={unread(form.rate)} placeholder="18.00" /></label>
              <label>Regular hours<input id="regularHours" autoComplete="off" inputMode="decimal" value={form.regularHours} onChange={setF("regularHours")} className={unread(form.regularHours)} placeholder="80" /></label>
              <label>Regular pay<input id="regular" autoComplete="off" inputMode="decimal" value={form.regular} onChange={setF("regular")} className={unread(form.regular)} /></label>
              <label>Overtime pay<input id="overtime" autoComplete="off" inputMode="decimal" value={form.overtime} onChange={setF("overtime")} placeholder="0.00" /></label>
              <label>Stat holiday pay<input id="publicHoliday" autoComplete="off" inputMode="decimal" value={form.publicHoliday} onChange={setF("publicHoliday")} placeholder="0.00" /></label>
              <label>Stat holiday premium<input id="publicHolidayPremium" autoComplete="off" inputMode="decimal" value={form.publicHolidayPremium} onChange={setF("publicHolidayPremium")} placeholder="0.00" /></label>
              <label>Vacation pay<input id="vacation" autoComplete="off" inputMode="decimal" value={form.vacation} onChange={setF("vacation")} placeholder="0.00" /></label>
              <label>Gross pay<input id="gross" autoComplete="off" inputMode="decimal" value={form.gross} onChange={setF("gross")} className={unread(form.gross)} /></label>
            </div>
          </fieldset>
          <fieldset><legend>Deductions</legend>
            {form.deductions.map((d, i) => (
              <div className="ded" key={i}>
                <input aria-label={`Deduction ${i + 1} name`} id={`dl${i}`} autoComplete="off" value={d.label} placeholder="CPP" onChange={(e) => { const ds = [...form.deductions]; ds[i] = { ...d, label: e.target.value }; setForm({ ...form, deductions: ds }); }} />
                <input aria-label={`Deduction ${i + 1} amount`} id={`da${i}`} autoComplete="off" inputMode="decimal" value={d.amount} placeholder="0.00" onChange={(e) => { const ds = [...form.deductions]; ds[i] = { ...d, amount: e.target.value }; setForm({ ...form, deductions: ds }); }} />
                <button type="button" className="ghost small-btn" aria-label={`Remove ${d.label || "deduction"}`} onClick={() => setForm({ ...form, deductions: form.deductions.filter((_, k) => k !== i) })}>Remove</button>
              </div>
            ))}
            <button type="button" className="ghost" onClick={() => setForm({ ...form, deductions: [...form.deductions, { label: "", amount: "" }] })}>Add a deduction</button>
            <label className="net">Net pay<input id="net" autoComplete="off" inputMode="decimal" value={form.net} onChange={setF("net")} className={unread(form.net)} /></label>
          </fieldset>
          <fieldset><legend>Optional: does your stub show these?</legend>
            <p className="small">The ESA lists what a paystub must show. Skip this if you are not sure.</p>
            {R.wage_statement.required.filter((it) => it.when !== "room_board").map((it) => (
              <div className="seen" key={it.id}>
                <span>{PLAIN[it.id] ?? it.label}</span>
                <Choice name={`seen-${it.id}`} value={form.seen[it.id] === true ? "yes" : form.seen[it.id] === false ? "no" : ""} onChange={(v) => setForm({ ...form, seen: { ...form.seen, [it.id]: v === "yes" ? true : v === "no" ? false : undefined } })} opts={YESNO} />
              </div>
            ))}
          </fieldset>
          <div className="actions"><button type="button" onClick={() => go("facts")} disabled={!periodOk}>Next: a few questions</button><button type="button" className="ghost" onClick={() => go("start")}>Back</button>{!periodOk ? <span className="hint">Add the pay period dates to continue.</span> : null}</div>
        </main>
      )}

      {step === "facts" && (
        <main className="form">
          <h1>A few things a paystub can't show</h1>
          <fieldset><legend>Do any of these apply to you?</legend>
            <Choice name="special" value={facts.special} onChange={(v) => setFacts({ ...facts, special: v })} opts={[["none", "None of these apply to me"], ["some", "Some apply"]]} />
            <p className="small">Contractor; federally regulated employer; union agreement; student under 18; homeworker; commission or piece work; an overtime averaging or time-off agreement; a manager, IT, regulated profession or other special-rule job; an industry with its own overtime threshold.</p>
            {facts.special === "some" && (
              <div className="special">
                <label className="tick"><input type="checkbox" checked={facts.s.contractor} onChange={(e) => setS({ contractor: e.target.checked })} />I am an independent contractor, not an employee</label>
                <label className="tick"><input type="checkbox" checked={facts.s.federal} onChange={(e) => setS({ federal: e.target.checked })} />My employer is federally regulated (for example a bank, airline, post office, radio or TV station, interprovincial railway)</label>
                <label className="tick"><input type="checkbox" checked={facts.s.union} onChange={(e) => setS({ union: e.target.checked })} />A union collective agreement covers me</label>
                <label className="tick"><input type="checkbox" checked={facts.s.student} onChange={(e) => setS({ student: e.target.checked })} />I am a student under 18 working up to 28 hours a week during school, or during a school break</label>
                <label className="tick"><input type="checkbox" checked={facts.s.homeworker} onChange={(e) => setS({ homeworker: e.target.checked })} />I am a homeworker (paid to do work for this employer in my own home)</label>
                <label className="tick"><input type="checkbox" checked={facts.s.commission} onChange={(e) => setS({ commission: e.target.checked })} />I am paid some commission, piece rate or production bonus</label>
                <label className="tick"><input type="checkbox" checked={facts.s.averaging} onChange={(e) => setS({ averaging: e.target.checked })} />I agreed to have overtime averaged over several weeks</label>
                <label className="tick"><input type="checkbox" checked={facts.s.lieu} onChange={(e) => setS({ lieu: e.target.checked })} />I agreed to take paid time off instead of overtime pay</label>
                <label>My job is one of these<select id="role" value={facts.s.role} onChange={(e) => setS({ role: e.target.value })}><option value="">None of these</option>{ex.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
                <label>My industry has its own overtime threshold<select id="industry" value={facts.s.industry} onChange={(e) => setS({ industry: e.target.value })}><option value="">No ({R.overtime.threshold_hours} hours)</option>{ind.map((r) => <option key={r.id} value={r.id}>{r.label} ({r.threshold} h)</option>)}</select></label>
              </div>
            )}
          </fieldset>
          <fieldset><legend>Hours you worked each work week</legend>
            <p className="small">Ontario counts overtime work week by work week. Your pay period starts on a {DAYS[startDow]}, so the weeks below start on {DAYS[weekStart]}. If your schedule week starts on another day, change it (if your employer never set one, the ESA uses Sunday).</p>
            <label className="wk">Work week starts on<select id="weekStart" value={weekStart} onChange={(e) => setFacts({ ...facts, weekStart: Number(e.target.value), weekly: [] })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
            {clockLog && !facts.noWeekly && weeks.length > 0 && (
              <div className="wkfill">
                <button type="button" id="fillClock" className="ghost" onClick={fillFromClock}>Fill from my work clock</button>
                {clockNote && <span className="hint" role="status">{clockNote}</span>}
              </div>
            )}
            {!facts.noWeekly && <div className="grid2">{weeks.map((w, i) => (
              <label key={w.from}>{nice(w.from)} to {nice(w.to)}{w.partial ? " (starts before this pay period: count the whole week)" : ""}<input id={`wk${i}`} autoComplete="off" inputMode="decimal" value={facts.weekly[i] ?? ""} onChange={(e) => { const a = [...facts.weekly]; a[i] = e.target.value; setFacts({ ...facts, weekly: a }); }} placeholder="40" aria-invalid={(() => { const v = hrs(facts.weekly[i] ?? ""); return v !== null && (v < 0 || v > 168); })()} />{(() => { const v = hrs(facts.weekly[i] ?? ""); return v !== null && v > 100 && v <= 168 ? <span className="hint">That is a lot of hours: check it.</span> : v !== null && (v < 0 || v > 168) ? <span className="hint err">A week has 168 hours.</span> : null; })()}</label>
            ))}</div>}
            {!facts.noWeekly && weeks.length > 0 && <p className="small">A work week that ends after this pay period shows on your next stub.</p>}
            <label className="tick"><input id="noWeekly" type="checkbox" checked={facts.noWeekly} onChange={(e) => setFacts({ ...facts, noWeekly: e.target.checked })} />I don't have my hours for each week (overtime will not be checked)</label>
          </fieldset>
          <fieldset><legend>About the job</legend>
            <div className="q"><span>How many full years have you worked for this employer?</span><input id="years" aria-label="Full years worked for this employer" autoComplete="off" inputMode="numeric" value={facts.years} onChange={(e) => setFacts({ ...facts, years: e.target.value })} placeholder="0" /></div>
            <div className="q"><span>Is vacation pay paid on each cheque? <small className="hint">If this stub has a line called Vacation or Vac Pay with an amount, it is paid each cheque.</small></span><Choice name="vac" value={facts.vacationEachCheque} onChange={(v) => setFacts({ ...facts, vacationEachCheque: v })} opts={[["yes", "Each cheque"], ["no", "Saved up"], ["unsure", "Not sure"]]} /></div>
          </fieldset>
          {hols.map((h) => {
            const v = facts.holidays[h.date] ?? NEW_HOLIDAY;
            const set = (p: Partial<HolidayFacts>) => setFacts({ ...facts, holidays: { ...facts.holidays, [h.date]: { ...v, ...p } } });
            const needPrior = v.substitute !== "yes" && (v.worked === "yes" || v.ordinary === "yes");
            return (
              <fieldset key={h.date}><legend>{h.name}, {h.date}, is in this pay period</legend>
                <div className="q"><span>Did you work that day?</span><Choice name={`w${h.date}`} value={v.worked} onChange={(x) => set({ worked: x })} opts={YESNO} /></div>
                {v.worked === "no" && <div className="q"><span>Would it normally have been a working day for you?</span><Choice name={`o${h.date}`} value={v.ordinary} onChange={(x) => set({ ordinary: x })} opts={YESNO} /></div>}
                {v.worked === "yes" && <div className="q"><span>Hours worked that day</span><input id={`hh${h.date}`} aria-label={`Hours worked on ${h.name}`} autoComplete="off" inputMode="decimal" value={v.hours} onChange={(e) => set({ hours: e.target.value })} /></div>}
                <div className="q"><span>Are you getting a different paid day off for it instead?</span><Choice name={`s${h.date}`} value={v.substitute} onChange={(x) => set({ substitute: x })} opts={YESNO} /></div>
                <div className="q"><span>Did you miss all of your last scheduled shift before it, or your first one after, without a reasonable cause?</span><Choice name={`m${h.date}`} value={v.missed} onChange={(x) => set({ missed: x })} opts={YESNO} /></div>
                {needPrior && <>
                  <div className="q"><span>Regular pay in the 4 work weeks before that week (from earlier stubs, not overtime)</span><input id={`p4${h.date}`} aria-label={`Regular pay in the 4 work weeks before ${h.name}`} autoComplete="off" inputMode="decimal" value={v.prior4} onChange={(e) => set({ prior4: e.target.value })} /></div>
                  <div className="q"><span>Vacation pay on those weeks (0 if none)</span><input id={`p4v${h.date}`} aria-label={`Vacation pay on the 4 work weeks before ${h.name}`} autoComplete="off" inputMode="decimal" value={v.prior4vac} onChange={(e) => set({ prior4vac: e.target.value })} /></div>
                </>}
              </fieldset>
            );
          })}
          <div className="actions">
            <button type="button" onClick={runCheck} disabled={missing.length > 0}>Check my paystub</button>
            <button type="button" className="ghost" onClick={() => go("fields")}>Back</button>
          </div>
          {missing.length > 0 && <p className="hint stillneeded">Still needed: {missing.join("; ")}.</p>}
        </main>
      )}

      {step === "receipt" && result && <Receipt input={result.input} result={result.result} onBack={() => go("facts")} />}

      <footer className="foot small">
        <p>Ontario Paystub Checker is a free tool made by James Dare in Toronto (<a href="https://jamesdare.com" target="_blank" rel="noreferrer">jamesdare.com</a>). It gives information about Ontario's Employment Standards Act, not legal advice. Rules last checked against e-Laws and ontario.ca on {ontarioRules.verified_on}; they are re-checked before {ontarioRules.review_by}, and the tool stops checking if they are not.</p>
        <p className="footlinks"><a href="/privacy.html">Privacy</a><a href="/how-it-works.html">How it works</a><a href="/overtime-pay-calculator-ontario.html">Overtime</a><a href="/stat-holiday-pay-calculator-ontario.html">Stat holiday pay</a><a href="/vacation-pay-calculator-ontario.html">Vacation pay</a></p>
      </footer>
    </div>
  );
}
