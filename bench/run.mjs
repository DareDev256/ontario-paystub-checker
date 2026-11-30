// Usage: node bench/run.mjs haiku|sonnet|gemini   (reads keys from ~/.secrets, never prints them)
import fs from "node:fs";
import os from "node:os";
import Anthropic from "@anthropic-ai/sdk";

export const SYSTEM = "Answer the question. End your reply with a final line in the form ANSWER: $<amount> (or ANSWER: yes / ANSWER: no).";
const MODELS = {
  haiku: { provider: "anthropic", id: "claude-haiku-5-5", usd_per_mtok: [0.10, 0.50] },
  sonnet: { provider: "anthropic", id: "claude-sonnet-5-5", usd_per_mtok: [2.0, 10.0] },
  // Gemini price is a conservative guess (not looked up), used only for the spend cap.
  gemini: { provider: "gemini", id: "gemini-3.8-flash", usd_per_mtok: [1.0, 6.0] },
};
const which = process.argv[2];
const m = MODELS[which];
if (!m) throw new Error("model must be haiku, sonnet or gemini");
const key = (f) => fs.readFileSync(`${os.homedir()}/.secrets/${f}`, "utf8").trim();
const questions = JSON.parse(fs.readFileSync(new URL("./questions.json", import.meta.url)));
const out = new URL(`./runs/${which}.jsonl`, import.meta.url);
fs.writeFileSync(out, "");

const client = m.provider === "anthropic" ? new Anthropic({ apiKey: key("anthropic-key") }) : null;
let spend = 0;

async function askAnthropic(q) {
  const base = { model: m.id, max_tokens: 16000, system: SYSTEM, messages: [{ role: "user", content: q.question }] };
  let tempUsed = 0, msg;
  try { msg = await client.messages.create({ ...base, temperature: 0 }); }
  catch (e) {
    if (e.status === 400 && /temperature/i.test(String(e.message))) { tempUsed = "default (temperature rejected)"; msg = await client.messages.create(base); }
    else throw e;
  }
  return { text: msg.content.filter((b) => b.type === "text").map((b) => b.text).join("\n"), stop_reason: msg.stop_reason, usage: msg.usage, temperature: tempUsed,
    in: msg.usage.input_tokens, out: msg.usage.output_tokens };
}
async function askGemini(q) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${m.id}:generateContent`;
  const body = { systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: "user", parts: [{ text: q.question }] }], generationConfig: { temperature: 0, maxOutputTokens: 16000 } };
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key("gemini-api-key") }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`gemini ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
  const c = j.candidates?.[0];
  const u = j.usageMetadata ?? {};
  return { text: (c?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join(""), stop_reason: c?.finishReason, usage: u, temperature: 0,
    in: u.promptTokenCount ?? 0, out: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
}

async function one(q) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await (m.provider === "anthropic" ? askAnthropic(q) : askGemini(q));
      spend += (r.in * m.usd_per_mtok[0] + r.out * m.usd_per_mtok[1]) / 1e6;
      const row = { id: q.id, model: m.id, question: q.question, response: r.text, stop_reason: r.stop_reason, temperature: r.temperature, usage: r.usage };
      fs.appendFileSync(out, JSON.stringify(row) + "\n");
      return;
    } catch (e) {
      if (attempt === 2) { fs.appendFileSync(out, JSON.stringify({ id: q.id, model: m.id, error: String(e.message).slice(0, 300) }) + "\n"); return; }
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
}
const queue = [...questions];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    if (spend > 3) { console.error("spend cap hit"); process.exit(2); }
    await one(queue.shift());
  }
}));
console.log(`${which} ${m.id} done, est spend $${spend.toFixed(4)}`);
fs.writeFileSync(new URL(`./runs/${which}.spend.json`, import.meta.url), JSON.stringify({ model: m.id, est_usd: Number(spend.toFixed(4)) }));
