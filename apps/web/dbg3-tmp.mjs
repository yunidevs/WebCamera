import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
page.on('websocket', ws => {
  console.log('WS OPEN:', ws.url());
  ws.on('close', () => console.log('WS CLOSE:', ws.url()));
  ws.on('socketerror', e => console.log('WS ERR:', e));
});
page.on('console', m => { const t=m.text(); if (/socket|match|error/i.test(t)) console.log('CON:', t.slice(0,180)); });
await page.goto('http://localhost:3100/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
await page.getByRole('button', { name: /email|Iniciar sesión con email/i }).first().click();
await page.locator('input[type="email"]').fill('alice@vynk.dev');
await page.locator('input[type="password"]').fill('demo1234');
await page.locator('button[type="submit"]').click();
await page.waitForTimeout(6000);
console.log('url:', page.url());
await page.waitForTimeout(8000); // stay on /social to let socket connect
await browser.close();
