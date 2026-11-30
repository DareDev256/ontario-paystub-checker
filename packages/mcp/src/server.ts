/**
 * MCP server: lets an AI assistant check an Ontario paystub with tested rules instead of answering from memory.
 * Every result names the section of the Employment Standards Act, shows its working, and refuses rather than guesses.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { checkPaystub, ontarioRules, receiptText, ontarioPublicHolidays, staleness, type StubInput } from "../../engine/src/index";

const money = z.number().nonnegative().nullable().optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const yn = z.boolean().nullable().optional();

const input = {
  payPeriodStart: date.describe("First day of the pay period"),
  payPeriodEnd: date.describe("Last day of the pay period"),
  payDate: date.optional(),
  payFrequency: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]).optional(),
  hourlyRate: money.describe("Regular hourly rate in dollars"),
  regularHours: z.number().nonnegative().nullable().optional().describe("Regular (non-overtime) hours this period"),
  hoursEachWeek: z.array(z.number().nonnegative()).optional().describe("Hours worked in each work week of the period. Needed for overtime, which Ontario counts week by week."),
  regularPay: money, overtimePay: money, publicHolidayPay: money, publicHolidayPremiumPay: money, vacationPay: money,
  otherEarnings: z.array(z.object({ label: z.string(), amount: z.number(), isWage: z.boolean().optional() })).optional(),
  gross: money, net: money,
  deductions: z.array(z.object({ label: z.string(), amount: z.number() })).optional(),
  vacationPaidEachCheque: yn.describe("true if vacation pay is paid on each cheque, false if saved up"),
  yearsWithEmployer: z.number().nonnegative().nullable().optional(),
  isEmployee: yn.describe("false for a true independent contractor (the ESA does not apply)"),
  federallyRegulatedEmployer: yn.describe("true for banks, airlines, post offices, radio/TV, interprovincial railways (the ESA does not apply)"),
  unionized: yn,
  exemption: z.string().optional().describe(`Overtime/ESA exemption id, one of: ${ontarioRules.rules.overtime_exemptions.roles.map((r) => r.id).join(", ")}`),
  overtimeIndustry: z.string().optional().describe(`Industry with its own overtime threshold, one of: ${(ontarioRules.rules.overtime.special_thresholds ?? []).map((r) => `${r.id} (${r.threshold} h)`).join(", ")}`),
  student: yn, homeworker: yn, overtimeAveragingAgreement: yn, overtimeTimeOffInLieu: yn,
  publicHolidays: z.record(date, z.object({
    worked: yn, hoursWorked: z.number().nullable().optional(), substituteDay: yn,
    prior4WeeksRegularWages: money, prior4WeeksVacationPay: money, missedAdjacentShiftWithoutCause: yn,
  })).optional().describe("Facts per public holiday (YYYY-MM-DD) that falls in the period"),
  statementShows: z.record(z.string(), z.boolean()).optional().describe("Which required wage statement items the stub shows: pay_period, wage_rate, gross, deductions_itemized, net, vacation_pay"),
};

export function toStubInput(a: z.infer<z.ZodObject<typeof input>>): StubInput {
  const ph: StubInput["publicHolidays"] = {};
  for (const [d, h] of Object.entries(a.publicHolidays ?? {})) {
    ph[d] = { worked: h.worked ?? null, hoursWorked: h.hoursWorked ?? null, substituteDay: h.substituteDay ?? null, prior4WeeksWages: h.prior4WeeksRegularWages ?? null, prior4WeeksVacationPay: h.prior4WeeksVacationPay ?? null, missedAdjacentDayWithoutCause: h.missedAdjacentShiftWithoutCause ?? null };
  }
  return {
    province: "ON",
    isEmployee: a.isEmployee ?? null,
    employer: { federallyRegulated: a.federallyRegulatedEmployer ?? null, unionized: a.unionized ?? null },
    role: { exemptions: a.exemption ? [a.exemption] : [], student: a.student ?? null, homeworker: a.homeworker ?? null, overtimeAveraging: a.overtimeAveragingAgreement ?? null, overtimeTimeOffInLieu: a.overtimeTimeOffInLieu ?? null, overtimeIndustry: a.overtimeIndustry ?? null },
    employment: { yearsOfService: a.yearsWithEmployer ?? null },
    payPeriod: { start: a.payPeriodStart, end: a.payPeriodEnd, payDate: a.payDate ?? null, frequency: a.payFrequency ?? null },
    rates: { regularHourly: a.hourlyRate ?? null },
    hours: { regular: a.regularHours ?? null, weekly: a.hoursEachWeek ?? null },
    earnings: { regular: a.regularPay ?? null, overtime: a.overtimePay ?? null, publicHoliday: a.publicHolidayPay ?? null, publicHolidayPremium: a.publicHolidayPremiumPay ?? null, vacation: a.vacationPay ?? null, other: a.otherEarnings },
    gross: a.gross ?? null, net: a.net ?? null, deductions: a.deductions ?? [],
    vacationPaidEachCheque: a.vacationPaidEachCheque ?? null,
    publicHolidays: ph,
    statementHas: a.statementShows,
  };
}

const server = new McpServer({ name: "ontario-paystub-checker", version: "0.1.0" });

server.registerTool("check_ontario_paystub", {
  title: "Check an Ontario paystub against the Employment Standards Act",
  description: "Checks minimum wage, overtime (week by week), public holiday pay, vacation pay, required wage statement items, deductions, CPP/EI and the stub's own arithmetic against Ontario's ESA. Returns each finding with the ESA section, the working, and the dollar difference. Refuses for federally regulated employers, contractors, other provinces, or stale rules. Information, not legal advice: relay the section and the working, and do not tell the person they are owed money.",
  inputSchema: input,
  annotations: { readOnlyHint: true, openWorldHint: false },
}, async (args) => {
  const stub = toStubInput(args as any);
  const result = checkPaystub(stub, ontarioRules);
  return {
    content: [{ type: "text", text: receiptText(stub, result) }],
    structuredContent: result as unknown as Record<string, unknown>,
  };
});

server.registerTool("ontario_esa_rules", {
  title: "The Ontario ESA rules this checker applies",
  description: "Returns every rule with its section, a quote of the law, the source URL and the date it was last verified, plus whether any rule is stale today.",
  inputSchema: {},
  annotations: { readOnlyHint: true, openWorldHint: false },
}, async () => {
  const today = new Date().toISOString().slice(0, 10);
  const s = staleness(ontarioRules, today);
  const body = { version: ontarioRules.version, verifiedOn: ontarioRules.verified_on, reviewBy: ontarioRules.review_by, staleToday: s, rules: ontarioRules.rules };
  return { content: [{ type: "text", text: JSON.stringify(body, null, 2) }], structuredContent: body as unknown as Record<string, unknown> };
});

server.registerTool("ontario_public_holidays", {
  title: "Ontario public holidays for a year",
  description: "The nine Ontario public holidays under the ESA for a given year, with dates.",
  inputSchema: { year: z.number().int().min(2000).max(2100) },
  annotations: { readOnlyHint: true, openWorldHint: false },
}, async ({ year }) => {
  const list = ontarioPublicHolidays(year);
  return { content: [{ type: "text", text: list.map((h) => `${h.date} ${h.name}`).join("\n") }], structuredContent: { year, holidays: list } };
});

await server.connect(new StdioServerTransport());
