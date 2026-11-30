/**
 * Turn the text read from a paystub photo into suggested fields. Every field is a suggestion the
 * person confirms; nothing read here is used until they have seen it.
 *
 * Two passes: (1) find the stub's hourly rate wherever it is printed; (2) read each earnings and
 * deduction line, using that rate to tell hours from rate and to repair a misread hours figure.
 */
export interface ReadFields {
  payPeriodStart?: string;
  payPeriodEnd?: string;
  payDate?: string;
  rate?: number;
  regularHours?: number;
  regular?: number;
  overtimeHours?: number;
  overtime?: number;
  publicHoliday?: number;
  publicHolidayPremium?: number;
  vacation?: number;
  gross?: number;
  net?: number;
  deductions: { label: string; amount: number }[];
  seen: { pay_period: boolean; wage_rate: boolean; gross: boolean; net: boolean; deductions_itemized: boolean; vacation_pay: boolean };
}

const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", sept: "09", oct: "10", nov: "11", dec: "12" };
const pad = (n: string | number) => String(n).padStart(2, "0");
const MON = "(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?";

/** Dates in a line as YYYY-MM-DD, in reading order. */
export function findDates(line: string): string[] {
  const out: { i: number; d: string }[] = [];
  const s = line.replace(/[|]/g, " ");
  const add = (re: RegExp, f: (m: RegExpExecArray) => string) => { let m: RegExpExecArray | null; while ((m = re.exec(s))) out.push({ i: m.index, d: f(m) }); };
  add(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g, (m) => `${m[1]}-${pad(m[2])}-${pad(m[3])}`);
  add(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g, (m) => `${m[3]}-${pad(m[1])}-${pad(m[2])}`);
  add(/\b(\d{1,2})\/(\d{1,2})\/(\d{2})\b(?!\/)/g, (m) => `20${m[3]}-${pad(m[1])}-${pad(m[2])}`);
  add(new RegExp(`\\b${MON}\\s*(\\d{1,2})\\s*,?\\s*(20\\d{2})\\b`, "gi"), (m) => `${m[3]}-${MONTHS[m[1].toLowerCase()]}-${pad(m[2])}`);
  add(new RegExp(`\\b(\\d{1,2})[-\\s]${MON}[-\\s,]+(20\\d{2})\\b`, "gi"), (m) => `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${pad(m[1])}`);
  const seen = new Set<string>();
  return out.sort((a, b) => a.i - b.i).map((x) => x.d)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && +d.slice(5, 7) >= 1 && +d.slice(5, 7) <= 12 && +d.slice(8) >= 1 && +d.slice(8) <= 31)
    .filter((d) => (seen.has(d) ? false : (seen.add(d), true)));
}

interface Tok { v: number; dec: number; start: number; end: number }
/** Numbers in a line with how many decimals were printed. Strips $ and thousands separators. Ignores dates. */
export function tokens(line: string): Tok[] {
  const s = line.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/\$/g, " ");
  const re = /(?<![\d/.-])-?\d+(?:\.(\d{1,2}))?(?![\d/])/g;
  const out: Tok[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push({ v: Math.abs(Number(m[0])), dec: m[1]?.length ?? 0, start: m.index, end: m.index + m[0].length });
  return out;
}
export function findNumbers(line: string): number[] { return tokens(line).map((t) => t.v); }

type Kind = "regular" | "overtime" | "publicHolidayPremium" | "publicHoliday" | "vacation" | "gross" | "net" | "deduction" | "skip" | null;

const DEDUCTION_WORDS = /\b(cpp|qpp|c\.p\.p|ei|el|e\.i|ui|income tax|inc tax|fed(eral)? tax|prov(incial)? tax|tax|union|dues|uniform|shortage|short|breakage|damage|walk ?out|dine|advance|loan|parking|benefits?|rrsp|pension|garnish\w*|deduction)\b/i;

export function classify(label: string): Kind {
  const l = label.toLowerCase().trim();
  if (!l) return null;
  if (/total deductions?|total withholdings|total taxes|^total$|deductions total/.test(l)) return "skip";
  if (/\bnet\b|take[- ]?home|deposit amount|amount deposited/.test(l)) return "net";
  if (/\bgross\b|total earnings|total pay\b/.test(l)) return "gross";
  if (/(stat|holiday|public hol)\w*\s*(prem\w*|worked)|\bpremium\b/.test(l)) return "publicHolidayPremium";
  if (/\bvac\b|vacation/.test(l)) return "vacation";
  if (/\bstat\b|stat hol|statutory|public holiday|holiday pay/.test(l)) return "publicHoliday";
  if (/overtime|\bo\/?t\b|time and a half/.test(l)) return "overtime";
  if (/\bregular\b|\breg\b|straight time|\bhourly\b(?! rate)|salary/.test(l)) return "regular";
  if (DEDUCTION_WORDS.test(l)) return "deduction";
  return null;
}

