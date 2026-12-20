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

test.describe("VYNK auth", () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(() => {
      localStorage.setItem("vynk-locale", "en");
    });
  });

  test("register page shows Google sign-in entry point", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByText(/join vynk/i)).toBeVisible();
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
    // mike@vynk.dev completed onboarding in calls.spec global-setup
    const res = await context.request.post(`${API}/api/v1/auth/login`, {
      data: { email: "mike@vynk.dev", password: "demo1234" },
    });
    expect(res.ok()).toBeTruthy();
    await page.goto("/social");
    await page.waitForURL("**/social**", { timeout: 15_000 });
    await expect(page).not.toHaveURL(/onboarding/);
  });
});
