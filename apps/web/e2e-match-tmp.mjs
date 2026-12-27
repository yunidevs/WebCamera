import { chromium } from '@playwright/test';
const browser = await chromium.launch();
async function loginCtx(email) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(`[${email}] PAGEERR:`, String(e).slice(0,200)));
  await page.goto('http://localhost:3100/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: /email|Iniciar sesión con email/i }).first().click();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill('demo1234');
  await page.locator('button[type="submit"]').click();
  await page.waitForTimeout(4000);
  console.log(`[${email}] post-login:`, page.url());
  return { ctx, page };
}
const a = await loginCtx('alice@vynk.dev');
const b = await loginCtx('nina@vynk.dev');
// both go to match
await a.page.goto('http://localhost:3100/social/match', { waitUntil: 'domcontentloaded' });
await b.page.goto('http://localhost:3100/social/match', { waitUntil: 'domcontentloaded' });
// wait for auto-match (up to 30s)
for (let i=0;i<15;i++) {
  await a.page.waitForTimeout(2000);
  const ua = a.page.url(), ub = b.page.url();
  if (ua.includes('/social/call/') || ub.includes('/social/call/')) { console.log('MATCHED! a:',ua,'b:',ub); break; }
  if (i===14) console.log('NO MATCH. a:',ua,'b:',ub, '| a text:', (await a.page.locator('body').innerText()).slice(0,200));
}
await browser.close();
