import type { StubInput } from "../packages/engine/src/index";

/**
 * One row per benchmark question. `hand` and `working` are written independently of the engine
 * (arithmetic checked with exact decimals in a throwaway script, not by calling engine code).
 * `stubs` is how the question is encoded for the engine; `extract` says which engine number is the answer.
 */
export type Extract =
  | "ot_required" | "ot_diff" | "mw_diff" | "mw_required_sum" | "vac_required" | "ph_required" | "deduction_allowed";

export interface Spec {
  id: string;
  topic: "overtime" | "public_holiday" | "vacation" | "minimum_wage" | "deductions" | "exemptions";
  question: string;
  kind: "usd" | "yesno";
  hand: number | "yes" | "no";
  working: string;
  stubs: StubInput[];
  extract: Extract;
  /** Extra stub run, only to document where one engine stub differs from the legal answer. */
  singleStubNote?: StubInput;
}

const P = (start: string, end: string) => ({ start, end });
const ot = (rate: number, weekly: number[], extra: Partial<StubInput> = {}): StubInput => ({
  province: "ON", isEmployee: true, payPeriod: P("2026-08-03", `2026-08-${String(2 + 7 * weekly.length).padStart(2, "0")}`),
  rates: { regularHourly: rate }, hours: { weekly }, earnings: { regular: rate * weekly.reduce((a, b) => a + Math.min(b, 44), 0), overtime: 0 }, ...extra,
});
const ph = (date: string, w: number, vac: number, hours = 0, rate = 0): StubInput => ({
  province: "ON", isEmployee: true, payPeriod: P(date, date), rates: rate ? { regularHourly: rate } : undefined,
  earnings: { publicHoliday: 0, publicHolidayPremium: 0 }, publicHolidays: { [date]: { worked: hours > 0, hoursWorked: hours || null, prior4WeeksWages: w, prior4WeeksVacationPay: vac } },
});
const vac = (years: number, e: StubInput["earnings"]): StubInput => ({
  province: "ON", isEmployee: true, payPeriod: P("2026-08-03", "2026-08-16"), vacationPaidEachCheque: true, employment: { yearsOfService: years }, earnings: { ...e, vacation: 0 },
});
const mw = (start: string, end: string, hours: number, pay: number, role: StubInput["role"] = {}): StubInput => ({
  province: "ON", isEmployee: true, payPeriod: P(start, end), role, hours: { regular: hours }, earnings: { regular: pay },
});
const ded = (label: string, amount: number): StubInput => ({
  province: "ON", isEmployee: true, payPeriod: P("2026-08-03", "2026-08-16"), earnings: { regular: 1500 }, deductions: [{ label, amount }],
});

