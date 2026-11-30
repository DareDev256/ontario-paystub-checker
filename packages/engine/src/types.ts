/** A money amount in dollars as entered or read from the stub. The engine converts to integer cents internally. */
export type Dollars = number;

export type ISODate = string; // YYYY-MM-DD

export interface LineItem {
  label: string;
  amount: Dollars;
}

/** What the person (or the on-device reader, confirmed by the person) says is on the stub, plus a few facts a stub cannot show. */
export interface StubInput {
  province: "ON" | string;
  /** The person confirmed they are an employee (not an independent contractor). */
  isEmployee?: boolean | null;
  employer?: {
    /** Banks, airlines, telecom, interprovincial trucking etc. fall under the Canada Labour Code, not the ESA. */
    federallyRegulated?: boolean | null;
    /** Covered by a collective agreement. */
    unionized?: boolean | null;
  };
  role?: {
    /** Overtime exemption ids from the rule pack (e.g. "manager_supervisor", "it_professional"). */
    exemptions?: string[];
    student?: boolean | null;
    homeworker?: boolean | null;
    /** Written averaging agreement for overtime. */
    overtimeAveraging?: boolean | null;
    /** Agreed to take paid time off (1.5 h per overtime hour) instead of overtime pay. */
    overtimeTimeOffInLieu?: boolean | null;
    /** Industry with its own prescribed overtime threshold (rule pack overtime.special_thresholds id). */
    overtimeIndustry?: string | null;
    /** Paid any commission, piece rate or production bonus (changes how minimum wage is worked out; not checked). */
    commissionOrPiece?: boolean | null;
  };
  employment?: {
    /** Completed years of employment with this employer. Decides 4% or 6% vacation pay. */
    yearsOfService?: number | null;
  };
  payPeriod: { start: ISODate; end: ISODate; payDate?: ISODate | null; frequency?: "weekly" | "biweekly" | "semimonthly" | "monthly" | null };
  rates?: { regularHourly?: Dollars | null };
  hours?: {
    regular?: number | null;
    overtime?: number | null;
    /** Hours worked in each work week of this pay period (fill each full week). Needed for overtime: ESA overtime is weekly. */
    weekly?: number[] | null;
    /** How many work weeks end in this pay period; when given, weekly must have exactly this many entries. */
    expectedWeeks?: number | null;
  };
  earnings: {
    regular?: Dollars | null;
    overtime?: Dollars | null;
    publicHoliday?: Dollars | null;
    publicHolidayPremium?: Dollars | null;
    vacation?: Dollars | null;
    /** Other earnings lines. isWage=false for tips, expense refunds, etc. */
    other?: (LineItem & { isWage?: boolean })[];
  };
  /** Gross as printed on the stub. */
  gross?: Dollars | null;
  deductions?: LineItem[];
  /** Net as printed on the stub. */
  net?: Dollars | null;
  /** true = vacation pay is paid on each cheque; false = it is saved up (accrued). */
  vacationPaidEachCheque?: boolean | null;
  /** Per public holiday (keyed by YYYY-MM-DD) that falls in the pay period. */
  publicHolidays?: Record<ISODate, PublicHolidayFacts>;
  /** Which required wage-statement items are printed on the stub (true = present, false = absent, missing key = unknown). */
  statementHas?: Record<string, boolean>;
}

export interface PublicHolidayFacts {
  /** Would the holiday ordinarily have been a working day for you? (ESA s.26 vs s.29) */
  ordinarilyWorkingDay?: boolean | null;
  worked?: boolean | null;
  hoursWorked?: number | null;
  /** Took (or was given) a substitute paid day off. If worked: instead of public holiday pay + premium. If not worked (holiday on a non-working day): instead of public holiday pay. */
  substituteDay?: boolean | null;
  /** Regular wages earned in the 4 work weeks before the holiday's work week. */
  prior4WeeksWages?: Dollars | null;
  /** Vacation pay payable on those wages. */
  prior4WeeksVacationPay?: Dollars | null;
  /** Missed the last scheduled day before or first scheduled day after without reasonable cause. */
  missedAdjacentDayWithoutCause?: boolean | null;
}

export type FindingStatus =
  /** Matches the rule. */
  | "ok"
  /** The stub shows less than the rule sets; difference is the gap. */
  | "short"
  /** A required item is absent from the stub. */
  | "missing"
  /** Worth checking; no number claimed. */
  | "flag"
  /** The check needs facts the stub does not show. */
  | "needs_info"
  /** The check does not apply or cannot be answered safely. */
  | "refused";

export interface Finding {
  id: string;
  title: string;
  status: FindingStatus;
  /** What the stub shows, dollars. */
  shown?: Dollars | null;
  /** What the rule sets, dollars. */
  required?: Dollars | null;
  /** required - shown when status is "short", dollars. */
  difference?: Dollars | null;
  /** Information wording: "This stub shows ... The ESA sets ... " Never advice. */
  text: string;
  /** Working shown so anyone can redo it. */
  working?: string[];
  section: string;
  sourceUrl: string;
  /** Facts needed when status is needs_info. */
  needs?: string[];
}

export interface CheckResult {
  /** The whole check was refused before any rule ran. */
  refused: boolean;
  refusalReason?: string;
  findings: Finding[];
  /** Sum of "short" differences, dollars. */
  totalDifference: Dollars;
  rules: { pack: string; version: string; verifiedOn: ISODate; reviewBy: ISODate };
  notes: string[];
}
