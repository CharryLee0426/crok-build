import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { launch, openProject, type Launched } from "./app";

let crok: Launched;

test.beforeEach(async () => {
  crok = await launch({ git: true, files: { "README.md": "# Fixture project\n" } });
  await openProject(crok.page);
});

test.afterEach(async () => {
  expect(crok.errors, "renderer errors").toEqual([]);
  await crok.close();
});

test("the composer footer shows the branch, creates a branch and switches back", async () => {
  const { page, project } = crok;
  const branch = page.getByTestId("git-branch-picker");
  await expect(branch).toContainText("main");

  await branch.click();
  const search = page.getByTestId("branch-search");
  await expect(search).toBeFocused();
  await expect(page.getByTestId("branch-option").filter({ hasText: "main" })).toBeVisible();

  await search.fill("feature/e2e");
  await expect(page.getByTestId("branch-create")).toContainText("Create branch “feature/e2e”");
  await page.getByTestId("branch-create").click();
  await expect(page.getByTestId("branch-popover")).toBeHidden();
  await expect(branch).toContainText("feature/e2e");
  await expect(page.getByTestId("banner")).toContainText("Switched to feature/e2e");
  expect(execFileSync("git", ["branch", "--show-current"], { cwd: project }).toString().trim()).toBe("feature/e2e");

  await branch.click();
  await page.getByTestId("branch-search").fill("main");
  await page.getByTestId("branch-option").filter({ hasText: "main" }).first().click();
  await expect(branch).toContainText("main");
  await expect(page.getByTestId("banner")).toContainText("Switched to main");
  expect(execFileSync("git", ["branch", "--show-current"], { cwd: project }).toString().trim()).toBe("main");
});

test("the Git Graph button opens the commit graph", async () => {
  const { page } = crok;
  await page.getByTestId("git-graph-button").click();
  const sheet = page.getByTestId("git-graph-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Initial commit");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});
