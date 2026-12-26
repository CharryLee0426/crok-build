// The Overview card's session cost moves while a task works, against the fixture harness: a model
// response bills mid-turn before the turn ends, and the task's subagents' spend is counted while
// they work and once they finish.
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, openProject, sendPrompt, waitForIdle, type Launched } from "./app";

let crok: Launched;
let gateDir: string;
let gate: string;

test.beforeEach(async () => {
  gateDir = fs.mkdtempSync(path.join(os.tmpdir(), "crok-gate-"));
  gate = path.join(gateDir, "open");
  crok = await launch({ env: { CROK_FIXTURE_GATE_FILE: gate } });
  await openProject(crok.page);
});

test.afterEach(async () => {
  expect(crok.errors, "renderer errors").toEqual([]);
  await crok.close();
  fs.rmSync(gateDir, { recursive: true, force: true });
});

async function openOverview(page: Page) {
  await page.getByTestId("toggle-overview").click();
  await expect(page.getByTestId("overview-card")).toBeVisible();
}

const costValue = (page: Page) => page.getByTestId("overview-cost-value");

test("the session cost moves with each model response before the turn ends", async () => {
  const { page } = crok;
  await openOverview(page);
  await sendPrompt(page, "fixture:live-cost");
  // The fixture bills the first model response ($0.10) and holds the turn open at the gate.
  await expect(costValue(page)).toHaveText("$0.10");
  await expect(page.getByTestId("stop-button")).toBeVisible();
  fs.writeFileSync(gate, "open");
  await waitForIdle(page);
  // The second response ($0.20) adds to the same session's total.
  await expect(costValue(page)).toHaveText("$0.30");
});

test("the session cost counts its subagents' spend while they work and once they finish", async () => {
  const { page } = crok;
  await openOverview(page);
  await sendPrompt(page, "fixture:live-cost fixture:subagents fixture:subagent-bill");
  // Main agent $0.10 plus the running subagent's spend so far ($0.25), while the turn is still held open.
  await expect(costValue(page)).toHaveText("$0.35");
  await expect(page.getByTestId("stop-button")).toBeVisible();
  await expect(page.getByTestId("overview-subagent")).toContainText("Inspect offline fixtures");
  fs.writeFileSync(gate, "open");
  await waitForIdle(page);
  // Main agent $0.10 + $0.20 plus the subagent's final bill $0.40, replacing the $0.25 it had reported.
  await expect(costValue(page)).toHaveText("$0.70");
  await expect(page.getByTestId("overview-cost").locator("button")).toHaveAttribute("title", /Includes subagents/);
});
