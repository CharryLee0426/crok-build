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

test("a prompt starts a task, streams the reply and clears the prompt", async () => {
  const { page } = crok;
  await sendPrompt(page, "hello there");
  await expect(page.getByTestId("task-row").first()).toContainText("hello there");
  await expect(page.getByTestId("user-message").first()).toContainText("hello there");
  await expect(page.getByTestId("assistant-message").first()).toContainText("offline test fixture");
  await expect(page.getByTestId("plan-card")).toBeVisible();
  await expect(page.getByTestId("tool-call").first()).toBeVisible();
  await expect(page.getByTestId("prompt-input")).toHaveValue("");
  await waitForIdle(page);
  await expect(page.getByTestId("window-title")).toContainText("hello there");
});

test("a permission request shows an approval card that answers the harness", async () => {
  const { page } = crok;
  await sendPrompt(page, "fixture:permission");
  const card = page.getByTestId("approval-card");
  await expect(card).toBeVisible();
  await card.getByTestId("approval-option").first().click();
  await expect(card).toBeHidden();
  await waitForIdle(page);
  await expect(page.getByTestId("assistant-message").last()).toBeVisible();
});

test("a question card takes an answer", async () => {
  const { page } = crok;
  await sendPrompt(page, "fixture:question");
  const card = page.getByTestId("question-card");
  await expect(card).toBeVisible();
  await card.getByTestId("question-option").first().click();
  const submit = card.getByTestId("question-submit");
  if (await submit.isVisible()) await submit.click();
  await expect(card).toBeHidden();
  await waitForIdle(page);
});

test("Stop ends a running turn", async () => {
  const { page } = crok;
  await sendPrompt(page, "fixture:wait");
  await expect(page.getByTestId("stop-button")).toBeVisible();
  await page.getByTestId("stop-button").click();
  await expect(page.getByTestId("send-button")).toBeVisible();
});

test("Ctrl+. stops a running turn", async () => {
  const { page } = crok;
  await sendPrompt(page, "fixture:wait");
  await expect(page.getByTestId("stop-button")).toBeVisible();
  await page.keyboard.press("Control+Period");
  await expect(page.getByTestId("send-button")).toBeVisible();
});

test("a prompt sent mid-turn is queued and sent when the turn ends", async () => {
  const { page } = crok;
  await sendPrompt(page, "fixture:think");
  await expect(page.getByTestId("stop-button")).toBeVisible();
  await sendPrompt(page, "and then this");
  await expect(page.getByTestId("queue-entry")).toHaveCount(1);
  await expect(page.getByTestId("user-message").filter({ hasText: "and then this" })).toBeVisible({ timeout: 30_000 });
  await waitForIdle(page);
});

test("the slash menu filters commands and Enter runs the highlighted one", async () => {
  const { page } = crok;
  const prompt = page.getByTestId("prompt-input");
  await prompt.fill("/dashb");
  await expect(page.getByTestId("slash-menu")).toBeVisible();
  await expect(page.getByTestId("slash-item").first()).toContainText("dashboard");
  await prompt.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(prompt).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("Tab completes a command that takes an argument", async () => {
  const { page } = crok;
  const prompt = page.getByTestId("prompt-input");
  await prompt.fill("/rena");
  await expect(page.getByTestId("slash-menu")).toBeVisible();
  await prompt.press("Tab");
  await expect(prompt).toHaveValue(/^\/rename /);
});

test("an unknown command is refused with a banner", async () => {
  const { page } = crok;
  await sendPrompt(page, "hello");
  await waitForIdle(page);
  await sendPrompt(page, "/definitely-not-a-command");
  await expect(page.getByTestId("banner")).toContainText("Unknown command");
});

test("plan mode can be switched on from the composer", async () => {
  const { page } = crok;
  await sendPrompt(page, "hello");
  await waitForIdle(page);
  const toggle = page.getByTestId("plan-toggle");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
});

test("tasks persist across a restart", async () => {
  const { page, home } = crok;
  await sendPrompt(page, "remember this task");
  await waitForIdle(page);
  await crok.app.close();
  const again = await launch({ home });
  try {
    await expect(again.page.getByTestId("task-row").filter({ hasText: "remember this task" })).toBeVisible();
    await again.page.getByTestId("task-row").filter({ hasText: "remember this task" }).click();
    await expect(again.page.getByTestId("user-message").first()).toContainText("remember this task");
  } finally {
    await again.app.close();
  }
  expect(again.errors, "renderer errors after restart").toEqual([]);
});
