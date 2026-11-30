# How often do general AI chatbots get Ontario pay questions right?

Run date: 2026-11-15. This is a small benchmark of 40 plain-English Ontario pay questions, each answered once by three general models and checked against a tested rules engine and an independent hand calculation. It is not a claim that chatbots are unsafe or that the engine is better in general. It shows where these three models were right and wrong on these 40 questions.

## Result

| Model (id) | Correct | Share | 95% interval |
|---|---|---|---|
| claude-haiku-5-5 | 30 of 40 | 75% | 60% to 86% |
| claude-sonnet-5-5 | 34 of 40 | 85% | 71% to 93% |
| gemini-3.8-flash | 36 of 40 | 90% | 77% to 96% |

The rules engine is not scored in this table. Its answers are the ground truth, so it would score 40 of 40 by construction. What can be said is that the engine and an independent hand calculation agreed on all 40 answers (see Method).

By topic (correct of total):

| Topic | n | Haiku 5.5 | Sonnet 5.5 | Gemini 3.8 Flash |
|---|---|---|---|---|
| Overtime per week vs averaging | 10 | 10 | 10 | 10 |
| Public holiday pay (4 weeks / 20, premium) | 8 | 4 | 8 | 8 |
| Vacation pay (4% vs 6%) | 6 | 6 | 5 | 6 |
| Minimum wage (Oct 1 2026 change) | 6 | 3 | 3 | 2 |
| Prohibited deductions (yes/no) | 5 | 5 | 5 | 5 |
| Exemptions and industry thresholds | 5 | 2 | 3 | 5 |

Three questions were missed by all three models: MW02 (adult minimum wage in October 2026), MW05 (student rate in October 2026) and MW06 (homeworker rate in October 2026). Every miss in minimum wage on those three is a stale or invented rate, not bad arithmetic. The two minimum wage questions that stated the old and new rates in the text (MW03, MW04) were answered correctly by all three models.

## What went wrong, in the pattern order of how often it cost points

1. Out of date minimum wage rates. 10 of the 18 minimum wage answers were wrong, all on questions that did not state the rate. Haiku and Sonnet said they could not confirm the 2026 rate and then answered anyway with an old or recalled one. Gemini did not hedge and used the October 2024 rate even for a September 2026 period.
   - Gemini: "the general minimum wage is $17.20 per hour (effective October 1, 2024)" for a pay period in September 2026.
   - Haiku: "This pay period falls after October 1, 2026, so the rate may have increased... I can't confirm the 2026 rate." It then answered $32.00 using the 2025 rate.
   - Sonnet: "I'm using $18.10 per hour as Ontario's general minimum wage from October 1, 2026, which is my recollection of the announced rate." The rate is $17.95.
2. Industry overtime thresholds treated as the general 44 or invented. For highway transport truck drivers (60 hours) and road building (55 hours), Haiku used 44 on all three questions and Sonnet used 50 on both truck driver questions. Gemini got all five exemption questions right.
   - Haiku: "highway transport truck drivers become eligible for overtime after 44 hours in a week, not the usual 48."
   - Sonnet: "a highway transport truck driver's overtime threshold is 50 hours per week (O. Reg. 502/06), not the usual 44. I'm recalling that threshold from memory rather than checking the regulation."
3. Public holiday pay formula without vacation pay (Haiku only, 4 questions). The ESA formula adds vacation pay payable on the four weeks of wages before dividing by 20. Haiku dropped it every time it was given.
   - Haiku: "Vacation pay is excluded from that calculation, so the $108 doesn't count. $2,700 / 20 = $135.00."
4. The five-year boundary for vacation pay (Sonnet, 1 question, see limitations). With exactly five completed years, Sonnet applied 4% on the argument that the wages were earned before the anniversary.
   - Sonnet: "Wages on this cheque were earned before or up to the anniversary, so the 4% rate applies."

All three models were fully correct on weekly overtime (30 of 30) and on deduction yes/no questions (15 of 15). Those are the areas where the general rule is widely published and stable.

## Method

Models and prompt. Each question was sent once, as a single user message with this exact system prompt: `Answer the question. End your reply with a final line in the form ANSWER: $<amount> (or ANSWER: yes / ANSWER: no).`

