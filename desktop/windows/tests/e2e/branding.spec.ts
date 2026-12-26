import { expect, test, type Locator } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, openProject, sendPrompt, waitForIdle, type Launched } from "./app";
import { removeTree } from "../remove-tree";

// What the app calls the default agent and where its guides live. The harness reports the build agents by their
// canonical ids (grok-build, grok-build-plan); the app shows them as crok-build and never as grok-build. `/docs`
// opens the guides on crok.chenli.dev in the interface language. And in that language (Japanese here), the
// extension panels' buttons say their actions in Japanese while the harness still gets each action's English id.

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
  removeTree(crok.home);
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

// Every label an extension panel's row or footer button shows in English. None may show in a Japanese window.
const ENGLISH_ACTION_LABELS = [
  "Restart", "Sign in", "Use", "Run", "Reload", "Install", "Uninstall", "Inspect", "Forget", "Message", "Stop", "Status", "Pause",
  "Resume", "Clear", "Refresh", "Done", "Read in full", "Marketplace", "Add a note",
];

/** Checks that a panel's buttons say their actions in Japanese, and returns the actions' English ids. */
async function expectJapaneseActions(panel: Locator): Promise<string[]> {
  const actions = panel.getByTestId("feature-action");
  await expect(actions.first()).toBeVisible();
  const ids: string[] = [];
  for (const action of await actions.all()) {
    const id = (await action.getAttribute("data-action")) ?? "";
    const label = ((await action.textContent()) ?? "").trim();
    expect(label, `the ${id} button`).not.toBe("");
    expect(label, `the ${id} button says it in Japanese`).not.toMatch(/[A-Za-z]/);
    ids.push(id);
  }
  const labels = (await panel.getByRole("button").allTextContents()).map((text) => text.trim());
  for (const english of ENGLISH_ACTION_LABELS) expect(labels, `no button says ${english}`).not.toContain(english);
  await expect(panel.getByTestId("feature-refresh")).toHaveText("更新");
  await expect(panel.getByRole("button", { name: "閉じる" })).toBeVisible();
  return ids;
}

test("the extension panels show no English action labels", async () => {
  const { page } = crok;
  const panel = page.getByTestId("feature-panel");
  // Each panel's actions, then its title and the hint under it (null: the panel has none).
  const panels: Array<[string, string[], string, string | null]> = [
    ["/skills", ["Use"], "スキル", "Crokが使えるスキルです。「使用」を押すと、そのスキルでプロンプトを始められます。"],
    ["/config-agents", ["Inspect"], "エージェント定義", null],
    ["/personas", ["Inspect"], "ペルソナ", null],
    ["/mcps", ["Restart"], "MCPサーバー", "Crok、Claude、Cursorの設定にあるサーバーです。オフにしたサーバーのツールは、このタスクから見えなくなります。"],
  ];
  for (const [command, ids, title, hint] of panels) {
    await sendPrompt(page, command);
    await expect(panel, command).toBeVisible();
    expect(new Set(await expectJapaneseActions(panel)), command).toEqual(new Set(ids));
    await expect(panel.getByRole("heading", { level: 2 }), command).toHaveText(title);
    if (hint) await expect(panel.getByTestId("feature-hint"), command).toHaveText(hint);
    else await expect(panel.getByTestId("feature-hint"), command).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  }
});

test("the side panel's tabs and Git buttons are Japanese", async () => {
  const { page } = crok;
  const side = page.getByTestId("side-panel");
  if (!(await side.count())) await page.getByTestId("toggle-side-panel").click();
  await expect(side).toBeVisible();
  const tabs: Array<[string, string]> = [["files", "ファイル"], ["changes", "変更"], ["terminal", "ターミナル"], ["browser", "ブラウザ"], ["sideChat", "サイドチャット"]];
  for (const [id, title] of tabs) await expect(page.getByTestId(`side-tab-${id}`), id).toHaveAttribute("title", title);
  await page.getByTestId("side-tab-changes").click();
  const changes = page.getByTestId("changes-tab");
  await expect(changes.getByRole("button", { name: "プル", exact: true })).toBeVisible();
  await expect(changes.getByRole("button", { name: "プッシュ", exact: true })).toBeVisible();
  await expect(changes.getByTestId("commit-button")).toHaveText("コミット");
  await page.getByTestId("close-side-panel").click();
  await expect(side).toHaveCount(0);
});

test("a skill's Use asks in Japanese and still runs the skill", async () => {
  const { page } = crok;
  const panel = page.getByTestId("feature-panel");
  await sendPrompt(page, "/skills");
  await expect(panel).toBeVisible();
  const use = panel.getByTestId("feature-row").first().getByTestId("feature-action");
  await expect(use).toHaveText("使用");
  await use.click();
  await expect(panel.getByTestId("feature-action-input")).toHaveAttribute("placeholder", "引数（任意）");
  await expect(panel.getByTestId("feature-action-submit")).toHaveText("使用");
  await panel.getByTestId("feature-action-input").fill("最新の差分");
  await panel.getByTestId("feature-action-submit").click();
  // The English "Use" leaves the skill's command in the prompt, as in English.
  await expect(panel).toBeHidden();
  await expect(page.getByTestId("prompt-input")).toHaveValue(/^\/\S*code-review 最新の差分$/);
  await page.getByTestId("prompt-input").fill("");
});

test("a running subagent's buttons are Japanese and still reach the harness", async () => {
  const { page } = crok;
  const panel = page.getByTestId("feature-panel");
  await sendPrompt(page, "fixture:subagents fixture:wait");
  await expect(page.getByTestId("stop-button")).toBeVisible();
  await page.getByTestId("subagent-strip").click();
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("feature-action")).toHaveCount(3);
  expect(await expectJapaneseActions(panel)).toEqual(["Inspect", "Message", "Stop"]);
  await expect(panel.getByTestId("feature-action")).toHaveText(["確認", "メッセージ", "停止"]);

  await panel.locator('[data-testid="feature-action"][data-action="Message"]').click();
  await expect(panel.getByTestId("feature-action-input")).toHaveAttribute("placeholder", "サブエージェントへのメッセージ");
  await expect(panel.getByTestId("feature-action-submit")).toHaveText("メッセージ");
  await expect(panel.getByTestId("feature-action-submit")).toBeDisabled();
  await panel.getByTestId("feature-action-input").fill("進み具合は？");
  await panel.getByTestId("feature-action-submit").click();
  await expect(panel.getByTestId("feature-action-input")).toBeHidden();
  await expect(panel.getByTestId("feature-error")).toBeHidden();

  // 停止 sends the English "Stop": the harness cancels the subagent, and its row offers only 確認 (Inspect).
  await panel.locator('[data-testid="feature-action"][data-action="Stop"]').click();
  await expect(panel.getByTestId("feature-action")).toHaveCount(1);
  await expect(panel.getByTestId("feature-action")).toHaveAttribute("data-action", "Inspect");
  await expect(panel.getByTestId("feature-action")).toHaveText("確認");
  await expect(panel.getByTestId("feature-row")).toContainText("cancelled");

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await page.getByTestId("stop-button").click();
  await waitForIdle(page);
});
