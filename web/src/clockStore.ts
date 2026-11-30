import { parseLog, emptyLog, type ClockLog } from "../../packages/engine/src/index";

/** The work clock's log lives only in this browser's storage on this device. */
export const CLOCK_KEY = "opc.clock.v1";

export interface Loaded { log: ClockLog; problem?: "unreadable" | "no-storage" }

export function loadClock(): Loaded {
  let raw: string | null;
  try {
    raw = localStorage.getItem(CLOCK_KEY);
  } catch {
    return { log: emptyLog(), problem: "no-storage" };
  }
  if (!raw) return { log: emptyLog() };
  try {
    const l = parseLog(JSON.parse(raw));
    if (l) return { log: l };
  } catch { /* fall through */ }
  // Never overwrite a log we cannot read: keep a copy beside it first.
  try { localStorage.setItem(`${CLOCK_KEY}.unreadable.${Date.now()}`, raw); } catch { /* nothing more to do */ }
  return { log: emptyLog(), problem: "unreadable" };
}

export function saveClock(log: ClockLog): boolean {
  try {
    localStorage.setItem(CLOCK_KEY, JSON.stringify(log));
    return true;
  } catch {
    return false;
  }
}

/** Ask the browser to keep this site's storage (no prompt on most browsers; ignored where unsupported). */
export function askToKeep(): void {
  try { void navigator.storage?.persist?.(); } catch { /* unsupported */ }
}
