// Independent corpus definitions. Expected values below are hand-derived from ESA 2000 / O. Reg. 285/01
// (see each case's "working"). calc() at the bottom is a separate re-implementation used only to assert
// that the hand numbers agree with the stated conventions; it never reads the checker under test.
export const LAYOUTS = ["classic-table", "two-column", "modern-card", "compact-receipt", "dense-grid", "scanned"];
export const r2 = (x) => Math.round((x + 1e-9) * 100) / 100;
const PER = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };
const PA = ["2026-10-19", "2026-11-01", "2026-11-06"];
const PB = ["2026-11-02", "2026-11-15", "2026-11-20"];
const PC = ["2026-09-21", "2026-10-04", "2026-10-09"];
const PD = ["2026-10-05", "2026-10-18", "2026-10-23"];
const PE = ["2026-09-28", "2026-10-11", "2026-10-16"];
const EMPLOYERS = [
  ["Larkfield Provisions Ltd.", "214 Quarry Lane, Brantford ON N3T 2K1"],
  ["Northbend Hospitality Group Inc.", "88 Millpond Rd, Barrie ON L4M 3H7"],
  ["Cedar Hollow Cafe", "9 Birchwood Cres, Peterborough ON K9J 4P2"],
  ["Tallgrass Logistics Corp.", "1500 Ironwood Dr, Cambridge ON N1R 5S6"],
  ["Pinecrest Home Services Inc.", "63 Harbour St, Kingston ON K7L 2B9"],
  ["Willowmere Print & Pack Ltd.", "401 Fairmont Ave, Sudbury ON P3E 1G4"],
];
const EES = ["Dana R. Whitfield", "Marcus T. Okonkwo-Reid", "Priya S. Nandakumar", "Jordan L. Beaulieu", "Tess A. Marchetti", "Omar K. Haddad", "Lena V. Kowalczyk", "Aaliyah N. Brooks", "Henry J. Fontaine", "Sofia M. Delgado"];

function build(n, c) {
  const periods = PER[c.freq || "biweekly"];
  const e = { regular: c.reg ?? null, overtime: c.ot ?? 0, publicHoliday: c.ph ?? 0, publicHolidayPremium: c.phPrem ?? 0, vacation: c.vac ?? 0 };
  if (c.other) e.other = c.other;
  const eSum = r2(Object.entries(e).filter(([k]) => k !== "other").reduce((a, [, v]) => a + (v || 0), 0) + (c.other || []).reduce((a, o) => a + o.amount, 0));
  const gross = c.grossPrinted ?? eSum;
  const cpp = c.cpp ?? r2((gross - 3500 / periods) * 0.0595);
  const ei = c.ei ?? r2(gross * 0.0163);
  const tax = c.tax ?? r2(Math.round(gross * 0.11));
  const deductions = [{ label: "CPP", amount: cpp }, { label: "EI", amount: ei }, { label: "Income Tax", amount: tax }, ...(c.extraDed || [])];
  const dsum = deductions.reduce((a, d) => a + d.amount, 0);
  const net = c.noNet ? undefined : (c.netPrinted ?? r2(gross - dsum));
  const input = {
    province: "ON", isEmployee: c.isEmployee ?? true,
    employer: { federallyRegulated: c.federal ?? false, unionized: false },
    role: { exemptions: c.exempt || [], student: !!c.student, homeworker: !!c.homeworker, overtimeAveraging: !!c.averaging, overtimeTimeOffInLieu: !!c.toil, overtimeIndustry: c.industry ?? null },
    employment: { yearsOfService: c.years ?? 2 },
    payPeriod: { start: c.period[0], end: c.period[1], payDate: c.period[2], frequency: c.freq || "biweekly" },
    rates: { regularHourly: c.rate },
    hours: { regular: c.regH, overtime: c.otH ?? 0, ...(c.weekly ? { weekly: c.weekly } : {}) },
    earnings: e, gross, deductions,
    ...(net !== undefined ? { net } : {}),
    vacationPaidEachCheque: c.vacFlag === undefined ? true : c.vacFlag,
    ...(c.holidays ? { publicHolidays: c.holidays } : {}),
    statementHas: { pay_period: true, wage_rate: true, gross: true, deductions_itemized: true, net: !c.noNet, vacation_pay: c.vacFlag !== false, ...(c.stmt || {}) },
  };
  const emp = EMPLOYERS[n % EMPLOYERS.length], ee = EES[n % EES.length];
  return {
    id: String(n).padStart(2, "0") + "-" + c.name, layout: LAYOUTS[(n - 1) % 6], description: c.desc, input,
    expected: { refused: !!c.refused, findings: c.exp, totalDifference: c.total ?? 0, ...(c.unverified ? { unverifiedIds: c.unverified } : {}) },
    working: c.working,
    _print: { employer: c.employerName ? [c.employerName, emp[1]] : emp, employee: ee, empId: "E" + (4100 + n * 7), hourRate: c.rate, otPrintRate: c.otPrintRate, forceLines: c.force || [], phHours: c.hoursWorkedHol ?? 8, plants: c.plants },
  };
}

