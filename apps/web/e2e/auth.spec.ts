import { test, expect, type Page } from "@playwright/test";

const API = "http://localhost:4000";

// Signs in through the dev-only Google mock (AUTH_DEV_MOCK_GOOGLE=true in
// apps/api/.env — never enabled in production). Exercises the real
// /auth/google endpoint, cookie session and onboarding flow.
async function googleMockLogin(context: import("@playwright/test").BrowserContext, email: string, name = "E2E User") {
  const res = await context.request.post(`${API}/api/v1/auth/google`, {
    data: { credential: `devmock:${email}:${name}` },
  });
  if (!res.ok()) throw new Error(`google mock login failed: ${res.status()} ${await res.text()}`);
}

test.describe("ProMeetHub auth", () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(() => {
      localStorage.setItem("promeethub-locale", "en");
    });
  });

  test("register page shows Google sign-in entry point", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByText(/join promeethub/i)).toBeVisible();
    // Google button renders the official GIS button OR the unconfigured notice
    const googleArea = page.locator("text=/google|not configured/i").first();
    await expect(googleArea).toBeVisible({ timeout: 10_000 });
  });

  test("new Google user is gated to onboarding, then reaches the app", async ({ context, page }) => {
    const email = `e2e-${Date.now()}@test.dev`;
    await googleMockLogin(context, email);

    // Any protected page must bounce to /onboarding until the profile is complete
    await page.goto("/social");
    await page.waitForURL("**/onboarding**", { timeout: 15_000 });

    // Step 1 — alias
    await page.getByPlaceholder("Your alias").fill("e2euser");
    await page.getByRole("button", { name: /continue/i }).click();
    // Step 2 — gender
    await page.getByRole("button", { name: "Woman", exact: true }).click();
    await page.getByRole("button", { name: /continue/i }).click();
    // Step 3 — who to meet
    await page.getByRole("button", { name: /^women/i }).click();
    await page.getByRole("button", { name: /continue/i }).click();
    // Step 4 — age (under-18 is blocked client-side)
    await page.getByPlaceholder("18").fill("25");
    await page.getByRole("button", { name: "Continue" }).click();
    // Step 5 — optional photo (skippable)
    await page.getByRole("button", { name: "Finish" }).click();

    await page.waitForURL("**/social**", { timeout: 15_000 });
    await expect(page).not.toHaveURL(/onboarding/);
    await page.reload();
    await page.waitForURL("**/social**", { timeout: 15_000 });
  });

  test("under-18 cannot pass onboarding age step", async ({ context, page }) => {
    const email = `e2e-minor-${Date.now()}@test.dev`;
    await googleMockLogin(context, email, "Minor");
    await page.goto("/social");
    await page.waitForURL("**/onboarding**", { timeout: 15_000 });

    await page.getByPlaceholder("Your alias").fill("minoruser");
    await page.getByRole("button", { name: /continue/i }).click();
    await page.getByRole("button", { name: "Man", exact: true }).click();
    await page.getByRole("button", { name: /continue/i }).click();
    await page.getByRole("button", { name: /^men/i }).click();
    await page.getByRole("button", { name: /continue/i }).click();

    const ageInput = page.getByPlaceholder("18");
    await ageInput.fill("16");
    await expect(page.getByText(/at least 18/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  test("existing onboarded user does not see onboarding again", async ({ context, page }) => {
    // mike@promeethub.dev completed onboarding in calls.spec global-setup
    const res = await context.request.post(`${API}/api/v1/auth/login`, {
      data: { email: "mike@promeethub.dev", password: "demo1234" },
    });
    expect(res.ok()).toBeTruthy();
    await page.goto("/social");
    await page.waitForURL("**/social**", { timeout: 15_000 });
    await expect(page).not.toHaveURL(/onboarding/);
  });

  test("email session survives a browser context restart and logout revokes it", async ({ browser, context }) => {
    const login = await context.request.post(`${API}/api/v1/auth/login`, {
      data: { email: "mike@promeethub.dev", password: "demo1234" },
    });
    expect(login.ok()).toBeTruthy();

    const savedState = await context.storageState();
    const accessCookie = savedState.cookies.find((cookie) => cookie.name === "promeethub_at");
    const refreshCookie = savedState.cookies.find((cookie) => cookie.name === "promeethub_rt");
    expect(accessCookie).toBeTruthy();
    expect(refreshCookie).toBeTruthy();
    if (refreshCookie) {
      expect(refreshCookie.httpOnly).toBe(true);
      expect(refreshCookie.expires).toBeGreaterThan(Date.now() / 1000 + 29 * 24 * 60 * 60);
    }
    if (accessCookie) accessCookie.value = "expired.access.token";

    // A new browser context represents reopening the browser. The short-lived
    // access token is expired, so bootstrap must rotate the persistent refresh token.
    const reopened = await browser.newContext({ storageState: savedState });
    const page = await reopened.newPage();
    await page.goto("/login");
    await page.waitForURL("**/social**", { timeout: 15_000 });
    await page.reload();
    await page.waitForURL("**/social**", { timeout: 15_000 });

    const logoutButton = page.getByRole("button", { name: "Log out" });
    await expect(logoutButton).toHaveCount(1);
    await expect(logoutButton).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(logoutButton).toHaveCount(1);
    await expect(logoutButton).toBeVisible();
    await logoutButton.click();
    await page.waitForURL("**/login**", { timeout: 15_000 });
    const me = await reopened.request.get(`${API}/api/v1/auth/me`);
    expect(me.status()).toBe(401);

    await reopened.close();
  });
});
