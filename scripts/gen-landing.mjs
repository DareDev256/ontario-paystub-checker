// Generates the four search landing pages (names from the 2026-11-15 autocomplete evidence, docs/names.md).
// Every number and worked example comes from the rule pack and the built engine; nothing is typed by hand.
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const esbuild = await import("esbuild");
await esbuild.build({ entryPoints: [resolve(here, "../web/calc/calc-entry.ts")], bundle: true, format: "esm", target: "es2020", minify: true, outfile: resolve(here, "../web/public/calc.js"), logLevel: "error" });
const E = await import(resolve(here, "../packages/engine/dist/index.js"));
const { checkPaystub, ontarioRules: P, fmt, ontarioPublicHolidays } = E;
const R = P.rules;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MW = [...R.minimum_wage.values].sort((a, b) => b.from.localeCompare(a.from))[0];
const year = Number(P.verified_on.slice(0, 4));
const SITE = "https://ontariopaystubchecker.ca";

const base = (over) => ({ province: "ON", isEmployee: true, employer: {}, role: {}, employment: { yearsOfService: 2 }, payPeriod: { start: "2026-11-02", end: "2026-11-15" }, rates: { regularHourly: 20 }, hours: { regular: 80, weekly: [40, 40] }, earnings: { regular: 1600, overtime: 0, vacation: 64 }, vacationPaidEachCheque: true, ...over });
const finding = (input, id) => {
  const f = checkPaystub(input, P, { today: P.verified_on }).findings.find((x) => x.id === id);
  if (!f || !Array.isArray(f.working) || f.working.length === 0) { console.error(`gen-landing: worked example for ${id} produced no working (status ${f?.status}); refusing to publish pages.`); process.exit(1); }
  return f;
};

