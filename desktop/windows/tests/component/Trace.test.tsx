// `/trace` in the window (macOS TraceWindow and SessionFeatures): opening the sheet, the loading /
// unavailable / failed / loaded states, reload, save, open in browser, following the selected task,
// and stopping an export when the sheet closes.
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Sheets } from "@renderer/components/Sheets";
import { handleDesktopCommand, openTrace } from "@renderer/store/actions";
import { bridge, useStore } from "@renderer/store/store";
import type { TraceExportRequest, TraceExportResult } from "@shared/ipc";
import { PROJECT, seed, task } from "./setup";

const DIRECTORY = "C:\\Users\\tester\\.crok\\sessions\\%2Fwork%2Fdemo\\session-1";

const exported = (file: string): TraceExportResult => ({ ok: true, file, url: `file:///${file.replace(/\\/g, "/")}` });

function openTraceSheet() {
  useStore.setState({ sheet: { kind: "trace" } });
  return render(<Sheets />);
}

beforeEach(() => { useStore.setState({ banner: null }); });

describe("/trace command", () => {
  it("refuses without a session, and refuses a session with no recorded folder", async () => {
    seed([task("t1", "No session", { sessionID: null })]);
    await openTrace();
    expect(useStore.getState().banner?.text).toBe("No active session to trace");
    expect(useStore.getState().sheet).toBeNull();

    seed([]);
    await openTrace();
    expect(useStore.getState().banner?.text).toBe("No active session to trace");

    seed([task("t1", "Unrecorded", { sessionID: "session-2" })]);
    vi.mocked(bridge().trace.locate).mockResolvedValue(null);
    await openTrace();
    expect(bridge().trace.locate).toHaveBeenCalledWith(PROJECT.path, "session-2");
    expect(useStore.getState().banner?.text).toBe("This session has not been recorded yet");
    expect(useStore.getState().sheet).toBeNull();
  });

  it("opens the trace sheet for a recorded session and is routed from the command dispatcher", async () => {
    seed([task("t1", "Recorded task", { sessionID: "session-1" })]);
    vi.mocked(bridge().trace.locate).mockResolvedValue(DIRECTORY);
    expect(handleDesktopCommand("trace", "")).toBe(true);
    await waitFor(() => expect(useStore.getState().sheet).toEqual({ kind: "trace" }));
    expect(bridge().trace.locate).toHaveBeenCalledWith(PROJECT.path, "session-1");
  });
});

