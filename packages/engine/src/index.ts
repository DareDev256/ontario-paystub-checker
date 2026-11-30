export * from "./types.js";
export * from "./rules.js";
export * from "./money.js";
export * from "./holidays.js";
export * from "./checks.js";
export * from "./check.js";
export * from "./receipt.js";
export * from "./clock.js";
import pack from "./rules/on-esa.json" with { type: "json" };
import type { RulePack } from "./rules.js";
/** The bundled Ontario ESA rule pack. */
export const ontarioRules = pack as unknown as RulePack;
