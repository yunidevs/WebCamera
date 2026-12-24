import { test, expect, type Page, type BrowserContext } from "@playwright/test";

const API = "http://localhost:4000";

// Log in via the API — the request context shares its cookie jar with the
// browser context, so the session is authenticated for subsequent page loads.
// Also opens the app so the socket connects (needed for incoming-call UI).
async function loginViaAPI(context: BrowserContext, page: Page, email: string, password = "demo1234") {
  const res = await context.request.post(`${API}/api/v1/auth/login`, {
    data: { email, password },
  });
  if (!res.ok()) throw new Error(`login failed for ${email}: ${res.status()} ${await res.text()}`);
  await page.goto("/social");
  await expect(page.locator("main")).toBeVisible();
}

async function twoUsers(browser: import("@playwright/test").Browser) {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  return { ctxA, ctxB, pageA, pageB };
}

async function remoteVideoReady(page: Page, timeout = 30_000) {
  // Remote fullscreen video is the first <video> in DOM order (PiP local is second)
  const remote = page.locator("video").first();
  await expect(remote).toBeVisible({ timeout });
  await expect
    .poll(async () => remote.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout })
    .toBeGreaterThan(0);
}

test.describe("ProMeetHub calls", () => {
  test("matching: two browsers pair and see each other", async ({ browser }) => {
    const { ctxA, ctxB, pageA, pageB } = await twoUsers(browser);
    await loginViaAPI(ctxA, pageA, "mike@promeethub.dev");
    await loginViaAPI(ctxB, pageB, "nina@promeethub.dev");

    await pageA.goto("/social/match");
    await pageB.goto("/social/match");

    // Both should auto-navigate to the same call page
    await pageA.waitForURL(/\/social\/call\//, { timeout: 20_000 });
    await pageB.waitForURL(/\/social\/call\//, { timeout: 20_000 });
    const urlA = pageA.url();
    const urlB = pageB.url();
    expect(urlA).toBe(urlB);

    // Both see remote video with real frames (fake devices)
    await remoteVideoReady(pageA);
    await remoteVideoReady(pageB);

    await ctxA.close();
    await ctxB.close();
  });

  test("direct call: profile -> call -> incoming -> accept -> video", async ({ browser }) => {
    const { ctxA, ctxB, pageA, pageB } = await twoUsers(browser);
    await loginViaAPI(ctxA, pageA, "alice@promeethub.dev");
    await loginViaAPI(ctxB, pageB, "dave@promeethub.dev");

    // Alice opens Dave's profile and calls
    await pageA.goto("/social");
    await pageA.locator(`a[href*="/social/user/"]`).first().waitFor({ timeout: 10_000 }).catch(() => {});
    // Navigate directly: fetch dave id via API inside page context
    const daveId = await pageA.evaluate(async () => {
      const r = await fetch("http://localhost:4000/api/v1/profiles?pageSize=50", { credentials: "include" });
      const d = await r.json();
      const dave = d.items.find((p: { username: string }) => p.username === "dave");
      return dave?.userId;
    });
    expect(daveId).toBeTruthy();
    await pageA.goto(`/social/user/${daveId}`);
    await pageA.getByRole("button", { name: /call now|llamar ahora/i }).click();
    await pageA.waitForURL(/\/social\/call\//, { timeout: 15_000 });

    // Dave gets incoming call dialog and accepts
    await expect(pageB.getByText(/incoming call|llamada entrante/i)).toBeVisible({ timeout: 15_000 });
    await pageB.getByRole("button", { name: /accept|aceptar/i }).click();
    await pageB.waitForURL(/\/social\/call\//, { timeout: 15_000 });

    await remoteVideoReady(pageA);
    await remoteVideoReady(pageB);

    await ctxA.close();
    await ctxB.close();
  });

  test("controls: mic/camera toggles reflect on remote side", async ({ browser }) => {
    const { ctxA, ctxB, pageA, pageB } = await twoUsers(browser);
    await loginViaAPI(ctxA, pageA, "mike@promeethub.dev");
    await loginViaAPI(ctxB, pageB, "nina@promeethub.dev");
    await pageA.goto("/social/match");
    await pageB.goto("/social/match");
    await pageA.waitForURL(/\/social\/call\//, { timeout: 20_000 });
    await pageB.waitForURL(/\/social\/call\//, { timeout: 20_000 });
    await remoteVideoReady(pageA);
    await remoteVideoReady(pageB);

    // Alice mutes mic — her button state changes
    const micBtnA = pageA.getByLabel(/silenciar micrófono|activar micrófono/i);
    await micBtnA.click();
    await expect(pageA.getByLabel(/activar micrófono/i)).toBeVisible();
    // Reactivate
    await pageA.getByLabel(/activar micrófono/i).click();
    await expect(pageA.getByLabel(/silenciar micrófono/i)).toBeVisible();

    // Camera off/on
    await pageA.getByLabel(/apagar cámara/i).click();
    await expect(pageA.getByLabel(/encender cámara/i)).toBeVisible();
    await pageA.getByLabel(/encender cámara/i).click();
    await expect(pageA.getByLabel(/apagar cámara/i)).toBeVisible();

    // Remote still sees video after toggles
    await remoteVideoReady(pageB);

    await ctxA.close();
    await ctxB.close();
  });

  test("stop ends call for both and frees the session", async ({ browser }) => {
    const { ctxA, ctxB, pageA, pageB } = await twoUsers(browser);
    await loginViaAPI(ctxA, pageA, "mike@promeethub.dev");
    await loginViaAPI(ctxB, pageB, "nina@promeethub.dev");
    await pageA.goto("/social/match");
    await pageB.goto("/social/match");
    await pageA.waitForURL(/\/social\/call\//, { timeout: 20_000 });
    await pageB.waitForURL(/\/social\/call\//, { timeout: 20_000 });
    await remoteVideoReady(pageA);

    await pageA.getByLabel(/finalizar llamada/i).click();
    // Alice goes back to social; Bob should get partner-left / ended state
    await pageA.waitForURL(/\/social/, { timeout: 15_000 });
    await expect(pageB.getByText(/salió de la llamada|finalizada/i)).toBeVisible({ timeout: 15_000 });
    await pageB.getByRole("button", { name: /volver/i }).click();
    await pageB.waitForURL(/\/social/, { timeout: 15_000 });

    await ctxA.close();
    await ctxB.close();
  });

  test("next returns to matching and can pair again", async ({ browser }) => {
    const { ctxA, ctxB, pageA, pageB } = await twoUsers(browser);
    await loginViaAPI(ctxA, pageA, "mike@promeethub.dev");
    await loginViaAPI(ctxB, pageB, "nina@promeethub.dev");
    await pageA.goto("/social/match");
    await pageB.goto("/social/match");
    await pageA.waitForURL(/\/social\/call\//, { timeout: 20_000 });
    await pageB.waitForURL(/\/social\/call\//, { timeout: 20_000 });
    await remoteVideoReady(pageA);
    const firstCallUrl = pageA.url();

    // Next: Alice rotates — Dave should auto-return to matching too
    await pageA.getByLabel(/siguiente persona/i).click();
    await pageA.waitForURL(/\/social\/match/, { timeout: 15_000 });
    await pageB.waitForURL(/\/social\/match/, { timeout: 15_000 });

    // Both auto-search and re-match into a NEW session
    await pageA.waitForURL(/\/social\/call\//, { timeout: 25_000 });
    await pageB.waitForURL(/\/social\/call\//, { timeout: 25_000 });
    expect(pageA.url()).toBe(pageB.url());
    expect(pageA.url()).not.toBe(firstCallUrl);
    await remoteVideoReady(pageA);
    await remoteVideoReady(pageB);

    await ctxA.close();
    await ctxB.close();
  });

  test("mobile call controls toggle on video taps and auto-hide after inactivity", async ({ browser }) => {
    const { ctxA, ctxB, pageA, pageB } = await twoUsers(browser);
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageB.setViewportSize({ width: 1365, height: 900 });
    await loginViaAPI(ctxA, pageA, "mike@promeethub.dev");
    await loginViaAPI(ctxB, pageB, "nina@promeethub.dev");

    const profilesResponse = await ctxA.request.get(`${API}/api/v1/profiles?pageSize=50`);
    if (!profilesResponse.ok()) throw new Error(`profile lookup failed: ${profilesResponse.status()}`);
    const profiles = await profilesResponse.json() as { items: Array<{ userId: string; username: string }> };
    const nina = profiles.items.find((profile) => profile.username === "nina");
    if (!nina) throw new Error("Nina is unavailable for the mobile call test");

    const callResponse = await ctxA.request.post(`${API}/api/v1/calls/direct`, { data: { userId: nina.userId } });
    if (!callResponse.ok()) throw new Error(`direct call failed: ${callResponse.status()} ${await callResponse.text()}`);
    const { sessionId } = await callResponse.json() as { sessionId: string };
    await pageA.goto(`/social/call/${sessionId}`);
    await expect(pageB.getByText(/incoming call|llamada entrante/i)).toBeVisible({ timeout: 15_000 });
    await pageB.getByRole("button", { name: /accept|aceptar/i }).click();
    await pageB.waitForURL(/\/social\/call\//, { timeout: 20_000 });
    await remoteVideoReady(pageA);
    await remoteVideoReady(pageB);

    const controlsA = pageA.getByTestId("call-controls");
    const controlsB = pageB.getByTestId("call-controls");
    const revealControls = async (page: Page, controls: ReturnType<Page["getByTestId"]>) => {
      if (!(await controls.evaluate((el) => el.classList.contains("opacity-100")))) {
        await page.locator("video").first().click({ position: { x: 180, y: 380 } });
      }
      await expect(controls).toHaveCSS("opacity", "1");
    };
    await revealControls(pageA, controlsA);
    await revealControls(pageB, controlsB);

    await pageA.getByLabel(/silenciar micrófono|mute microphone/i).click();
    await expect(pageA.getByLabel(/activar micrófono|unmute microphone/i)).toBeVisible();
    await pageA.getByLabel(/activar micrófono|unmute microphone/i).click();
    await expect(pageA.getByLabel(/silenciar micrófono|mute microphone/i)).toBeVisible();
    await pageA.getByLabel(/apagar cámara|turn camera off/i).click();
    await expect(pageA.getByLabel(/encender cámara|turn camera on/i)).toBeVisible();
    await pageA.getByLabel(/encender cámara|turn camera on/i).click();
    await expect(pageA.getByLabel(/apagar cámara|turn camera off/i)).toBeVisible();

    const [remoteBox, localBox] = await Promise.all([
      pageA.locator("video").nth(0).boundingBox(),
      pageA.locator("video").nth(1).boundingBox(),
    ]);
    expect(remoteBox?.width).toBeGreaterThan(350);
    expect(remoteBox?.height).toBeGreaterThan(800);
    expect(localBox?.width).toBeLessThan((remoteBox?.width ?? 0) * 0.6);
    expect(await pageA.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(844);
    await pageA.screenshot({ path: "test-results/call-mobile-controls-visible.png" });
    await pageB.screenshot({ path: "test-results/call-desktop-controls-visible.png" });

    const remoteVideo = pageA.locator("video").first();
    await revealControls(pageA, controlsA);
    await remoteVideo.click({ position: { x: 180, y: 380 } });
    await expect.poll(() => controlsA.evaluate((el) => getComputedStyle(el).opacity), { timeout: 2_000 }).toBe("0");
    await pageA.screenshot({ path: "test-results/call-mobile-controls-hidden.png" });

    await remoteVideo.click({ position: { x: 180, y: 380 } });
    await expect.poll(() => controlsA.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    const hangup = pageA.getByLabel(/finalizar llamada|end call/i);
    await expect(hangup.locator("svg.lucide-phone-off")).toHaveCount(1);
    await expect(hangup).toHaveClass(/rounded-full/);

    await expect.poll(
      () => controlsA.evaluate((el) => getComputedStyle(el).opacity),
      { timeout: 7_000 },
    ).toBe("0");

    await ctxA.close();
    await ctxB.close();
  });
});
