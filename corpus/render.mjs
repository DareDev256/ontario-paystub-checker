const { chromium } = await import(process.env.PW ?? "playwright");
import fs from "node:fs"; import path from "node:path";
const dir = path.resolve(import.meta.dirname);
const b = await chromium.launch({ channel: "chrome", headless: true });
const pg = await b.newPage({ viewport: { width: 900, height: 1000 }, deviceScaleFactor: 2 });
for (const f of fs.readdirSync(dir + "/render").filter((x) => x.endsWith(".html")).sort()) {
  await pg.goto("file://" + dir + "/render/" + f);
  await pg.screenshot({ path: dir + "/images/" + f.replace(".html", ".png"), fullPage: true });
}
await b.close(); console.log("rendered");
