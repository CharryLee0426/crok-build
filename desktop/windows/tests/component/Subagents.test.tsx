// Ports the rendered half of the macOS SubagentAnswerTests (the Overview card, the answer sheet, the
// Subagents panel and the Tasks sheet, clicked) and the A2UI card's image from ImageViewingTests.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { A2uiSurfaceView } from "@renderer/components/A2uiSurfaceView";
import { FeaturePanelView } from "@renderer/components/FeaturePanelView";
import { OverviewCard } from "@renderer/components/Overview";
import { Sheets } from "@renderer/components/Sheets";
import { bridge, useStore } from "@renderer/store/store";
import { loadAnswerIfMissing, resetSubagentLoads, subagentUpdated } from "@renderer/store/subagents";
import { subagentRows } from "@shared/features";
import { newSubagent, type SubagentState } from "@shared/session";
import { seed, task } from "./setup";

const ANSWER = "## Fixture findings\n\n- **Two** fixtures were read\n\n| Fixture | Verdict |\n| --- | --- |\n| alpha | passed |\n";
const RECORD = JSON.stringify({ schema_version: 1, output: ANSWER });

const agent = (extra: Partial<SubagentState> = {}): SubagentState =>
  ({ ...newSubagent("a1"), title: "Inspect offline fixtures", agentType: "explore", turns: 1, toolCalls: 2, tokensUsed: 480, ...extra });

function seedSubagents(subagents: SubagentState[], sessionID: string | null = "s1") {
  seed([task("t1", "Task", { sessionID })]);
  useStore.setState((s) => ({ runs: { ...s.runs, t1: { ...s.runs.t1!, subagents } } }));
}

const answered = () => agent({ status: "completed", detail: ANSWER, detailIsAnswer: true });

async function openRow() {
  render(<OverviewCard />);
  const row = screen.getByTestId("overview-subagent");
  await userEvent.click(within(row).getByTestId("overview-subagent-toggle"));
  return row;
}

describe("the Overview card's subagent row", () => {
  it("shows a finished subagent's answer as Markdown at once, and opens it in full", async () => {
    seedSubagents([answered()]);
    const row = await openRow();
    const answer = within(row).getByTestId("subagent-answer");
    expect(answer.querySelector("h2")).toHaveTextContent("Fixture findings");
    expect(answer.querySelector("table")).toHaveTextContent("alpha");
    expect(bridge().fs.subagentRecord).not.toHaveBeenCalled();
    await userEvent.click(within(row).getByTestId("subagent-open-answer"));
    expect(useStore.getState().sheet).toEqual({ kind: "subagentAnswer", id: "a1" });
  });

  it("reads a missing answer from the harness's record before anything else", async () => {
    seedSubagents([agent({ status: "completed" })]);
    vi.mocked(bridge().fs.subagentRecord).mockResolvedValue(RECORD);
    const row = await openRow();
    await waitFor(() => expect(within(row).getByTestId("subagent-answer").querySelector("h2")).toHaveTextContent("Fixture findings"));
    expect(bridge().fs.subagentRecord).toHaveBeenCalledWith("C:\\work\\demo", "s1", "a1");
  });

  it("says no answer was recorded when neither the record nor the harness has one", async () => {
    seedSubagents([agent({ status: "completed" })]);
    const row = await openRow();
    await waitFor(() => expect(within(row).getByTestId("subagent-no-answer")).toBeVisible());
    expect(within(row).queryByTestId("subagent-open-answer")).toBeNull();
  });

  it("shows why a failed subagent ended as plain text, with nothing to read in full", async () => {
    seedSubagents([agent({ status: "failed", detail: "**not** Markdown" })]);
    const row = await openRow();
    expect(within(row).getByText("**not** Markdown")).toBeVisible();
    expect(within(row).queryByTestId("subagent-answer")).toBeNull();
    expect(within(row).queryByTestId("subagent-open-answer")).toBeNull();
  });
});

describe("the answer sheet", () => {
  it("shows the answer at the conversation's size, with the subagent's work and a Copy button", async () => {
    seedSubagents([answered()]);
    useStore.setState({ sheet: { kind: "subagentAnswer", id: "a1" } });
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<Sheets />);
    const sheet = screen.getByTestId("subagent-answer-sheet");
    expect(within(sheet).getByTestId("subagent-answer").querySelector("strong")).toHaveTextContent("Two");
    expect(within(sheet).getByTestId("subagent-answer-subtitle")).toHaveTextContent("explore · completed");
    expect(sheet).toHaveTextContent("1 turns · 2 tool calls · 480 tokens");
    await userEvent.click(within(sheet).getByTestId("subagent-answer-copy"));
    expect(writeText).toHaveBeenCalledWith(ANSWER);
  });

  it("says when there is no answer yet, and when the subagent is gone", () => {
    seedSubagents([agent()]);
    useStore.setState({ sheet: { kind: "subagentAnswer", id: "a1" } });
    const { unmount } = render(<Sheets />);
    expect(screen.getByText("This subagent has no final answer yet.")).toBeVisible();
    expect(screen.getByTestId("subagent-answer-copy")).toBeDisabled();
    unmount();
    useStore.setState({ sheet: { kind: "subagentAnswer", id: "gone" } });
    render(<Sheets />);
    expect(screen.getByTestId("subagent-answer-subtitle")).toHaveTextContent("The subagent is no longer in this task.");
  });
});

