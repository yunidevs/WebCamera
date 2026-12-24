import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

const API = "http://localhost:4000";

async function login(context: BrowserContext, page: Page, email: string) {
  const response = await context.request.post(`${API}/api/v1/auth/login`, {
    data: { email, password: "demo1234" },
  });
  if (!response.ok()) throw new Error(`login failed for ${email}: ${response.status()}`);
  await page.goto("/social");
  await expect(page).toHaveURL(/\/social$/);
}

async function signedInPage(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await login(context, page, email);
  return { context, page };
}

async function hasNoHorizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

test.describe("social discovery filters", () => {
  test("mobile filter sheet and desktop layout remain usable without overflow", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, "mike@promeethub.dev");
    try {
      await page.setViewportSize({ width: 360, height: 780 });
      await expect(page.getByRole("button", { name: /más filtros/i })).toBeVisible();
      await expect.poll(() => hasNoHorizontalOverflow(page)).toBe(true);

      await page.getByRole("button", { name: /más filtros/i }).click();
      const sheet = page.getByRole("dialog", { name: "Más filtros" });
      await expect(sheet).toBeVisible();
      await page.screenshot({ path: "test-results/filter-sheet-mobile.png" });
      await sheet.getByLabel("Edad mínima").fill("25");
      await expect(page.getByText("Desde 25")).toBeVisible();
      await sheet.getByRole("button", { name: "Limpiar filtros" }).click();
      await expect(sheet.getByLabel("Edad mínima")).toHaveValue("");
      await expect(page.getByText("Aplicados:")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();

      await page.getByRole("button", { name: "Hombres" }).click();
      await expect(page.getByRole("button", { name: "Hombres" })).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => hasNoHorizontalOverflow(page)).toBe(true);

      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(page.getByLabel("País ISO")).toBeVisible();
      await expect(page.getByRole("button", { name: /más filtros/i })).toBeHidden();
      await expect.poll(() => hasNoHorizontalOverflow(page)).toBe(true);
    } finally {
      await context.close().catch(() => {});
    }
  });

  test("online-only results update when another user connects and disconnects", async ({ browser }) => {
    const mikeContext = await browser.newContext();
    const mikePage = await mikeContext.newPage();
    const ninaContext = await browser.newContext();
    const ninaPage = await ninaContext.newPage();
    const presenceEvents: string[] = [];
    mikePage.on("websocket", (websocket) => {
      if (!websocket.url().includes("/socket.io/")) return;
      websocket.on("framereceived", (frame) => {
        const content = JSON.stringify(frame);
        if (content.includes("presence:changed")) presenceEvents.push(content);
      });
    });
    try {
      await login(mikeContext, mikePage, "mike@promeethub.dev");
      await expect.poll(() => mikePage.locator("main").count()).toBe(1);
      const initialOnlineList = mikePage.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname.endsWith("/profiles") && url.searchParams.get("online") === "ONLINE";
      });
      await mikePage.getByRole("button", { name: "Conectados" }).click();
      await initialOnlineList;
      await expect(mikePage.getByRole("button", { name: "Conectados" })).toHaveAttribute("aria-pressed", "true");
      await expect(mikePage.getByRole("heading", { name: /^nina/i })).toHaveCount(0);

      await login(ninaContext, ninaPage, "nina@promeethub.dev");
      await expect.poll(async () => {
        const response = await mikeContext.request.get(
          `${API}/api/v1/profiles?gender=ALL&online=ONLINE&page=1&pageSize=24`,
        );
        if (!response.ok()) return [];
        const data = await response.json() as { items: Array<{ username: string }> };
        return data.items.map((profile) => profile.username);
      }, { timeout: 5_000 }).toContain("nina");
      await expect(mikePage.getByRole("heading", { name: /^nina/i })).toBeVisible({ timeout: 5_000 });
      expect(presenceEvents.length).toBeGreaterThan(0);

      await ninaContext.close();
      await expect(mikePage.getByRole("heading", { name: /^nina/i })).toHaveCount(0, { timeout: 5_000 });
    } finally {
      await mikeContext.close().catch(() => {});
      await ninaContext.close().catch(() => {});
    }
  });
});
