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
// inspect stacking at chat button position
const info = await a.page.evaluate(() => {
  const btn = document.querySelector('button[aria-label="Chat"]');
  if (!btn) return { err: 'no chat btn' };
  const r = btn.getBoundingClientRect();
  const cx = r.x + r.width/2, cy = r.y + r.height/2;
  const top = document.elementFromPoint(cx, cy);
  const chain = [];
  let el = btn;
  while (el && chain.length < 6) { chain.push(`${el.tagName}.${String(el.className).slice(0,80)}`); el = el.parentElement; }
  return { rect: {x:r.x,y:r.y,w:r.width,h:r.height}, cx, cy,
    topEl: top ? `${top.tagName}.${String(top.className).slice(0,80)}` : null,
    chain };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
