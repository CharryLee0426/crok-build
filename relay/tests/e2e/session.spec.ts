import { expect, openPreview, test } from "./fixtures";

/**
 * A session in the browser, on the dev preview's fixtures (components/preview/Preview.tsx): reading the transcript,
 * sending a prompt, the slash-command list and the `/model` card applying a change, answering a permission request
 * and the agent's questions, Markdown with code and math, photos in the transcript and the media viewer (pinch
 * zoom on a touch screen), and starting a new session that turns into the session.
 */

test.describe("session screen", () => {
  test("shows the transcript and sends a prompt", async ({ page, pageErrors }) => {
    await openPreview(page, "session");
    await expect(page.getByText("The login test fails about one run in ten on CI.").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("Fix the flaky login test").filter({ visible: true }).first()).toBeVisible();

    const composer = page.getByRole("combobox", { name: "Prompt" });
    await composer.fill("Ship it after the suite passes.");
    await composer.press("Enter");
    await expect(composer).toHaveValue("");
    await expect(page.getByText("Ship it after the suite passes.")).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("lists slash commands, filters them, and fills one that takes an argument", async ({ page }) => {
    await openPreview(page, "session");
    const composer = page.getByRole("combobox", { name: "Prompt" });
    await composer.fill("/");
    const list = page.getByRole("listbox", { name: "Commands" });
    await expect(list).toBeVisible();
    await expect(list.getByRole("option").first()).toContainText("/new");
    await expect(list.getByRole("option", { name: /\/compact/ })).toBeVisible();

    await composer.fill("/mo");
    await expect(list.getByRole("option")).toHaveCount(1);
    await composer.press("Enter");
    await expect(composer).toHaveValue("/model ");

    await composer.press("Escape");
    await expect(list).toBeHidden();
  });

  test("changes the model with /model and a name", async ({ page }) => {
    await openPreview(page, "session");
    const composer = page.getByRole("combobox", { name: "Prompt" });
    await composer.fill("/model grok 4");
    await composer.press("Enter");
    // The fake computer applies it after a moment; the card folds into a line.
    await expect(page.getByText("Model: Grok 4")).toBeVisible();
  });

  test("offers the models in a card for a bare /model", async ({ page }) => {
    await openPreview(page, "session");
    const composer = page.getByRole("combobox", { name: "Prompt" });
    await composer.fill("/model");
    await composer.press("Escape");
    await composer.press("Enter");
    await expect(page.getByText("Model for this session")).toBeVisible();
    await page.getByRole("button").filter({ hasText: "No thinking levels" }).click();
    await expect(page.getByText("Model: DeepSeek V3.2")).toBeVisible();
  });

  test("shows bot cards in every state", async ({ page }) => {
    await openPreview(page, "session-cards");
    await expect(page.getByText("Model: Grok 4").first()).toBeVisible();
    await expect(page.getByText("Nothing matches “gpt”. Pick one:")).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "Not changed:" }).first()).toBeVisible();
  });

  test("answers a permission request", async ({ page }) => {
    await openPreview(page, "session-permission");
    const request = page.getByRole("region", { name: "Run npm test -- auth --runInBand" });
    await expect(request).toContainText("Crok on MacBook Pro asks:");
    await request.getByRole("button", { name: "Allow once" }).click();
    expect(await page.evaluate(() => (window as unknown as { __crokLastAnswer?: unknown }).__crokLastAnswer)).toEqual({
      interactionId: "call_7#1",
      optionId: "allow-once",
    });
    await expect(request).toBeHidden();
  });

  test("answers the agent's questions", async ({ page }) => {
    await openPreview(page, "session-question");
    const card = page.getByRole("region", { name: "2 questions from Crok" });
    const send = card.getByRole("button", { name: "Send", exact: true });
    await expect(send).toBeDisabled();

    await card.getByRole("radio", { name: /In-memory LRU/ }).check();
    await expect(card.getByRole("button", { name: "Send (1 of 2)" })).toBeEnabled();
    await card.getByRole("checkbox", { name: /Lint and typecheck/ }).check();
    await card.getByRole("checkbox", { name: /^Unit tests/ }).check();
    await send.click();

    expect(await page.evaluate(() => (window as unknown as { __crokLastAnswer?: unknown }).__crokLastAnswer)).toEqual({
      interactionId: "call_ask_3#1",
      optionId: "answer",
      answers: [
        { question: "Which cache should the session store use?", selected: ["In-memory LRU"] },
        { question: "Which checks should I run before opening the pull request?", selected: ["Unit tests", "Lint and typecheck"] },
      ],
    });
    await expect(card).toBeHidden();
  });

  test("renders Markdown with highlighted code and math", async ({ page }) => {
    await openPreview(page, "session-markdown");
    await expect(page.getByRole("heading", { name: "Markdown showcase" })).toBeVisible();
    await expect(page.locator(".md-code").first()).toBeVisible();
    await expect(page.locator(".md-code .hljs-keyword").first()).toBeVisible();
    await expect(page.locator(".md-math .katex").first()).toBeVisible();
    await expect(page.locator(".md-table table").first()).toBeVisible();
    // Never an <img>: pictures in replies are links.
    await expect(page.locator(".md img")).toHaveCount(0);
  });
});

