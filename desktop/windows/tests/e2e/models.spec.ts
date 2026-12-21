import { expect, test } from "@playwright/test";
import { launch, openProject, sendPrompt, waitForIdle, type Launched } from "./app";

let crok: Launched;

test.beforeEach(async () => {
  crok = await launch();
  await openProject(crok.page);
});

test.afterEach(async () => {
  expect(crok.errors, "renderer errors").toEqual([]);
  await crok.close();
});

test("the model picker below the prompt searches models and switches the task's model", async () => {
  const { page } = crok;
  await sendPrompt(page, "hello there");
  await waitForIdle(page);

  const picker = page.getByTestId("model-picker");
  await expect(picker).toContainText("Grok Build (fixture)");
  await picker.click();
  const search = page.getByTestId("model-search");
  await expect(search).toBeVisible();
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute("placeholder", "Search models or providers");
  await expect(page.getByTestId("model-option")).toHaveCount(2);

  await search.fill("fast");
  await expect(page.getByTestId("model-option")).toHaveCount(1);
  await expect(page.getByTestId("model-option")).toContainText("Grok Fast (fixture)");
  await search.press("Enter");
  await expect(page.getByTestId("model-search")).toBeHidden();
  await expect(picker).toContainText("Grok Fast (fixture)");

  await picker.click();
  const reopened = page.getByTestId("model-search");
  await expect(reopened).toHaveValue("");
  await expect(page.getByTestId("model-option").filter({ hasText: "Grok Fast (fixture)" })).toHaveAttribute("data-checked", "true");
  await reopened.fill("zzz");
  await expect(page.getByTestId("model-option")).toHaveCount(0);
  await expect(page.getByTestId("model-empty")).toHaveText("No matching models");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("model-search")).toBeHidden();
});

test("the model picker shows each model's developer logo and the thinking level has no brain icon", async () => {
  const { page } = crok;
  await sendPrompt(page, "hello there");
  await waitForIdle(page);

  const picker = page.getByTestId("model-picker");
  await expect(picker.getByTestId("model-logo")).toHaveAttribute("data-provider", "xai");
  const reasoning = page.getByTestId("reasoning-picker");
  await expect(reasoning).toBeVisible();
  await expect(reasoning.locator("svg")).toHaveCount(1);
  await expect(reasoning.locator("svg path")).toHaveAttribute("d", "m6 9.5 6 6 6-6");

  await picker.click();
  const options = page.getByTestId("model-option");
  await expect(options).toHaveCount(2);
  for (const index of [0, 1]) {
    await expect(options.nth(index).getByTestId("model-logo")).toHaveAttribute("data-provider", "xai");
  }
});
