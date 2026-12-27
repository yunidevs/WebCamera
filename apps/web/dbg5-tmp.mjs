import { chromium } from '@playwright/test';
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'] });
async function loginCtx(email) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto('http://localhost:3100/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: /email|Iniciar sesión con email/i }).first().click();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill('demo1234');
  await page.locator('button[type="submit"]').click();
  await page.waitForTimeout(4000);
  return { ctx, page };
}
const a = await loginCtx('alice@vynk.dev');
const b = await loginCtx('nina@vynk.dev');
await a.page.goto('http://localhost:3100/social/match', { waitUntil: 'domcontentloaded' });
await b.page.goto('http://localhost:3100/social/match', { waitUntil: 'domcontentloaded' });
for (let i=0;i<20;i++) { await a.page.waitForTimeout(2000); if (a.page.url().includes('/call/') && b.page.url().includes('/call/')) break; }
await a.page.waitForTimeout(6000);
const state1 = await a.page.evaluate(() => {
  const btn = document.querySelector('button[aria-label="Chat"]');
  const wrap = btn?.closest('div.z-20, div[class*="z-20"]') ?? btn?.parentElement?.parentElement;
  return { wrapClass: wrap?.className?.slice(0,120), visible: wrap?.className?.includes('opacity-100') };
});
console.log('before click:', JSON.stringify(state1));
await a.page.mouse.click(195, 420);
await a.page.waitForTimeout(600);
const state2 = await a.page.evaluate(() => {
  const btn = document.querySelector('button[aria-label="Chat"]');
  const wrap = btn?.parentElement?.parentElement;
  const r = btn.getBoundingClientRect();
  const top = document.elementFromPoint(r.x+r.width/2, r.y+r.height/2);
  return { wrapClass: wrap?.className?.slice(0,120), topEl: top?.tagName+'.'+String(top?.className).slice(0,50) };
});
console.log('after click:', JSON.stringify(state2));
await browser.close();
