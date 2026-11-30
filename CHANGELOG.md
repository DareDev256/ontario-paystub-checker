# Changelog

## Unreleased (2026-11-25)
- Hosting is Cloudflare Pages (since 2026-11-19). `npm run deploy` builds and deploys a staged copy; headers live in web/public/_headers.
- CSP no longer allows static.cloudflareinsights.com or cloudflareinsights.com (Web Analytics was switched off for this site on 2026-11-21). Checked live: header clean, "Sent from this page" reads 0 bytes on / and /clock, no CSP errors.
- The service worker /clock-sw.js now asks for no-cache, as vercel.json always did.
- The old origin ontario-paystub-checker.vercel.app answers 301 to ontariopaystubchecker.ca with the same path and query.
- scripts/queued-live-e2e.sh runs both live browser tests once the Mac is free (load5 under 9, memory free 30 % or more).

## 0.3.0 (2026-11-16)
- Work clock at /clock: tap I'm starting, Break, Done. While the page is open it warns 30 minutes before a limit and flags it when passed: eating periods (ESA s.20(1)), 11 hours off in each day (s.18(1), counted over the 24 hours from each shift's start), 8 hours between shifts (s.18(3)), 24 hours off each work week or 48 in two (s.18(4)), the three hour rule (s.21.2) and overtime after 44 hours (s.22).
- Six new rules in the pack (rule set 2026.11.16.1), each quoted word for word from the saved e-Laws text, with the jobs that have different hours rules (O. Reg. 285/01 ss.2, 4 and 8). A test fails if any quote stops matching the source.
- Refuses rather than guesses: unanswered coverage asks first, job exemptions switch off only the rules they touch, the weekly rule waits for the neighbouring weeks, a damaged saved log is kept aside, never overwritten.
- The log stays in the browser on the device (Save a copy and Open a saved copy for moving it). Sent counter stays at 0 bytes. Offline copy of the clock page through a service worker scoped to /clock.
- Payday: "Fill from my work clock" fills the paystub check's weekly hours for the exact work weeks shown.
- 41 clock tests; mutation check 46/46 (17 new); browser test scripts/clock-e2e.mjs (fake clock: live warning, every rule broken on purpose shows red, handoff, 0 bytes).

## 0.2.0 (2026-11-15)
- Two gauntlet rounds (fresh UX critic, legal accuracy audit, refuter); every legal finding re-verified against the statute text before fixing. Rule set 2026.11.15.4.
- Law corrections: s.13(5) deductions (cash shortage, lost or stolen property, conditional on others' access), tips (s.14.2 to s.14.4), licensed-truck 60-hour threshold, s.22(9) and s.25(2) mixed duties, s.27(2) and s.28 worked holidays, s.29 holidays on a non-working day, seasonal hospitality (O. Reg. 285/01 s.9(1)(j)).
- No false all-clear: nothing pre-answered; undone checks never show $0.00; banned deductions checked before statutory ones; wage increase inside a pay period flagged; invalid hours and negative numbers refused.
- Information-only wording throughout; the copied receipt matches the screen.
- Inline calculators on the landing pages run the same engine.
- 27/27 mutations caught; 92 tests; e2e 30/30 on the live site.

## 0.1.0 (2026-11-15)
- First beta, live at ontario-paystub-checker.vercel.app (noindex).
- Engine: Ontario ESA checks as rules-as-code with a refusal contract; rule pack 2026.11.15.2 verified against e-Laws, ontario.ca and canada.ca (2026 and 2027 CPP/EI).
- On-device photo reading (tesseract.js, two passes), 330/335 fields on the corpus images.
- Independent 30-case corpus; mutation check 15/15; end to end 30/30 on the live site.
- MCP server; four search landing pages; How it works and privacy pages generated from the rule pack.