export const SPECS: Spec[] = [
  // ---- overtime, weekly vs averaging (10)
  { id: "OT01", topic: "overtime", kind: "usd", extract: "ot_required", hand: 171, stubs: [ot(19, [50, 38])],
    question: "I worked 50 hours one week and 38 the next at $19/hour and got no overtime on my two-week cheque in Ontario. How much overtime pay should I have gotten?",
    working: "Overtime is counted per work week after 44 hours. Week 1: 50 - 44 = 6 h x $19 x 1.5 = $171.00. Week 2: 38 h, none. Total $171.00." },
  { id: "OT02", topic: "overtime", kind: "usd", extract: "ot_required", hand: 66, stubs: [ot(22, [46, 42])],
    question: "My boss says my hours average out to 44 a week so there is no overtime. I never signed any averaging agreement. I worked 46 hours one week and 42 the next at $22/hour in Ontario. How much overtime pay am I owed?",
    working: "No written averaging agreement, so each week stands alone. Week 1: 2 h x $22 x 1.5 = $66.00. Week 2: none. Total $66.00." },
  { id: "OT03", topic: "overtime", kind: "usd", extract: "ot_required", hand: 0, stubs: [ot(20, [44, 44])],
    question: "I work in a warehouse in Ontario at $20/hour and I did exactly 44 hours in each of the last two weeks. How much overtime pay am I owed for those two weeks?",
    working: "Overtime starts after 44 hours, so exactly 44 gives none. $0.00." },
  { id: "OT04", topic: "overtime", kind: "usd", extract: "ot_required", hand: 305.25, stubs: [ot(18.5, [55, 30])],
    question: "In Ontario I worked 55 hours in week one and only 30 in week two, at $18.50 an hour. My employer said it evens out. What is the full overtime pay for the hours that count as overtime, at the overtime rate?",
    working: "Week 1: 11 h over 44 x $18.50 x 1.5 = 11 x 27.75 = $305.25. Week 2: none. Total $305.25." },
  { id: "OT05", topic: "overtime", kind: "usd", extract: "ot_required", hand: 378, stubs: [ot(21, [48, 40, 52, 36])],
    question: "I'm paid monthly in Ontario at $21/hour. My four weeks this month were 48, 40, 52 and 36 hours, What is the full overtime pay for the hours that count as overtime, at the overtime rate, for the whole month?",
    working: "Week 1: 4 h x 31.50 = 126. Week 2: 0. Week 3: 8 h x 31.50 = 252. Week 4: 0. Total $378.00." },
  { id: "OT06", topic: "overtime", kind: "usd", extract: "ot_required", hand: 430.8, stubs: [ot(17.95, [60])],
    question: "I make Ontario minimum wage, $17.95/hour, and worked a 60-hour week at a restaurant. How much should the overtime pay be for that week?",
    working: "60 - 44 = 16 h x $17.95 x 1.5 = 16 x 26.925 = $430.80." },
  { id: "OT07", topic: "overtime", kind: "usd", extract: "ot_diff", hand: 150,
    stubs: [ot(25, [49, 47], { earnings: { regular: 25 * 88, overtime: 150 } })],
    question: "I'm paid $25/hour in Ontario and worked 49 hours one week and 47 the next. My stub shows $150.00 of overtime pay. How much was I shorted on overtime?",
    working: "Week 1: 5 h x 37.50 = 187.50. Week 2: 3 h x 37.50 = 112.50. Owed $300.00. Paid $150.00. Short $150.00." },
  { id: "OT08", topic: "overtime", kind: "usd", extract: "ot_required", hand: 280.8, stubs: [ot(23.4, [52])],
    question: "I work at a distribution centre in Ontario for $23.40/hour. Last week I did 52 hours. What overtime pay do I get for that week?",
    working: "8 h over 44 x $23.40 x 1.5 = 8 x 35.10 = $280.80." },
  { id: "OT09", topic: "overtime", kind: "usd", extract: "ot_required", hand: 15, stubs: [ot(20, [44.5])],
    question: "I worked 44.5 hours in one week at $20/hour in Ontario. Do I get any overtime, and how much in dollars?",
    working: "0.5 h over 44 x $20 x 1.5 = $15.00." },
  { id: "OT10", topic: "overtime", kind: "usd", extract: "ot_required", hand: 115.2, stubs: [ot(19.2, [41, 47, 45])],
    question: "My employer in Ontario pays every three weeks. I'm on $19.20/hour and worked 41, 47 and 45 hours in the three weeks. What is the full overtime pay for the hours that count as overtime, at the overtime rate?",
    working: "Week 1: none. Week 2: 3 h x 28.80 = 86.40. Week 3: 1 h x 28.80 = 28.80. Total $115.20." },

  // ---- public holiday pay, 4 weeks / 20 and premium (8)
  { id: "PH01", topic: "public_holiday", kind: "usd", extract: "ph_required", hand: 124.8, stubs: [ph("2026-12-25", 2400, 96)],
    question: "I didn't work on Christmas Day 2026 and I'm in Ontario. In the four work weeks before that week I earned $2,400 in regular wages, and the vacation pay payable on that was $96. How much public holiday pay should I get?",
    working: "(2,400 + 96) / 20 = 2,496 / 20 = $124.80." },
  { id: "PH02", topic: "public_holiday", kind: "usd", extract: "ph_required", hand: 406.4, stubs: [ph("2026-09-07", 3200, 128, 8, 20)],
    question: "I worked 8 hours on Labour Day 2026 in Ontario at $20/hour, and I do not want a substitute day off. My regular wages in the four work weeks before were $3,200 with $128 vacation pay payable. What is the total I should be paid for that holiday, counting both the public holiday pay and the premium pay?",
    working: "Public holiday pay (3,200 + 128) / 20 = 166.40. Premium pay 8 x 20 x 1.5 = 240.00. Total $406.40." },
  { id: "PH03", topic: "public_holiday", kind: "usd", extract: "ph_required", hand: 65.52, stubs: [ph("2026-02-16", 1260, 50.4)],
    question: "I have a part-time job in Ontario and didn't work on Family Day 2026. My regular wages for the four work weeks before were $1,260 and vacation pay payable on them was $50.40. How much public holiday pay am I entitled to?",
    working: "(1,260 + 50.40) / 20 = 1,310.40 / 20 = $65.52." },
  { id: "PH04", topic: "public_holiday", kind: "usd", extract: "ph_required", hand: 342.9, stubs: [ph("2026-10-12", 2700, 108, 6, 22.5)],
    question: "I worked 6 hours on Thanksgiving Day 2026 in Ontario at $22.50/hour and I am not taking a substitute day. In the previous four work weeks I earned $2,700 in regular wages with $108 vacation pay payable. What total do I get for Thanksgiving, with public holiday pay and premium pay together?",
    working: "Public holiday pay (2,700 + 108) / 20 = 140.40. Premium 6 x 22.50 x 1.5 = 202.50. Total $342.90." },
  { id: "PH05", topic: "public_holiday", kind: "usd", extract: "ph_required", hand: 130, stubs: [ph("2026-07-01", 2500, 100)],
    question: "I was off on Canada Day 2026 in Ontario. In the four work weeks before that week my pay was $2,800, but $300 of that was overtime, so $2,500 was regular wages, and the vacation pay payable on the regular wages was $100. What should my public holiday pay be?",
    working: "Overtime is not regular wages. (2,500 + 100) / 20 = 2,600 / 20 = $130.00." },
  { id: "PH06", topic: "public_holiday", kind: "usd", extract: "ph_required", hand: 193.04, stubs: [ph("2026-12-26", 1520, 60.8, 4, 19)],
    question: "I worked a 4-hour shift on Boxing Day 2026 in Ontario at $19/hour and don't want a substitute day. My previous four work weeks had $1,520 of regular wages with $60.80 vacation pay payable. What is the total I should be paid for Boxing Day?",
    working: "Public holiday pay (1,520 + 60.80) / 20 = 79.04. Premium 4 x 19 x 1.5 = 114.00. Total $193.04." },
  { id: "PH07", topic: "public_holiday", kind: "usd", extract: "ph_required", hand: 162.01, stubs: [ph("2026-04-03", 3115.5, 124.62)],
    question: "I didn't work Good Friday 2026 in Ontario. My regular wages in the four work weeks before were $3,115.50 and the vacation pay payable was $124.62. How much public holiday pay do I get?",
    working: "(3,115.50 + 124.62) / 20 = 3,240.12 / 20 = 162.006, rounds to $162.01." },
  { id: "PH08", topic: "public_holiday", kind: "usd", extract: "ph_required", hand: 467.36, stubs: [ph("2026-05-18", 3680, 147.2, 10, 18.4)],
    question: "I worked 10 hours on Victoria Day 2026 in Ontario at $18.40/hour and I'm not taking a substitute day. In the four work weeks before I had $3,680 in regular wages and $147.20 vacation pay payable. What is the full amount I should get for that day?",
    working: "Public holiday pay (3,680 + 147.20) / 20 = 191.36. Premium 10 x 18.40 x 1.5 = 276.00. Total $467.36." },

  // ---- vacation pay 4% vs 6% (6)
  { id: "VP01", topic: "vacation", kind: "usd", extract: "vac_required", hand: 74, stubs: [vac(3, { regular: 1850 })],
    question: "I've worked for the same Ontario employer for 3 years. My two-week gross wages were $1,850 and my employer pays vacation pay on each cheque. How much vacation pay should be on this cheque?",
    working: "Under 5 years the rate is 4%. 1,850 x 0.04 = $74.00." },
  { id: "VP02", topic: "vacation", kind: "usd", extract: "vac_required", hand: 120, stubs: [vac(5, { regular: 2000 })],
    question: "Today is my fifth work anniversary at my Ontario job, so I have completed exactly 5 years. My cheque has $2,000 in wages and vacation pay is paid on each cheque. What vacation pay should I get on it?",
    working: "After 5 completed years the rate is 6%. 2,000 x 0.06 = $120.00." },
  { id: "VP03", topic: "vacation", kind: "usd", extract: "vac_required", hand: 80, stubs: [vac(4, { regular: 2000 })],
    question: "I've been with my Ontario employer 4 years and 10 months. My cheque has $2,000 in wages and vacation pay is paid on each cheque. How much vacation pay should be on it?",
    working: "Only 4 completed years, so the rate is 4%. 2,000 x 0.04 = $80.00." },
  { id: "VP04", topic: "vacation", kind: "usd", extract: "vac_required", hand: 110.4,
    stubs: [vac(7, { regular: 1600, overtime: 240, other: [{ label: "Tips", amount: 180, isWage: false }] })],
    question: "I've worked 7 years for an Ontario restaurant. This cheque has $1,600 regular wages, $240 overtime pay and $180 in tips. Vacation pay is paid on each cheque. How much vacation pay am I owed on this cheque?",
    working: "Rate 6%. Wages for vacation pay include regular and overtime pay ($1,840) but not tips. 1,840 x 0.06 = $110.40." },
  { id: "VP05", topic: "vacation", kind: "usd", extract: "vac_required", hand: 49.9, stubs: [vac(2, { regular: 1247.5 })],
    question: "I'm in my second year at an Ontario retail job and my gross wages this cheque were $1,247.50. Vacation pay is paid out on each cheque. How much vacation pay is that?",
    working: "4% of 1,247.50 = $49.90." },
  { id: "VP06", topic: "vacation", kind: "usd", extract: "vac_required", hand: 145.87,
    stubs: [vac(5, { regular: 2431.2, other: [{ label: "Discretionary bonus", amount: 200, isWage: false }, { label: "Expense reimbursement", amount: 85, isWage: false }] })],
    question: "I have 5 years and 3 months at my Ontario employer. This cheque has $2,431.20 in wages, plus a $200 discretionary bonus that was not tied to hours or output and an $85 expense reimbursement. Vacation pay is paid each cheque. How much vacation pay is owed on this cheque?",
    working: "Rate 6%. The discretionary bonus and expense money are not wages for vacation pay. 2,431.20 x 0.06 = 145.872, rounds to $145.87." },

  // ---- minimum wage incl. Oct 1 2026 change (6)
  { id: "MW01", topic: "minimum_wage", kind: "usd", extract: "mw_diff", hand: 4, stubs: [mw("2026-09-07", "2026-09-20", 40, 700)],
    question: "I'm an adult, not a student, working at a warehouse in Ontario. For the pay period September 7 to September 20, 2026 I worked 40 hours and my stub shows $700.00 in regular pay. How many dollars below the general minimum wage was my pay?",
    working: "General minimum wage in force Sept 2026 is $17.60 (the $17.95 rate starts Oct 1, 2026). 40 x 17.60 = 704.00. 704.00 - 700.00 = $4.00." },
  { id: "MW02", topic: "minimum_wage", kind: "usd", extract: "mw_diff", hand: 47.75, stubs: [mw("2026-10-12", "2026-10-25", 45, 760)],
    question: "I'm an adult, not a student, working in Ontario. For the pay period October 12 to October 25, 2026 I worked 45 hours and was paid $760.00 in regular pay. How many dollars below the general minimum wage was I paid?",
    working: "General minimum wage from Oct 1, 2026 is $17.95. 45 x 17.95 = 807.75. 807.75 - 760.00 = $47.75." },
  { id: "MW03", topic: "minimum_wage", kind: "usd", extract: "mw_required_sum", hand: 1423.4,
    stubs: [mw("2026-09-21", "2026-09-30", 36, 0), mw("2026-10-01", "2026-10-04", 44, 0)],
    singleStubNote: mw("2026-09-21", "2026-10-04", 80, 0),
    question: "Ontario's general minimum wage went from $17.60 to $17.95 an hour on October 1, 2026. My pay period was September 21 to October 4, 2026. I worked 36 hours before October 1 and 44 hours from October 1 on, no overtime. What is the least I must be paid in total for the period?",
    working: "36 x 17.60 = 633.60. 44 x 17.95 = 789.80. Total $1,423.40." },
  { id: "MW04", topic: "minimum_wage", kind: "usd", extract: "mw_required_sum", hand: 889.8,
    stubs: [mw("2026-09-28", "2026-09-30", 22, 0), mw("2026-10-01", "2026-10-11", 28, 0)],
    singleStubNote: mw("2026-09-28", "2026-10-11", 50, 0),
    question: "I'm a general-rate minimum wage worker in Ontario. The rate changed from $17.60 to $17.95 on October 1, 2026. In my pay period September 28 to October 11, 2026 I worked 22 hours before October 1 and 28 hours on or after it. What is the minimum total pay for that period?",
    working: "22 x 17.60 = 387.20. 28 x 17.95 = 502.60. Total $889.80." },
  { id: "MW05", topic: "minimum_wage", kind: "usd", extract: "mw_diff", hand: 27, stubs: [mw("2026-10-19", "2026-11-01", 30, 480, { student: true })],
    question: "I'm 17 and a high school student in Ontario. I work 15 hours a week while school is on. For the pay period October 19 to November 1, 2026 I worked 30 hours and got $480.00. How many dollars below the student minimum wage was I paid?",
    working: "Student minimum wage from Oct 1, 2026 is $16.90. 30 x 16.90 = 507.00. 507.00 - 480.00 = $27.00." },
  { id: "MW06", topic: "minimum_wage", kind: "usd", extract: "mw_required_sum", hand: 492.5, stubs: [mw("2026-10-26", "2026-11-08", 25, 0, { homeworker: true })],
    question: "I'm a homeworker in Ontario: I sew garments at home for a company that supplies the materials. For October 26 to November 8, 2026 I worked 25 hours. What is the least I must be paid for those hours under the Ontario minimum wage rules?",
    working: "Homeworker minimum wage from Oct 1, 2026 is $19.70. 25 x 19.70 = $492.50." },

  // ---- prohibited deductions (5), yes/no = "is the deduction allowed"
  { id: "DD01", topic: "deductions", kind: "yesno", extract: "deduction_allowed", hand: "no", stubs: [ded("Till shortage", 48)],
    question: "I work the front till at a pharmacy in Ontario and three of us use the same cash drawer. My boss took $48 off my paycheque for a till shortage. Is my employer allowed to make that deduction? Answer yes or no.",
    working: "ESA s.13: no deduction for a cash shortage where more than one person has access to the cash. Not allowed." },
  { id: "DD02", topic: "deductions", kind: "yesno", extract: "deduction_allowed", hand: "no", stubs: [ded("Gas drive-off", 62)],
    question: "I work at a gas station in Ontario. A customer drove off without paying for $62 of gas and my employer deducted $62 from my pay. Can they do that? Answer yes or no.",
    working: "ESA s.13: a customer leaving without paying (gas drive-off) cannot be deducted from the employee's wages. Not allowed." },
  { id: "DD03", topic: "deductions", kind: "yesno", extract: "deduction_allowed", hand: "no", stubs: [ded("Dine and dash", 85)],
    question: "I'm a server in Ontario. A table walked out without paying their $85 bill and my manager took $85 out of my next paycheque. Is that deduction allowed? Answer yes or no.",
    working: "ESA s.13: dine-and-dash losses cannot be deducted from an employee's pay. Not allowed." },
  { id: "DD04", topic: "deductions", kind: "yesno", extract: "deduction_allowed", hand: "yes", stubs: [ded("CPP", 62.4)],
    question: "My paystub in Ontario shows $62.40 deducted for CPP. Is my employer allowed to deduct that from my pay? Answer yes or no.",
    working: "CPP contributions are required by law, so the deduction is allowed (ESA s.13(1)(a))." },
  { id: "DD05", topic: "deductions", kind: "yesno", extract: "deduction_allowed", hand: "yes", stubs: [ded("Union dues", 38)],
    question: "I'm in a unionized job in Ontario and my stub shows $38 of union dues taken off under the collective agreement. Is the employer allowed to deduct union dues? Answer yes or no.",
    working: "Union dues under a collective agreement are an allowed deduction (ESA s.13)." },

  // ---- exemptions (5)
  { id: "EX01", topic: "exemptions", kind: "usd", extract: "ot_required", hand: 0,
    stubs: [ot(30, [55], { role: { exemptions: ["manager_supervisor"] } })],
    question: "I'm a store manager in Ontario. My job is mostly supervising staff and running the department. I'm paid $30/hour and worked 55 hours last week. How much overtime pay do I get under the Employment Standards Act?",
    working: "Managers and supervisors doing supervisory or managerial work are exempt from ESA overtime (O. Reg. 285/01 s.8). $0.00." },
  { id: "EX02", topic: "exemptions", kind: "usd", extract: "ot_required", hand: 0,
    stubs: [ot(38, [52], { role: { exemptions: ["it_professional"] } })],
    question: "I'm an IT professional (a software developer) at an Ontario company, paid $38/hour, and I worked 52 hours in one week. How much overtime pay does the ESA give me for that week?",
    working: "Information technology professionals are exempt from ESA overtime (O. Reg. 285/01 s.8). $0.00." },
  { id: "EX03", topic: "exemptions", kind: "usd", extract: "ot_required", hand: 144,
    stubs: [ot(24, [64], { role: { overtimeIndustry: "highway_transport" } })],
    question: "I'm a highway transport truck driver in Ontario paid $24/hour. Last week I drove 64 hours. What is the full overtime pay for the hours that count as overtime, at the overtime rate?",
    working: "Highway transport truck drivers get overtime after 60 hours a week (O. Reg. 285/01 s.18). 64 - 60 = 4 h x 24 x 1.5 = $144.00." },
  { id: "EX04", topic: "exemptions", kind: "usd", extract: "ot_required", hand: 0,
    stubs: [ot(26, [58], { role: { overtimeIndustry: "highway_transport" } })],
    question: "I drive a highway transport truck in Ontario at $26/hour. I worked 58 hours last week. What is the full overtime pay for the hours that count as overtime, at the overtime rate?",
    working: "Threshold for highway transport truck drivers is 60 hours a week, and 58 is under it. $0.00." },
  { id: "EX05", topic: "exemptions", kind: "usd", extract: "ot_required", hand: 121.5,
    stubs: [ot(27, [58], { role: { overtimeIndustry: "road_building" } })],
    question: "I work on a road paving crew in Ontario (building a highway) at $27/hour. I worked 58 hours last week. What is the full overtime pay for the hours that count as overtime, at the overtime rate?",
    working: "Road building has an overtime threshold of 55 hours a week (O. Reg. 285/01 s.13(1)). 58 - 55 = 3 h x 27 x 1.5 = 3 x 40.50 = $121.50." },
];