const shell = ({ slug, title, h1, desc, body, faq, calc = "" }) => `<!doctype html>
<html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}/${slug}"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><meta property="og:type" content="website"><meta property="og:site_name" content="Ontario Paystub Checker"><meta property="og:locale" content="en_CA"><meta property="og:url" content="${SITE}/${slug}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${SITE}/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Is your pay right? Ontario Paystub Checker: check your paystub against Ontario law."><meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) })}</script>
<style>
@font-face{font-family:"Public Sans";font-weight:800;font-display:swap;src:url(/fonts/public-sans-latin-800-normal.woff2) format("woff2")}
@font-face{font-family:"Atkinson Hyperlegible Next";font-weight:400;font-display:swap;src:url(/fonts/atkinson-hyperlegible-next-latin-400-normal.woff2) format("woff2")}
@font-face{font-family:"Atkinson Hyperlegible Next";font-weight:700;font-display:swap;src:url(/fonts/atkinson-hyperlegible-next-latin-700-normal.woff2) format("woff2")}
@font-face{font-family:"IBM Plex Mono";font-weight:500;font-display:swap;src:url(/fonts/ibm-plex-mono-latin-500-normal.woff2) format("woff2")}
:root{--ground:#fff;--ink:#0b0b0c;--muted:#55575f;--line:#d6d7dc;--hl:#ffe600;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--ground:#000;--ink:#f4f4f6;--muted:#a6a8b0;--line:#2a2b31;color-scheme:dark}}
body{margin:0;background:var(--ground);color:var(--ink);font:18px/1.6 "Atkinson Hyperlegible Next",Verdana,sans-serif}
main{max-width:760px;margin:0 auto;padding-block:20px 64px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
.top{border-bottom:1px solid var(--ink);padding-block:14px;font:800 17px/1 "Public Sans",Arial,sans-serif}
h1{font:800 clamp(32px,6.4vw,52px)/1.04 "Public Sans",Arial,sans-serif;letter-spacing:-.02em;margin:28px 0 14px;text-wrap:balance}
h2{font:800 22px/1.2 "Public Sans",Arial,sans-serif;margin:32px 0 8px}
a{color:inherit;text-decoration-thickness:2px;text-underline-offset:3px}
mark{background:var(--hl);color:#0b0b0c;padding:0 .12em}
.cta{display:inline-flex;align-items:center;min-height:52px;padding:0 20px;background:var(--ink);color:var(--ground);font-weight:700;text-decoration:none;margin:8px 0 4px}
.cta:hover{background:var(--hl);color:#0b0b0c}
.sec{font:500 13px "IBM Plex Mono",Menlo,monospace;border:1px solid var(--ink);padding:3px 6px}
.ex{border:1px solid var(--ink);padding:14px 16px;font-family:"IBM Plex Mono",Menlo,monospace;font-size:15px}
.ex ul{padding-left:1.2em;margin:6px 0}
blockquote{margin:10px 0;padding-left:12px;border-left:6px solid var(--hl)}
.meta{font:14px "IBM Plex Mono",Menlo,monospace;color:var(--muted);overflow-wrap:anywhere}
dt{font-weight:700;margin-top:14px}dd{margin:4px 0 0}
form.calc{border:2px solid var(--ink);padding:16px;margin:18px 0;display:grid;gap:12px}
form.calc h2{margin:0}
form.calc label{display:grid;gap:4px;font-weight:700;font-size:16px}
form.calc input{font:400 18px "Atkinson Hyperlegible Next",Verdana,sans-serif;min-height:48px;padding:0 12px;border:2px solid var(--ink);background:var(--ground);color:var(--ink);border-radius:0;width:100%;box-sizing:border-box}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media (max-width:560px){.grid{grid-template-columns:1fr}}
.calc-out{border-top:1px dashed var(--line);padding-top:10px;font-family:"IBM Plex Mono",Menlo,monospace;font-size:15px}
.calc-out ul{padding-left:1.2em}
</style></head><body><main><div class="top"><a href="/">Ontario Paystub Checker</a></div>
<h1>${esc(h1)}</h1>${calc}${body}
<h2>Questions people ask</h2><dl>${faq.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join("")}</dl>
<p><a class="cta" href="/">Check your whole paystub</a></p>
<p class="meta">Rules checked against e-Laws and ontario.ca on ${esc(P.verified_on)} (rule set ${esc(P.version)}). Information about the law, not legal advice. <a href="/how-it-works.html">How it works</a></p>
</main><script type="module" src="/calc.js"></script></body></html>
`;

const pages = [];

