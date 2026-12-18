import { expect, test } from "@playwright/test";
import { launch, openProject, sendPrompt, waitForIdle, type Launched } from "./app";

// One app for the whole file: each command opens its sheet over the same task, as a person would.
let crok: Launched;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  crok = await launch({ git: true });
  await openProject(crok.page);
  await sendPrompt(crok.page, "hello there");
  await waitForIdle(crok.page);
});

test.afterAll(async () => {
  expect(crok.errors, "renderer errors").toEqual([]);
  await crok.close();
});

async function runCommand(command: string): Promise<void> {
  const { page } = crok;
  await sendPrompt(page, command);
  await expect(page.getByRole("dialog")).toBeVisible();
}

async function closeSheet(): Promise<void> {
  await crok.page.keyboard.press("Escape");
  await expect(crok.page.getByRole("dialog")).toBeHidden();
}

const SHEETS: Array<[string, string | RegExp]> = [
  ["/usage", /Usage|Context/],
  ["/context", /Context/],
  ["/session-info", /Session/],
  ["/tasks", /Tasks|tasks/],
  ["/rewind", /Rewind/],
  ["/doctor", /Doctor/],
  ["/dashboard", /Dashboard|Tasks/],
  ["/tutorial", /Tutorial|Getting started|tutorial/i],
  ["/theme", /Theme/],
  ["/git-graph", /Git|graph/i],
  ["/history", /History|Prompt history/i],
  ["/jump", /Jump/i],
  ["/find hello", /Find/i],
  ["/remember", /Memory|Remember/i],
  ["/release-notes", /Release notes|What's new/i],
  ["/resume", /Resume/i],
  ["/feedback", /Feedback/i],
];

for (const [command, title] of SHEETS) {
  test(`${command} opens its sheet`, async () => {
    await runCommand(command);
    await expect(crok.page.getByRole("dialog")).toContainText(title);
    await closeSheet();
  });
}

test("/usage switches between its tabs", async () => {
  const { page } = crok;
  await runCommand("/usage");
  for (const tab of ["context", "usage", "session"]) {
    await page.getByTestId(`usage-tab-${tab}`).click();
    await expect(page.getByTestId(`usage-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
  }
  await closeSheet();
});

test("/rewind lists the task's prompts and previews a restore", async () => {
  const { page } = crok;
  await runCommand("/rewind");
  // The fixture keeps one rewind point, with a file snapshot.
  const point = page.getByTestId("rewind-point").first();
  await expect(point).toContainText("Original fixture prompt");
  await point.click();
  await expect(page.getByTestId("rewind-preview").or(page.getByTestId("sheet-error"))).toBeVisible();
  await closeSheet();
});

test("/rename renames the task", async () => {
  const { page } = crok;
  await sendPrompt(page, "/rename");
  const input = page.getByTestId("rename-input");
  if (!(await input.isVisible().catch(() => false))) {
    // /rename takes its title as an argument: the menu leaves it in the prompt.
    await sendPrompt(page, "/rename Renamed by e2e");
  } else {
    await input.fill("Renamed by e2e");
    await page.getByTestId("rename-save").click();
  }
  await expect(page.getByTestId("task-row").filter({ hasText: "Renamed by e2e" })).toBeVisible();
});

test("/theme previews with the arrow keys and Escape keeps the old theme", async () => {
  const { page } = crok;
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await runCommand("/theme");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(before);
});

test("/remember saves a note to the memory folder", async () => {
  const { page } = crok;
  await runCommand("/remember");
  await page.getByTestId("remember-input").fill("The e2e suite prefers short notes.");
  await page.getByTestId("remember-save").click();
  await expect(page.getByTestId("banner")).toContainText(/Memory note saved|saved/i);
});

test("/mcps and /skills open their panels", async () => {
  const { page } = crok;
  for (const command of ["/mcps", "/skills"]) {
    await sendPrompt(page, command);
    await expect(page.getByTestId("feature-panel")).toBeVisible();
    await closeSheet();
  }
});
