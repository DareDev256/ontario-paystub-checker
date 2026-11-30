// Generates the static pages from the rule pack so every number on them comes from the same source the checker uses.
// Run before `vite build`. Refuses (exit 1) if any rule is unverified, so a page can never publish an unverified rule.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pack = JSON.parse(readFileSync(resolve(here, "../packages/engine/src/rules/on-esa.json"), "utf8"));
const out = (name, html) => writeFileSync(resolve(here, "../web", name), html);

for (const [id, r] of Object.entries(pack.rules)) {
  if (r.status !== "VERIFIED" || !r.section || !r.source_url || !r.verified_on) {
    console.error(`gen-pages: rule ${id} is not verified; refusing to publish pages.`);
    process.exit(1);
  }
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n) => `$${Number(n).toFixed(2)}`;
const mw = [...pack.rules.minimum_wage.values].sort((a, b) => b.from.localeCompare(a.from))[0];

const SITE = "https://ontariopaystubchecker.ca";
const share = (path, title, desc) => `<link rel="canonical" href="${SITE}${path}"><meta property="og:type" content="website"><meta property="og:site_name" content="Ontario Paystub Checker"><meta property="og:locale" content="en_CA"><meta property="og:url" content="${SITE}${path}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${SITE}/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Is your pay right? Ontario Paystub Checker: check your paystub against Ontario law."><meta name="twitter:card" content="summary_large_image">`;
const shell = (title, desc, body, path = "/") => `<!doctype html>
<html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
${share(path, title, desc)}
<style>
@font-face{font-family:"Public Sans";font-weight:800;font-display:swap;src:url(/fonts/public-sans-latin-800-normal.woff2) format("woff2")}
@font-face{font-family:"Atkinson Hyperlegible Next";font-weight:400;font-display:swap;src:url(/fonts/atkinson-hyperlegible-next-latin-400-normal.woff2) format("woff2")}
@font-face{font-family:"Atkinson Hyperlegible Next";font-weight:700;font-display:swap;src:url(/fonts/atkinson-hyperlegible-next-latin-700-normal.woff2) format("woff2")}
@font-face{font-family:"IBM Plex Mono";font-weight:500;font-display:swap;src:url(/fonts/ibm-plex-mono-latin-500-normal.woff2) format("woff2")}
:root{--ground:#fff;--ink:#0b0b0c;--muted:#55575f;--line:#d6d7dc;--hl:#ffe600;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--ground:#000;--ink:#f4f4f6;--muted:#a6a8b0;--line:#2a2b31;color-scheme:dark}}
body{margin:0;background:var(--ground);color:var(--ink);font:18px/1.6 "Atkinson Hyperlegible Next",Verdana,sans-serif}
main{max-width:760px;margin:0 auto;padding-block:24px 64px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
h1{font:800 clamp(32px,6vw,48px)/1.05 "Public Sans",Arial,sans-serif;letter-spacing:-.02em;margin:24px 0 12px}
h2{font:800 22px/1.2 "Public Sans",Arial,sans-serif;margin:32px 0 8px}
a{color:inherit;text-decoration-thickness:2px;text-underline-offset:3px}
.top{border-bottom:1px solid var(--ink);padding-block:14px;font:800 17px/1 "Public Sans",Arial,sans-serif}
.rule{border-top:1px solid var(--ink);padding:14px 0}
.sec{font:500 13px "IBM Plex Mono",Menlo,monospace;border:1px solid var(--ink);padding:3px 6px;display:inline-block}
blockquote{margin:10px 0;padding-left:12px;border-left:6px solid var(--hl)}
.meta{font:14px "IBM Plex Mono",Menlo,monospace;color:var(--muted);overflow-wrap:anywhere}
.draft{background:var(--hl);color:#0b0b0c;padding:10px 12px;font-weight:700}
</style></head><body><main><div class="top"><a href="/">Ontario Paystub Checker</a></div>${body}</main></body></html>
`;

