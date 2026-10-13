#!/usr/bin/env node
/* Demo 截图自检工具(仅开发用,不属于产品代码)
   用法: node shoot.mjs [page] [scene] [out] [width] [height]
   默认遍历全部页面的全部场景到 shots/ */
import { chromium } from "playwright";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PAGES = {
  "index":        [1420, 2400, []],
  "iphone":       [430, 900, null],
  "galaxy":       [430, 900, null],
  "matepad":      [900, 760, null],
  "desktop":      [1280, 900, null],
  "ipad":         [1000, 840, null],
  "android-pad":  [980, 800, null],
  "watch-s9":     [380, 500, null],
  "watch8":       [380, 440, null],
  "gt3":          [380, 440, null],
  "tab5":         [740, 560, null],
  "round":        [420, 480, null],
  "boox":         [580, 820, null],
  "oasis":        [500, 740, null],
  "scribe":       [720, 1000, null],
  "q10":          [620, 760, null],
};

async function main() {
  const [pageArg, sceneArg, outArg] = process.argv.slice(2).filter((a) => a !== "--embed");
  const embed = process.argv.includes("--embed");
  const browser = await chromium.launch();
  const outDir = path.join(__dirname, embed ? "shots-clean" : "shots");
  fs.mkdirSync(outDir, { recursive: true });

  const names = pageArg ? [pageArg] : Object.keys(PAGES);
  for (const name of names) {
    const conf = PAGES[name];
    if (!conf) { console.error("未知页面 " + name); continue; }
    const [w, h, scenes] = conf;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    let sceneList = scenes;
    if (sceneList === null) {
      await page.goto(`file://${path.join(__dirname, name + ".html")}`);
      sceneList = await page.evaluate(() => (window.OCTO_SCENES || []).map(s => s.id));
    }
    if (embed && sceneList.length === 0) sceneList = [""];
    for (const sc of sceneList) {
      if (sceneArg && sc !== sceneArg) continue;
      const url = `file://${path.join(__dirname, name + ".html")}${embed ? "?embed=1" : ""}#${sc}`;
      await page.goto(url, { waitUntil: "networkidle" });
      await page.waitForTimeout(450);
      const out = outArg || path.join(outDir, `${name}-${sc}.png`);
      await page.screenshot({ path: out });
      console.log("✓", path.relative(process.cwd(), out));
    }
    await ctx.close();
  }
  await browser.close();
}
main().catch(e => { console.error(e); process.exit(1); });
