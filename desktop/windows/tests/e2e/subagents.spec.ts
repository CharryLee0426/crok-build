// Subagents' answers and spend, end to end against the fixture harness (the macOS SubagentAnswerTests'
// harness-driven cases): the answer is drawn as Markdown in the Overview card and opens in full; one
// that finished without sending its answer is read from the harness's record or asked of the harness;
// and the session's usage counts what the subagent spent.
import { expect, test, type Page } from "@playwright/test";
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

/** Opens the Overview card and the fixture subagent's row in it. */
async function openSubagentRow(page: Page) {
  if (!(await page.getByTestId("overview-card").isVisible())) await page.getByTestId("toggle-overview").click();
  const row = page.getByTestId("overview-subagent").filter({ hasText: "Inspect offline fixtures" });
  await expect(row).toBeVisible();
  await row.getByTestId("overview-subagent-toggle").click();
  return row;
}

test("a subagent's Markdown answer shows in the Overview card and opens in full", async () => {
  const { page } = crok;
  await sendPrompt(page, "fixture:subagents");
  await waitForIdle(page);
  const row = await openSubagentRow(page);
  const answer = row.getByTestId("subagent-answer");
  await expect(answer.locator("h2")).toHaveText("Fixture findings");
  await expect(answer.locator("table")).toContainText("alpha");
  await expect(answer.locator("strong")).toHaveText("Two");

  await row.getByTestId("subagent-open-answer").click();
  const sheet = page.getByTestId("subagent-answer-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("subagent-answer").locator("h2")).toHaveText("Fixture findings");
  await expect(sheet.getByTestId("subagent-answer-subtitle")).toContainText("completed");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("an answer missing from the finish notification is read from the harness's record", async () => {
  const { page } = crok;
  await sendPrompt(page, "fixture:subagents fixture:subagent-silent fixture:subagent-record");
  await waitForIdle(page);
  const row = await openSubagentRow(page);
  await expect(row.getByTestId("subagent-answer").locator("h2")).toHaveText("Fixture findings");
});

test("an answer missing from the notification and the record is asked of the harness", async () => {
  const { page } = crok;
  await sendPrompt(page, "fixture:subagents fixture:subagent-silent");
  await waitForIdle(page);
  const row = await openSubagentRow(page);
  await expect(row.getByTestId("subagent-answer").locator("h2")).toHaveText("Fixture findings");
});

test("the session's usage counts the subagent's spend and says it is included", async () => {
  const { page } = crok;
  await sendPrompt(page, "fixture:subagents fixture:subagent-bill fixture:cost");
  await waitForIdle(page);
  await page.getByTestId("toggle-overview").click();
  // The turn's bill and the subagent's final bill ($0.40) together.
  await expect.poll(async () => Number((await page.getByTestId("overview-cost-value").textContent())?.replace(/[^0-9.]/g, "") || 0)).toBeGreaterThan(0.4);
  await sendPrompt(page, "/usage");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Includes");
  await expect(dialog).toContainText("1 subagent");
});
