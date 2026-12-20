import { chromium } from "@playwright/test";
const base = "http://localhost:3100";
const sizes = [320, 375, 390, 430, 768, 1024, 1366, 1440];
const browser = await chromium.launch();
for (const w of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const h1 = await page.evaluate(() => document.querySelector("h1")?.textContent?.trim());
  console.log(`w=${w} overflowX=${overflow}px h1="${h1}" errors=${errors.length}`, errors.slice(0,2));
  await page.close();
}
// login
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errs = [];
page.on("pageerror", (e) => errs.push(String(e)));
await page.goto(base + "/login", { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
const hasGoogle = await page.evaluate(() => !!document.querySelector("iframe[src*='accounts.google'], div"));
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
console.log("login overflowX=", overflow, "errors=", errs.length, errs.slice(0,2));
await browser.close();
