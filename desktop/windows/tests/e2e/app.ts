// Starts the built Crok Desktop (npm run build) under Playwright, with the offline ACP fixture
// (desktop/macOS/Tests/Fixtures/mock-grok.py) as its harness and every piece of state in a temp folder.
import { _electron, type ElectronApplication, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROOT = path.resolve(__dirname, "..", "..");
export const FIXTURE = path.resolve(ROOT, "..", "macOS", "Tests", "Fixtures", "mock-grok.py");

export interface Launched {
  app: ElectronApplication;
  page: Page;
  /** The temp folder holding state, user data, CROK_HOME and the project. */
  home: string;
  /** The project folder the app opens (CROK_DESKTOP_TEST_FOLDER). */
  project: string;
  errors: string[];
  close(): Promise<void>;
}

export interface LaunchOptions {
  env?: Record<string, string>;
  /** Files to create in the project, by relative path. */
  files?: Record<string, string>;
  /** Make the project a git repository with one commit. */
  git?: boolean;
  /** Keep the state of an earlier launch (pass its home). */
  home?: string;
  /** The project folder's name ("project" by default). */
  projectName?: string;
}

function electronBinary(): string {
  // The electron package's main export is the path of its binary.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("electron") as unknown as string;
}

export async function launch(options: LaunchOptions = {}): Promise<Launched> {
  const home = options.home ?? fs.mkdtempSync(path.join(os.tmpdir(), "crok-e2e-"));
  const project = path.join(home, options.projectName ?? "project");
  fs.mkdirSync(project, { recursive: true });
  for (const [name, text] of Object.entries(options.files ?? { "README.md": "# Fixture project\n" })) {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
  }
  if (options.git) gitInit(project);
  const args = [ROOT];
  if (process.platform === "linux") args.push("--no-sandbox");
  const app = await _electron.launch({
    executablePath: electronBinary(),
    args,
    cwd: ROOT,
    env: {
      ...process.env as Record<string, string>,
      CROK_DESKTOP_HARNESS: FIXTURE,
      CROK_DESKTOP_STATE_FILE: path.join(home, "state.json"),
      CROK_DESKTOP_USER_DATA: path.join(home, "userdata"),
      CROK_DESKTOP_TEST_FOLDER: project,
      CROK_HOME: path.join(home, "crokhome"),
      CROK_DESKTOP_UI_TESTS: "1",
      CROK_FIXTURE_THINK_SECONDS: "2",
      CROK_CHANGELOG_OFFLINE: "1",
      ...options.env,
    },
  });
  const page = await app.firstWindow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.getByTestId("main-window").waitFor();
  return {
    app, page, home, project, errors,
    async close() {
      await app.close().catch(() => undefined);
      if (!options.home) fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

function gitInit(dir: string): void {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "Crok E2E", GIT_AUTHOR_EMAIL: "e2e@example.invalid", GIT_COMMITTER_NAME: "Crok E2E", GIT_COMMITTER_EMAIL: "e2e@example.invalid" } });
  git("init", "-q", "-b", "main");
  // The app commits from the Changes tab with the repository's own identity: a CI runner has none of its own.
  git("config", "user.name", "Crok E2E");
  git("config", "user.email", "e2e@example.invalid");
  // Keep the fixture's LF files as they are, whatever the machine's core.autocrlf says.
  git("config", "core.autocrlf", "false");
  git("add", "-A");
  git("commit", "-q", "-m", "Initial commit");
}

/** Opens the test project (CROK_DESKTOP_TEST_FOLDER) from the welcome screen, if it shows. */
export async function openProject(page: Page): Promise<void> {
  if (await page.getByTestId("project-group").count()) return;
  await page.getByTestId("open-first-project").click();
  await page.getByTestId("project-group").first().waitFor();
  await page.getByTestId("welcome").waitFor({ state: "detached" }).catch(() => undefined);
}

/** Types a prompt and sends it with Enter. */
export async function sendPrompt(page: Page, text: string): Promise<void> {
  const prompt = page.getByTestId("prompt-input");
  await prompt.fill(text);
  await prompt.press("Enter");
}

/** Waits until the selected task's turn has ended. */
export async function waitForIdle(page: Page): Promise<void> {
  await page.getByTestId("stop-button").waitFor({ state: "detached", timeout: 30_000 }).catch(() => undefined);
  await page.getByTestId("send-button").waitFor({ timeout: 30_000 });
}