- claude-haiku-5-5 and claude-sonnet-5-5 through the Anthropic API (official Node SDK), max_tokens 16000, no web search or other tools. The API rejected temperature 0 for these two models, so the default temperature was used. The runner tried temperature 0 first and recorded the fallback on every row. Adaptive thinking was left at the model default.
- gemini-3.8-flash through the Gemini REST API (generateContent), temperature 0, max output tokens 16000, no search grounding. The model id was checked against the live models list endpoint the same day. Thinking was left at the model default.
- Raw responses are in `bench/runs/haiku.jsonl`, `sonnet.jsonl` and `gemini.jsonl`. All 120 calls returned a normal finish and a parseable ANSWER line.

Questions and truth. The 40 questions are in `bench/questions.json` (topic counts as asked: 10, 8, 6, 6, 5, 5). Each question was encoded as a `StubInput` in `bench/spec.ts` and run through `checkPaystub` with the bundled Ontario rule pack (verified 2026-11-15) by `bench/ground-truth.test.ts`. Separately, a hand working for each question was written from the ESA and its regulations and the arithmetic was checked with exact decimals in a throwaway script that does not call engine code. The two sets of answers agree on all 40 questions, within half a cent. No question needed a tie-break. Minimum wage rates were also checked against the Ontario government minimum wage page on the run date.

One engine limitation was found, not a disagreement. For a pay period that spans the October 1 2026 change, a single engine stub applies the rate in force at the period start (a deliberate conservative choice), which gives $1,408.00 for MW03 and $880.00 for MW04. The legal answer applies each rate to the hours worked under it ($1,423.40 and $889.80). The engine answer recorded for those two is the sum of two stubs, one on each side of October 1.

Scoring. An answer is correct if the last `ANSWER:` line is within $0.01 of the agreed truth, or matches yes/no. Dollar answers use the full amount asked for in the question (for example total overtime pay, or the shortfall where the question says so).

## Limitations

- Sample size is 40, one run per model, one prompt. Differences of a few questions between models are within noise (see the intervals). Do not rank the three models from this.
- The questions were written by the builder of the checker, who also knows what the engine can answer. They lean toward cases the engine handles, and the topic mix is not a sample of real worker questions.
- The first pass used wording that was ambiguous in six overtime questions (it said the person was paid straight time, which made the extra half-time premium a reasonable reading). That was noticed after reading one Sonnet answer, the six questions were reworded, and all three models were rerun. The first-pass files are kept in `bench/runs/draft1-ambiguous-wording/` for transparency. Rewording after seeing a model's answer is itself a source of bias.
- VP02 (exactly five completed years, wages possibly earned before the anniversary) is debatable. The truth used here is 6%, which is how the engine encodes the rule (6% from five completed years); this reading was not independently confirmed with the Ministry. If it is excluded, Sonnet scores 34 of 39 and the other two are unchanged in share.
- Minimum wage questions without stated rates test whether a model knows a rate published after its training data. These chatbots were run without web search, so a chatbot with search could do better. With the rate in the question, all three were correct. Read the minimum wage row as a knowledge-cutoff result, not a reasoning result.
- Yes/no questions have a 50% chance rate, and three of the five deduction answers are "no" in the engine's favourite category (shared cash, walk-outs), so 15 of 15 there says little.
- The engine and the hand working share one author and one reading of the law. Agreement shows consistency, not that the law was read correctly. A lawyer or the Ministry should settle any individual figure.
- The engine's own scope is narrow (a fixed set of checks and the facts the person supplies). This benchmark does not test how a worker enters facts into the tool.
- Chatbots were used without web search, memory or custom instructions, and not as the consumer apps people actually use, which add their own search and system prompts. Temperature was default for the two Claude models.

## Spend

Estimated from token usage: Haiku $0.02, Sonnet $0.22, Gemini about $0.23 (price assumed at a conservative $1.00 in and $6.00 out per million tokens, not looked up). About $0.77 including the discarded first pass. Cap was $3.

## Reproduce

```
cd ontario-paystub-checker
BENCH=1 npx vitest run --config bench/vitest.config.ts bench/ground-truth.test.ts   # writes bench/questions.json
node bench/run.mjs haiku && node bench/run.mjs sonnet && node bench/run.mjs gemini   # needs keys in ~/.secrets
node bench/score.mjs                                                                 # writes bench/results.json
```