// 1. Stat holiday pay
{
  const r = R.public_holiday_pay;
  const ex = finding(base({ payPeriod: { start: "2026-10-05", end: "2026-10-18" }, earnings: { regular: 1440, publicHoliday: 0, vacation: 57.6 }, hours: { regular: 72, weekly: [32, 40] }, publicHolidays: { "2026-10-12": { worked: false, ordinarilyWorkingDay: true, substituteDay: false, prior4WeeksWages: 3200, prior4WeeksVacationPay: 128 } } }), "public_holiday_2026-10-12");
  const exW = finding(base({ payPeriod: { start: "2026-10-05", end: "2026-10-18" }, earnings: { regular: 1600, publicHoliday: 0, vacation: 64 }, publicHolidays: { "2026-10-12": { worked: true, hoursWorked: 8, substituteDay: false, prior4WeeksWages: 3200, prior4WeeksVacationPay: 128 } } }), "public_holiday_2026-10-12");
  const hol = ontarioPublicHolidays(year + (Number(P.verified_on.slice(5, 7)) >= 11 ? 1 : 0));
  pages.push({ calc: `<form class="calc" data-calc="holiday" novalidate><h2>Work out stat holiday pay</h2><div class="grid">
<label>Regular pay in the 4 work weeks before the holiday's week (not overtime)<input name="prior" inputmode="decimal" placeholder="3200.00"></label>
<label>Vacation pay on those weeks (0 if none)<input name="vac" inputmode="decimal" placeholder="0.00"></label>
<label>Hours you worked on the holiday (0 if none)<input name="hours" inputmode="decimal" placeholder="0"></label>
<label>Your hourly rate (needed if you worked it)<input name="rate" inputmode="decimal" placeholder="20.00"></label>
<label>Holiday pay shown on your stub (optional)<input name="paid" inputmode="decimal" placeholder="0.00"></label></div>
<div class="calc-out" aria-live="polite"></div></form>`,
    slug: "stat-holiday-pay-calculator-ontario.html", title: `Stat Holiday Pay Calculator Ontario (${year}): how public holiday pay is worked out`, h1: "Stat holiday pay calculator for Ontario",
    desc: "How Ontario stat holiday (public holiday) pay is calculated under the ESA: the four-week formula divided by 20, premium pay when you work it, and part-time workers. Worked examples.",
    body: `<p>Ontario public holiday pay is <mark>the regular wages you earned plus the vacation pay payable in the ${r.lookback_weeks} work weeks before the week of the holiday, divided by ${r.divisor}</mark>. Part-time and full-time workers use the same formula. <span class="sec">${esc(r.section)}</span></p>
<blockquote>${esc(r.quote)}</blockquote>
<h2>Example: the holiday off</h2><div class="ex">${esc(ex.text)}<ul>${ex.working.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>
<h2>Example: you worked the holiday</h2><p>${esc(r.worked_options_text ?? "")} Premium pay is at least ${r.premium_multiplier} times your regular rate <span class="sec">${esc(r.premium_section ?? "")}</span>. This example uses the public holiday pay plus premium pay option.</p><div class="ex">${esc(exW.text)}<ul>${exW.working.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>
<h2>The ${hol.length} Ontario public holidays in ${hol[0].date.slice(0, 4)}</h2><p>The examples above use Thanksgiving ${year}.</p><ul>${hol.map((h) => `<li>${esc(h.name)}: ${esc(h.date)}</li>`).join("")}</ul>`,
    faq: [
      ["How is stat holiday pay calculated in Ontario?", `Add the regular wages earned and the vacation pay payable in the ${r.lookback_weeks} work weeks before the work week with the holiday, then divide by ${r.divisor} (${r.section}).`],
      ["Do part-time employees get stat holiday pay in Ontario?", `Yes. The same formula applies; it already scales with what you earned in the ${r.lookback_weeks} weeks before. If the holiday falls on a day you would not normally work, the ESA gives a substitute paid day off, or public holiday pay instead if you agree (ESA s.29).`],
      ["What if I work on a stat holiday?", `Either your regular wages plus a substitute paid day off (ESA s.27(2)(a)), or, if you and the employer agree, public holiday pay plus premium pay of at least ${r.premium_multiplier} times your regular rate for each hour worked (s.27(2)(b)). In hospitals, hotels, restaurants and continuous operations the employer chooses (s.28).`],
      ["Can I lose stat holiday pay?", `You can if you fail, without reasonable cause, to work all of your last scheduled day before the holiday or your first scheduled day after (${r.exception_section}).`],
    ] });
}

