#!/usr/bin/env node
/* 为 index.html 总览墙生成静态预览图(仅开发用)。
   用法: PLAYWRIGHT_BROWSERS_PATH=../../../.playwright-browsers node gen-previews.mjs
   输出: assets/previews/<page>.png (2x) */
import { chromium } from "playwright";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/* 与 index.html 中卡片的 iframe 配置一一对应 */
const PREVIEWS = [
  ["iphone", "today", 380, 740],
  ["galaxy", "today", 380, 740],
  ["matepad", "overview", 840, 600],
  ["desktop", "overview", 1200, 760],
  ["ipad", "inbox", 940, 680],
  ["android-pad", "desk", 920, 640],
  ["watch-s9", "glance", 320, 384],
  ["watch8", "glance", 320, 320],
  ["gt3", "overview", 320, 320],
  ["tab5", "desk", 680, 440],
  ["round", "glance", 360, 360],
  ["boox", "overview", 520, 693],
  ["oasis", "lock", 440, 616],
  ["scribe", "overview", 660, 880],
  ["q10", "usage", 560, 616],
];

const outDir = path.join(__dirname, "assets", "previews");
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
for (const [page, scene, w, h] of PREVIEWS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.goto(`file://${path.join(__dirname, page + ".html")}?embed=1#${scene}`, { waitUntil: "networkidle" });
  await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(outDir, `${page}.png`) });
  console.log("✓", `assets/previews/${page}.png`);
  await ctx.close();
}
await browser.close();
