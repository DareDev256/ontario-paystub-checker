// Copies the on-device reader (tesseract.js worker, WebAssembly core, English data) from node_modules into
// web/public/tesseract at build time, so the site serves every reader file itself and the repo holds no binaries.
import { copyFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const nm = resolve(root, "node_modules");
const out = resolve(root, "web/public/tesseract");
mkdirSync(out, { recursive: true });
const files = [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
];
for (const [from, to] of files) copyFileSync(resolve(nm, from), resolve(out, to));
console.log(`vendor-reader: copied ${files.length} reader files`);
// Stable font paths for the static (non-app) pages.
const fonts = resolve(root, "web/public/fonts");
mkdirSync(fonts, { recursive: true });
for (const f of ["public-sans/files/public-sans-latin-800-normal.woff2", "atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-400-normal.woff2", "atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-700-normal.woff2", "ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2"]) {
  copyFileSync(resolve(nm, "@fontsource", f), resolve(fonts, f.split("/").pop()));
}
