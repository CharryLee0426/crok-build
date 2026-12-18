import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApprovalCard, PlanCard, QuestionCard } from "@renderer/components/Cards";
import { renderMarkdown } from "@renderer/markdown/markdown";
import { connectionInfo, useStore, type Approval, type QuestionRequest } from "@renderer/store/store";
import { seed, task } from "./setup";

function withClient() {
  seed([task("t1", "Task")]);
  const client = { respond: vi.fn() };
  connectionInfo().clients.set("t1", client as never);
  return client;
}

const approval: Approval = {
  id: "a1", requestID: 7, kind: "permission", title: "Run a command", detail: "npm test",
  options: [
    { id: "allow", name: "Allow once", kind: "allow_once" },
    { id: "always", name: "Always allow", kind: "allow_always" },
    { id: "reject", name: "Reject", kind: "reject_once" },
  ],
};

describe("ApprovalCard", () => {
  it("shows the request and its options", () => {
    withClient();
    render(<ApprovalCard approval={approval} conversationID="t1" />);
    expect(screen.getByRole("alertdialog", { name: "Run a command" })).toBeInTheDocument();
    expect(screen.getByText("npm test")).toBeInTheDocument();
    expect(screen.getAllByTestId("approval-option").map((b) => b.getAttribute("data-option"))).toEqual(["allow", "always", "reject"]);
  });

  it("answers the harness with the chosen option and drops the card", async () => {
    const client = withClient();
    useStore.setState((s) => ({ runs: { ...s.runs, t1: { ...s.runs.t1!, approvals: [approval] } } }));
    render(<ApprovalCard approval={approval} conversationID="t1" />);
    await userEvent.click(screen.getByText("Reject"));
    expect(client.respond).toHaveBeenCalledWith(7, { outcome: { outcome: "selected", optionId: "reject" } });
    expect(useStore.getState().runs.t1!.approvals).toEqual([]);
  });

  it("answers a folder-trust request with trust or reject", async () => {
    const client = withClient();
    const trust: Approval = { ...approval, id: "a2", kind: "folder", options: [{ id: "folder:trust", name: "Trust", kind: "allow_once" }, { id: "folder:reject", name: "Don't trust", kind: "reject_once" }] };
    useStore.setState((s) => ({ runs: { ...s.runs, t1: { ...s.runs.t1!, approvals: [trust] } } }));
    render(<ApprovalCard approval={trust} conversationID="t1" />);
    await userEvent.click(screen.getByText("Trust"));
    expect(client.respond).toHaveBeenCalledWith(7, { outcome: "trust" });
  });

  it("collapses a very long command until Show more", async () => {
    withClient();
    const long = { ...approval, detail: "x".repeat(700) };
    render(<ApprovalCard approval={long} conversationID="t1" />);
    await userEvent.click(screen.getByText("Show more"));
    expect(screen.queryByText("Show more")).not.toBeInTheDocument();
  });

  it("renders a plan approval as Markdown", () => {
    withClient();
    render(<ApprovalCard approval={{ ...approval, kind: "plan", detail: "## Steps\n\n1. Read\n2. Write" }} conversationID="t1" />);
    expect(screen.getByRole("heading", { name: "Steps" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("QuestionCard", () => {
  const request: QuestionRequest = {
    id: "q1", requestID: 9,
    questions: [{ question: "Which database?", options: ["SQLite", "Postgres"], multiSelect: false, descriptions: { SQLite: "embedded" } }],
  };

  it("enables Submit once every question is answered and sends the answer", async () => {
    const client = withClient();
    useStore.setState((s) => ({ runs: { ...s.runs, t1: { ...s.runs.t1!, questions: [request] } } }));
    render(<QuestionCard request={request} conversationID="t1" />);
    expect(screen.getByTestId("question-submit")).toBeDisabled();
    await userEvent.click(screen.getByText("Postgres"));
    expect(screen.getByTestId("question-submit")).toBeEnabled();
    await userEvent.click(screen.getByTestId("question-submit"));
    expect(client.respond).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(client.respond.mock.calls[0])).toContain("Postgres");
    expect(useStore.getState().runs.t1!.questions).toEqual([]);
  });
});

describe("PlanCard", () => {
  it("counts finished steps and strikes them through", () => {
    render(<PlanCard plan={[{ id: 1, content: "Inspect", status: "completed" }, { id: 2, content: "Fix", status: "in_progress" }, { id: 3, content: "Ship", status: "pending" }]} />);
    expect(screen.getByTestId("plan-card")).toHaveTextContent("1/3");
    expect(screen.getByText("Inspect").className).toMatch(/line-through/);
    expect(screen.getByText("Fix").className).not.toMatch(/line-through/);
  });
});

describe("Markdown", () => {
  it("renders GitHub-flavoured tables, task lists and code with a copy button", () => {
    render(<div>{renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n```ts\nconst x = 1;\n```")}</div>);
    expect(screen.getByRole("table")).toBeInTheDocument();
    // Task boxes are drawn glyphs, not form controls, as in the macOS renderer.
    expect(document.querySelector(".md-task")?.textContent).toBe("☑");
    expect(screen.getByText("Copy")).toBeInTheDocument();
    expect(document.querySelector("code")?.textContent).toContain("const x = 1;");
  });

  it("renders TeX math with KaTeX", () => {
    const { container } = render(<div>{renderMarkdown("Euler: $e^{i\\pi} + 1 = 0$")}</div>);
    expect(container.querySelector(".katex")).not.toBeNull();
  });

  it("does not turn raw HTML into elements", () => {
    const { container } = render(<div>{renderMarkdown("<img src=x onerror=alert(1)> <script>alert(1)</script>")}</div>);
    expect(container.querySelector("img[onerror]")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });
});
