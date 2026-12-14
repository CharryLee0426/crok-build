import { expect, test } from "./fixtures";

/**
 * The pages anyone can open: the landing page, the 404 page with its language footer, the sign-in redirect for the
 * signed-in pages, and the security headers next.config.ts sets on every response.
 */

test.describe("landing page", () => {
  test("introduces the app and links to sign-in", async ({ page, pageErrors }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/Crok/);
    await expect(page.getByRole("heading", { level: 1, name: "Your crok sessions, wherever you are" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in with GitHub or Google" }).first()).toHaveAttribute("href", "/sign-in");
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/sign-in");
    await page.getByRole("link", { name: /How to start/ }).click();
    await expect(page).toHaveURL(/#start$/);
    expect(pageErrors).toEqual([]);
  });

  test("sends the security headers", async ({ request }) => {
    for (const path of ["/", "/does-not-exist", "/preview"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      const headers = response.headers();
      expect(headers["content-security-policy"], path).toBe("frame-ancestors 'none'");
      expect(headers["x-frame-options"], path).toBe("DENY");
      expect(headers["x-content-type-options"], path).toBe("nosniff");
      expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
      expect(headers["permissions-policy"], path).toBe("camera=(), microphone=(), geolocation=()");
    }
  });

  test("renders in the browser's language", async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      locale: "de-DE",
      baseURL,
      storageState: {
        cookies: [{ name: "__clerk_db_jwt", value: "dvb_e2e", domain: "localhost", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" }],
        origins: [],
      },
    });
    await context.route((url) => url.hostname !== "localhost", (route) => route.abort());
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByRole("link", { name: "Anmelden", exact: true })).toBeVisible();
    await context.close();
  });
});

test.describe("not found", () => {
  test("answers 404 with a way home", async ({ page }) => {
    const response = await page.goto("/does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("Page not found")).toBeVisible();
    await expect(page.getByText("There's nothing at this address.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to sessions" })).toHaveAttribute("href", "/");
  });

  test("switches language from the footer and remembers it", async ({ page, context }) => {
    await page.goto("/does-not-exist");
    await expect(page.getByRole("combobox", { name: "Language" })).toBeVisible();
    // Its own label changes language too, so it is found by place from here on.
    const picker = page.locator("footer select");
    await picker.selectOption("ja");
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    await expect(page.getByText("ページが見つかりません")).toBeVisible();
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === "crok-lang")?.value).toBe("ja");
    expect(await page.evaluate(() => localStorage.getItem("crok-lang"))).toBe("ja");

    // The server renders the next page in the chosen language from the cookie.
    const html = await (await page.request.get("/does-not-exist")).text();
    expect(html).toContain('lang="ja"');

    await picker.selectOption("auto");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect((await context.cookies()).find((c) => c.name === "crok-lang")).toBeUndefined();
  });
});

test.describe("signed-in pages", () => {
  test("redirect to sign-in when signed out", async ({ request }) => {
    for (const path of ["/devices", "/link?code=BCDF-GHJK"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(307);
      const location = new URL(response.headers().location ?? "", "http://localhost:3107");
      expect(location.pathname, path).toBe("/sign-in");
      expect(location.searchParams.get("redirect_url"), path).toBe(`http://localhost:3107${path}`);
    }
  });

  test("leave the device-code form open to visitors", async ({ page }) => {
    const response = await page.goto("/link");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/Link a device/);
    const field = page.getByRole("textbox", { name: "Code" });
    await expect(field).toBeFocused();
    await field.fill("bcd");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(field).toHaveAttribute("aria-invalid", "true");

    // Typed in lower case without the dash: normalized, then the approval page asks for sign-in first.
    await field.fill("bcdfghjk");
    await expect(field).toHaveValue("BCDF-GHJK");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/sign-in\?redirect_url=.*%2Flink%3Fcode%3DBCDF-GHJK/);
  });
});
