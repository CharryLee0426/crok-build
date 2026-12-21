// The sidebar's local project limits and the Other computers folds and session limits.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Sidebar } from "@renderer/components/Sidebar";
import { useRemote } from "@renderer/store/remote";
import type { RemoteComputer, RemoteProjectGroup, RemoteSessionEntry } from "@shared/remote";
import { seed, task } from "./setup";

function session(id: string, title: string, extra: Partial<RemoteSessionEntry> = {}): RemoteSessionEntry {
  return {
    sessionID: `relay:${id}`, title, cwd: "/w/api", status: "idle", running: false,
    lastActivityAt: Date.now() - 60_000, ...extra,
  };
}

function project(key: string, name: string, sessions: RemoteSessionEntry[]): RemoteProjectGroup {
  return { key, name, path: `/w/${name}`, sessions };
}

function computer(overrides: Partial<RemoteComputer> = {}): RemoteComputer {
  return { deviceID: "d2", name: "Office PC", online: true, projects: [], ...overrides };
}

function remoteProject(name: string): HTMLElement {
  const row = screen.getAllByTestId("remote-project").find((element) => element.getAttribute("data-project") === name);
  if (!row) throw new Error(`No remote project named ${name}`);
  return row;
}

describe("local project limits", () => {
  it("shows five tasks and the rest behind Show N more", async () => {
    const now = Date.now();
    seed(Array.from({ length: 7 }, (_, i) => task(`t${i + 1}`, `Local task ${i + 1}`, { updatedAt: now - i * 1000 })));
    render(<Sidebar width={272} />);

    expect(screen.getAllByTestId("task-row")).toHaveLength(5);
    expect(screen.getByText("Local task 1")).toBeInTheDocument();
    expect(screen.queryByText("Local task 6")).not.toBeInTheDocument();
    expect(screen.getByTestId("project-show-more")).toHaveTextContent("Show 2 more");

    await userEvent.click(screen.getByTestId("project-show-more"));
    expect(screen.getAllByTestId("task-row")).toHaveLength(7);
    expect(screen.getByText("Local task 7")).toBeInTheDocument();
    expect(screen.getByTestId("project-show-more")).toHaveTextContent("Show less");

    await userEvent.click(screen.getByTestId("project-show-more"));
    expect(screen.getAllByTestId("task-row")).toHaveLength(5);
    expect(screen.getByTestId("project-show-more")).toHaveTextContent("Show 2 more");
  });

  it("folds and unfolds a local project folder", async () => {
    seed([task("t1", "First task"), task("t2", "Second task")]);
    render(<Sidebar width={272} />);

    expect(screen.getAllByTestId("task-row")).toHaveLength(2);
    const toggle = screen.getByTestId("project-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("task-row")).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByTestId("task-row")).toHaveLength(2);
  });
});

describe("Other computers", () => {
  it("folds a computer and its projects, and keeps them folded through search", async () => {
    seed([task("t1", "Local task")]);
    useRemote.setState({
      computers: [
        computer({
          projects: [
            project("d2:/w/api", "api", [session("a1", "API one")]),
            project("d2:/w/web", "web", [session("b1", "Web one")]),
          ],
        }),
        computer({
          deviceID: "d3", name: "Studio", online: false,
          projects: [project("d3:/w/app", "app", [session("c1", "App one")])],
        }),
      ],
    });
    render(<Sidebar width={272} />);

    const [office, studio] = screen.getAllByTestId("remote-computer");
    expect(within(office!).getAllByTestId("remote-project")).toHaveLength(2);
    expect(screen.getByText("API one")).toBeInTheDocument();
    expect(screen.getByText("Web one")).toBeInTheDocument();
    expect(screen.getByText("App one")).toBeInTheDocument();

    // Project-level fold: only that folder's sessions hide.
    await userEvent.click(within(remoteProject("api")).getByTestId("remote-project-toggle"));
    expect(within(remoteProject("api")).getByTestId("remote-project-toggle")).toHaveAttribute("aria-expanded", "false");
    expect(within(remoteProject("api")).queryByTestId("remote-session")).not.toBeInTheDocument();
    expect(screen.queryByText("API one")).not.toBeInTheDocument();
    expect(within(remoteProject("web")).getAllByTestId("remote-session")).toHaveLength(1);
    await userEvent.click(within(remoteProject("api")).getByTestId("remote-project-toggle"));
    expect(screen.getByText("API one")).toBeInTheDocument();

    // Computer-level fold: its projects and sessions hide; other computers stay open.
    const officeToggle = within(office!).getByTestId("remote-computer-toggle");
    await userEvent.click(officeToggle);
    expect(officeToggle).toHaveAttribute("aria-expanded", "false");
    expect(within(office!).queryAllByTestId("remote-project")).toHaveLength(0);
    expect(screen.queryByText("API one")).not.toBeInTheDocument();
    expect(screen.queryByText("Web one")).not.toBeInTheDocument();
    expect(screen.getByText("App one")).toBeInTheDocument();

    // Search hides the section, and coming back keeps the computer folded.
    await userEvent.type(screen.getByTestId("sidebar-search"), "Local");
    expect(screen.queryByTestId("remote-computer")).not.toBeInTheDocument();
    await userEvent.clear(screen.getByTestId("sidebar-search"));
    expect(within(screen.getAllByTestId("remote-computer")[0]!).getByTestId("remote-computer-toggle")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("API one")).not.toBeInTheDocument();

    await userEvent.click(within(screen.getAllByTestId("remote-computer")[0]!).getByTestId("remote-computer-toggle"));
    expect(screen.getByText("API one")).toBeInTheDocument();
    expect(screen.getByText("Web one")).toBeInTheDocument();

    // The second computer folds on its own.
    const studioAfterSearch = screen.getAllByTestId("remote-computer")[1]!;
    await userEvent.click(within(studioAfterSearch).getByTestId("remote-computer-toggle"));
    expect(screen.queryByText("App one")).not.toBeInTheDocument();
    expect(screen.getByText("API one")).toBeInTheDocument();
  });

  it("shows three sessions per remote folder and the rest behind Show N more", async () => {
    seed([]);
    useRemote.setState({
      computers: [
        computer({
          projects: [
            project("d2:/w/api", "api", Array.from({ length: 5 }, (_, i) => session(`a${i + 1}`, `Remote session ${i + 1}`))),
            project("d2:/w/web", "web", Array.from({ length: 4 }, (_, i) => session(`b${i + 1}`, `Web session ${i + 1}`))),
          ],
        }),
      ],
    });
    render(<Sidebar width={272} />);

    const api = remoteProject("api");
    const web = remoteProject("web");
    expect(within(api).getAllByTestId("remote-session")).toHaveLength(3);
    expect(within(api).getByText("Remote session 1")).toBeInTheDocument();
    expect(within(api).getByText("Remote session 3")).toBeInTheDocument();
    expect(within(api).queryByText("Remote session 4")).not.toBeInTheDocument();
    expect(within(api).getByTestId("remote-show-more")).toHaveTextContent("Show 2 more");

    expect(within(web).getAllByTestId("remote-session")).toHaveLength(3);
    expect(within(web).getByTestId("remote-show-more")).toHaveTextContent("Show 1 more");

    await userEvent.click(within(api).getByTestId("remote-show-more"));
    expect(within(api).getAllByTestId("remote-session")).toHaveLength(5);
    expect(within(api).getByText("Remote session 5")).toBeInTheDocument();
    expect(within(api).getByTestId("remote-show-more")).toHaveTextContent("Show less");
    expect(within(web).getAllByTestId("remote-session"), "each folder expands on its own").toHaveLength(3);

    await userEvent.click(within(api).getByTestId("remote-show-more"));
    expect(within(api).getAllByTestId("remote-session")).toHaveLength(3);
    expect(within(api).queryByText("Remote session 4")).not.toBeInTheDocument();
    expect(within(api).getByTestId("remote-show-more")).toHaveTextContent("Show 2 more");
  });

  it("shows No sessions for a computer without folders", () => {
    seed([]);
    useRemote.setState({ computers: [computer({ name: "Empty PC", projects: [] })] });
    render(<Sidebar width={272} />);
    expect(screen.getByText("No sessions")).toBeInTheDocument();
    expect(screen.queryByTestId("remote-project")).not.toBeInTheDocument();
  });
});
