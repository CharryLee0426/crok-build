import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, openProject, sendPrompt, waitForIdle, type Launched } from "./app";

// What the app calls the default agent and where its guides live. The harness reports the build agents by their
// canonical ids (grok-build, grok-build-plan); the app shows them as crok-build and never as grok-build. `/docs`
// opens the guides on crok.chenli.dev in the interface language.

let crok: Launched;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "crok-e2e-"));
  fs.mkdirSync(path.join(home, "crokhome"), { recursive: true });
  fs.writeFileSync(path.join(home, "crokhome", "config.toml"), `[ui]\nui_language = "ja"\n`);
  // CROK_FIXTURE_DOCS makes the fixture report the real agent list (and Japanese replies).
  crok = await launch({ home, git: true, env: { CROK_FIXTURE_DOCS: "ja" } });
  await crok.app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as { __opened?: string[] }).__opened = opened;
    shell.openExternal = async (url: string) => {
      opened.push(url);
    };
  });
  await openProject(crok.page);
  await sendPrompt(crok.page, "こんにちは");
  await waitForIdle(crok.page);
});

test.afterAll(async () => {
  expect(crok.errors, "renderer errors").toEqual([]);
  await crok.close();
  fs.rmSync(crok.home, { recursive: true, force: true });
});

const opened = () => crok.app.evaluate(() => (globalThis as { __opened?: string[] }).__opened ?? []);

test("Agent definitions shows the build agents as crok-build", async () => {
  const { page } = crok;
  const panel = page.getByTestId("feature-panel");
  await sendPrompt(page, "/config-agents");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("crok-build");
  await expect(panel).toContainText("crok-build-plan");
  await expect(panel).toContainText("general-purpose");
  await expect(panel).not.toContainText(/grok[- ]build/i);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("no screen of the task calls anything grok-build", async () => {
  await expect(crok.page.locator("body")).not.toContainText(/grok[- ]build/i);
});

test("/docs opens the guides in the interface language", async () => {
  const { page } = crok;
  await sendPrompt(page, "/docs");
  await expect.poll(opened).toEqual(["https://crok.chenli.dev/docs/ja"]);
  await sendPrompt(page, "/docs hooks");
  await expect.poll(opened).toEqual(["https://crok.chenli.dev/docs/ja", "https://crok.chenli.dev/docs/ja?q=hooks"]);
  await sendPrompt(page, "/guides サブエージェント");
  await expect.poll(async () => (await opened()).at(-1)).toBe(`https://crok.chenli.dev/docs/ja?q=${encodeURIComponent("サブエージェント")}`);
});
