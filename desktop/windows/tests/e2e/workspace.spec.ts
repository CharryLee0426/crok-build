import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { launch, openProject, sendPrompt, waitForIdle, type Launched } from "./app";

let crok: Launched;

test.beforeEach(async () => {
  crok = await launch({ git: true, files: { "README.md": "# Fixture project\n", "src/main.txt": "hello from the fixture\n" } });
  await openProject(crok.page);
});

test.afterEach(async () => {
  expect(crok.errors, "renderer errors").toEqual([]);
  await crok.close();
});

test.describe("keyboard shortcuts", () => {
  test("Ctrl+Shift+P opens the command palette, which runs a command", async () => {
    const { page } = crok;
    await page.keyboard.press("Control+Shift+P");
    await expect(page.getByTestId("palette")).toBeVisible();
    await page.getByTestId("palette-input").fill("dashboard");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("palette")).toBeHidden();
    await expect(page.getByRole("dialog")).toContainText(/Dashboard/i);
  });

  test("Ctrl+K searches tasks", async () => {
    const { page } = crok;
    await sendPrompt(page, "a findable task");
    await waitForIdle(page);
    await page.keyboard.press("Control+K");
    await expect(page.getByTestId("palette")).toHaveAttribute("data-mode", "tasks");
    await page.getByTestId("palette-input").fill("findable");
    await expect(page.getByTestId("palette-item").first()).toContainText("a findable task");
  });

  test("Ctrl+, opens Settings and every tab renders", async () => {
    const { page } = crok;
    await page.keyboard.press("Control+Comma");
    await expect(page.getByTestId("settings")).toBeVisible();
    for (const tab of ["general", "behavior", "accounts", "remote", "crok"]) {
      await page.getByTestId(`settings-tab-${tab}`).click();
      await expect(page.getByTestId("settings")).toBeVisible();
    }
    await page.getByTestId("close-settings").click();
    await expect(page.getByTestId("settings")).toBeHidden();
  });

  test("Ctrl+B hides and shows the sidebar", async () => {
    const { page } = crok;
    await expect(page.getByTestId("sidebar")).toBeVisible();
    await page.keyboard.press("Control+B");
    await expect(page.getByTestId("sidebar")).toBeHidden();
    await page.keyboard.press("Control+B");
    await expect(page.getByTestId("sidebar")).toBeVisible();
  });

  test("Ctrl+N starts a new task", async () => {
    const { page } = crok;
    await sendPrompt(page, "first task");
    await waitForIdle(page);
    await page.keyboard.press("Control+N");
    await expect(page.getByTestId("user-message")).toHaveCount(0);
    await expect(page.getByTestId("prompt-input")).toBeFocused();
  });

  test("Ctrl+J in the prompt inserts a newline instead of toggling the side panel", async () => {
    const { page } = crok;
    const prompt = page.getByTestId("prompt-input");
    await prompt.fill("line one");
    await prompt.press("Control+J");
    await prompt.pressSequentially("line two");
    await expect(prompt).toHaveValue("line one\nline two");
    await expect(page.getByTestId("side-panel")).toHaveCount(0);
  });
});

test.describe("side panel", () => {
  test("Files lists the project and previews a file", async () => {
    const { page } = crok;
    await page.getByTestId("toggle-side-panel").click();
    await page.getByTestId("side-tab-files").click();
    await expect(page.getByTestId("file-row").filter({ hasText: "README.md" })).toBeVisible();
    await page.getByTestId("file-row").filter({ hasText: "README.md" }).click();
    await expect(page.getByTestId("file-preview")).toContainText("Fixture project");
  });

  test("Changes shows an edited file and commits it", async () => {
    const { page, project } = crok;
    fs.writeFileSync(path.join(project, "README.md"), "# Fixture project\n\nEdited by the e2e suite.\n");
    await page.getByTestId("toggle-side-panel").click();
    await page.getByTestId("side-tab-changes").click();
    const row = page.getByTestId("change-row").filter({ hasText: "README.md" });
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.getByTestId("change-diff")).toContainText("Edited by the e2e suite.");
    await page.getByTestId("commit-message").fill("Edit the README");
    await page.getByTestId("commit-button").click();
    await expect(page.getByTestId("change-row")).toHaveCount(0);
  });

  test("Terminal runs a shell in the project", async () => {
    const { page } = crok;
    await page.keyboard.press("Control+Backquote");
    await expect(page.getByTestId("side-panel")).toHaveAttribute("data-tab", "terminal");
    const host = page.getByTestId("terminal-host");
    await expect(host).toBeVisible();
    await host.click();
    await page.keyboard.type("echo crok-e2e-$((40+2))\r");
    await expect(host).toContainText("crok-e2e-42", { timeout: 30_000 }); // PowerShell can take a while to start on Windows
  });

  test("Side chat asks a side question about the task", async () => {
    const { page } = crok;
    await sendPrompt(page, "hello there");
    await waitForIdle(page);
    await page.getByTestId("toggle-side-panel").click();
    await page.getByTestId("side-tab-sideChat").click();
    await page.getByTestId("side-chat-input").fill("what is this task about?");
    await page.getByTestId("side-chat-input").press("Enter");
    await expect(page.getByTestId("side-chat-question")).toContainText("what is this task about?");
    await expect(page.getByTestId("side-chat-answer")).toBeVisible();
  });

  test("Overview shows the task's cost and changes", async () => {
    const { page } = crok;
    await sendPrompt(page, "fixture:cost");
    await waitForIdle(page);
    await page.getByTestId("toggle-overview").click();
    await expect(page.getByTestId("overview-card")).toBeVisible();
    await expect(page.getByTestId("overview-cost-value")).toContainText("$");
  });
});
