import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, openProject, sendPrompt, waitForIdle, ROOT } from "../e2e/app";

// Crok Desktop in each interface language for the online docs: written to relay/public/docs/screenshots as
// desktop-<screen>.<lang>.png (or DOCS_SCREENSHOT_DIR). The window is a fixed size so every language frames alike.
const LANGS = (process.env.DOCS_SCREENSHOT_LANGS ?? "en,zh-Hans,ja,es,fr,de").split(",");
const OUT = process.env.DOCS_SCREENSHOT_DIR ?? path.resolve(ROOT, "..", "..", "relay", "public", "docs", "screenshots");
const WIDTH = 1180;
/** The prompt the screenshots' task starts with; the fixture answers it in the same language (CROK_FIXTURE_DOCS). */
const PROMPTS: Record<string, string> = {
  en: "Add a dark mode toggle to the settings page",
  "zh-Hans": "在设置页面添加深色模式开关",
  ja: "設定ページにダークモードの切り替えを追加して",
  es: "Añade un interruptor de modo oscuro a la página de ajustes",
  fr: "Ajoute un interrupteur de mode sombre à la page des réglages",
  de: "Füge der Einstellungsseite einen Schalter für den Dunkelmodus hinzu",
};
const HEIGHT = 760;

for (const lang of LANGS) {
  test(`Crok Desktop in ${lang}`, async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "crok-docs-shot-"));
    fs.mkdirSync(path.join(home, "crokhome"), { recursive: true });
    fs.writeFileSync(path.join(home, "crokhome", "config.toml"), `[ui]\nui_language = "${lang}"\ntheme = "light"\n`);
    const crok = await launch({ home, git: true, env: { CROK_FIXTURE_DOCS: lang }, projectName: "web-app", files: { "README.md": "# web-app\n", "src/app.ts": "export const app = 1;\n" } });
    try {
      const { page, app } = crok;
      await app.evaluate(({ BrowserWindow }, size) => {
        const win = BrowserWindow.getAllWindows()[0];
        win.setSize(size.width, size.height);
        win.center();
      }, { width: WIDTH, height: HEIGHT });
      await page.emulateMedia({ colorScheme: "light" });
      await openProject(page);
      await sendPrompt(page, PROMPTS[lang] ?? PROMPTS.en);
      await waitForIdle(page);
      await page.waitForTimeout(800);
      const shot = async (name: string) => {
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(OUT, `desktop-${name}.${lang}.png`) });
      };
      await shot("task");

      // Agent definitions: the built-in build agents are shown as crok-build.
      const panel = page.getByTestId("feature-panel");
      await sendPrompt(page, "/config-agents");
      await expect(panel).toBeVisible();
      await expect(panel).toContainText("crok-build");
      await shot("agent-definitions");
      await page.keyboard.press("Escape");

      await sendPrompt(page, "/skills");
      await expect(panel).toBeVisible();
      await shot("skills");
      await page.keyboard.press("Escape");

      await sendPrompt(page, "/mcps");
      await expect(panel).toBeVisible();
      await shot("mcps");
      await page.keyboard.press("Escape");

      await page.keyboard.press("Control+Comma");
      await expect(page.getByTestId("settings")).toBeVisible();
      await page.getByTestId("settings-tab-remote").click();
      await shot("settings-remote");
      await page.getByTestId("close-settings").click();

      expect(crok.errors.filter((e) => !/ERR_|net::/.test(e))).toEqual([]);
    } finally {
      await crok.close();
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
}
