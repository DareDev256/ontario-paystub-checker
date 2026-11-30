import { createWorker, type Worker } from "tesseract.js";
import { parseStub, missingKeys, mergeRead, type ReadFields } from "./parse";

/** Reads a photo on this device. Every file the reader needs is served from this site; the photo itself never leaves the browser. */
let worker: Promise<Worker> | null = null;

function getWorker(onProgress: (p: number, label: string) => void) {
  if (!worker) {
    worker = createWorker("eng", 1, {
      workerPath: "/tesseract/worker.min.js",
      corePath: "/tesseract/",
      langPath: "/tesseract/",
      gzip: true,
      workerBlobURL: false,
      logger: (m: { status: string; progress: number }) => {
        const label = m.status.startsWith("recognizing") ? "Reading your paystub" : "Loading the reader";
        onProgress(m.progress ?? 0, label);
      },
    });
  }
  return worker;
}

/** Downscale very large photos so phones stay responsive; keep enough detail for small print. */
async function prepare(file: File): Promise<Blob | File> {
  try {
    const bmp = await createImageBitmap(file);
    const max = 2400;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1) return file;
    const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return await c.convertToBlob({ type: "image/png" });
  } catch {
    return file;
  }
}

/**
 * Two passes: the default page layout first; if two or more key fields are missing (small type in a
 * bordered table defeats it), a second pass that reads the page as columns fills only the gaps.
 * Measured on the 30-stub corpus: see corpus/ocr-eval*.json.
 */
export async function readStub(file: File, onProgress: (p: number, label: string) => void): Promise<ReadFields> {
  const w = await getWorker(onProgress);
  const img = await prepare(file);
  await w.setParameters({ tessedit_pageseg_mode: "6" as any, preserve_interword_spaces: "0" });
  const first = parseStub((await w.recognize(img)).data.text);
  if (missingKeys(first) < 2) return first;
  onProgress(0, "Taking a second look");
  await w.setParameters({ tessedit_pageseg_mode: "4" as any, preserve_interword_spaces: "1" });
  const second = parseStub((await w.recognize(img)).data.text);
  await w.setParameters({ tessedit_pageseg_mode: "6" as any, preserve_interword_spaces: "0" });
  return mergeRead(first, second);
}