describe("TraceSheet", () => {
  beforeEach(() => {
    seed([task("t1", "Recorded task", { sessionID: "session-1" })]);
    vi.mocked(bridge().trace.locate).mockResolvedValue(DIRECTORY);
  });

  it("shows the exported HTML page in a webview, without reading the report through the renderer", async () => {
    const b = bridge();
    vi.mocked(b.trace.export).mockResolvedValue(exported("C:\\tmp\\trace-1.html"));
    openTraceSheet();
    const view = await screen.findByTestId("trace-webview");
    expect(screen.getByTestId("trace-title")).toHaveTextContent("Recorded task");
    expect(view).toHaveAttribute("src", "file:///C:/tmp/trace-1.html");
    expect(b.trace.export).toHaveBeenCalledWith(expect.objectContaining({ directory: DIRECTORY, sessionID: "session-1", cwd: PROJECT.path }));
    expect(b.fs.readText).not.toHaveBeenCalled();
    expect(b.fs.stat).not.toHaveBeenCalled();
    expect(screen.getByTestId("trace-reload")).toBeEnabled();
    expect(screen.getByTestId("trace-save")).toBeEnabled();
    expect(screen.getByTestId("trace-open-browser")).toBeEnabled();
  });

  it("shows the session folder while a long trace exports and disables the page actions", async () => {
    const b = bridge();
    let finish!: (result: TraceExportResult) => void;
    vi.mocked(b.trace.export).mockReturnValue(new Promise<TraceExportResult>((resolve) => { finish = resolve; }));
    openTraceSheet();
    expect(await screen.findByTestId("trace-loading")).toHaveTextContent("Reading the session trace");
    expect(screen.getByTestId("trace-directory")).toHaveTextContent(DIRECTORY);
    expect(screen.getByTestId("trace-reload")).toBeDisabled();
    expect(screen.getByTestId("trace-save")).toBeDisabled();
    expect(screen.getByTestId("trace-open-browser")).toBeDisabled();
    await act(async () => { finish(exported("C:\\tmp\\trace-1.html")); });
    expect(await screen.findByTestId("trace-webview")).toHaveAttribute("src", "file:///C:/tmp/trace-1.html");
  });

  it("reloads into a new export and removes the previous page", async () => {
    const b = bridge();
    vi.mocked(b.trace.export).mockResolvedValueOnce(exported("C:\\tmp\\trace-1.html")).mockResolvedValueOnce(exported("C:\\tmp\\trace-2.html"));
    openTraceSheet();
    await screen.findByTestId("trace-webview");
    await userEvent.click(screen.getByTestId("trace-reload"));
    await waitFor(() => expect(screen.getByTestId("trace-webview")).toHaveAttribute("src", "file:///C:/tmp/trace-2.html"));
    expect(b.trace.export).toHaveBeenCalledTimes(2);
    expect(b.trace.discard).toHaveBeenCalledWith("C:\\tmp\\trace-1.html");
  });

  it("shows a failure with its error and retries, removing an older page", async () => {
    const b = bridge();
    vi.mocked(b.trace.export)
      .mockResolvedValueOnce(exported("C:\\tmp\\trace-1.html"))
      .mockResolvedValueOnce({ ok: false, error: "Error: could not parse events.jsonl\ncaused by: unexpected end of file" })
      .mockResolvedValueOnce(exported("C:\\tmp\\trace-3.html"));
    openTraceSheet();
    await screen.findByTestId("trace-webview");
    await userEvent.click(screen.getByTestId("trace-reload"));
    expect(await screen.findByTestId("trace-failed")).toHaveTextContent("Could not read the trace for this session.");
    expect(screen.getByTestId("trace-error")).toHaveTextContent("caused by: unexpected end of file");
    expect(screen.getByTestId("trace-directory")).toHaveTextContent(DIRECTORY);
    expect(screen.queryByTestId("trace-webview")).not.toBeInTheDocument();
    expect(b.trace.discard).toHaveBeenCalledWith("C:\\tmp\\trace-1.html");
    await userEvent.click(screen.getByTestId("trace-retry"));
    expect(await screen.findByTestId("trace-webview")).toHaveAttribute("src", "file:///C:/tmp/trace-3.html");
  });

  it("saves a copy and opens the page in the browser", async () => {
    const b = bridge();
    vi.mocked(b.trace.export).mockResolvedValue(exported("C:\\tmp\\trace-1.html"));
    vi.mocked(b.trace.save).mockResolvedValue("C:\\Users\\tester\\Documents\\session-1.html");
    openTraceSheet();
    await screen.findByTestId("trace-webview");
    await userEvent.click(screen.getByTestId("trace-save"));
    await waitFor(() => expect(b.trace.save).toHaveBeenCalledWith("C:\\tmp\\trace-1.html", "session-1.html"));
    await waitFor(() => expect(useStore.getState().banner?.text).toContain("Saved trace to C:\\Users\\tester\\Documents\\session-1.html"));
    await userEvent.click(screen.getByTestId("trace-open-browser"));
    expect(b.shell.openPath).toHaveBeenCalledWith("C:\\tmp\\trace-1.html");
  });

  it("shows a banner when the copy cannot be saved", async () => {
    const b = bridge();
    vi.mocked(b.trace.export).mockResolvedValue(exported("C:\\tmp\\trace-1.html"));
    vi.mocked(b.trace.save).mockRejectedValue(new Error("disk full"));
    openTraceSheet();
    await screen.findByTestId("trace-webview");
    await userEvent.click(screen.getByTestId("trace-save"));
    await waitFor(() => expect(useStore.getState().banner?.text).toContain("Could not save the trace: disk full"));
  });

  it("shows the unavailable states for a missing task or an unrecorded session", async () => {
    const b = bridge();
    vi.mocked(b.trace.locate).mockResolvedValue(null);
    const first = openTraceSheet();
    expect(await screen.findByTestId("trace-unavailable")).toHaveTextContent("This session has not been recorded yet");
    expect(screen.getByTestId("trace-reload")).toBeDisabled();
    first.unmount();

    useStore.setState({ state: { ...useStore.getState().state, selectedConversationID: null } });
    openTraceSheet();
    expect(await screen.findByTestId("trace-unavailable")).toHaveTextContent("No active session to trace");
  });

  it("follows the selected task while open", async () => {
    const b = bridge();
    seed([task("t1", "First task", { sessionID: "session-1" }), task("t2", "Second task", { sessionID: "session-2" })]);
    vi.mocked(b.trace.locate).mockImplementation(async (_cwd, sessionID) => (sessionID === "session-1" ? DIRECTORY : "C:\\sessions\\session-2"));
    let count = 0;
    vi.mocked(b.trace.export).mockImplementation(async () => exported(`C:\\tmp\\trace-${++count}.html`));
    openTraceSheet();
    await screen.findByTestId("trace-webview");
    act(() => { useStore.setState((s) => ({ state: { ...s.state, selectedConversationID: "t2" } })); });
    await waitFor(() => expect(screen.getByTestId("trace-webview")).toHaveAttribute("src", "file:///C:/tmp/trace-2.html"));
    expect(screen.getByTestId("trace-title")).toHaveTextContent("Second task");
    expect(b.trace.locate).toHaveBeenLastCalledWith(PROJECT.path, "session-2");
    expect(b.trace.discard).toHaveBeenCalledWith("C:\\tmp\\trace-1.html");
  });

  it("stops an in-flight export when the sheet closes and discards its late page", async () => {
    const b = bridge();
    let finish!: (result: TraceExportResult) => void;
    vi.mocked(b.trace.export).mockImplementation(() => new Promise<TraceExportResult>((resolve) => { finish = resolve; }));
    openTraceSheet();
    await screen.findByTestId("trace-loading");
    const request = vi.mocked(b.trace.export).mock.calls[0]![0] as TraceExportRequest;
    expect(request.requestID).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(useStore.getState().sheet).toBeNull();
    expect(b.trace.cancel).toHaveBeenCalledWith(request.requestID);
    await act(async () => { finish(exported("C:\\tmp\\late.html")); });
    await waitFor(() => expect(b.trace.discard).toHaveBeenCalledWith("C:\\tmp\\late.html"));
  });
});