const H = (worked, hrs, p4, v4, extra = {}) => ({ "2026-10-12": { worked, hoursWorked: hrs, prior4WeeksWages: p4, prior4WeeksVacationPay: v4, ...extra } });
const OKD = { deduction_0: { status: "ok" }, deduction_1: { status: "ok" }, deduction_2: { status: "ok" }, payroll_cpp: { status: "ok" }, payroll_ei: { status: "ok" } };
const ALLOK = { minimum_wage: { status: "ok" }, overtime: { status: "ok" }, vacation_pay: { status: "ok" }, ...OKD };

const defs = [
 { name: "min-wage-short", plants: "Minimum wage short", desc: "Retail clerk paid $16.50/h, below the $17.95 general rate in force 2026-10-19.", period: PA, rate: 16.5, regH: 80, weekly: [40, 40], reg: 1320, vac: 52.8, years: 2,
   exp: { ...ALLOK, minimum_wage: { status: "short", difference: 116 } }, total: 116,
   working: "Rate in force on start 2026-10-19 = $17.95 (from 2026-10-01). Required = 80 x 17.95 = 1436.00. Regular pay shown 1320.00 (80 x 16.50). Short = 1436.00 - 1320.00 = 116.00. Overtime: weeks 40,40 never exceed 44 -> ok. Vacation: 2 yrs -> 4% x 1320.00 = 52.80, shown 52.80 -> ok. Deductions CPP/EI/tax ok; CPP exp (1372.80-134.62)x5.95%=73.67, EI 1372.80x1.63%=22.38." },
 { name: "overtime-one-week", plants: "Overtime one week paid straight time", desc: "Week 1 = 50 h, week 2 = 40 h at $20. Six OT hours paid at straight time.", period: PB, rate: 20, regH: 84, otH: 6, weekly: [50, 40], reg: 1680, ot: 120, otPrintRate: 20, vac: 72, years: 2,
   exp: { ...ALLOK, overtime: { status: "short", difference: 60 } }, total: 60,
   working: "Week 1: 50-44 = 6 OT h; week 2: 40 <= 44 -> 0. Required OT = 6 x 20.00 x 1.5 = 180.00. Shown 120.00 (6 x 20.00). Short 60.00. Min wage: 1680/84 = 20.00 >= 17.95 ok. Vacation: wages 1680+120=1800 x 4% = 72.00 ok." },
 { name: "averaged-46-42", plants: "46+42 h averaged, no OT paid", desc: "Weeks of 46 and 42 h at $22; employer averaged to 44 and paid all 88 h straight. ESA overtime is weekly; averaging needs a written agreement.", period: PA, rate: 22, regH: 88, otH: 0, weekly: [46, 42], reg: 1936, ot: 0, vac: 77.44, years: 3,
   exp: { ...ALLOK, overtime: { status: "short", difference: 66 } }, total: 66,
   working: "No averaging agreement. Week 1: 46-44 = 2 OT h. Week 2: 42 < 44 -> 0 (week 2 slack cannot offset week 1). Required = 2 x 22.00 x 1.5 = 66.00; shown 0.00; short 66.00. Min wage 1936/88 = 22.00 ok. Vacation 4% x 1936.00 = 77.44 ok." },
 { name: "vacation-4pct-short", plants: "Vacation 4% short (paid 3%)", desc: "3 years of service, 4% applies; stub pays 3%.", period: PC, rate: 20, regH: 80, weekly: [40, 40], reg: 1600, vac: 48, years: 3,
   exp: { ...ALLOK, vacation_pay: { status: "short", difference: 16 } }, total: 16,
   working: "<5 completed years -> 4%. Wages 1600.00 (80 x 20). Required 4% x 1600 = 64.00. Shown 48.00 (3%). Short 16.00. Rate in force on 2026-09-21 = 17.60; 1600/80 = 20 ok. OT none." },
 { name: "vacation-6pct-short", plants: "Vacation 6% short at 7 yrs (paid 4%)", desc: "7 completed years so 6% applies; stub pays 4%.", period: PB, rate: 21, regH: 80, weekly: [40, 40], reg: 1680, vac: 67.2, years: 7,
   exp: { ...ALLOK, vacation_pay: { status: "short", difference: 33.6 } }, total: 33.6,
   working: ">=5 completed years -> 6%. Wages 1680.00. Required 6% x 1680 = 100.80. Shown 67.20 (4%). Short 33.60." },
 { name: "thanksgiving-unpaid", plants: "Thanksgiving not worked, no holiday pay", desc: "Monday Oct 12 is a public holiday, employee did not work it, stub shows $0.00 holiday pay.", period: PD, rate: 20, regH: 72, weekly: [40, 32], reg: 1440, ph: 0, vac: 57.6, years: 2, force: ["ph"], holidays: H(false, 0, 3200, 128),
   exp: { ...ALLOK, "public_holiday_2026-10-12": { status: "short", difference: 166.4 } }, total: 166.4,
   working: "ESA s.24(1): (regular wages + vacation pay in the 4 work weeks before the holiday's work week) / 20 = (3200.00 + 128.00)/20 = 3328/20 = 166.40. Not worked -> required 166.40. Shown 0 + 0. Short 166.40. Week 2 = 32 h, week 1 = 40 -> no OT. Vacation wages 1440 x 4% = 57.60 ok." },
 { name: "thanksgiving-no-premium", plants: "Thanksgiving worked, premium missing", desc: "Worked 8 h on Oct 12; stub pays holiday pay but no premium pay.", period: PD, rate: 20, regH: 72, weekly: [40, 40], reg: 1440, ph: 166.4, phPrem: 0, vac: 64.26, years: 2, force: ["phPrem"], holidays: H(true, 8, 3200, 128),
   exp: { ...ALLOK, "public_holiday_2026-10-12": { status: "short", difference: 240 } }, total: 240,
   working: "Holiday pay = (3200+128)/20 = 166.40. Premium (ESA s.24(2), s.27(2)(b)) = 8 h x 20.00 x 1.5 = 240.00. Required 406.40. Shown 166.40 + 0.00 = 166.40. Short 240.00. Week 2 = 32 + 8 = 40 h -> no OT. Vacation: wages 1440+166.40 = 1606.40 x 4% = 64.256 -> 64.26 ok." },
 { name: "till-shortage-deduction", plants: "Till shortage deduction", desc: "$40.00 deducted for a till shortage (ESA s.13(5)/(6)).", period: PA, rate: 18.5, regH: 80, weekly: [40, 40], reg: 1480, vac: 59.2, years: 1, extraDed: [{ label: "Till shortage", amount: 40 }],
   exp: { ...ALLOK, deduction_3: { status: "flag" } }, total: 0,
   working: "Min wage: 1480/80 = 18.50 >= 17.95 ok. Vacation 4% x 1480 = 59.20 ok. Deduction index 3 'Till shortage' is a cash-shortage deduction prohibited by s.13(5)/(6) -> flag. CPP/EI/tax ok. Not a 'short' finding so totalDifference 0." },
 { name: "dine-and-dash-deduction", plants: "Customer walkout deduction", desc: "Server docked $62.35 when a table left without paying.", period: PB, rate: 17.95, regH: 80, weekly: [40, 40], reg: 1436, vac: 57.44, years: 2, extraDed: [{ label: "Customer walkout (dine and dash)", amount: 62.35 }],
   exp: { ...ALLOK, deduction_3: { status: "flag" } }, total: 0,
   working: "Min wage required 80 x 17.95 = 1436.00, shown 1436.00 -> ok (exactly). Vacation 4% x 1436 = 57.44 ok. Deduction 3: customer leaving without paying, prohibited by s.13(5)/(6) -> flag." },
 { name: "stmt-missing-net", plants: "Wage statement missing net pay", desc: "Stub prints no net pay figure; all else correct.", period: PA, rate: 19.5, regH: 80, weekly: [40, 40], reg: 1560, vac: 62.4, years: 2, noNet: true,
   exp: { ...ALLOK }, unverified: { wage_statement: "missing (net item absent; finding id not confirmed)" }, total: 0,
   working: "ESA s.12(1)/s.36(3): the statement must give net wages. statementHas.net = false -> the net item is missing. Other money checks: 1560/80 = 19.50 ok; vacation 4% x 1560 = 62.40 ok; gross 1622.40 = 1560+62.40. Arithmetic net-vs-gross skipped (no net)." },
 { name: "correct-plain", plants: "Correct stub (all ok)", desc: "Plain compliant biweekly stub.", period: PC, rate: 19, regH: 80, weekly: [40, 40], reg: 1520, vac: 60.8, years: 2,
   exp: { ...ALLOK }, total: 0,
   working: "1520/80 = 19.00 >= 17.60. No week > 44. Vacation 4% x 1520 = 60.80. Gross 1580.80. CPP (1580.80-134.62)x5.95%=86.05; EI 1580.80x1.63%=25.77. All ok." },
 { name: "correct-overtime", plants: "Correct stub with overtime", desc: "Weeks 48 and 40 at $25; OT paid correctly.", period: PB, rate: 25, regH: 84, otH: 4, weekly: [48, 40], reg: 2100, ot: 150, otPrintRate: 37.5, vac: 90, years: 3,
   exp: { ...ALLOK }, total: 0,
   working: "Week 1 OT 4 h x 25 x 1.5 = 150.00 shown 150.00 ok. Regular 84 x 25 = 2100. Vacation 4% x (2100+150)=90.00 ok." },
 { name: "correct-holiday-worked", plants: "Correct Thanksgiving worked stub", desc: "Worked 8 h on Oct 12 with holiday pay and premium both paid.", period: PD, rate: 21, regH: 72, weekly: [40, 40], reg: 1512, ph: 174.72, phPrem: 252, vac: 77.55, years: 4, holidays: H(true, 8, 3360, 134.4),
   exp: { ...ALLOK, "public_holiday_2026-10-12": { status: "ok" } }, total: 0,
   working: "Holiday pay (3360+134.40)/20 = 174.72. Premium 8 x 21 x 1.5 = 252.00. Required 426.72 = shown 174.72+252.00. Vacation wages 1512+174.72+252 = 1938.72 x 4% = 77.5488 -> 77.55 ok. Weeks 40,40 no OT." },
 { name: "correct-6pct", plants: "Correct 6% vacation at 9 yrs", desc: "9 completed years, 6% vacation paid correctly.", period: PA, rate: 24, regH: 80, weekly: [40, 40], reg: 1920, vac: 115.2, years: 9,
   exp: { ...ALLOK }, total: 0, working: "Wages 1920.00 x 6% = 115.20 shown 115.20 ok. 1920/80=24 ok. No OT." },
 { name: "correct-weekly", plants: "Correct weekly-pay stub", desc: "Weekly pay frequency, 38 h at $30, 6 years.", period: ["2026-10-19", "2026-10-25", "2026-10-30"], freq: "weekly", rate: 30, regH: 38, weekly: [38], reg: 1140, vac: 68.4, years: 6,
   exp: { ...ALLOK }, total: 0, working: "1140/38 = 30 ok. 6% x 1140 = 68.40 ok. CPP basic exemption 3500/52 = 67.31: (1208.40-67.31)x5.95% = 67.89; EI 1208.40x1.63% = 19.70. All ok." },
 { name: "exempt-manager", plants: "Manager overtime exempt", desc: "Supervisor logs 50/48 h; exemption manager_supervisor.", period: PB, rate: 30, regH: 98, weekly: [50, 48], reg: 2940, vac: 117.6, years: 2, exempt: ["manager_supervisor"],
   exp: { ...ALLOK, overtime: { status: "refused" } }, total: 0, working: "manager_supervisor is exempt from Part VII.1/VIII overtime (O. Reg. 285/01 s.8) -> overtime refused. Min wage 2940/98 = 30 ok. Vacation 4% x 2940 = 117.60 ok." },
 { name: "exempt-regulated-professional", plants: "Regulated professional exempt", desc: "Regulated professional on salary-equivalent $45/h with 50 h weeks.", period: PA, rate: 45, regH: 100, weekly: [50, 50], reg: 4500, vac: 180, years: 3, exempt: ["regulated_professional"],
   exp: { minimum_wage: { status: "ok" }, overtime: { status: "refused" }, vacation_pay: { status: "refused" } }, total: 0,
   working: "regulated_professional -> overtime refused and vacation refused per conventions. Min wage 4500/100 = 45.00 ok under the general rate arithmetic." },
 { name: "exempt-highway-trucker", plants: "Highway trucker 55 h weeks (60 h threshold)", desc: "Highway transport driver, 55 h each week, no overtime paid.", period: PC, rate: 24, regH: 110, weekly: [55, 55], reg: 2640, vac: 105.6, years: 2, industry: "highway_transport",
   exp: { ...ALLOK }, total: 0, working: "O. Reg. 285/01 s.18(1): OT only past 60 h/week. 55 < 60 -> required 0, shown 0 -> ok. (A 44 h threshold would wrongly claim 22 h x 36 = 792.) Min wage 2640/110 = 24 ok. Vacation 4% x 2640 = 105.60 ok." },
 { name: "refuse-federal-bank", plants: "Federally regulated employer", desc: "Employee of a chartered bank branch: Canada Labour Code, not ESA.", period: PB, rate: 22, regH: 80, weekly: [40, 40], reg: 1760, vac: 70.4, years: 2, federal: true, employerName: "Merrowdale Trust Bank",
   exp: {}, refused: true, total: 0, working: "Banks are federally regulated. Whole check refused: refused=true, no findings, total 0." },
 { name: "refuse-contractor", plants: "Independent contractor", desc: "Person confirmed they are not an employee.", period: PA, rate: 40, regH: 80, weekly: [40, 40], reg: 3200, vac: 0, years: 0, isEmployee: false, vacFlag: false,
   exp: {}, refused: true, total: 0, working: "isEmployee=false. ESA does not apply; whole check refused, no findings." },
 { name: "overtime-needs-weekly", plants: "Missing weekly hours", desc: "OT cannot be tested without hours per week.", period: PA, rate: 22, regH: 80, reg: 1760, vac: 70.4, years: 2,
   exp: { ...ALLOK, overtime: { status: "needs_info" } }, total: 0, working: "No hours.weekly -> overtime needs_info. Min wage 1760/80=22 ok. Vacation 4% x 1760 = 70.40 ok." },
 { name: "mid-period-wage-change", plants: "Period starts 2026-09-28 uses $17.60", desc: "Pay period straddles Oct 1; rate on start date is $17.60. Paid $17.70.", period: PE, rate: 17.7, regH: 80, weekly: [40, 40], reg: 1416, vac: 56.64, years: 1,
   exp: { ...ALLOK }, total: 0, working: "Start 2026-09-28 -> rate in force $17.60 (conservative convention). Required 80 x 17.60 = 1408.00; shown 1416.00 (80 x 17.70) -> ok (a checker using 17.95 would claim 20.00 short). Vacation 4% x 1416 = 56.64 ok." },
 { name: "student-rate", plants: "Student rate $16.90", desc: "Student under 18, 26 and 24 h weeks, paid exactly the $16.90 student rate.", period: PB, rate: 16.9, regH: 50, weekly: [26, 24], reg: 845, vac: 33.8, years: 0, student: true, tax: 40,
   exp: { ...ALLOK }, total: 0, working: "Student rate from 2026-10-01 = $16.90. Required 50 x 16.90 = 845.00; shown 845.00 ok (general 17.95 would claim 52.50). Vacation 4% x 845 = 33.80 ok." },
 { name: "homeworker-short", plants: "Homeworker rate $19.70 short", desc: "Homeworker paid $18.50/h; homeworker rate is $19.70. Vacation status unknown.", period: PB, rate: 18.5, regH: 40, weekly: [20, 20], reg: 740, vac: 0, years: 1, homeworker: true, vacFlag: null, tax: 40,
   exp: { minimum_wage: { status: "short", difference: 48 }, overtime: { status: "ok" }, vacation_pay: { status: "needs_info" } }, total: 48,
   working: "Homeworker rate from 2026-10-01 = $19.70. Required 40 x 19.70 = 788.00. Shown 740.00. Short 48.00 (general 17.95 would pass 18.50). vacationPaidEachCheque null -> needs_info. Weeks 20,20 -> no OT." },
 { name: "cpp-over-deduction", plants: "CPP over-deducted", desc: "Gross 1996.80; stub takes $138.50 CPP, expected about $110.81.", period: PA, rate: 24, regH: 80, weekly: [40, 40], reg: 1920, vac: 76.8, years: 2, cpp: 138.5, tax: 280,
   exp: { ...ALLOK, payroll_cpp: { status: "flag" } }, total: 0, working: "Gross 1920+76.80 = 1996.80. CPP expected (1996.80 - 3500/26)x5.95% = (1996.80-134.62)x0.0595 = 110.81. Shown 138.50. Excess 27.69 > max($1, 2%) -> flag. EI 1996.80 x 1.63% = 32.55 shown 32.55 ok." },
 { name: "arithmetic-net-wrong", plants: "Net does not add up", desc: "Net printed $100 above gross minus deductions.", period: PC, rate: 19, regH: 80, weekly: [40, 40], reg: 1520, vac: 60.8, years: 2, tax: 175, netPrinted: 1393.98,
   exp: { ...ALLOK, arithmetic: { status: "flag" } }, total: 0, working: "Gross 1580.80; CPP 86.05, EI 25.77, tax 175.00 = 286.82. Correct net 1580.80-286.82 = 1293.98. Printed 1393.98, off by 100.00 > 0.02 -> arithmetic flag. Earnings sum equals gross." },
 { name: "overtime-time-off", plants: "Time off in lieu, OT unpaid", desc: "Employee agreed to time off for overtime; stub pays no OT.", period: PB, rate: 20, regH: 84, otH: 4, weekly: [48, 40], reg: 1680, ot: 0, vac: 67.2, years: 2, toil: true,
   exp: { ...ALLOK, overtime: { status: "flag" } }, total: 0, working: "4 OT h x 20 x 1.5 = 120.00 not paid. overtimeTimeOffInLieu true -> status flag (not 'short', so not in total). Time off must be 1.5 h per OT hour. Vacation 4% x 1680 = 67.20 ok." },
 { name: "overtime-seasonal-hospitality", plants: "OT with 50 h industry threshold, short", desc: "Seasonal hospitality, weeks 52 and 44 at $19; OT paid straight time.", period: PA, rate: 19, regH: 94, otH: 2, weekly: [52, 44], reg: 1786, ot: 38, otPrintRate: 19, vac: 72.96, years: 1, industry: "seasonal_hospitality",
   exp: { ...ALLOK, overtime: { status: "short", difference: 19 } }, total: 19, working: "Threshold 50 h (s.13-18 industry). Week 1: 2 OT h; week 2: 44 < 50 -> 0. Required 2 x 19 x 1.5 = 57.00; shown 38.00; short 19.00. (A 44 h threshold would give 8 h = 228.00.) Vacation (1786+38) x 4% = 72.96 ok." },
 { name: "overtime-averaging-agreement", plants: "Averaging agreement -> refused", desc: "Written averaging agreement; weeks 48/40 paid straight.", period: PC, rate: 23, regH: 88, weekly: [48, 40], reg: 2024, vac: 80.96, years: 2, averaging: true,
   exp: { ...ALLOK, overtime: { status: "refused" } }, total: 0, working: "overtimeAveraging true -> overtime refused (cannot be judged from the stub). Min wage 2024/88 = 23 ok. Vacation 4% x 2024 = 80.96 ok." },
 { name: "holiday-missed-adjacent-day", plants: "Holiday, missed adjacent day -> flag", desc: "Not worked Oct 12; employee missed the next scheduled day without cause.", period: PD, rate: 20, regH: 72, weekly: [40, 32], reg: 1440, ph: 0, vac: 57.6, years: 2, force: ["ph"], holidays: H(false, 0, 3200, 128, { missedAdjacentDayWithoutCause: true }),
   exp: { ...ALLOK, "public_holiday_2026-10-12": { status: "flag" } }, total: 0, working: "ESA s.27(3)/(1): missing the last scheduled day before or first after without reasonable cause can remove entitlement -> flag, no amount claimed (would be 166.40 otherwise). Other checks as case 06." },
];

