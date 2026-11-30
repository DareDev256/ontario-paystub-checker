import { describe, it, expect } from "vitest";
import { parseStub, findDates } from "./parse";

// Real reader output from corpus images 01, 02, 03, 04, 06 (2026-11-15), kept verbatim including misreads.
const T01 = `H H EARNINGS STATEMENT
Northbend Hospitality Group Inc. oy cate HIoMIZ026
Employee Employee ID Pay period Hourly rate
Marcus T. Okonkwo-Reid E4107 10/19/2026 - 11/01/2026 16.50
EARNINGS
Regular 80 16.50 1,320.00 25,872.00
Vacation Pay 52.80 1,034.88
Gross Pay 1,372.80 26,906.88
DEDUCTIONS
CPP 73.67 1,443.93
El 22.38 438.65
Income Tax 151.00 2,959.60
Total Deductions 247.05
Net Pay $1,125.75`;
const T02 = `Cedar Hollow Cafe
Employee Priya S. Nandakumar Pay period Nov 2, 2026 - Nov 15, 2026
Employee no. E4114 Pay date Nov 20, 2026
Rate of pay $20.00 / hour
EARNINGS DEDUCTIONS
Regular 84 hrs @ 20.00 $1,680.00 CPP $103.37
Overtime 6 hrs @ 20.00 $120.00 EI $30.51
Vacation Pay $72.00 Income Tax $206.00
Gross pay $1,872.00 Total deductions $339.88
Net pay $1,532.12`;
const T03 = `Tallgrass Logistics Corp.
Jordan L. Beaulieu ID E4121 Period 19 Oct 2026 - 1 Nov 2026 Paid 6 Nov 2026 Rate $22.00/hr
EARNINGS DEDUCTIONS
Regular - 88 h x $22.00 $1,936.00 CPP -$111.79
Vacation Pay $77.44 El -$32.82
Gross pay $2,013.44 Income Tax -$221.00
Total -$365.61
Net pay
$1,647.83`;
const T04 = `PINECREST HOME SERVICES INC.
EMP: Tess A. Marchetti
PERIOD: 09/21/26 - 10/04/26
PAID: 10/09/26
RATE: 20.00/HR
EARNINGS
REGULAR
80 @ 20.00

1,600.00
VACATION PAY

48.00
GROSS 1,648.00
DEDUCTIONS
CPP 90.05
EI 26.86
INCOME TAX 181.00
NET PAY 1,350.09`;
const T06 = `Employee Employee ID Pay period Hourly rate
Lena V. Kowalczyk E4142 Oct 52026 - Oct 18 2026 20.00
EARNINGS
Description Hours Rate Current YTD
Regular 2 20.00 1,440.00 28,224.00
Stat Holiday 8 20.00 0.00 0.00
Vacation Pay 57.60 1,128.96
Gross Pay 1,497.60 29,352.96
DEDUCTIONS
CPP 81.10 1,589.56
EI 24.41 478.44
Income Tax 165.00 3,234.00
Total Deductions 270.51
Net Pay $1,227.09`;

describe("dates", () => {
  it("reads MM/DD/YY, D Mon YYYY, and a merged 'Oct 52026'", () => {
    expect(findDates("PERIOD: 09/21/26 - 10/04/26")).toEqual(["2026-09-21", "2026-10-04"]);
    expect(findDates("Period 19 Oct 2026 - 1 Nov 2026")).toEqual(["2026-10-19", "2026-11-01"]);
    expect(findDates("Oct 52026 - Oct 18 2026")).toEqual(["2026-10-05", "2026-10-18"]);
  });
});

describe("parseStub on real reader output", () => {
  it("classic table: hours before rate without markers, YTD column ignored", () => {
    const r = parseStub(T01);
    expect([r.payPeriodStart, r.payPeriodEnd]).toEqual(["2026-10-19", "2026-11-01"]);
    expect(r.rate).toBe(16.5); expect(r.regularHours).toBe(80); expect(r.regular).toBe(1320);
    expect(r.vacation).toBe(52.8); expect(r.gross).toBe(1372.8); expect(r.net).toBe(1125.75);
    expect(r.deductions.map((d) => d.amount)).toEqual([73.67, 22.38, 151]);
    expect(r.deductions[1].label).toBe("EI");
  });
  it("two-column: splits earnings from deductions on one line", () => {
    const r = parseStub(T02);
    expect(r.regularHours).toBe(84); expect(r.regular).toBe(1680); expect(r.overtime).toBe(120); expect(r.vacation).toBe(72);
    expect(r.gross).toBe(1872); expect(r.net).toBe(1532.12); expect(r.payDate).toBe("2026-11-20");
    expect(r.deductions.map((d) => d.amount)).toEqual([103.37, 30.51, 206]);
  });
  it("modern card: negative deductions, net on the next line", () => {
    const r = parseStub(T03);
    expect([r.payPeriodStart, r.payPeriodEnd, r.payDate]).toEqual(["2026-10-19", "2026-11-01", "2026-11-06"]);
    expect(r.rate).toBe(22); expect(r.regularHours).toBe(88); expect(r.regular).toBe(1936);
    expect(r.net).toBe(1647.83); expect(r.deductions.map((d) => d.amount)).toEqual([111.79, 32.82, 221]);
  });
  it("compact receipt: labels above their numbers", () => {
    const r = parseStub(T04);
    expect([r.payPeriodStart, r.payPeriodEnd, r.payDate]).toEqual(["2026-09-21", "2026-10-04", "2026-10-09"]);
    expect(r.rate).toBe(20); expect(r.regularHours).toBe(80); expect(r.regular).toBe(1600); expect(r.vacation).toBe(48);
    expect(r.gross).toBe(1648); expect(r.net).toBe(1350.09);
  });
  it("repairs a misread hours figure from amount ÷ rate", () => {
    const r = parseStub(T06);
    expect([r.payPeriodStart, r.payPeriodEnd]).toEqual(["2026-10-05", "2026-10-18"]);
    expect(r.rate).toBe(20); expect(r.regularHours).toBe(72); expect(r.regular).toBe(1440);
    expect(r.publicHoliday).toBe(0); expect(r.vacation).toBe(57.6); expect(r.net).toBe(1227.09);
  });
});

describe("premium and overtime rate columns", () => {
  it("does not read a 1.5x rate column as the amount paid", () => {
    const r = parseStub(`Employee Employee ID Pay period Hourly rate
Aaliyah N. Brooks E4149 10/05/2026 - 10/18/2026 20.00
Regular 72 20.00 1,440.00 28,512.00
Stat Holiday 8 20.00 166.40 3,294.72
Stat Premium 8 30.00 0.00 0.00
Overtime 6 30.00 180.00 900.00
Vacation Pay 64.26 1,272.35`);
    expect(r.publicHoliday).toBe(166.4);
    expect(r.publicHolidayPremium).toBe(0);
    expect(r.overtime).toBe(180);
    expect(r.overtimeHours).toBe(6);
  });
});
