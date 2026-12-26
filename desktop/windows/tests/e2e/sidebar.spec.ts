// The sidebar's local project limits and the Other computers folds and session limits, against the
// fixture harness's remote-session list.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launch, openProject } from "./app";
import { removeTree } from "../remove-tree";

test("a local project shows five tasks and the rest behind Show N more", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "crok-e2e-sidebar-"));
  const project = path.join(home, "project");
  const now = Date.now();
  fs.writeFileSync(path.join(home, "state.json"), JSON.stringify({
    projects: [{ id: "local-project", path: project }],
    conversations: Array.from({ length: 7 }, (_, i) => ({
      id: `local-task-${i + 1}`, projectID: "local-project", title: `Local task ${i + 1}`,
      updatedAt: now - i * 1000, isArchived: false, isPinned: false,
    })),
    selectedProjectID: "local-project",
    selectedConversationID: null,
  }));
  const crok = await launch({ home });
  try {
    const { page } = crok;
    await openProject(page);
    const rows = page.getByTestId("task-row");
    await expect(rows).toHaveCount(5);
    await expect(page.getByText("Local task 1")).toBeVisible();
    await expect(page.getByText("Local task 6")).toHaveCount(0);
    const more = page.getByTestId("project-show-more");
    await expect(more).toHaveText("Show 2 more");

    await more.click();
    await expect(rows).toHaveCount(7);
    await expect(page.getByText("Local task 6")).toBeVisible();
    await expect(more).toHaveText("Show less");

    await more.click();
    await expect(rows).toHaveCount(5);
    await expect(page.getByText("Local task 6")).toHaveCount(0);
    await expect(more).toHaveText("Show 2 more");

    await page.getByTestId("project-toggle").click();
    await expect(rows).toHaveCount(0);
    await page.getByTestId("project-toggle").click();
    await expect(rows).toHaveCount(5);
    expect(crok.errors, "renderer errors").toEqual([]);
  } finally {
    await crok.close();
    removeTree(home);
  }
});

test("Other computers fold by computer and project, and limit sessions behind Show N more", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "crok-e2e-remote-"));
  const crokHome = path.join(home, "crokhome");
  fs.mkdirSync(path.join(crokHome, "remote"), { recursive: true });
  fs.writeFileSync(path.join(crokHome, "remote", "credentials.json"), JSON.stringify({ server: "http://127.0.0.1:3210", deviceId: "fixture-device" }));
  const now = Date.now();
  const session = (id: string, title: string, status = "idle") => ({
    sessionId: `relay:${id}`, title, cwd: "/w/api", status, running: status === "running", lastActivityAt: now - 60_000,
  });
  const remoteFile = path.join(home, "remote-computers.json");
  fs.writeFileSync(remoteFile, JSON.stringify({
    signedIn: true,
    computers: [
      {
        deviceId: "office-pc", deviceName: "Office PC", online: true,
        projects: [
          {
            key: "office-pc:/w/api", name: "api", path: "/w/api",
            sessions: [
              session("a1", "Fix the login redirect"),
              session("a2", "Add the health check", "running"),
              session("a3", "Review retry logic"),
              session("a4", "Tune the cache"),
              session("a5", "Ship the release"),
            ],
          },
          { key: "office-pc:/w/web", name: "web", path: "/w/web", sessions: [session("b1", "Polish the sidebar")] },
        ],
      },
      {
        deviceId: "studio", deviceName: "Studio", online: false,
        projects: [{ key: "studio:/w/app", name: "app", path: "/w/app", sessions: [session("c1", "Offline project session")] }],
      },
    ],
  }));
  const refreshLog = path.join(home, "remote-refresh.log");
  const crok = await launch({ home, env: { CROK_FIXTURE_REMOTE_COMPUTERS: remoteFile, CROK_FIXTURE_REMOTE_REFRESH_LOG: refreshLog } });
  try {
    const { page } = crok;
    await openProject(page);
    const computers = page.getByTestId("remote-computer");
    await expect(computers).toHaveCount(2, { timeout: 30_000 });
    const office = computers.filter({ hasText: "Office PC" });
    const studio = computers.filter({ hasText: "Studio" });
    await expect(office).toContainText("online");
    await expect(studio).toContainText("offline");

    const project = (name: string) => page.locator(`[data-testid="remote-project"][data-project="${name}"]`);
    const api = project("api");
    const web = project("web");
    await expect(api).toBeVisible();
    await expect(web).toBeVisible();
    await expect(api.getByTestId("remote-session")).toHaveCount(3);
    await expect(api.getByText("Fix the login redirect")).toBeVisible();
    await expect(api.getByText("Review retry logic")).toBeVisible();
    await expect(api.getByText("Tune the cache")).toHaveCount(0);
    await expect(api.getByTestId("remote-show-more")).toHaveText("Show 2 more");
    await expect(web.getByTestId("remote-session")).toHaveCount(1);
    await expect(web.getByTestId("remote-show-more")).toHaveCount(0);

    await api.getByTestId("remote-show-more").click();
    await expect(api.getByTestId("remote-session")).toHaveCount(5);
    await expect(api.getByText("Tune the cache")).toBeVisible();
    await expect(api.getByText("Ship the release")).toBeVisible();
    await expect(api.getByTestId("remote-show-more")).toHaveText("Show less");
    await expect(web.getByTestId("remote-session")).toHaveCount(1);

    // Project-level fold: its sessions and Show more hide, while the other folder stays open.
    await api.getByTestId("remote-project-toggle").click();
    await expect(api.getByTestId("remote-project-toggle")).toHaveAttribute("aria-expanded", "false");
    await expect(api.getByTestId("remote-session")).toHaveCount(0);
    await expect(api.getByTestId("remote-show-more")).toHaveCount(0);
    await expect(web.getByTestId("remote-session")).toHaveCount(1);
    await api.getByTestId("remote-project-toggle").click();
    await expect(api.getByTestId("remote-project-toggle")).toHaveAttribute("aria-expanded", "true");
    await expect(api.getByTestId("remote-session")).toHaveCount(5);

    // Computer-level fold: all its folders hide, while the other computer stays open.
    await office.getByTestId("remote-computer-toggle").click();
    await expect(office.getByTestId("remote-computer-toggle")).toHaveAttribute("aria-expanded", "false");
    await expect(office.getByTestId("remote-project")).toHaveCount(0);
    await expect(office.getByTestId("remote-session")).toHaveCount(0);
    await expect(studio.getByTestId("remote-session")).toHaveCount(1);
    await office.getByTestId("remote-computer-toggle").click();
    await expect(office.getByTestId("remote-project")).toHaveCount(2);
    await expect(api.getByTestId("remote-session")).toHaveCount(5);

    // Refresh asks the fixture's remote host to refresh and keeps the list.
    await page.getByTestId("remote-refresh").click();
    await expect.poll(() => (fs.existsSync(refreshLog) ? fs.readFileSync(refreshLog, "utf8") : "")).toContain("refresh");
    await expect(computers).toHaveCount(2);

    // An opened session becomes the selected task.
    await api.getByTestId("remote-session").filter({ hasText: "Ship the release" }).click();
    await expect(page.getByTestId("window-title")).toContainText("Ship the release");
    expect(crok.errors, "renderer errors").toEqual([]);
  } finally {
    await crok.close();
    removeTree(home);
  }
});