describe("the Subagents panel and the Tasks sheet", () => {
  it("draws an answer under Final answer, and Read in full opens it without asking the harness", async () => {
    seedSubagents([answered()]);
    useStore.setState({ featurePanel: "agents", featureRows: subagentRows([answered()]) });
    render(<FeaturePanelView />);
    const read = screen.getByRole("button", { name: "Read in full" });
    await userEvent.click(read);
    expect(useStore.getState().sheet).toEqual({ kind: "subagentAnswer", id: "a1" });
    expect(screen.getByTestId("subagent-answer").querySelector("h2")).toHaveTextContent("Fixture findings");
    expect(screen.getByText("Final answer")).toBeVisible();
  });

  it("offers a finished subagent's answer in the Tasks sheet", async () => {
    seedSubagents([answered(), agent({ id: "a2", title: "Still going" })]);
    useStore.setState({ sheet: { kind: "tasks" } });
    render(<Sheets />);
    const rows = screen.getAllByTestId("tasks-subagent");
    expect(rows[0]).toHaveTextContent("Still going");
    expect(within(rows[0]!).queryByTestId("tasks-subagent-answer")).toBeNull();
    await userEvent.click(within(rows[1]!).getByTestId("tasks-subagent-answer"));
    expect(useStore.getState().sheet).toEqual({ kind: "subagentAnswer", id: "a1" });
  });
});

describe("answers read as subagents finish", () => {
  it("reads one missing from the finish notification from the record, once", async () => {
    resetSubagentLoads();
    seedSubagents([agent({ status: "completed" })]);
    vi.mocked(bridge().fs.subagentRecord).mockResolvedValue(RECORD);
    subagentUpdated("t1", { sessionUpdate: "subagent_finished", subagent_id: "a1", status: "completed" });
    await waitFor(() => expect(useStore.getState().runs.t1!.subagents[0]!.detailIsAnswer).toBe(true));
    await loadAnswerIfMissing("t1", "a1");
    expect(bridge().fs.subagentRecord).toHaveBeenCalledTimes(1);
  });

  it("does not read the record of a task on another computer", async () => {
    resetSubagentLoads();
    seed([task("t1", "Task", { sessionID: "s1", remote: { deviceID: "d1", computer: "Other", cwd: "/x" } })]);
    useStore.setState((s) => ({ runs: { ...s.runs, t1: { ...s.runs.t1!, subagents: [agent({ status: "completed" })] } } }));
    await loadAnswerIfMissing("t1", "a1");
    expect(bridge().fs.subagentRecord).not.toHaveBeenCalled();
  });
});

describe("an A2UI card's image", () => {
  const card = (url: string) => JSON.stringify({ version: "v0.9", surfaceId: "s", components: [
    { id: "root", component: "Column", children: ["img"] }, { id: "img", component: "Image", url, description: "A chart" },
  ] });

  it("waits for a click before reading a web image, names its host, and shows it once read", async () => {
    seed([task("t1", "Task")]);
    vi.mocked(bridge().web.image).mockResolvedValue({ data: "AAAA", mimeType: "image/png" });
    render(<A2uiSurfaceView rawText={card("https://images.example.com/chart.png")} />);
    const load = await screen.findByTestId("a2ui-image-load");
    expect(load).toHaveTextContent("images.example.com");
    expect(bridge().web.image).not.toHaveBeenCalled();
    await userEvent.click(load);
    expect(bridge().web.image).toHaveBeenCalledWith("https://images.example.com/chart.png");
    expect(await screen.findByTestId("a2ui-image")).toHaveAttribute("src", "data:image/png;base64,AAAA");
  });

  it("offers a failed web image again", async () => {
    seed([task("t1", "Task")]);
    render(<A2uiSurfaceView rawText={card("https://images.example.com/broken.png")} />);
    await userEvent.click(await screen.findByTestId("a2ui-image-load"));
    await waitFor(() => expect(screen.getByTestId("a2ui-image-load")).toHaveAttribute("data-failed", "true"));
  });

  it("shows bytes in the card at once, and says an address of another kind is unavailable", async () => {
    seed([task("t1", "Task")]);
    const { unmount } = render(<A2uiSurfaceView rawText={card("data:image/png;base64,BBBB")} />);
    expect(await screen.findByTestId("a2ui-image")).toHaveAttribute("src", "data:image/png;base64,BBBB");
    unmount();
    render(<A2uiSurfaceView rawText={card("charts/chart.png")} />);
    expect(await screen.findByTestId("a2ui-image-unavailable")).toHaveTextContent("A chart");
    await act(async () => undefined);
    expect(bridge().web.image).not.toHaveBeenCalled();
  });
});