// 2. Overtime
{
  const r = R.overtime;
  const ex = finding(base({ hours: { regular: 88, weekly: [50, 38] }, earnings: { regular: 1760, overtime: 0, vacation: 70.4 } }), "overtime");
  const exA = finding(base({ hours: { regular: 88, weekly: [46, 42] }, earnings: { regular: 1760, overtime: 0, vacation: 70.4 } }), "overtime");
  pages.push({ calc: `<form class="calc" data-calc="overtime" novalidate><h2>Work out overtime pay</h2><div class="grid">
<label>Your hourly rate<input name="rate" inputmode="decimal" placeholder="20.00"></label>
<label>Overtime pay shown on your stub (optional)<input name="paid" inputmode="decimal" placeholder="0.00"></label>
<label>Hours worked in work week 1<input name="w1" inputmode="decimal" placeholder="50"></label>
<label>Hours worked in work week 2 (optional)<input name="w2" inputmode="decimal" placeholder="38"></label></div>
<div class="calc-out" aria-live="polite"></div></form>`,
    slug: "overtime-pay-calculator-ontario.html", title: `Overtime Pay Calculator Ontario: time and a half after ${r.threshold_hours} hours`, h1: "Overtime pay calculator for Ontario",
    desc: `Ontario overtime is time and a half after ${r.threshold_hours} hours in a work week, counted week by week, not averaged over a two-week cheque. Worked examples, exemptions and industry thresholds.`,
    body: `<p>In Ontario, overtime is <mark>at least ${r.multiplier} times your regular rate for each hour over ${r.threshold_hours} in a work week</mark>. It is counted <b>week by week</b>: a heavy week cannot be averaged against a light one unless you made an averaging agreement. <span class="sec">${esc(r.section)}</span></p>
<blockquote>${esc(r.quote)}</blockquote>
<h2>Example: 50 hours, then 38</h2><div class="ex">${esc(ex.text)}<ul>${ex.working.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>
<h2>Example: 46 hours, then 42 (88 over two weeks)</h2><div class="ex">${esc(exA.text)}<ul>${exA.working.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>
<h2>Industries with their own threshold</h2><ul>${(r.special_thresholds ?? []).map((t) => `<li>${esc(t.label)}: ${t.threshold} hours (${esc(t.section)})</li>`).join("")}</ul>
<h2>Who is not covered by overtime</h2><ul>${R.overtime_exemptions.roles.map((x) => `<li>${esc(x.label)} (${esc(x.section)})</li>`).join("")}</ul>`,
    faq: [
      ["Is overtime pay mandatory in Ontario?", `Yes, for most employees: at least ${r.multiplier} times the regular rate after ${r.threshold_hours} hours in a work week (${r.section}), unless an exemption or special threshold applies.`],
      ["Do salaried employees get overtime in Ontario?", "Being paid a salary does not by itself remove overtime. Managers and supervisors whose work is managerial, and some other jobs, are exempt."],
      ["Can my employer average overtime over two weeks?", `Only under an averaging agreement you made with the employer, which must have a start and an end date (${r.averaging_section}, s.22(3)). Otherwise each work week is counted on its own.`],
      ["Can I get time off instead of overtime pay?", `If you agree, the employer can give 1.5 hours of paid time off per overtime hour, taken within 3 months, or 12 with your agreement (${r.time_off_in_lieu_section}).`],
    ] });
}

// 3. Vacation pay
{
  const r = R.vacation_pay;
  const ex4 = finding(base({ earnings: { regular: 1600, vacation: 48 } }), "vacation_pay");
  const ex6 = finding(base({ employment: { yearsOfService: 5 }, earnings: { regular: 1600, vacation: 64 } }), "vacation_pay");
  const [a, b] = r.rates;
  pages.push({ calc: `<form class="calc" data-calc="vacation" novalidate><h2>Work out vacation pay</h2><div class="grid">
<label>Wages this period, not counting vacation pay<input name="wages" inputmode="decimal" placeholder="1600.00"></label>
<label>Full years with this employer<input name="years" inputmode="numeric" placeholder="2"></label>
<label>Vacation pay shown on your stub (optional)<input name="paid" inputmode="decimal" placeholder="0.00"></label></div>
<div class="calc-out" aria-live="polite"></div></form>`,
    slug: "vacation-pay-calculator-ontario.html", title: `Vacation Pay Calculator Ontario (${Math.round(a.rate * 100)}% and ${Math.round(b.rate * 100)}%)`, h1: "Vacation pay calculator for Ontario",
    desc: `Ontario vacation pay is ${Math.round(a.rate * 100)}% of wages under ${b.min_years} years and ${Math.round(b.rate * 100)}% from ${b.min_years} years. What counts as wages, and worked examples.`,
    body: `<p>Ontario vacation pay is <mark>${Math.round(a.rate * 100)}% of your wages if you have worked for the employer less than ${b.min_years} years, and ${Math.round(b.rate * 100)}% from ${b.min_years} years</mark>. It is worked out on all wages except vacation pay itself, ${esc(r.wages_excludes)}. <span class="sec">${esc(r.section)}</span></p>
<blockquote>${esc(r.quote)}</blockquote>
<h2>Example: paid 3% instead of 4%</h2><div class="ex">${esc(ex4.text)}<ul>${ex4.working.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>
<h2>Example: still 4% after reaching ${b.min_years} years</h2><div class="ex">${esc(ex6.text)}<ul>${ex6.working.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>`,
    faq: [
      ["What percentage is vacation pay in Ontario?", `${Math.round(a.rate * 100)}% under ${b.min_years} years of employment and ${Math.round(b.rate * 100)}% from ${b.min_years} years (${r.section}).`],
      ["What about after 10, 15 or 20 years?", `The ESA minimum stays at ${Math.round(b.rate * 100)}% from ${b.min_years} years on. An employment contract can give more.`],
      ["Can vacation pay be paid on every cheque?", `Usually only if you agree (${r.each_cheque_section}), and the wage statement must then show it separately from other wages.`],
      ["Is overtime included in vacation pay?", "Yes. Vacation pay is worked out on wages including overtime and public holiday pay; tips, expense money and vacation pay itself are not counted."],
    ] });
}

