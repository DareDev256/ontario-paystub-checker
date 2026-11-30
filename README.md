# Ontario Paystub Checker

A free tool that checks an Ontario paystub against the *Employment Standards Act, 2000* and shows the section of the law beside every line. Take a photo of your stub; it is read on your phone and never uploaded.

Live (beta, not yet indexed): https://ontariopaystubchecker.ca

## What it checks
Minimum wage · overtime, counted week by week · public holiday pay (the four-week formula divided by 20, plus premium pay) · vacation pay (4% or 6%) · what a wage statement must show · deductions the ESA does not allow (including dine-and-dash) · CPP and EI · the stub's own arithmetic.

It gives information about the law, not legal advice. It refuses rather than guesses: it does not check federally regulated employers, independent contractors, other provinces, or a rule whose facts the stub cannot show.

## Work clock
At `/clock`: tap I'm starting, Break and Done. While the page is open it speaks up when an hours rule applies: eating periods (ESA s.20(1)), 11 hours off in each day (s.18(1)), 8 hours between shifts (s.18(3)), 24 hours off each work week or 48 in two (s.18(4)), the three hour rule (s.21.2) and overtime after 44 hours (s.22). The log stays in the browser on the phone, and on payday the paystub check fills its weekly hours from it. Engine: `packages/engine/src/clock.ts`; browser test: `node scripts/clock-e2e.mjs <url> /clock`.

## How it stays right
- **Rules as data** (`packages/engine/src/rules/on-esa.json`): every rule has its section, a quote of the law, the source URL and the date it was verified. An unverified rule switches its check off. A passed review date stops the tool. A scheduled change (the yearly minimum wage, new CPP/EI rates) switches off the rules it touches until they are re-verified.
- **Law snapshots** in `docs/sources/` (e-Laws, current to 2026-11-11) are what the rules were checked against.
- **An independent corpus** (`corpus/`): 30 synthetic paystubs whose expected answers were worked out from the law by a separate agent that never saw the engine, rendered as images in six layouts.
- **Tests**: `npm test` (engine, real rule pack, the corpus, the parser on real reader output, the MCP server over stdio).
- **Mutation check**: `npm run mutation` breaks each rule and guard on purpose and confirms the tests go red (46 of 46, 2026-11-28).
- **Reader accuracy**: `OCR_EVAL=1 OCR_TWO_PASS=1 npx vitest run web/src/ocr/ocr-eval.test.ts` (330 of 335 fields on the corpus images, 2026-11-15).
- **End to end**: `node scripts/e2e.mjs <url>` uploads each corpus image to the real site, answers the questions, and compares the receipt with the independent answer (30 of 30 on the live site, 0 bytes sent, 2026-11-28).
- **Fresh critics**: two rounds of independent UX and legal-accuracy critics, plus a refuter, against GOV.UK's holiday calculator, JustFix and Ontario's own tools (`docs/gates/site.md`).
- **Rule watch**: a scheduled job reads ontario.ca and canada.ca twice a month and alerts when a published value differs from the pack.

## Packages
- `packages/engine` (`ontario-employment-standards`): the rules engine and rule pack.
- `packages/mcp` (`ontario-paystub-checker-mcp`): an MCP server so AI assistants can call the tested rules (`check_ontario_paystub`, `ontario_esa_rules`, `ontario_public_holidays`) instead of answering from memory.
- `web`: the phone-first site. `scripts/gen-pages.mjs` and `scripts/gen-landing.mjs` generate the static pages from the rule pack at build.

## Build
```
npm install
npm test
npm run build          # engine, then web (vendors the reader, generates pages)
```

## Privacy
No accounts, no analytics, no data sent. The page counts every byte it tries to send, and its Content-Security-Policy blocks connections to any other site.
