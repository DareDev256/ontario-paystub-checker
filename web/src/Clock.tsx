import { useEffect, useMemo, useRef, useState } from "react";
import {
  checkClock, ontarioRules, startShift, startBreak, endBreak, endShift, workMs, breaksOf, localDate, zonedTime, addDays, dur, parseLog, newId,
  CLOCK_TITLES, type ClockLog, type ClockShift, type ClockFinding, type ClockSettings, type HoursExemptionsRule,
} from "../../packages/engine/src/index";
import { NetChip } from "./NetChip";
import { loadClock, saveClock, askToKeep } from "./clockStore";

const TZ = "America/Toronto";
const R = ontarioRules.rules;
const EX = (R.hours_exemptions as HoursExemptionsRule | undefined)?.roles ?? [];
const IND = R.overtime.special_thresholds ?? [];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const T = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const D = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
const HM = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const tm = (ms: number) => T.format(new Date(ms));
const dy = (ms: number) => D.format(new Date(ms));
const hhmm = (ms: number) => HM.format(new Date(ms));
const isoDay = (s: string) => new Date(s + "T12:00:00Z");
const niceIso = (s: string) => new Intl.DateTimeFormat("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(isoDay(s));
const money = (n: number) => `$${n.toFixed(2)}`;
/** "4:35" for the big timer. */
const hm = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60_000)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
const STAMP: Record<string, string> = { flag: "CHECK", soon: "SOON", note: "PAYDAY", needs_info: "QUESTION", refused: "NOT CHECKED" };

type YN = boolean | null | undefined;
function YesNo({ value, onChange, name, yes = "Yes", no = "No", unsure }: { value: YN; onChange: (v: boolean | null) => void; name: string; yes?: string; no?: string; unsure?: string }) {
  const opts: [string, boolean | null][] = [[yes, true], [no, false], ...(unsure ? [[unsure, null] as [string, null]] : [])];
  return (
    <div className="choice" role="radiogroup" aria-label={name}>
      {opts.map(([label, v]) => {
        const on = value === v && !(v === null && value === undefined);
        return <label key={label} className={on ? "on" : ""}><input type="radio" name={name} checked={on} onChange={() => onChange(v)} />{label}</label>;
      })}
    </div>
  );
}

interface Draft { id: string; date: string; from: string; to: string; breaks: { from: string; to: string }[]; open: boolean }

function toDraft(s: ClockShift, now: number): Draft {
  return {
    id: s.id, date: localDate(s.start, TZ), from: hhmm(s.start), to: s.end === null ? "" : hhmm(s.end), open: s.end === null,
    breaks: breaksOf(s, now).map(([a, b]) => ({ from: hhmm(a), to: s.breaks.some((x) => x.end === null) && b >= now ? "" : hhmm(b) })),
  };
}

/** Turns a draft back into a shift. Times are Ontario wall-clock; a time earlier than the start is the next day. */
function fromDraft(d: Draft, base: ClockShift | undefined, others: ClockShift[]): { shift?: ClockShift; error?: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !/^\d{2}:\d{2}$/.test(d.from)) return { error: "Choose the date and the start time." };
  const start = zonedTime(d.date, d.from, TZ);
  const after = (t: string, from: number) => { let x = zonedTime(d.date, t, TZ); if (x < from) x = zonedTime(addDays(d.date, 1), t, TZ); return x; };
  let end: number | null = null;
  if (d.to) {
    end = after(d.to, start);
    if (end <= start) end = zonedTime(addDays(d.date, 1), d.to, TZ);
  } else if (!d.open) return { error: "Choose the end time." };
  if (end !== null && end - start > 24 * 3_600_000) return { error: "A shift here can be at most 24 hours." };
  if (start > Date.now() + 60_000) return { error: "That start time is in the future." };
  const breaks: { start: number; end: number | null }[] = [];
  for (const b of d.breaks) {
    if (!b.from) continue;
    const bs = after(b.from, start);
    const be = b.to ? after(b.to, bs) : null;
    if (be === null && !d.open) return { error: "Each break needs an end time." };
    if ((end !== null && (bs >= end || (be !== null && be > end))) || (be !== null && be <= bs)) return { error: `The break at ${b.from} is not inside the shift.` };
    breaks.push({ start: bs, end: be });
  }
  const s: ClockShift = { ...(base ?? { id: d.id, sentHomeEarly: null, onCallCalledIn: null, beyondControl: null }), id: d.id, start, end, breaks };
  const myEnd = end ?? Date.now();
  const clash = others.find((o) => o.id !== s.id && o.start < myEnd && (o.end ?? Date.now()) > start);
  if (clash) return { error: `This overlaps your shift on ${dy(clash.start)} at ${tm(clash.start)}.` };
  return { shift: s };
}

