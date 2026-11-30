import { createWorker } from "tesseract.js";
const root = process.cwd();
const w = await createWorker("eng", 1, { langPath: root + "/web/public/tesseract", gzip: true, cachePath: root + "/node_modules/.cache/tess" });
for (const n of process.argv.slice(2)) { const { data } = await w.recognize(root + `/corpus/images/${n}.png`); console.log(`===== ${n}\n` + data.text); }
await w.terminate();