const rows = [
  ["Minimum wage", pack.rules.minimum_wage, `General ${money(mw.general)}, student ${money(mw.student)}, homeworker ${money(mw.homeworker)} an hour from ${mw.from}. The checker uses the rate in force on the first day of your pay period, so it never overstates a gap.`],
  ["Overtime pay", pack.rules.overtime, `Time and a half (${pack.rules.overtime.multiplier}×) your regular rate for each hour over ${pack.rules.overtime.threshold_hours} in a work week, counted week by week. Some industries have their own thresholds: ${(pack.rules.overtime.special_thresholds ?? []).map((t) => `${t.label.toLowerCase()} ${t.threshold} hours (${t.section})`).join("; ")}.`],
  ["Who overtime does not cover", pack.rules.overtime_exemptions, `${pack.rules.overtime_exemptions.roles.map((r) => `${r.label} (${r.section})`).join("; ")}.`],
  ["Public holiday pay", pack.rules.public_holiday_pay, `Regular wages plus vacation pay in the ${pack.rules.public_holiday_pay.lookback_weeks} work weeks before the holiday's week, divided by ${pack.rules.public_holiday_pay.divisor}. If you work the holiday without a substitute day, premium pay of ${pack.rules.public_holiday_pay.premium_multiplier}× your regular rate is added for the hours worked.`],
  ["Vacation pay", pack.rules.vacation_pay, `${pack.rules.vacation_pay.rates.map((r) => `${(r.rate * 100).toFixed(0)}% from ${r.min_years} years`).join(", ")} of wages, not counting ${pack.rules.vacation_pay.wages_excludes}.`],
  ["What a paystub must show", pack.rules.wage_statement, `${pack.rules.wage_statement.required.map((r) => `${r.label} (${r.section})`).join("; ")}. ${pack.rules.wage_statement.not_required}`],
  ["Deductions", pack.rules.deductions, `Only deductions required by law or a court order, or that you authorized in writing with the amount stated, are allowed. Never allowed, even with your written agreement: ${pack.rules.deductions.prohibited.filter((p) => !p.conditional).map((p) => `${p.label.toLowerCase()} (${p.section})`).join("; ")}. Not allowed when someone other than you also had access to the cash or property: ${pack.rules.deductions.prohibited.filter((p) => p.conditional).map((p) => `${p.label.toLowerCase()} (${p.section})`).join("; ")}. Tips: only under a law, a court order or a tip pool (${pack.rules.deductions.tips?.section ?? "ESA s.14.2"}).`],
  ["Who the ESA covers", pack.rules.coverage, `Not employers under federal jurisdiction, for example ${pack.rules.coverage.federal_examples.join(", ")}. Not true independent contractors.`],
  ["CPP and EI (federal)", pack.rules.payroll, Object.entries(pack.rules.payroll.years).map(([y, v]) => `${y}: CPP ${(v.cpp_rate * 100).toFixed(2)}% above a ${money(v.cpp_basic_exemption)} yearly exemption; EI ${(v.ei_rate * 100).toFixed(2)}%.`).join(" ") + " Shown for information. This is federal, not the ESA; CRA can explain how a deduction that is too high is corrected."],
  ...(pack.rules.eating_period ? [
    ["Work clock: eating periods", pack.rules.eating_period, `A ${pack.rules.eating_period.minutes} minute eating period so that no one works more than ${pack.rules.eating_period.max_hours} hours in a row without one. Two shorter periods totalling ${pack.rules.eating_period.minutes} minutes are allowed if agreed (${pack.rules.eating_period.split_section}). Eating periods do not have to be paid (${pack.rules.eating_period.unpaid_section}).`],
    ["Work clock: 11 hours off each day", pack.rules.daily_rest, `${pack.rules.daily_rest.hours} consecutive hours free from work in each day. ${pack.rules.daily_rest.day_note} Not for someone on call and called in (${pack.rules.daily_rest.exception_section}).`],
    ["Work clock: 8 hours between shifts", pack.rules.between_shifts, `${pack.rules.between_shifts.hours} hours off between shifts, unless the two shifts total ${pack.rules.between_shifts.combined_limit_hours} hours or less, or the employer and employee agree otherwise.`],
    ["Work clock: time off each week", pack.rules.weekly_rest, `${pack.rules.weekly_rest.week_hours} consecutive hours off in every work week, or ${pack.rules.weekly_rest.two_week_hours} in every two consecutive work weeks. The clock flags a week only when neither is met, and waits for the neighbouring weeks' log before deciding.`],
    ["Work clock: three hour rule", pack.rules.three_hour, `Someone who regularly works more than ${pack.rules.three_hour.hours} hours a day, is required to come in, and works less than ${pack.rules.three_hour.hours} hours while available is paid for ${pack.rules.three_hour.hours} hours. Not when work stops because of fire, lightning, power failure, storms or similar causes (${pack.rules.three_hour.exception_section}).`],
    ["Work clock: jobs with different hours rules", pack.rules.hours_exemptions, `${pack.rules.hours_exemptions.roles.map((r) => `${r.label} (${r.section})`).join("; ")}.`],
  ] : []),
  ["Filing a claim", pack.rules.claims, `Generally within ${pack.rules.claims.limitation_years} years. People covered by a collective agreement use their union's grievance process (${pack.rules.claims.union_section}).`],
];