/** Split two-column lines ("Regular 84 hrs @ 20.00 $1,680.00 CPP $103.37") after an amount followed by a word. */
function splitColumns(line: string): string[] {
  return line.split(/(?<=\d\.\d{2})\s+(?=-?\$?\s?[A-Za-z][A-Za-z.]{1,})/).map((s) => s.trim()).filter(Boolean)
    .flatMap((seg) => (/^(hrs?|hours?|h|x|@|per|\/)/i.test(seg) ? [seg] : [seg]));
}

function labelOf(seg: string): string {
  const m = seg.match(/^[^\d$-]*/);
  return (m ? m[0] : "").replace(/[:|]+$/, "").trim();
}

const QUARTER = (h: number) => Math.abs(h * 4 - Math.round(h * 4)) < 1e-6;

/** Read rate/hours/current amount from an earnings segment, given the stub's rate if known. */
function earnings(seg: string, docRate?: number): { rate?: number; hours?: number; amount?: number } {
  const t = tokens(seg.slice(labelOf(seg).length));
  if (t.length === 0) return {};
  let hours: number | undefined;
  let rate: number | undefined;
  const used = new Set<number>();
  const body = seg.slice(labelOf(seg).length);
  // explicit "84 hrs", "88 h", "80 @ 20.00", "88 h x $22.00"
  const hm = body.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|h)\b/i) ?? body.match(/(\d+(?:\.\d+)?)\s*(?:@|x\b)/i);
  if (hm) { hours = Number(hm[1]); const k = t.findIndex((x) => x.v === hours); if (k >= 0) used.add(k); }
  const rm = body.match(/(?:@|\bx\b)\s*\$?\s*(\d+(?:\.\d{1,2})?)/i);
  if (rm) { rate = Number(rm[1]); const k = t.findIndex((x, i) => !used.has(i) && x.v === rate); if (k >= 0) used.add(k); }
  if (rate === undefined && docRate !== undefined && t.length >= 3) {
    // the line's rate column: the stub's rate, or time-and-a-half / double time of it (overtime, holiday premium)
    for (const mult of [1, 1.5, 2]) {
      const k = t.findIndex((x, i) => !used.has(i) && Math.abs(x.v - docRate * mult) < 0.005);
      if (k >= 0 && k < t.length - 1) { rate = Math.round(docRate * mult * 100) / 100; used.add(k); break; }
    }
  }
  let rest = t.filter((_, i) => !used.has(i));
  if (hours === undefined && rate !== undefined && rest.length >= 2) {
    // the number before the amounts is hours (often printed without cents)
    const cand = rest.find((x) => x.v > 0 && x.v <= 200 && (x.dec === 0 || QUARTER(x.v)));
    if (cand && rest.indexOf(cand) < rest.length - 1) { hours = cand.v; rest = rest.filter((x) => x !== cand); }
  }
  if (hours === undefined && rate === undefined && rest.length >= 3) {
    // no markers, no stub rate: find a, b with a × b ≈ c
    for (let i = 0; i < rest.length; i++) for (let j = 0; j < rest.length; j++) {
      if (i === j) continue;
      const c = rest.find((x, k) => k > Math.max(i, j) && Math.abs(rest[i].v * rest[j].v - x.v) <= Math.max(0.05, x.v * 0.002));
      if (!c) continue;
      const [a, b] = [rest[i], rest[j]];
      // the integer-looking one is hours; otherwise the one in a wage range with cents is the rate
      const aIsHours = a.dec === 0 && b.dec > 0 ? true : b.dec === 0 && a.dec > 0 ? false : a.v > b.v;
      hours = aIsHours ? a.v : b.v; rate = aIsHours ? b.v : a.v;
      rest = rest.filter((x) => x !== a && x !== b);
      i = rest.length; break;
    }
  }
  const amount = rest.length ? rest[0].v : undefined;
  // repair a misread hours figure from amount ÷ rate
  const r = rate ?? docRate;
  if (amount && r && (hours === undefined || Math.abs(hours * r - amount) > Math.max(0.05, amount * 0.002))) {
    const h = amount / r;
    if (h > 0 && h <= 200 && QUARTER(Math.round(h * 100) / 100)) hours = Math.round(h * 100) / 100;
  }
  return { rate, hours, amount };
}

