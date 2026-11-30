// node bench/score.mjs  -> writes bench/results.json (scores + per-question detail). RESULTS.md is written by hand from it.
import fs from "node:fs";
const qs = JSON.parse(fs.readFileSync(new URL("./questions.json", import.meta.url)));
const models = ["haiku", "sonnet", "gemini"];
function parse(text) {
  const t = (text ?? "").replace(/\*\*/g, "");
  const ms = [...t.matchAll(/ANSWER:\s*(?:US|CA|C)?\$?\s*(-?[\d,]*\.?\d+|yes|no)\b/gi)];
  if (!ms.length) return null;
  const v = ms[ms.length - 1][1].toLowerCase();
  return v === "yes" || v === "no" ? v : Number(v.replace(/,/g, ""));
}
const out = { generated: new Date().toISOString().slice(0, 10), n: qs.length, models: {}, per_question: [] };
const topics = [...new Set(qs.map((q) => q.topic))];
for (const m of models) {
  const rows = fs.readFileSync(new URL(`./runs/${m}.jsonl`, import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  const res = { model: rows.find((r) => r.model)?.model, correct: 0, no_parseable_answer: 0, errors: 0, by_topic: Object.fromEntries(topics.map((t) => [t, { correct: 0, n: 0 }])) };
  for (const q of qs) {
    const r = byId[q.id];
    const truth = q.hand_answer; // identical to engine_answer on all 40 (checked in questions.json agree flags)
    let got = null, ok = false;
    if (!r || r.error) res.errors++;
    else { got = parse(r.response); if (got === null) res.no_parseable_answer++; else ok = typeof truth === "number" ? typeof got === "number" && Math.abs(got - truth) <= 0.01 + 1e-9 : got === truth; }
    res.by_topic[q.topic].n++; if (ok) { res.correct++; res.by_topic[q.topic].correct++; }
    let pq = out.per_question.find((x) => x.id === q.id);
    if (!pq) out.per_question.push((pq = { id: q.id, topic: q.topic, truth, answers: {} }));
    pq.answers[m] = { got, correct: ok };
  }
  res.accuracy = Number((res.correct / qs.length).toFixed(3));
  const sp = new URL(`./runs/${m}.spend.json`, import.meta.url);
  res.est_spend_usd = fs.existsSync(sp) ? JSON.parse(fs.readFileSync(sp)).est_usd : null;
  out.models[m] = res;
}
out.all_models_wrong = out.per_question.filter((p) => models.every((m) => !p.answers[m].correct)).map((p) => p.id);
fs.writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
for (const m of models) console.log(m, out.models[m].model, `${out.models[m].correct}/${out.n}`, JSON.stringify(Object.fromEntries(Object.entries(out.models[m].by_topic).map(([k, v]) => [k, `${v.correct}/${v.n}`]))), "unparsed", out.models[m].no_parseable_answer, "err", out.models[m].errors);
console.log("all wrong:", out.all_models_wrong.join(","));