out("how-it-works.html", shell("How it works: Ontario Paystub Checker", "Every rule the Ontario Paystub Checker applies, with the section of the Employment Standards Act, the source and the date it was checked.",
  `<h1>How it works</h1>
<p>The checker compares the numbers on your paystub with the minimum standards in Ontario's <i>Employment Standards Act, 2000</i>. Every rule below is stored as data with the section it comes from, a quote of the law's own words, the source, and the date it was last checked. The arithmetic is done in whole cents by ordinary code; no AI decides any number.</p>
<p>It refuses rather than guesses. It checks nothing for federally regulated employers, independent contractors or other provinces. A check switches off when its rule has not been verified, when a scheduled change (such as the yearly minimum wage increase) has passed without a re-check, or when your stub does not show what the rule needs. If the whole rule set passes its review date (${esc(pack.review_by)}) without being re-checked, the tool stops checking altogether.</p>
<p class="meta">Rule set ${esc(pack.version)}, checked ${esc(pack.verified_on)} against: ${esc(pack.verified_against ?? "")}</p>
${rows.map(([t, r, plain]) => `<div class="rule"><h2>${esc(t)}</h2><span class="sec">${esc(r.section)}</span><p>${esc(plain)}</p><blockquote>${esc(r.quote)}</blockquote><p class="meta">Source: <a href="${esc(r.source_url)}">${esc(r.source_url)}</a> · checked ${esc(r.verified_on)}</p></div>`).join("\n")}
<h2>What it is not</h2>
<p>This is information about what the law says. It is not legal advice and it does not decide whether your employer broke the law: some exemptions and special rules depend on facts a paystub cannot show. For advice, a community legal clinic or the Workers' Action Centre can help.</p>`, "/how-it-works.html"));

out("privacy.html", shell("Privacy: Ontario Paystub Checker", "What the Ontario Paystub Checker does with your paystub: nothing leaves your device.",
  `<h1>Privacy</h1>
<p>Your paystub photo and every number you type stay on your device. The photo is read by a program that runs inside your browser tab. Nothing you enter is sent to this website or anyone else.</p>
<h2>What the site collects</h2>
<p>Nothing. There are no accounts, no forms that send data, no cookies, and no analytics or tracking scripts.</p>
<h2>What the host sees</h2>
<p>The site is hosted by Cloudflare. When your browser downloads the site's files, Cloudflare receives the information any website receives with a request, such as your IP address and browser type. Cloudflare's visitor analytics script is turned off for this site.</p>
<h2>How you can check this</h2>
<p>The "Sent from this page" counter at the top of the checker adds up what the page sends through the common ways a page sends data (fetch, XMLHttpRequest, beacons, WebSockets and forms). The site's security policy also blocks the page from connecting to any other website. You can confirm both in your browser's developer tools.</p>
<h2>What stays in your browser</h2>
<p>Your browser may keep the photo reader's English language file in its own storage, so the next visit loads faster. It contains no information about you or your paystub.</p>
<p>If you use the work clock, your shifts, your answers to its questions and your hourly rate (if you add one) are kept in this browser's storage on your device, so they are there next time. They are never sent anywhere. "Save a copy" saves a file on your device, and "Erase my log" deletes the shifts. The work clock also keeps a copy of its own page files on your device so it opens with no signal.</p>
<p>If you tap "Let it buzz", your browser shows the work clock's alerts as notifications on this device. They are made on your device, not sent from a server.</p>`, "/privacy.html"));

console.log(`gen-pages: wrote how-it-works.html and privacy.html from rule set ${pack.version}`);
