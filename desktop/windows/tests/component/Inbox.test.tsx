import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { RpcMessage } from "@shared/acp-client";
import { menuActionFor } from "@shared/shortcuts";
import { Inbox } from "@renderer/components/Inbox";
import { handleDesktopCommand } from "@renderer/store/actions";
import { nextInbox, openInboxItem, sessionInbox } from "@renderer/store/inbox";
import { installRemoteReceiver, noteRemoteComputers, useRemote } from "@renderer/store/remote";
import { emptyRun, selectedTask, stopOperation, storeGet, storeSet, updateRun } from "@renderer/store/store";
import { seed, task } from "./setup";

const inbox = () => sessionInbox(storeGet(), useRemote.getState().computers);

describe("Inbox", () => {
  it("explains how to reach the host for computer use without sending the control as a prompt", () => {
    seed([task("a", "Local")]);
    expect(handleDesktopCommand("computer-use", "do type sensitive")).toBe(true);
    expect(storeGet().banner?.text).toContain("/inbox");
    expect(storeGet().banner?.text).not.toContain("sensitive");
    expect(window.crok.harness.send).not.toHaveBeenCalled();
  });

  it("opens a hosted session through its viewer, preserving the unanswered computer request until the matching turn completes", async () => {
    seed([task("a", "Phone task", { sessionID: "local" })], null);
    installRemoteReceiver();
    noteRemoteComputers({ here: { sessions: [{
      sessionId: "local", relayId: "relay:abc", title: "Phone task", cwd: "C:\\work", status: "waiting", running: true, pendingKind: "permission",
    }] } });
    expect(inbox().items.map((row) => row.reason)).toEqual(["permission"]);
    let receive!: (id: string, messages: RpcMessage[]) => void;
    vi.mocked(window.crok.harness.onMessages).mockImplementation((fn) => { receive = fn; return () => {}; });
    const sent: RpcMessage[] = [];
    vi.mocked(window.crok.harness.send).mockImplementation((id, line) => {
      const request = JSON.parse(line) as RpcMessage;
      sent.push(request);
      if (!request.method) return;
      if (request.method === "session/load") {
        receive(id, [
          { jsonrpc: "2.0", id: "decision", method: "session/request_permission", params: {
            sessionId: "relay:abc", toolCall: { rawInput: { variant: "Computer", action: "type", text: "sensitive" } },
          } },
          { jsonrpc: "2.0", id: request.id, result: { _meta: { "x.ai/runningPromptId": "p1" } } },
        ]);
      } else receive(id, [{ jsonrpc: "2.0", id: request.id, result: {} }]);
    });
    nextInbox();
    await waitFor(() => expect(storeGet().runs.a).toMatchObject({ isRunning: true, isConfiguring: false, phase: "Working" }));
    expect(selectedTask()?.sessionID).toBe("local");
    expect(sent.find((r) => r.method === "session/load")?.params).toMatchObject({ sessionId: "relay:abc" });
    expect(sent.some((r) => r.id === "decision")).toBe(false);
    expect(inbox().items[0].reason).toBe("computer");
    expect(JSON.stringify(inbox())).not.toContain("sensitive");
    const complete = (promptId: string) => receive("h1", [{ jsonrpc: "2.0", method: "_x.ai/session/prompt_complete", params: { promptId, sessionId: "relay:abc" } }]);
    complete("other");
    expect(storeGet().runs.a.approvals).toHaveLength(1);
    complete("p1");
    expect(storeGet().runs.a).toMatchObject({ isRunning: false, approvals: [] });
    stopOperation("a", "Ready");
  });

  it("merges live and listed items once, oldest waits first, then fresh errors and results", () => {
    seed([
      task("a", "Viewer", { sessionID: "relay:a" }), task("b", "Local"), task("f", "Error", { updatedAt: 3 }),
      task("c", "Archived", { sessionID: "relay:c", isArchived: true }),
      task("u", "Local result", { updatedAt: 1 }), task("w", "Working"),
    ]);
    storeSet({ unread: ["w", "u"] });
    updateRun("a", () => ({ questions: [{ id: "q", requestID: 1, questions: [], requestedAt: 4 }] }));
    updateRun("b", () => ({ approvals: [{ id: "p", requestID: 2, requestedAt: 2, kind: "plan", title: "Plan", detail: "", options: [] }] }));
    updateRun("w", () => ({ isRunning: true }));
    updateRun("f", () => ({ phase: "Needs attention" }));
    noteRemoteComputers({ computers: [
      { deviceId: "pc", online: true, projects: [{ name: "Repo", sessions: [
        { sessionId: "relay:a", status: "waiting", running: true }, { sessionId: "relay:c", status: "error" },
        { sessionId: "relay:d", status: "waiting", running: false }, { sessionId: "relay:e", status: "error", lastActivityAt: 6 },
        { sessionId: "relay:r", status: "idle", unread: 1, lastActivityAt: 7 },
      ] }] },
      { deviceId: "offline", online: false, projects: [{ sessions: [
        { sessionId: "relay:x", status: "waiting", running: true }, { sessionId: "relay:y", status: "running", running: true },
      ] }] },
    ] });
    expect(inbox().items.map((i) => [i.id, i.reason])).toEqual([
      ["b", "permission"], ["relay:a", "question"], ["relay:e", "failed"], ["f", "failed"], ["relay:r", "unread"], ["u", "unread"],
    ]);
    expect(inbox().working.map((i) => i.id)).toEqual(["w"]);
    const stale = inbox().items[2];
    noteRemoteComputers({ computers: [] });
    openInboxItem(stale);
    expect(selectedTask()?.id).toBe("a");
  });

  it("keeps running work quiet, preserves drafts and clears only reviewed activity", async () => {
    seed([task("draft", "Writing"), task("result", "Done"), task("idle", "Busy"), task("err", "Failed session")]);
    storeSet({ draft: "unsent", unread: ["result"], showSidebar: false });
    updateRun("idle", () => ({ isRunning: true }));
    updateRun("err", () => ({ phase: "Needs attention" }));
    expect(handleDesktopCommand("inbox", "")).toBe(true);
    expect(storeGet().showSidebar).toBe(true);
    render(<Inbox />);
    expect(screen.getByRole("button", { name: "Inbox" })).toHaveTextContent("2");
    expect(screen.queryByText("Busy")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Working/ }));
    expect(screen.getByText("Busy")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Failed session"));
    expect(storeGet().state.selectedConversationID).toBe("err");
    expect(Object.values(storeGet().drafts)).toContain("unsent");
    expect(inbox().items.map((i) => i.id)).toEqual(["result"]);
    await userEvent.click(screen.getByRole("button", { name: "Inbox" }));
    await userEvent.click(screen.getByRole("button", { name: /Next in Inbox/ }));
    expect(storeGet().state.selectedConversationID).toBe("result");
    expect(inbox().items).toHaveLength(0);
    expect(window.crok.app.notify).not.toHaveBeenCalled();
  });

  it("cycles past the currently selected request without automatically answering it", () => {
    seed([task("a", "First"), task("b", "Next"), task("c", "Last")]);
    const runs = Object.fromEntries(["a", "b", "c"].map((id, requestedAt) => [
      id, { ...emptyRun(), questions: [{ id, questions: [], requestID: 1, requestedAt }] },
    ]));
    storeSet({ runs });
    expect(menuActionFor({ key: "i", ctrlKey: true, altKey: true, shiftKey: false, metaKey: false })).toBe("next-inbox");
    for (const id of ["b", "c", "a"]) {
      nextInbox();
      expect(selectedTask()?.id).toBe(id);
      expect(inbox().items).toHaveLength(3);
    }
    expect(window.crok.harness.send).not.toHaveBeenCalled();
  });
});