function notify(f: ClockFinding) {
  try { navigator.vibrate?.([180, 90, 180]); } catch { /* not on iPhone */ }
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const body = f.text;
    navigator.serviceWorker?.getRegistration("/clock").then((r) => {
      if (r) r.showNotification(f.title, { body, tag: f.id, icon: "/clock-192.png" });
      else new Notification(f.title, { body, tag: f.id });
    }).catch(() => { /* ignore */ });
  } catch { /* ignore */ }
}

export default function Clock() {
  const first = useMemo(() => loadClock(), []);
  const [log, setLogState] = useState<ClockLog>(first.log);
  const [problem, setProblem] = useState(first.problem);
  const [now, setNow] = useState(() => Date.now());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftErr, setDraftErr] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(first.log.settings.employee == null);
  const [buzz, setBuzz] = useState<NotificationPermission | "unsupported">(() => (typeof Notification === "undefined" ? "unsupported" : Notification.permission));
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);

  const setLog = (l: ClockLog) => {
    setLogState(l);
    if (!saveClock(l)) setProblem("no-storage");
  };

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const iv = window.setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    askToKeep();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/clock-sw.js", { scope: "/clock" }).then(() => navigator.serviceWorker.ready).then(() => {
        // Keep this page's own files so it opens with no signal.
        const own = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => { try { return new URL(u).origin === location.origin; } catch { return false; } });
        return caches.open("clock-v1").then((c) => c.addAll([location.pathname, ...own]));
      }).catch(() => { /* offline copy is a bonus */ });
    }
    return () => { window.clearInterval(iv); document.removeEventListener("visibilitychange", tick); window.removeEventListener("focus", tick); };
  }, []);

  const result = useMemo(() => checkClock(log, ontarioRules, { now }), [log, now]);
  const live = result.live;
  const liveAlerts = result.findings.filter((f) => f.live && (f.status === "soon" || f.status === "flag" || f.status === "note"));
  const history = result.findings.filter((f) => !f.live && f.status !== "needs_info" && !(f.status === "refused" && f.id.endsWith(":gate") && log.settings.employee == null));
  const questions = result.findings.filter((f) => f.status === "needs_info" && f.rule === "three_hour" && f.shiftId);
  const gateQs = result.findings.filter((f) => f.status === "needs_info" && f.id.endsWith(":gate"));

  // Speak up once per new alert.
  useEffect(() => {
    const ids = liveAlerts.filter((f) => f.status !== "note").map((f) => f.id);
    if (seen.current === null) { seen.current = new Set(ids); return; }
    const added = ids.filter((id) => !seen.current!.has(id));
    added.forEach((id) => { seen.current!.add(id); const f = liveAlerts.find((x) => x.id === id); if (f) notify(f); });
    if (added.length) setFresh(added);
  }, [liveAlerts.map((f) => f.id).join()]);

  const open = log.shifts.find((s) => s.end === null);
  const shifts = [...log.shifts].sort((a, b) => b.start - a.start);
  const st = log.settings;
  const set = (p: Partial<ClockSettings>) => setLog({ ...log, settings: { ...st, ...p } });
  const setShift = (id: string, p: Partial<ClockShift>) => setLog({ ...log, shifts: log.shifts.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  const act = (f: (l: ClockLog, t: number) => ClockLog) => { const t = Date.now(); setNow(t); setLog(f(log, t)); };

  const week = live.week;
  const weekH = live.weekMs / 3_600_000;
  const thr = live.threshold;
  const forgot = open && now - open.start > 16 * 3_600_000;
  const lastClosed = shifts.find((s) => s.end !== null);

  function saveDraft() {
    if (!draft) return;
    const base = log.shifts.find((s) => s.id === draft.id);
    const r = fromDraft(draft, base, log.shifts);
    if (r.error || !r.shift) { setDraftErr(r.error ?? "Check the times."); return; }
    const exists = !!base;
    const next = exists ? log.shifts.map((s) => (s.id === r.shift!.id ? r.shift! : s)) : [...log.shifts, r.shift];
    const since = Math.min(st.since ?? r.shift.start, r.shift.start);
    setLog({ ...log, settings: { ...st, since }, shifts: next });
    setDraft(null); setDraftErr("");
  }

  function download() {
    const blob = new Blob([JSON.stringify(log, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `work-clock-${localDate(Date.now(), TZ)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function openCopy(file: File | undefined) {
    if (!file) return;
    try {
      const l = parseLog(JSON.parse(await file.text()));
      if (!l) { setDraftErr("That file is not a work clock copy."); return; }
      setLog(l); setProblem(undefined);
    } catch { setDraftErr("That file could not be read."); }
  }
  async function askBuzz() {
    if (typeof Notification === "undefined") return;
    try { setBuzz(await Notification.requestPermission()); } catch { /* ignore */ }
  }

  const shiftRow = (s: ClockShift) => {
              const brk = breaksOf(s, now).reduce((n, [a, b]) => n + (b - a), 0);
              const marks = result.findings.filter((f) => f.shiftId === s.id && (f.status === "flag" || f.status === "needs_info"));
              return (
                <li key={s.id} className={marks.some((m) => m.status === "flag") ? "ck-has-flag" : ""}>
                  <div className="ck-li-main">
                    <b>{dy(s.start)}</b>
                    <span className="mono">{tm(s.start)} to {s.end === null ? "now" : `${tm(s.end)}${localDate(s.end, TZ) !== localDate(s.start, TZ) ? " (next day)" : ""}`}</span>
                    <span className="small">{dur(workMs(s, now))} worked{brk > 0 ? ` · breaks ${dur(brk)}` : ""}{marks.length ? ` · ${marks.map((m) => CLOCK_TITLES[m.rule].toLowerCase()).join(", ")}` : ""}</span>
                  </div>
                  <div className="ck-li-acts">
                    <button type="button" className="ghost small-btn" onClick={() => { setDraftErr(""); setDraft(toDraft(s, now)); window.scrollTo({ top: 0 }); }}>Fix</button>
                    {s.end !== null && (confirm === s.id
                      ? <button type="button" className="small-btn ck-del" onClick={() => { setLog({ ...log, shifts: log.shifts.filter((x) => x.id !== s.id) }); setConfirm(null); }}>Delete it</button>
                      : <button type="button" className="ghost small-btn" onClick={() => setConfirm(s.id)}>Delete</button>)}
                  </div>
                  {s.end !== null && workMs(s, now) < 3 * 3_600_000 && s.sentHomeEarly != null && (
                    <div className="ck-li-q small">Sent home early: {s.sentHomeEarly ? "yes" : "no"} · <button type="button" className="linkish" onClick={() => setShift(s.id, { sentHomeEarly: null, beyondControl: null })}>change</button></div>
                  )}
                </li>
              );
            };

  const stateLine = live.state === "working" ? `On shift since ${tm(open!.start)}` : live.state === "break" ? `On break since ${tm(open!.breaks.find((b) => b.end === null)!.start)}` : lastClosed ? `Off · last shift ended ${dy(lastClosed.end!)} ${tm(lastClosed.end!)}` : "Off";

  return (
    <div className="page ck">
      <header className="bar">
        <div className="brand"><span className="word">Work clock</span><span className="beta">Beta</span></div>
        <NetChip><p>Your shifts are kept in this browser's storage on this device and are never sent anywhere. Save a copy below to keep it somewhere else.</p></NetChip>
      </header>

      <main>
        {problem === "no-storage" && <p className="ck-banner ck-flag" role="alert">This browser is not letting the page keep anything (private browsing does this). Taps still work, but they will be gone when you close it.</p>}
        {problem === "unreadable" && <p className="ck-banner ck-flag" role="alert">The log saved on this device could not be read. A copy of it was kept untouched, and this is a new empty log.</p>}

        <section className={`ck-hero ck-${live.state}`} aria-live="polite">
          <p className="ck-state mono">{stateLine}</p>
          {live.state === "off" ? (
            <>
              <h1 className="ck-h1">Tap when you start. It speaks up when an Ontario rule applies.</h1>
              <button type="button" className="ck-go" onClick={() => act(startShift)}>I'm starting</button>
            </>
          ) : (
            <>
              <p className="ck-timer mono" aria-label={`On shift ${dur(live.shiftMs)}`}>{hm(live.shiftMs)}<span className="ck-unit">on shift</span></p>
              <p className="ck-sub">{live.state === "break" ? <>On break <b className="mono">{dur(live.breakMs)}</b></> : <>Working in a row <b className="mono">{dur(live.runMs)}</b></>} · worked this shift <b className="mono">{dur(live.workMs)}</b></p>
              <div className="ck-btns">
                {live.state === "working"
                  ? <button type="button" className="ck-mid" onClick={() => act(startBreak)}>Break</button>
                  : <button type="button" className="ck-mid" onClick={() => act(endBreak)}>Back to work</button>}
                <button type="button" className="ck-done" onClick={() => act(endShift)}>Done</button>
              </div>
            </>
          )}
          <div className="ck-week">
            <div className="ck-week-row"><span>This week{week ? ` (${niceIso(week.from)} to ${niceIso(week.to)})` : ""}</span><b className="mono">{dur(live.weekMs)}</b></div>
            <div className="ck-meter" role="img" aria-label={`${dur(live.weekMs)} of ${thr} hours before overtime`}>
              <i style={{ width: `${(Math.min(weekH, thr) / (thr * 1.25)) * 100}%` }} />
              {weekH > thr && <i className="ck-over" style={{ width: `${(Math.min(weekH - thr, thr * 0.25) / (thr * 1.25)) * 100}%` }} />}
              <b className="ck-tick" style={{ left: "80%" }} aria-hidden="true" />
            </div>
            <p className="small">Overtime starts after {thr} hours in a work week ({R.overtime.section}).</p>
          </div>
        </section>

        {forgot && <p className="ck-banner ck-soon" role="alert">On shift for {dur(now - open!.start)}. If you forgot to tap Done, <button type="button" className="linkish" onClick={() => setDraft(toDraft(open!, now))}>fix the end time</button>.</p>}

        {liveAlerts.length > 0 && (
          <section className="ck-alerts" aria-label="Right now">
            {liveAlerts.map((f) => (
              <article key={f.id} className={`ck-alert ck-${f.status}${fresh.includes(f.id) ? " ck-new" : ""}`}>
                <div className="ck-alert-head"><span className={`stamp ck-stamp-${f.status}`}>{STAMP[f.status]}</span><h2>{f.title}</h2><em className="ck-sec">{f.section}</em></div>
                <p>{f.text}</p>
              </article>
            ))}
          </section>
        )}

        {(showSettings || gateQs.length > 0) && (
          <section className="ck-card" aria-label="About your job">
            <h2>{st.employee == null ? "Two questions so it checks the right rules" : "About your job"}</h2>
            <div className="q"><span>Do you work as an employee for an employer in Ontario? <small className="hint">Not a contractor. Not a federally regulated job like a bank, airline, telecom or interprovincial trucking.</small></span><YesNo name="employee" value={st.employee} onChange={(v) => set({ employee: v })} unsure="Not sure" /></div>
            <div className="q"><span>Is your job one of these? <small className="hint">Some jobs have different hours rules.</small></span>
              <select id="ck-role" value={st.role ?? ""} onChange={(e) => set({ role: e.target.value || null })}><option value="">None of these</option>{EX.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></div>
            <div className="q"><span>Which day does your work week start? <small className="hint">If your employer never set one, the law uses Sunday.</small></span>
              <select id="ck-week" value={st.weekStartsOn ?? 0} onChange={(e) => set({ weekStartsOn: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>
            <div className="q"><span>Do you usually work more than 3 hours a day?</span><YesNo name="over3" value={st.usuallyOver3h} onChange={(v) => set({ usuallyOver3h: v })} /></div>
            <div className="q"><span>Your hourly rate, if you want amounts shown <small className="hint">Optional. It stays on this phone.</small></span><input id="ck-rate" inputMode="decimal" placeholder="20.00" value={st.rate ?? ""} onChange={(e) => { const n = Number(e.target.value.replace(/[$,\s]/g, "")); set({ rate: e.target.value.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : n }); }} /></div>
            <details className="ck-more"><summary>Less common</summary>
              <div className="q"><span>My industry has its own overtime threshold</span><select id="ck-ind" value={st.overtimeIndustry ?? ""} onChange={(e) => set({ overtimeIndustry: e.target.value || null })}><option value="">No ({R.overtime.threshold_hours} hours)</option>{IND.map((r) => <option key={r.id} value={r.id}>{r.label} ({r.threshold} h)</option>)}</select></div>
              <label className="tick"><input type="checkbox" checked={!!st.averaging} onChange={(e) => set({ averaging: e.target.checked })} />I signed an agreement to average overtime over several weeks</label>
            </details>
            {st.employee != null && <button type="button" className="ghost" onClick={() => setShowSettings(false)}>Done</button>}
          </section>
        )}
        {!showSettings && gateQs.length === 0 && <p className="small"><button type="button" className="linkish" onClick={() => setShowSettings(true)}>About your job</button> · {st.employee === false ? "rules not checked" : `${EX.find((r) => r.id === st.role)?.label ?? "no special rules"} · week starts ${DAYS[st.weekStartsOn ?? 0]}`}</p>}

        {result.refused && <p className="ck-banner ck-refused">{result.reason}</p>}

        {(history.length > 0 || questions.length > 0) && (
          <section className="ck-log" aria-label="What your log shows">
            <h2>What your log shows</h2>
            <ul className="rlines">
              {questions.map((f) => {
                const s = log.shifts.find((x) => x.id === f.shiftId)!;
                return (
                  <li key={f.id} className="rline ck-q">
                    <div className="rmargin">{f.section}</div>
                    <div className="rbody">
                      <div className="rhead"><span className="stamp st-needs_info">QUESTION</span><h3>{f.title} on {dy(s.start)}</h3></div>
                      <p>Were you told to come in, then sent home before 3 hours while you could have stayed?</p>
                      <YesNo name={`sh${s.id}`} value={s.sentHomeEarly} onChange={(v) => setShift(s.id, { sentHomeEarly: v })} />
                    </div>
                  </li>
                );
              })}
              {history.slice(0, 6).map((f) => (
                <li key={f.id} className={`rline ck-line ck-${f.status}`}>
                  <div className="rmargin">{f.section}</div>
                  <div className="rbody">
                    <div className="rhead"><span className={`stamp ck-stamp-${f.status}`}>{STAMP[f.status]}</span><h3>{f.id.endsWith(":gate") ? CLOCK_TITLES[f.rule] : f.title}</h3>{f.amount ? <mark className="gap">{money(f.amount)}</mark> : null}</div>
                    <p>{f.text}</p>
                    {f.rule === "three_hour" && f.shiftId && f.status === "flag" && (() => { const s = log.shifts.find((x) => x.id === f.shiftId)!; return <div className="q"><span>Was it because of fire, a power failure, a storm or something like it?</span><YesNo name={`bc${s.id}`} value={s.beyondControl} onChange={(v) => setShift(s.id, { beyondControl: v })} /></div>; })()}
                  </div>
                </li>
              ))}
            </ul>
            {history.length > 6 && (
              <details className="ck-more"><summary>{history.length - 6} more from earlier</summary>
                <ul className="rlines">
              {history.slice(6).map((f) => (
                <li key={f.id} className={`rline ck-line ck-${f.status}`}>
                  <div className="rmargin">{f.section}</div>
                  <div className="rbody">
                    <div className="rhead"><span className={`stamp ck-stamp-${f.status}`}>{STAMP[f.status]}</span><h3>{f.id.endsWith(":gate") ? CLOCK_TITLES[f.rule] : f.title}</h3>{f.amount ? <mark className="gap">{money(f.amount)}</mark> : null}</div>
                    <p>{f.text}</p>
                    {f.rule === "three_hour" && f.shiftId && f.status === "flag" && (() => { const s = log.shifts.find((x) => x.id === f.shiftId)!; return <div className="q"><span>Was it because of fire, a power failure, a storm or something like it?</span><YesNo name={`bc${s.id}`} value={s.beyondControl} onChange={(v) => setShift(s.id, { beyondControl: v })} /></div>; })()}
                  </div>
                </li>
              ))}
                </ul>
              </details>
            )}
            <p className="small">A log you keep yourself is your own notes. The Ministry of Labour decides how much weight it gives any record. Information, not legal advice.</p>
          </section>
        )}

        <section className="ck-shifts" aria-label="Your shifts">
          <div className="ck-row-head"><h2>Your shifts</h2><button type="button" className="ghost small-btn" onClick={() => { setDraftErr(""); setDraft({ id: newId(Date.now()), date: localDate(Date.now(), TZ), from: "09:00", to: "17:00", breaks: [], open: false }); }}>Add a shift you forgot</button></div>
          {draft && (
            <div className="ck-edit" role="group" aria-label="Edit shift">
              <div className="grid2">
                <label>Date<input id="ck-d" type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></label>
                <div className="grid2">
                  <label>Start<input id="ck-from" type="time" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>
                  <label>End{draft.open ? " (still on)" : ""}<input id="ck-to" type="time" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
                </div>
              </div>
              {draft.breaks.map((b, i) => (
                <div className="ck-brk" key={i}>
                  <label>Break from<input type="time" value={b.from} onChange={(e) => { const x = [...draft.breaks]; x[i] = { ...b, from: e.target.value }; setDraft({ ...draft, breaks: x }); }} /></label>
                  <label>to<input type="time" value={b.to} onChange={(e) => { const x = [...draft.breaks]; x[i] = { ...b, to: e.target.value }; setDraft({ ...draft, breaks: x }); }} /></label>
                  <button type="button" className="ghost small-btn" onClick={() => setDraft({ ...draft, breaks: draft.breaks.filter((_, k) => k !== i) })} aria-label="Remove this break">Remove</button>
                </div>
              ))}
              <p className="small">An end time earlier than the start is the next day.</p>
              <div className="actions">
                <button type="button" onClick={saveDraft}>Save shift</button>
                <button type="button" className="ghost" onClick={() => setDraft({ ...draft, breaks: [...draft.breaks, { from: "12:00", to: "12:30" }] })}>Add a break</button>
                <button type="button" className="ghost" onClick={() => { setDraft(null); setDraftErr(""); }}>Cancel</button>
              </div>
              {draftErr && <p className="hint err" role="alert">{draftErr}</p>}
            </div>
          )}
          {shifts.length === 0 && !draft && <p className="small">No shifts yet. Tap I'm starting when your next shift begins, or add one you already worked.</p>}
          <ul className="ck-list">{shifts.slice(0, 10).map(shiftRow)}</ul>
          {shifts.length > 10 && <details className="ck-more"><summary>{shifts.length - 10} older shifts</summary><ul className="ck-list">{shifts.slice(10, 400).map(shiftRow)}</ul></details>}
          {log.shifts.length > 0 && (
            <details className="ck-more"><summary>On call?</summary>
              <p className="small">The 11 hours off rule does not apply when you were on call and called in when you would not otherwise be working ({R.daily_rest?.exception_section}). Mark those shifts:</p>
              {shifts.slice(0, 14).map((s) => <label key={s.id} className="tick"><input type="checkbox" checked={!!s.onCallCalledIn} onChange={(e) => setShift(s.id, { onCallCalledIn: e.target.checked })} />{dy(s.start)} {tm(s.start)}</label>)}
            </details>
          )}
        </section>

        <details className="ck-more ck-rules"><summary>What it checks</summary>
          <ul className="rlines">
            {([
              ["eating_period", R.eating_period && `A ${R.eating_period.minutes} minute eating period so no one works more than ${R.eating_period.max_hours} hours in a row without one.`],
              ["daily_rest", R.daily_rest && `${R.daily_rest.hours} hours in a row off in each day. ${R.daily_rest.day_note}`],
              ["between_shifts", R.between_shifts && `${R.between_shifts.hours} hours off between shifts, unless the two shifts total ${R.between_shifts.combined_limit_hours} hours or less, or you agreed otherwise.`],
              ["weekly_rest", R.weekly_rest && `${R.weekly_rest.week_hours} hours in a row off each work week, or ${R.weekly_rest.two_week_hours} in every two work weeks.`],
              ["three_hour", R.three_hour && `Sent home before ${R.three_hour.hours} hours while available: pay for ${R.three_hour.hours} hours, if you regularly work more than ${R.three_hour.hours} a day.`],
              ["overtime", `Overtime after ${R.overtime.threshold_hours} hours in a work week, at ${R.overtime.multiplier} times your regular rate.`],
            ] as [keyof typeof CLOCK_TITLES, string | undefined][]).filter(([, t]) => t).map(([id, t]) => (
              <li key={id} className="rline"><div className="rmargin">{(R as any)[id]?.section}</div><div className="rbody"><h3>{CLOCK_TITLES[id]}</h3><p>{t}</p></div></li>
            ))}
          </ul>
          <p className="small">Each rule is quoted from the Employment Standards Act and O. Reg. 285/01 and was checked against the law's text on {R.daily_rest?.verified_on}. Some jobs have different rules; choose yours under About your job.</p>
        </details>

        <section className="ck-card ck-payday" aria-label="Payday">
          <h2>On payday</h2>
          <p>The paystub check reads your weekly hours from this log, so overtime is counted week by week.</p>
          <a className="btn primary" href="/">Check a paystub</a>
        </section>

        <section className="ck-keep" aria-label="Keep your log">
          <h2>Keep your log</h2>
          <p className="small">It lives in this browser on this device. On an iPhone, add this page to your Home Screen so it stays. Save a copy now and then.</p>
          <div className="actions">
            <button type="button" className="ghost" onClick={download}>Save a copy</button>
            <label className="btn ghost ck-file">Open a saved copy<input type="file" accept="application/json,.json" onChange={(e) => openCopy(e.target.files?.[0])} /></label>
            {buzz !== "unsupported" && buzz !== "granted" && <button type="button" className="ghost" onClick={askBuzz}>Let it buzz</button>}
            {buzz === "granted" && <span className="small">Buzz is on while this page is open.</span>}
          </div>
          <p className="small">It speaks up while this page is open. With the phone locked, a web page cannot reliably buzz at a set time.</p>
          {log.shifts.length > 0 && (confirm === "all"
            ? <button type="button" className="small-btn ck-del" onClick={() => { setLog({ v: 1, settings: st, shifts: [] }); setConfirm(null); }}>Erase every shift</button>
            : <button type="button" className="ghost small-btn" onClick={() => setConfirm("all")}>Erase my log</button>)}
        </section>
      </main>

      <footer className="foot small">
        <p>The work clock is part of the free Ontario Paystub Checker, made by James Dare in Toronto. It gives information about Ontario's Employment Standards Act, not legal advice. Hours rules checked against the law's text on {R.daily_rest?.verified_on}; the whole tool stops checking if they are not re-checked before {ontarioRules.review_by}.</p>
        <p className="footlinks"><a href="/">Paystub check</a><a href="/privacy.html">Privacy</a><a href="/how-it-works.html">How it works</a></p>
      </footer>
    </div>
  );
}
