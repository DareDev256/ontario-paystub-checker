import fs from "node:fs";
import { CASES } from "./cases.mjs";
const mon = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const money = (n, d = true) => (d ? "$" : "") + n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DATEFMT = {
  "classic-table": (s) => `${s.slice(5, 7)}/${s.slice(8)}/${s.slice(0, 4)}`,
  "two-column": (s) => `${mon[+s.slice(5, 7) - 1]} ${+s.slice(8)}, ${s.slice(0, 4)}`,
  "modern-card": (s) => `${+s.slice(8)} ${mon[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`,
  "compact-receipt": (s) => `${s.slice(5, 7)}/${s.slice(8)}/${s.slice(2, 4)}`,
  "dense-grid": (s) => s,
  scanned: (s) => `${mon[+s.slice(5, 7) - 1]} ${+s.slice(8)} ${s.slice(0, 4)}`,
};
const FMTNAME = { "classic-table": "MM/DD/YYYY", "two-column": "Mon D, YYYY", "modern-card": "D Mon YYYY", "compact-receipt": "MM/DD/YY", "dense-grid": "YYYY-MM-DD", scanned: "Mon D YYYY" };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const truth = {};

for (const c of CASES) {
  const nn = c.id.slice(0, 2), i = c.input, e = i.earnings, p = c._print, L = c.layout, D = DATEFMT[L];
  const rate = p.hourRate, f = (k) => p.forceLines.includes(k);
  const lines = [];
  lines.push({ label: "Regular", hours: i.hours.regular, rate, amt: e.regular });
  if (e.overtime > 0) lines.push({ label: "Overtime", hours: i.hours.overtime, rate: p.otPrintRate ?? Math.round(rate * 150) / 100, amt: e.overtime });
  if (e.publicHoliday > 0 || f("ph")) lines.push({ label: "Stat Holiday", hours: 8, rate, amt: e.publicHoliday });
  if (e.publicHolidayPremium > 0 || f("phPrem")) lines.push({ label: "Stat Premium", hours: 8, rate: Math.round(rate * 150) / 100, amt: e.publicHolidayPremium });
  if (e.vacation > 0) lines.push({ label: "Vacation Pay", hours: null, rate: null, amt: e.vacation });
  const ytdF = 19.4 + (+nn % 5) * 0.2;
  const ytd = (x) => Math.round(x * ytdF * 100) / 100;
  const has = (l) => lines.find((x) => x.label === l)?.amt ?? null;
  const netShown = i.net;
  truth[nn] = {
    case: c.id, layout: L, dateFormat: FMTNAME[L], employer: p.employer[0], employee: p.employee,
    payPeriodStart: i.payPeriod.start, payPeriodEnd: i.payPeriod.end, payDate: i.payPeriod.payDate,
    rate, regularHours: i.hours.regular, overtimeHours: e.overtime > 0 ? i.hours.overtime : null,
    regular: e.regular, overtime: has("Overtime"), publicHoliday: has("Stat Holiday"), publicHolidayPremium: has("Stat Premium"), vacation: has("Vacation Pay"),
    gross: i.gross, net: netShown ?? null, deductions: i.deductions.map((d) => ({ label: d.label, amount: d.amount })),
  };
  const dN = (n) => D(n);
  const per = `${dN(i.payPeriod.start)} - ${dN(i.payPeriod.end)}`;
  const ded = i.deductions, dTot = Math.round(ded.reduce((a, d) => a + d.amount, 0) * 100) / 100;
  const netRow = (fn) => (netShown != null ? fn(netShown) : "");
  let body, css;
  if (L === "classic-table" || L === "scanned") {
    const serif = L === "scanned";
    css = `body{margin:0;background:${serif ? "#bdbdb8" : "#fff"};font:14px ${serif ? "'Times New Roman',serif" : "Arial,Helvetica,sans-serif"};color:#111}
    .page{width:820px;margin:${serif ? "50px auto" : "30px auto"};padding:28px 32px;background:${serif ? "#e4e4e0" : "#fff"};${serif ? "transform:rotate(-0.9deg);box-shadow:0 0 30px #0006;filter:grayscale(1) contrast(1.15) blur(.55px);" : ""}}
    h1{font-size:22px;margin:0}.sub{color:#444;font-size:12px}.top{display:flex;justify-content:space-between;border-bottom:3px solid #111;padding-bottom:10px}
    table{width:100%;border-collapse:collapse;margin-top:14px}th{background:${serif ? "#c8c8c4" : "#1f3a5f"};color:${serif ? "#000" : "#fff"};text-align:right;padding:6px 8px;font-size:12px}th:first-child,td:first-child{text-align:left}
    td{padding:6px 8px;text-align:right;border-bottom:1px solid #ccc}tr.t td{font-weight:bold;border-top:2px solid #111}.meta{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px;font-size:12px}.meta b{display:block;font-size:13px}
    .net{margin-top:18px;text-align:right;font-size:20px;font-weight:bold}h3{margin:18px 0 0;font-size:13px;text-transform:uppercase;letter-spacing:1px}`;
    const rows = lines.map((x) => `<tr><td>${x.label}</td><td>${x.hours ?? ""}</td><td>${x.rate != null ? money(x.rate, false) : ""}</td><td>${money(x.amt, false)}</td><td>${money(ytd(x.amt), false)}</td></tr>`).join("");
    const drows = ded.map((d) => `<tr><td>${esc(d.label)}</td><td></td><td></td><td>${money(d.amount, false)}</td><td>${money(ytd(d.amount), false)}</td></tr>`).join("");
    body = `<div class="page"><div class="top"><div><h1>${esc(p.employer[0])}</h1><div class="sub">${esc(p.employer[1])}</div></div><div style="text-align:right"><b>EARNINGS STATEMENT</b><div class="sub">Pay date ${dN(i.payPeriod.payDate)}</div></div></div>
    <div class="meta"><div>Employee<b>${esc(p.employee)}</b></div><div>Employee ID<b>${p.empId}</b></div><div>Pay period<b>${per}</b></div><div>Hourly rate<b>${money(rate, false)}</b></div></div>
    <h3>Earnings</h3><table><tr><th>Description</th><th>Hours</th><th>Rate</th><th>Current</th><th>YTD</th></tr>${rows}<tr class="t"><td>Gross Pay</td><td></td><td></td><td>${money(i.gross, false)}</td><td>${money(ytd(i.gross), false)}</td></tr></table>
    <h3>Deductions</h3><table><tr><th>Description</th><th></th><th></th><th>Current</th><th>YTD</th></tr>${drows}<tr class="t"><td>Total Deductions</td><td></td><td></td><td>${money(dTot, false)}</td><td></td></tr></table>
    ${netRow((n) => `<div class="net">Net Pay ${money(n)}</div>`)}</div>`;
  } else if (L === "two-column") {
    css = `body{margin:0;background:#fff;font:15px Georgia,serif;color:#1a1a1a}.page{width:840px;margin:30px auto}h1{font-size:26px;margin:0 0 2px}
    .hd{border-bottom:1px solid #000;padding-bottom:12px;margin-bottom:16px}.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 40px}h2{font-size:13px;letter-spacing:2px;text-transform:uppercase;border-bottom:1px solid #999;padding-bottom:4px}
    .r{display:flex;justify-content:space-between;padding:4px 0}.r small{color:#555}.tot{border-top:2px solid #000;font-weight:bold;margin-top:6px;padding-top:6px}.big{font-size:24px;text-align:right;margin-top:22px;border-top:3px double #000;padding-top:8px}`;
    const l = lines.map((x) => `<div class="r"><span>${x.label}${x.hours != null ? ` <small>${x.hours} hrs @ ${money(x.rate, false)}</small>` : ""}</span><span>${money(x.amt)}</span></div>`).join("");
    const d = ded.map((x) => `<div class="r"><span>${esc(x.label)}</span><span>${money(x.amount)}</span></div>`).join("");
    body = `<div class="page"><div class="hd"><h1>${esc(p.employer[0])}</h1>${esc(p.employer[1])}</div>
    <div class="cols"><div><div class="r"><span>Employee</span><span>${esc(p.employee)}</span></div><div class="r"><span>Employee no.</span><span>${p.empId}</span></div></div>
    <div><div class="r"><span>Pay period</span><span>${per}</span></div><div class="r"><span>Pay date</span><span>${dN(i.payPeriod.payDate)}</span></div><div class="r"><span>Rate of pay</span><span>${money(rate)} / hour</span></div></div></div>
    <div class="cols" style="margin-top:22px"><div><h2>Earnings</h2>${l}<div class="r tot"><span>Gross pay</span><span>${money(i.gross)}</span></div></div><div><h2>Deductions</h2>${d}<div class="r tot"><span>Total deductions</span><span>${money(dTot)}</span></div></div></div>
    ${netRow((n) => `<div class="big">Net pay &nbsp; ${money(n)}</div>`)}</div>`;
  } else if (L === "modern-card") {
    css = `body{margin:0;background:#eef1f6;font:15px -apple-system,'Helvetica Neue',Arial,sans-serif;color:#111}.page{width:760px;margin:30px auto}
    .card{background:#fff;border-radius:18px;padding:22px 26px;margin-bottom:16px;box-shadow:0 2px 10px #0001}h1{margin:0;font-size:24px}.pill{display:inline-block;background:#e8efff;color:#2540b8;border-radius:99px;padding:3px 12px;font-size:12px;margin:4px 6px 0 0}
    .row{display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #eee}.row:last-child{border:0}.row span:first-child{color:#555}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}h2{margin:0 0 6px;font-size:13px;color:#2540b8;text-transform:uppercase;letter-spacing:1px}
    .net{background:#111;color:#fff;text-align:center}.net div{font-size:38px;font-weight:700}`;
    const l = lines.map((x) => `<div class="row"><span>${x.label}${x.hours != null ? ` · ${x.hours} h × ${money(x.rate)}` : ""}</span><b>${money(x.amt)}</b></div>`).join("");
    const d = ded.map((x) => `<div class="row"><span>${esc(x.label)}</span><b>-${money(x.amount)}</b></div>`).join("");
    body = `<div class="page"><div class="card"><h1>${esc(p.employer[0])}</h1><div style="color:#666;font-size:13px">${esc(p.employer[1])}</div><div style="margin-top:12px"><span class="pill">${esc(p.employee)}</span><span class="pill">ID ${p.empId}</span><span class="pill">Period ${per}</span><span class="pill">Paid ${dN(i.payPeriod.payDate)}</span><span class="pill">Rate ${money(rate)}/hr</span></div></div>
    <div class="grid"><div class="card"><h2>Earnings</h2>${l}<div class="row"><span>Gross pay</span><b>${money(i.gross)}</b></div></div><div class="card"><h2>Deductions</h2>${d}<div class="row"><span>Total</span><b>-${money(dTot)}</b></div></div></div>
    ${netRow((n) => `<div class="card net"><span>Net pay</span><div>${money(n)}</div></div>`)}</div>`;
  } else if (L === "compact-receipt") {
    css = `body{margin:0;background:#cfcfcf;font:13px 'Courier New',Courier,monospace;color:#000}.rc{width:330px;margin:24px auto;background:#fdfdfd;padding:18px 16px;line-height:1.35}
    .c{text-align:center}.hr{border-top:1px dashed #000;margin:8px 0}.r{display:flex;justify-content:space-between}.b{font-weight:bold}`;
    const l = lines.map((x) => `<div>${x.label.toUpperCase()}${x.hours != null ? `<br>&nbsp;${x.hours} @ ${money(x.rate, false)}` : ""}</div><div class="r"><span></span><span>${money(x.amt, false)}</span></div>`).join("");
    const d = ded.map((x) => `<div class="r"><span>${esc(x.label.toUpperCase())}</span><span>${money(x.amount, false)}</span></div>`).join("");
    body = `<div class="rc"><div class="c b">${esc(p.employer[0].toUpperCase())}</div><div class="c">${esc(p.employer[1])}</div><div class="hr"></div>
    <div>EMP: ${esc(p.employee)}</div><div>ID: ${p.empId}</div><div>PERIOD: ${per}</div><div>PAID: ${dN(i.payPeriod.payDate)}</div><div>RATE: ${money(rate, false)}/HR</div><div class="hr"></div>
    <div class="b">EARNINGS</div>${l}<div class="hr"></div><div class="r b"><span>GROSS</span><span>${money(i.gross, false)}</span></div><div class="hr"></div><div class="b">DEDUCTIONS</div>${d}<div class="hr"></div>
    ${netRow((n) => `<div class="r b"><span>NET PAY</span><span>${money(n, false)}</span></div><div class="hr"></div>`)}<div class="c">THIS IS NOT A BILL</div></div>`;
  } else {
    css = `body{margin:0;background:#fff;font:10.5px Arial,Helvetica,sans-serif;color:#000}.page{width:870px;margin:12px auto}table{border-collapse:collapse;width:100%;margin-bottom:6px}td,th{border:1px solid #666;padding:3px 5px;text-align:right}th{background:#ddd}
    td:first-child,th:first-child{text-align:left}.h td{text-align:left;background:#f1f1f1}h1{font-size:15px;margin:0 0 4px}`;
    const l = lines.map((x) => `<tr><td>${x.label}</td><td>${x.hours ?? ""}</td><td>${x.rate != null ? money(x.rate, false) : ""}</td><td>${money(x.amt, false)}</td><td>${money(ytd(x.amt), false)}</td></tr>`).join("");
    const d = ded.map((x) => `<tr><td>${esc(x.label)}</td><td>${money(x.amount, false)}</td><td>${money(ytd(x.amount), false)}</td></tr>`).join("");
    body = `<div class="page"><h1>${esc(p.employer[0])} &nbsp; <small>${esc(p.employer[1])}</small></h1>
    <table><tr class="h"><td>Employee: ${esc(p.employee)}</td><td colspan="2">ID: ${p.empId}</td><td colspan="2">Pay period: ${per}</td></tr><tr class="h"><td>Pay date: ${dN(i.payPeriod.payDate)}</td><td colspan="2">Freq: ${i.payPeriod.frequency}</td><td colspan="2">Rate: ${money(rate, false)}</td></tr></table>
    <table><tr><th>Earnings</th><th>Hrs</th><th>Rate</th><th>Amount</th><th>YTD</th></tr>${l}<tr><td><b>GROSS</b></td><td></td><td></td><td><b>${money(i.gross, false)}</b></td><td>${money(ytd(i.gross), false)}</td></tr></table>
    <table><tr><th>Deductions</th><th>Amount</th><th>YTD</th></tr>${d}<tr><td><b>TOTAL DED</b></td><td><b>${money(dTot, false)}</b></td><td></td></tr></table>
    ${netRow((n) => `<table><tr><td><b>NET PAY</b></td><td><b>${money(n, false)}</b></td></tr></table>`)}</div>`;
  }
  fs.writeFileSync(`render/${nn}.html`, `<!doctype html><html><head><meta charset="utf-8"><title>Pay stub ${nn}</title><style>${css}</style></head><body>${body}</body></html>`);
  const { _print, ...out } = c;
  fs.writeFileSync(`cases/${c.id}.json`, JSON.stringify(out, null, 2) + "\n");
}
fs.writeFileSync("ocr-truth.json", JSON.stringify(truth, null, 2) + "\n");
console.log("built", CASES.length);