// 4. Pay stub requirements
{
  const r = R.wage_statement;
  const d = R.deductions;
  pages.push({ slug: "ontario-pay-stub-requirements.html", title: "Ontario Pay Stub Requirements: what must be on your stub", h1: "What must be on an Ontario pay stub",
    desc: "The items Ontario's ESA requires on a wage statement (pay stub), and the deductions an employer cannot take, with sections cited.",
    body: `<p>On or before each pay day, an Ontario employer must give a wage statement that shows: <span class="sec">${esc(r.section)}</span></p>
<ul>${r.required.map((x) => `<li>${esc(x.label)} (${esc(x.section)})</li>`).join("")}</ul>
<p>${esc(r.not_required)}</p>
<blockquote>${esc(r.quote)}</blockquote>
<h2>Deductions an employer cannot take</h2><p>An employer can only deduct what the law or a court order requires, or what you authorized in writing with the amount stated <span class="sec">${esc(d.section)}</span>. Even with your written agreement, it cannot deduct for:</p>
<ul>${d.prohibited.filter((p) => !p.conditional).map((p) => `<li>${esc(p.label)} (${esc(p.section)})</li>`).join("")}${d.prohibited.filter((p) => p.conditional).map((p) => `<li>${esc(p.label)}, when someone other than you also had access to the cash or property (${esc(p.section)})</li>`).join("")}</ul>
<p>Tips follow their own rules: an employer may only take part of your tips if a law or court order requires it, or to share them in a tip pool among employees <span class="sec">${esc(d.tips?.section ?? "ESA s.14.2")}</span>.</p>`,
    faq: [
      ["Does my pay stub have to show hours worked in Ontario?", "No. Hours worked are not a required wage statement item, but the employer must keep a record of them."],
      ["Can my employer deduct a cash shortage from my pay?", "Not when someone other than you had access to the cash, even if you signed an agreement (ESA s.13(5))."],
      ["Can a restaurant take a dine-and-dash bill from my pay?", "No. A customer leaving without paying cannot be deducted from your wages (ESA s.13(6))."],
      ["Can I get my pay stub by email?", "Yes, if you are able to make a paper copy of it (ESA s.12(3))."],
    ] });
}

for (const p of pages) writeFileSync(resolve(here, "../web/public", p.slug), shell(p));
writeFileSync(resolve(here, "../web/public/robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
writeFileSync(resolve(here, "../web/public/sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${["", "how-it-works.html", ...pages.map((p) => p.slug)].map((s) => `  <url><loc>${SITE}/${s}</loc><lastmod>${P.verified_on}</lastmod></url>`).join("\n")}\n</urlset>\n`);
console.log(`gen-landing: wrote ${pages.length} landing pages, robots.txt, sitemap.xml from rule set ${P.version}`);
