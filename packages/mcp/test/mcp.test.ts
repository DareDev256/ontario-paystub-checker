// Real MCP round trip: spawn the built server over stdio, list tools, and check corpus cases through it.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { execSync } from "node:child_process";

const root = resolve(__dirname, "../../..");
const server = resolve(root, "packages/mcp/dist/server.js");
let client: Client;

beforeAll(async () => {
  execSync("npm run build -w packages/mcp", { cwd: root, stdio: "pipe" });
  expect(existsSync(server)).toBe(true);
  client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({ command: "node", args: [server] }));
}, 60000);
afterAll(async () => { await client?.close(); });

describe("MCP server", () => {
  it("lists the three tools", async () => {
    const t = await client.listTools();
    expect(t.tools.map((x) => x.name).sort()).toEqual(["check_ontario_paystub", "ontario_esa_rules", "ontario_public_holidays"]);
  });
  it("finds the unpaid overtime in corpus case 02 with the section cited", async () => {
    const c = JSON.parse(readFileSync(resolve(root, "corpus/cases/02-overtime-one-week.json"), "utf8")).input;
    const r: any = await client.callTool({ name: "check_ontario_paystub", arguments: {
      payPeriodStart: c.payPeriod.start, payPeriodEnd: c.payPeriod.end, hourlyRate: c.rates.regularHourly, regularHours: c.hours.regular,
      hoursEachWeek: c.hours.weekly, regularPay: c.earnings.regular, overtimePay: c.earnings.overtime, vacationPay: c.earnings.vacation,
      vacationPaidEachCheque: c.vacationPaidEachCheque, yearsWithEmployer: c.employment.yearsOfService, isEmployee: true,
    } });
    expect(r.structuredContent.totalDifference).toBeCloseTo(60, 2);
    expect(r.content[0].text).toMatch(/ESA s\.22\(1\)/);
  });
  it("refuses a federally regulated employer", async () => {
    const r: any = await client.callTool({ name: "check_ontario_paystub", arguments: { payPeriodStart: "2026-11-02", payPeriodEnd: "2026-11-15", federallyRegulatedEmployer: true } });
    expect(r.structuredContent.refused).toBe(true);
  });
  it("returns verified rules with sources", async () => {
    const r: any = await client.callTool({ name: "ontario_esa_rules", arguments: {} });
    expect(r.structuredContent.rules.overtime.source_url).toMatch(/^https:\/\/www\.ontario\.ca/);
    expect(r.structuredContent.staleToday.stale).toBe(false);
  });
  it("lists 2026 holidays with Thanksgiving on Oct 12", async () => {
    const r: any = await client.callTool({ name: "ontario_public_holidays", arguments: { year: 2026 } });
    expect(r.content[0].text).toMatch(/2026-10-12 Thanksgiving Day/);
  });
});