export function parseStub(text: string): ReadFields {
  const f: ReadFields = { deductions: [], seen: { pay_period: false, wage_rate: false, gross: false, net: false, deductions_itemized: false, vacation_pay: false } };
  const rawLines = text.split(/\r?\n/).map((l) => l.replace(/[—–]/g, "-").replace(/\s+/g, " ").trim()).filter(Boolean);

  // Pass 1: dates and the stub's rate.
  let docRate: number | undefined;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const lower = line.toLowerCase();
    const dates = findDates(line);
    const prevHeader = i > 0 && /period/.test(rawLines[i - 1].toLowerCase());
    if (!f.payPeriodStart && dates.length >= 2 && (/period|from|for\b/.test(lower) || prevHeader || !/pay ?date|paid|cheque|deposit/.test(lower))) {
      f.payPeriodStart = dates[0]; f.payPeriodEnd = dates[1]; f.seen.pay_period = true;
      if (dates[2] && !f.payDate) f.payDate = dates[2];
    } else if (dates.length === 1 && /pay ?date|\bpaid\b|cheque date|check date|deposit date|date paid|pay day/.test(lower)) {
      if (!f.payDate) f.payDate = dates[0];
    }
    if (docRate === undefined) {
      const m = line.match(/\b(?:hourly\s+)?rate(?:\s+of\s+pay)?\s*:?\s*\$?\s*(\d{1,3}(?:\.\d{1,2})?)\s*(?:\/\s*h|per|an hour|hr|$)/i) ?? line.match(/\brate\s*:?\s*\$?\s*(\d{1,3}\.\d{2})\b/i);
      if (m) docRate = Number(m[1]);
      else if (/hourly rate|\brate\b/.test(lower) && i + 1 < rawLines.length && !findNumbers(line).length) {
        // header row "... Hourly rate" with values on the next line: the last money-looking value
        const next = tokens(rawLines[i + 1]).filter((x) => x.dec === 2 && x.v >= 10 && x.v <= 500);
        if (next.length) docRate = next[next.length - 1].v;
      }
    }
  }
  if (docRate !== undefined) { f.rate = docRate; f.seen.wage_rate = true; }

  // Pass 2: earnings and deductions, with label carry-over for labels printed above their numbers.
  let pending: { kind: Kind; label: string; buf: string } | null = null;
  const flush = () => {
    if (!pending) return;
    assign(pending.kind, pending.label, `${pending.label} ${pending.buf}`);
    pending = null;
  };
  const assign = (kind: Kind, label: string, seg: string) => {
    const t = tokens(seg.slice(labelOf(seg).length));
    if (!kind || kind === "skip" || t.length === 0) return;
    if (kind === "net") { if (f.net === undefined) { f.net = t[0].v; f.seen.net = true; } return; }
    if (kind === "gross") { if (f.gross === undefined) { f.gross = t[0].v; f.seen.gross = true; } return; }
    if (kind === "deduction") {
      const name = label.replace(/^el$/i, "EI").replace(/\bel\b/i, "EI").trim() || "Deduction";
      f.deductions.push({ label: name, amount: t[0].v });
      f.seen.deductions_itemized = true;
      return;
    }
    const p = earnings(seg, docRate);
    if (kind === "regular") {
      if (p.rate && !f.rate) { f.rate = p.rate; f.seen.wage_rate = true; }
      if (p.hours !== undefined) f.regularHours = p.hours;
      if (p.amount !== undefined) f.regular = p.amount;
    } else if (kind === "overtime") {
      if (p.hours !== undefined) f.overtimeHours = p.hours;
      if (p.amount !== undefined) f.overtime = p.amount;
    } else if (kind === "publicHoliday") { if (p.amount !== undefined) f.publicHoliday = p.amount; }
    else if (kind === "publicHolidayPremium") { if (p.amount !== undefined) f.publicHolidayPremium = p.amount; }
    else if (kind === "vacation") { if (p.amount !== undefined) { f.vacation = p.amount; if (p.amount > 0) f.seen.vacation_pay = true; } }
  };

  for (const line of rawLines) {
    if (findDates(line).length) { flush(); continue; }
    for (const seg of splitColumns(line)) {
      const label = labelOf(seg);
      const kind = classify(label);
      const nums = tokens(seg.slice(label.length));
      if (kind && nums.length === 0) { flush(); pending = { kind, label, buf: "" }; continue; }
      if (!kind && pending && nums.length && !/[a-z]{3,}/i.test(seg.replace(/\b(hrs?|hours?|x|h)\b/gi, ""))) {
        pending.buf += ` ${seg}`;
        // an amount with cents completes a pending earnings or deduction label
        if (nums.some((n) => n.dec === 2) && (pending.kind !== "regular" && pending.kind !== "overtime" || nums.length === 1 || /@|x\b/i.test(seg) === false)) flush();
        continue;
      }
      if (kind) { flush(); assign(kind, label, seg); }
    }
  }
  flush();
  return f;
}

const KEY_FIELDS = ["payPeriodStart", "rate", "regularHours", "regular", "gross", "net"] as const;

/** How many key fields a read is missing. Two or more missing triggers a second reading pass. */
export function missingKeys(r: ReadFields): number {
  return KEY_FIELDS.filter((k) => r[k] === undefined).length;
}

/** Fill gaps in a first read from a second read; never overwrite a field the first pass found. */
export function mergeRead(a: ReadFields, b: ReadFields): ReadFields {
  const out: ReadFields = { ...a, deductions: a.deductions.length >= b.deductions.length ? a.deductions : b.deductions, seen: { ...a.seen } };
  for (const k of Object.keys(b) as (keyof ReadFields)[]) {
    if (k === "deductions" || k === "seen") continue;
    if (out[k] === undefined && b[k] !== undefined) (out as any)[k] = b[k];
  }
  for (const k of Object.keys(b.seen) as (keyof ReadFields["seen"])[]) out.seen[k] = out.seen[k] || b.seen[k];
  return out;
}
