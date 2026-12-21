import { expect, test, type Locator } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, openProject, sendPrompt, waitForIdle } from "./app";

/** A file: URL as the path the main process wrote. */
function fileFromURL(url: string): string {
  const pathname = decodeURIComponent(new URL(url).pathname);
  return pathname.replace(/^\/([A-Za-z]:)/, "$1");
}

/** Runs JavaScript inside the trace page shown by the webview. */
async function webviewText(webview: Locator, expression: string): Promise<string> {
  return webview.evaluate(async (element, code) => {
    const view = element as unknown as { executeJavaScript?: (source: string) => Promise<unknown> };
    if (typeof view.executeJavaScript !== "function") return "";
    return String((await view.executeJavaScript(code)) ?? "");
  }, expression);
}

test("the trace explores the task's exported HTML page, reloads it and saves a copy", async () => {
  const saved = path.join(os.tmpdir(), `crok-e2e-trace-${process.pid}-${Date.now()}.html`);
  const crok = await launch({ env: { CROK_DESKTOP_TEST_SAVE_FILE: saved } });
  try {
    const { page } = crok;
    await openProject(page);
    await sendPrompt(page, "hello there");
    await waitForIdle(page);
    await sendPrompt(page, "/trace");
    await expect(page.getByTestId("trace-sheet")).toBeVisible();
    const webview = page.getByTestId("trace-webview");
    await expect(webview).toBeVisible();
    const firstURL = await webview.getAttribute("src");
    expect(firstURL).toMatch(/^file:\/\/\/.*\.html$/);
    const firstFile = fileFromURL(firstURL!);
    await expect.poll(() => fs.existsSync(firstFile)).toBe(true);
    const exported = fs.readFileSync(firstFile, "utf8");
    expect(exported).toContain("fixture-trace-timeline");
    expect(exported).toContain("fixture-trace-transcript");
    await expect.poll(() => webviewText(webview, "document.getElementById('fixture-trace-title')?.textContent ?? ''")).toBe("Trace - Crok Build");
    await expect.poll(() => webviewText(webview, "document.documentElement.dataset.traceLoaded ?? ''")).toBe("true");

    await page.getByTestId("trace-reload").click();
    await expect.poll(() => webview.getAttribute("src")).not.toBe(firstURL);
    const secondFile = fileFromURL((await webview.getAttribute("src"))!);
    await expect.poll(() => fs.existsSync(secondFile)).toBe(true);
    await expect.poll(() => fs.existsSync(firstFile)).toBe(false);

    await page.getByTestId("trace-save").click();
    await expect(page.getByTestId("banner")).toContainText("Saved trace");
    await expect.poll(() => fs.existsSync(saved)).toBe(true);
    expect(fs.readFileSync(saved, "utf8")).toBe(fs.readFileSync(secondFile, "utf8"));

    await page.getByTestId("trace-done").click();
    await expect(page.getByTestId("trace-sheet")).toBeHidden();
    await expect.poll(() => fs.existsSync(secondFile)).toBe(false);
    expect(crok.errors, "renderer errors").toEqual([]);
  } finally {
    await crok.close();
    fs.rmSync(saved, { force: true });
  }
});

test("a long trace exports and renders whole, past the 2 MiB text-preview limit", async () => {
  const crok = await launch({ env: { CROK_FIXTURE_TRACE_BYTES: "3000000" } });
  try {
    const { page } = crok;
    await openProject(page);
    await sendPrompt(page, "hello there");
    await waitForIdle(page);
    await sendPrompt(page, "/trace");
    const webview = page.getByTestId("trace-webview");
    await expect(webview).toBeVisible();
    const file = fileFromURL((await webview.getAttribute("src"))!);
    await expect.poll(() => (fs.existsSync(file) ? fs.statSync(file).size : 0)).toBeGreaterThan(2_500_000);
    await expect.poll(() => webviewText(webview, "document.getElementById('fixture-trace-tail')?.textContent ?? ''")).toBe("END-OF-LONG-TRACE");
    await expect.poll(() => webviewText(webview, "document.documentElement.dataset.traceLoaded ?? ''")).toBe("true");
    expect(crok.errors, "renderer errors").toEqual([]);
  } finally {
    await crok.close();
  }
});

test("/trace shows export failures and retries", async () => {
  const log = path.join(os.tmpdir(), `crok-e2e-trace-log-${process.pid}-${Date.now()}.jsonl`);
  const crok = await launch({ env: { CROK_FIXTURE_TRACE_FAIL: "1", CROK_FIXTURE_TRACE_LOG: log } });
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).length : 0);
  try {
    const { page } = crok;
    await openProject(page);
    await sendPrompt(page, "hello there");
    await waitForIdle(page);
    await sendPrompt(page, "/trace");
    await expect(page.getByTestId("trace-failed")).toBeVisible();
    await expect(page.getByTestId("trace-error")).toContainText("could not read events.jsonl");
    await expect.poll(calls).toBe(1);
    await page.getByTestId("trace-retry").click();
    await expect.poll(calls).toBe(2);
    await expect(page.getByTestId("trace-failed")).toBeVisible();
    expect(crok.errors, "renderer errors").toEqual([]);
  } finally {
    await crok.close();
    fs.rmSync(log, { force: true });
  }
});

test("/trace refuses a session that has not been recorded", async () => {
  const crok = await launch();
  try {
    const { page } = crok;
    await openProject(page);
    await sendPrompt(page, "hello there");
    await waitForIdle(page);
    const sessions = path.join(crok.home, "crokhome", "sessions");
    await expect.poll(() => fs.existsSync(sessions)).toBe(true);
    fs.rmSync(sessions, { recursive: true, force: true });
    await sendPrompt(page, "/trace");
    await expect(page.getByTestId("banner")).toContainText("This session has not been recorded yet");
    await expect(page.getByTestId("trace-sheet")).toHaveCount(0);
    expect(crok.errors, "renderer errors").toEqual([]);
  } finally {
    await crok.close();
  }
});