test.describe("new session", () => {
  test("sends the first prompt and opens the starting session", async ({ page }) => {
    await openPreview(page, "new-session", "?device=dev_mac&path=%2FUsers%2Fme%2Fcode%2Fweb-app");
    await expect(page.getByText("Starts in ~/code/web-app on MacBook Pro")).toBeVisible();
    const composer = page.getByRole("combobox", { name: "Prompt" }).or(page.getByRole("textbox", { name: "Prompt" }));
    await expect(composer).toHaveAttribute("placeholder", "What should crok do?");
    await composer.fill("Add a /health endpoint with a DB check");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Add a /health endpoint with a DB check").first()).toBeVisible();
    await expect(page).toHaveURL(/\/preview\/session-starting$/);
  });

  test("says when the computer is offline", async ({ page }) => {
    await openPreview(page, "new-session-offline");
    await expect(page.getByText(/dev-box is offline/).first()).toBeVisible();
  });
});

test.describe("attachments", () => {
  test("opens a photo from the transcript in the viewer, steps through, and closes", async ({ page, pageErrors }) => {
    await openPreview(page, "session-attachments");
    await expect(page.getByRole("link", { name: /crash-report-2026-10-27\.pdf/ })).toHaveAttribute("target", "_blank");
    await page.getByRole("button", { name: "pot-b.jpg" }).click();
    const viewer = page.getByRole("dialog", { name: "pot-b.jpg" });
    await expect(viewer).toContainText("2 of 3");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("dialog", { name: "pot-c.jpg" })).toContainText("3 of 3");
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("dialog", { name: "pot-a.jpg" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Escape closed the viewer only; the session is still there.
    await expect(page.getByRole("combobox", { name: "Prompt" })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test.describe("on a touch screen", () => {
    test.use({ hasTouch: true, viewport: { width: 800, height: 900 } });

    // Regression: lifting the fingers used to undo the zoom and flip to the other photo.
    test("keeps a pinch's zoom after the fingers lift", async ({ page, context }) => {
      await openPreview(page, "session-attachments-viewer");
      const viewer = page.getByRole("dialog", { name: "photo-20261027-091530.jpg" });
      await expect(viewer).toContainText("2 of 2");
      const zoom = viewer.locator(".touch-none > div").first();
      const box = (await viewer.locator(".touch-none").boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const cdp = await context.newCDPSession(page);
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: { x: number; y: number; id: number }[]) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
      await touch("touchStart", [{ x: x - 50, y, id: 1 }]);
      await touch("touchStart", [{ x: x - 50, y, id: 1 }, { x: x + 50, y, id: 2 }]);
      for (let step = 1; step <= 10; step++) {
        await touch("touchMove", [{ x: x - 50 - step * 10, y, id: 1 }, { x: x + 50 + step * 10, y, id: 2 }]);
      }
      await expect(zoom).toHaveCSS("transform", "matrix(3, 0, 0, 3, 0, 0)");
      await touch("touchEnd", []);
      await page.waitForTimeout(300);
      await expect(zoom).toHaveCSS("transform", "matrix(3, 0, 0, 3, 0, 0)");
      await expect(page.getByRole("dialog", { name: "photo-20261027-091530.jpg" })).toBeVisible();
    });
  });
});
