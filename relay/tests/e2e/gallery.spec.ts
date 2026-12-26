import { expect, openPreview, settled, test } from "./fixtures";

/**
 * The dev preview gallery as a whole and the screens around the sessions: the index of screens, the `?theme=` and
 * `?lang=` switches, Appearance and Language in the profile, the sessions list (search, a row's menu), Devices, and
 * the device-approval screens. Every screen in the index is also opened once to catch one that fails to render.
 */

test.describe("preview index", () => {
  test("links every screen", async ({ page }) => {
    await page.goto("/preview");
    await expect(page.getByRole("heading", { name: "Preview" })).toBeVisible();
    const links = page.getByRole("listitem").getByRole("link");
    await expect(links.first()).toBeVisible();
    expect(await links.count()).toBeGreaterThan(40);
    for (const name of ["landing", "session", "session-question", "new-session", "appearance", "link-request", "devices"]) {
      await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("href", `/preview/${name}`);
    }
    await page.getByRole("link", { name: "devices", exact: true }).click();
    await expect(page).toHaveURL(/\/preview\/devices$/);
    await expect(page.getByRole("heading", { name: "Devices" }).first()).toBeVisible();
  });

  test("falls back to the index for an unknown screen", async ({ page }) => {
    await page.goto("/preview/no-such-screen");
    await expect(page.getByRole("heading", { name: "Preview" })).toBeVisible();
  });

  test("renders every screen without an uncaught error", async ({ page, pageErrors }) => {
    test.setTimeout(240_000);
    await page.goto("/preview");
    const links = page.getByRole("listitem").getByRole("link");
    await expect(links.first()).toBeVisible();
    const names = await links.allInnerTexts();
    expect(names.length).toBeGreaterThan(40);
    for (const name of names) {
      const response = await page.goto(`/preview/${name}`);
      expect(response?.status(), name).toBe(200);
      // Fixtures render after hydration: wait until the screen has content.
      await expect(page.locator("body"), name).not.toBeEmpty();
      await expect(page.locator("main, [role=main], h1, h2, textarea").first(), name).toBeAttached();
    }
    expect(pageErrors).toEqual([]);
  });
});

test.describe("theme and language switches", () => {
  test("forces dark or light with ?theme=", async ({ page }) => {
    await openPreview(page, "session", "?theme=dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await openPreview(page, "session", "?theme=light");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await openPreview(page, "session", "?theme=sepia");
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  });

  test("renders in the language of ?lang=", async ({ page }) => {
    await openPreview(page, "session", "?lang=ja");
    await expect(page.getByRole("combobox", { name: "プロンプト" })).toBeVisible();
    await openPreview(page, "dashboard", "?lang=de");
    await expect(page.getByText("Sitzung auswählen").or(page.getByPlaceholder(/Sitzungen/)).first()).toBeVisible();
  });

  test("ignores a language it does not know", async ({ page }) => {
    await openPreview(page, "session", "?lang=xx");
    await expect(page.getByRole("combobox", { name: "Prompt" })).toBeVisible();
  });

  test("applies a session theme with ?stheme=", async ({ page }) => {
    await openPreview(page, "session", "?stheme=classic");
    await expect(page.getByRole("combobox", { name: "Prompt" })).toBeVisible();
  });
});

test.describe("profile pages", () => {
  test("switch the color mode from Appearance", async ({ page }) => {
    await openPreview(page, "appearance");
    const modes = page.getByRole("radiogroup", { name: "Color Mode" });
    await expect(modes.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true");

    await modes.getByRole("radio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(modes.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");

    await modes.getByRole("radio", { name: "Light" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    await modes.getByRole("radio", { name: "System" }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
    // The preview never writes this browser's settings.
    expect(await page.evaluate(() => localStorage.getItem("crok.colorMode"))).toBeNull();
  });

  test("pick a session theme from Appearance", async ({ page }) => {
    await openPreview(page, "appearance");
    const none = page.getByRole("button", { name: "No Theme" });
    await expect(none).toHaveAttribute("aria-pressed", "true");
    const classic = page.getByRole("button", { name: "Classic" });
    await classic.click();
    await expect(classic).toHaveAttribute("aria-pressed", "true");
    await expect(none).toHaveAttribute("aria-pressed", "false");
  });

  test("switch the language from Language", async ({ page }) => {
    await openPreview(page, "language");
    await page.getByRole("button", { name: "Deutsch" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByText("Sprache").filter({ visible: true }).first()).toBeVisible();
  });
});

test.describe("sessions list", () => {
  test("Inbox leads with a question and keeps running work out of the count", async ({ page }) => {
    await openPreview(page, "dashboard");
    const inbox = page.getByRole("button", { name: /^Inbox/ });
    await expect(inbox).toHaveText(/3$/);
    await inbox.click();
    await settled(page);
    await expect(page.getByRole("link", { name: "Review next" })).toHaveAttribute("href", "/sessions/s_settings");
    await expect(page.getByRole("link", { name: /Needs your answer/ })).toContainText("MacBook Pro");
    await expect(page.getByRole("heading", { name: /In progress/ })).toHaveText(/2$/);
    const search = page.getByRole("searchbox", { name: "Search sessions" });
    await search.fill("release notes");
    await expect(page.getByRole("link", { name: "Review next" })).toHaveAttribute("href", "/sessions/s_docs");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(inbox).toBeVisible();
  });

  test("filters sessions by a search", async ({ page }) => {
    await openPreview(page, "sessions-search");
    const search = page.getByRole("searchbox", { name: "Search sessions" }).filter({ visible: true }).first();
    await expect(search).toHaveValue("test");
    await search.fill("release notes");
    await expect(page.getByText("Write the release notes for 1.5").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("Add dark mode to Settings").filter({ visible: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Clear search" }).filter({ visible: true }).first().click();
    await expect(search).toHaveValue("");
  });

  test("archives a session from its menu", async ({ page }) => {
    await openPreview(page, "project");
    const row = page.getByText("Write the release notes for 1.5").filter({ visible: true }).first();
    await row.waitFor();
    await settled(page);
    await row.click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText(["Pin", "Mark as Read", "Archive", "Move Up", "Move Down"]);
    await menu.getByRole("menuitem", { name: "Archive" }).click();
    await expect(menu).toBeHidden();
    await expect(page.getByText("Write the release notes for 1.5").filter({ visible: true })).toHaveCount(0);
  });

  test("closes a row's menu with Escape", async ({ page }) => {
    await openPreview(page, "project");
    const row = page.getByText("Group the remote list by project").filter({ visible: true }).first();
    await row.waitFor();
    await settled(page);
    await row.click({ button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
  });
});

test.describe("devices and linking", () => {
  test("lists this browser, the computers, and the phones", async ({ page }) => {
    await openPreview(page, "devices");
    await expect(page.getByText("This browser")).toBeVisible();
    await expect(page.getByText("MacBook Pro").first()).toBeVisible();
    await expect(page.getByText("Online · 2 sessions open")).toBeVisible();
    await expect(page.getByText("iPhone 17")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out all other devices" })).toBeVisible();
  });

  test("asks before signing out every other device", async ({ page }) => {
    await openPreview(page, "devices");
    await page.getByRole("button", { name: "Sign out all other devices" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("shows a sign-in request with its device and code", async ({ page }) => {
    await openPreview(page, "link-request");
    await expect(page.getByText("BCDF-GHJK").first()).toBeVisible();
    await expect(page.getByText("macOS 26.1 (arm64)")).toBeVisible();
  });
});
