import { chromium } from '@playwright/test';
const WEB = 'http://localhost:3000', API = 'http://localhost:4000/api/v1';
const browser = await chromium.launch();
let pass = 0, fail = 0;
const check = (name, cond, extra='') => { if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); } };

// ---------- 1. Anonymous: default Spanish, switch to English, persistence ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${WEB}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h2:has-text("Cómo funciona")', { timeout: 30000 });
  await page.waitForTimeout(2500); // hydration
  check('landing default ES', await page.locator('h2', { hasText: 'Cómo funciona' }).count() > 0);
  check('landing ES signin', await page.locator('text=Iniciar sesión').first().count() > 0);
  check('html lang es', await page.evaluate(() => document.documentElement.lang) === 'es');

  // switch via landing header select
  await page.locator('header select').selectOption('en');
  await page.waitForSelector('h2:has-text("How it works")', { timeout: 10000 });
  check('landing switches to EN instantly', await page.locator('h2', { hasText: 'How it works' }).count() > 0);
  check('landing EN signin', await page.locator('text=Sign in').first().count() > 0);
  check('html lang en', await page.evaluate(() => document.documentElement.lang) === 'en');
  check('localStorage saved', await page.evaluate(() => localStorage.getItem('promeethub-locale')) === 'en');

  // reload → persists
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h2:has-text("How it works")', { timeout: 15000 });
  check('EN survives reload', await page.locator('h2', { hasText: 'How it works' }).count() > 0);

  // simulate browser reopen: new context with same storageState
  const state = await ctx.storageState();
  await ctx.close();
  const ctx2 = await browser.newContext({ storageState: state, viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage();
  await p2.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await p2.waitForSelector('text=Welcome back', { timeout: 15000 });
  await p2.waitForTimeout(1500);
  check('login page EN after reopen', await p2.locator('text=Welcome back').count() > 0);
  check('login EN email-login btn', await p2.locator('button', { hasText: 'Sign in with email' }).count() > 0);

  // back to Spanish anonymously
  await p2.locator('main select').first().selectOption('es');
  await p2.waitForSelector('h1', { hasText: 'Qué bueno verte' }, { timeout: 10000 }).catch(()=>{});
  await p2.waitForTimeout(500);
  check('login back to ES', await p2.locator('h1', { hasText: 'Qué bueno verte' }).count() > 0);
  await ctx2.close();
}

// ---------- 2. Authenticated: settings selector, account persistence ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  // login via API for speed (cookies land in context)
  await page.evaluate(async (API) => {
    await fetch(`${API}/auth/login`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'mike@promeethub.dev', password: 'demo1234' }) });
  }, API);
  await page.goto(`${WEB}/settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h1', { hasText: 'Ajustes' }, { timeout: 30000 });
  await page.waitForTimeout(1500);
  check('settings default ES', await page.locator('h1', { hasText: 'Ajustes' }).count() > 0);

  // privacy tab → language selector visible with flags
  await page.locator('button', { hasText: 'Privacidad' }).click();
  await page.waitForSelector('text=Idioma', { timeout: 10000 });
  const langCard = page.locator('div', { hasText: 'Idioma' }).last();
  check('language card flags ES', await page.locator('button', { hasText: '🇪🇸 Español' }).count() > 0);
  check('language card flags EN', await page.locator('button', { hasText: '🇺🇸 English' }).count() > 0);

  // switch to English → instant
  await page.waitForTimeout(500);
  await page.locator('button', { hasText: '🇺🇸 English' }).click();
  await page.waitForSelector('h1', { hasText: 'Settings' }, { timeout: 10000 });
  check('settings instant EN', await page.locator('h1', { hasText: 'Settings' }).count() > 0);
  check('privacy tab EN', await page.locator('button', { hasText: 'Privacy' }).count() > 0);
  check('blocked users EN', await page.locator('text=Blocked users').count() > 0);

  // verify PATCH reached the account
  await page.waitForTimeout(800);
  const prefs = await page.evaluate(async (API) => {
    const r = await fetch(`${API}/profiles/preferences`, { credentials: 'include' });
    return r.json();
  }, API);
  check('account locale persisted', prefs?.preferences?.locale === 'en', JSON.stringify(prefs?.preferences?.locale));

  // reload → EN persists (account + local)
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector("h1", { hasText: 'Settings' }, { timeout: 20000 });
  check('EN survives reload (auth)', await page.locator('h1', { hasText: 'Settings' }).count() > 0);

  // Discover + Rooms in EN
  await page.goto(`${WEB}/social`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h1', { hasText: 'Discover' }, { timeout: 30000 });
  check('discover EN', await page.locator('h1', { hasText: 'Discover' }).count() > 0);
  check('discover search EN', (await page.locator('input[placeholder]').first().getAttribute('placeholder'))?.includes('Search by name'));
  await page.goto(`${WEB}/rooms`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h1', { hasText: 'Group rooms' }, { timeout: 20000 });
  check('rooms EN', await page.locator('h1', { hasText: 'Group rooms' }).count() > 0);

  // bottom nav labels EN
  check('bottomnav EN rooms', await page.locator('nav >> text=Rooms').count() > 0);

  // back to Spanish via settings
  await page.goto(`${WEB}/settings?tab=privacy`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector("button", { hasText: 'Privacy' }, { timeout: 20000 });
  await page.waitForTimeout(500);
  await page.locator('button', { hasText: '🇪🇸 Español' }).click();
  await page.waitForSelector("h1", { hasText: 'Ajustes' }, { timeout: 10000 });
  check('settings back to ES', await page.locator('h1', { hasText: 'Ajustes' }).count() > 0);

  // logout → login page in ES (local pref)
  await page.goto(`${WEB}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Qué bueno verte', { timeout: 15000 }).catch(() => {});
  await ctx.close();
}

// ---------- 3. Responsive sanity in EN ----------
{
  const ctx = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const page = await ctx.newPage();
  await page.goto(`${WEB}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('header select').selectOption('en');
  await page.waitForTimeout(500);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  check('no horizontal overflow @320 EN', !overflow);
  await page.screenshot({ path: 'C:/Users/Yunier/AppData/Local/Temp/promeethub-i18n-landing-en-320.png' });
  await ctx.close();
}

await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
