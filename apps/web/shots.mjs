import { chromium } from "@playwright/test";
import { mkdirSync } from "fs";
const base = "http://localhost:3100";
const out = "test-results/shots";
mkdirSync(out, { recursive: true });
const sizes = [
  [320, 700], [375, 812], [390, 844], [430, 932], [768, 1024], [1024, 768], [1366, 900], [1440, 900],
];
const browser = await chromium.launch();
for (const [w, h] of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/landing-${w}.png`, fullPage: false });
  await page.close();
}
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(base + "/login", { waitUntil: "networkidle" });
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/login-1440.png` });
await page.close();
const p2 = await browser.newPage({ viewport: { width: 390, height: 844 } });
await p2.goto(base + "/", { waitUntil: "networkidle" });
await p2.waitForTimeout(600);
await p2.screenshot({ path: `${out}/landing-390-full.png`, fullPage: true });
await p2.close();
const p3 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await p3.goto(base + "/", { waitUntil: "networkidle" });
await p3.waitForTimeout(600);
await p3.screenshot({ path: `${out}/landing-1440-full.png`, fullPage: true });
await p3.close();
await browser.close();
console.log("done");
