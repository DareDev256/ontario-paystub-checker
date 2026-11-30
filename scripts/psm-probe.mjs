import { createWorker } from "tesseract.js";
const root = process.cwd();
const w = await createWorker("eng", 1, { langPath: root + "/web/public/tesseract", gzip: true, cachePath: root + "/node_modules/.cache/tess" });
for (const psm of ["3", "4", "6", "11"]) {
  await w.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: "1" });
  const { data } = await w.recognize(root + "/corpus/images/05.png");
  const t = data.text;
  console.log(`--- PSM ${psm}: has 'Regular' ${/regular/i.test(t)}, has 'CPP' ${/cpp/i.test(t)}, chars ${t.length}`);
  if (psm === "6") console.log(t.slice(0, 900));
}
await w.terminate();
