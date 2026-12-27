import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
page.on('console', m => { const t=m.text(); if (/error|fail|socket|match/i.test(t)) console.log('CON:', t.slice(0,180)); });
page.on('pageerror', e => console.log('PAGEERR:', String(e).slice(0,250)));
page.on('response', r => { if (r.status()>=400) console.log('HTTP', r.status(), r.url().slice(0,120)); });

await page.goto('http://localhost:3100/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
await page.getByRole('button', { name: /email|Iniciar sesión con email/i }).first().click();
await page.locator('input[type="email"]').fill('alice@vynk.dev');
await page.locator('input[type="password"]').fill('demo1234');
await page.locator('button[type="submit"]').click();
await page.waitForTimeout(5000);
console.log('post-login:', page.url());

// socket status on /social
await page.goto('http://localhost:3100/social', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
const sock = await page.evaluate(() => {
  // find socket.io manager on window? not exposed — check via performance resources
  return performance.getEntriesByType('resource').filter(r=>r.name.includes('socket.io')).map(r=>r.name.slice(0,100));
});
console.log('socket.io requests:', sock);

// match page
await page.goto('http://localhost:3100/social/match', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(5000);
console.log('match url:', page.url());
console.log('match body:', (await page.locator('body').innerText()).slice(0,400));
await page.screenshot({ path: 'tmp-match.png' });
await browser.close();