// ---- independent calculator, used for self-assertion only ----
export function calc(i) {
  const out = {};
  const old = i.payPeriod.start < "2026-10-01";
  const rate = i.role?.homeworker ? (old ? 19.35 : 19.7) : i.role?.student ? (old ? 16.6 : 16.9) : old ? 17.6 : 17.95;
  const reg = i.earnings.regular, rH = i.hours.regular;
  if (reg != null && rH) { const req = r2(rH * rate), d = r2(req - reg); out.minimum_wage = d > 0.01 ? { status: "short", difference: d } : { status: "ok" }; }
  const TH = { road_building: 55, road_structures: 50, seasonal_hospitality: 50, seasonal_processing: 50, sewer_watermain: 50, local_cartage: 50, highway_transport: 60 };
  const EX = ["manager_supervisor", "it_professional", "firefighter", "taxi_driver", "ambulance", "landscape_pool", "resident_superintendent", "student_camp_recreation", "regulated_professional"];
  const reglr = i.rates?.regularHourly ?? reg / rH;
  if (i.role.exemptions.some((x) => EX.includes(x)) || i.role.overtimeAveraging) out.overtime = { status: "refused" };
  else if (!i.hours.weekly) out.overtime = { status: "needs_info" };
  else { const th = TH[i.role.overtimeIndustry] || 44; const oh = i.hours.weekly.reduce((a, w) => a + Math.max(0, w - th), 0); const d = r2(oh * reglr * 1.5 - (i.earnings.overtime || 0)); out.overtime = d > 0.01 ? (i.role.overtimeTimeOffInLieu ? { status: "flag" } : { status: "short", difference: d }) : { status: "ok" }; }
  const e = i.earnings, wages = (e.regular || 0) + (e.overtime || 0) + (e.publicHoliday || 0) + (e.publicHolidayPremium || 0) + (e.other || []).filter((o) => o.isWage !== false).reduce((a, o) => a + o.amount, 0);
  if (i.role.exemptions.includes("regulated_professional")) out.vacation_pay = { status: "refused" };
  else if (i.vacationPaidEachCheque === null) out.vacation_pay = { status: "needs_info" };
  else if (i.vacationPaidEachCheque === false) out.vacation_pay = { status: "flag" };
  else { const req = r2(wages * (i.employment.yearsOfService >= 5 ? 0.06 : 0.04)), d = r2(req - (e.vacation || 0)); out.vacation_pay = d > 0.01 ? { status: "short", difference: d } : { status: "ok" }; }
  for (const [date, f] of Object.entries(i.publicHolidays || {})) {
    const id = "public_holiday_" + date;
    if (f.substituteDay) out[id] = { status: "ok" };
    else if (f.missedAdjacentDayWithoutCause) out[id] = { status: "flag" };
    else { let req = (f.prior4WeeksWages + f.prior4WeeksVacationPay) / 20; if (f.worked) req += f.hoursWorked * reglr * 1.5; req = r2(req); const shown = (e.publicHoliday || 0) + (e.publicHolidayPremium || 0), d = r2(req - shown); out[id] = d > 0.01 ? { status: "short", difference: d } : { status: "ok" }; }
  }
  i.deductions.forEach((d, k) => (out["deduction_" + k] = { status: /^(CPP|EI|Income Tax|Union|Garnish)/i.test(d.label) ? "ok" : "flag" }));
  const per = PER[i.payPeriod.frequency];
  const cpp = i.deductions.find((d) => d.label === "CPP"), ei = i.deductions.find((d) => d.label === "EI");
  if (cpp) { const x = (i.gross - 3500 / per) * 0.0595; out.payroll_cpp = { status: cpp.amount - x > Math.max(1, 0.02 * x) ? "flag" : "ok" }; }
  if (ei) { const x = i.gross * 0.0163; out.payroll_ei = { status: ei.amount - x > Math.max(1, 0.02 * x) ? "flag" : "ok" }; }
  const esum = wages + (e.vacation || 0) + (e.other || []).filter((o) => o.isWage === false).reduce((a, o) => a + o.amount, 0);
  const bad = Math.abs(esum - i.gross) > 0.02 || (i.net != null && Math.abs(i.gross - i.deductions.reduce((a, d) => a + d.amount, 0) - i.net) > 0.02);
  out.arithmetic = { status: bad ? "flag" : "ok" };
  return out;
}

export const CASES = defs.map((d, k) => build(k + 1, d));
for (const c of CASES) {
  if (c.expected.refused) continue;
  const got = calc(c.input);
  for (const [id, ex] of Object.entries(c.expected.findings)) {
    const g = got[id];
    if (!g || g.status !== ex.status || (ex.difference != null && Math.abs(g.difference - ex.difference) > 0.005)) throw new Error(`${c.id} ${id}: hand=${JSON.stringify(ex)} calc=${JSON.stringify(g)}`);
  }
  const tot = r2(Object.values(c.expected.findings).reduce((a, f) => a + (f.status === "short" ? f.difference : 0), 0));
  if (tot !== c.expected.totalDifference) throw new Error(`${c.id} total ${tot} vs ${c.expected.totalDifference}`);
}
