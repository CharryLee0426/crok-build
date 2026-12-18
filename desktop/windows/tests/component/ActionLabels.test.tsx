// The buttons of the extension panels, the goal bar and the subagent sheets in the interface language.
// A row's actions are English ids the app matches on and sends to the harness; only their labels are
// translated (features.ts actionLabel), so clicking a translated button still runs the English action.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { GoalBar } from "@renderer/components/Cards";
import { FeaturePanelView } from "@renderer/components/FeaturePanelView";
import { Sheets } from "@renderer/components/Sheets";
import { useStore } from "@renderer/store/store";
import { actionLabel, featureRows, subagentRows } from "@shared/features";
import { setLanguage } from "@shared/l10n";
import { newSubagent, type GoalState, type SubagentState } from "@shared/session";
import { seed, task } from "./setup";

afterEach(() => setLanguage("auto"));

const agent = (extra: Partial<SubagentState> = {}): SubagentState =>
  ({ ...newSubagent("a1"), title: "Inspect offline fixtures", agentType: "explore", address: "agent://a1", ...extra });

function openPanel(panel: "skills" | "agents" | "agentDefinitions", rows = useStore.getState().featureRows) {
  useStore.setState({ featurePanel: panel, featureRows: rows });
  return render(<FeaturePanelView />);
}

/** The texts of a container's buttons. */
const buttonTexts = (container: HTMLElement) => within(container).getAllByRole("button").map((b) => b.textContent?.trim() ?? "");

describe("the extension panels' buttons", () => {
  it("say each action in Japanese and keep its English id", () => {
    setLanguage("ja");
    seed([task("t1", "Task", { sessionID: "s1" })]);
    openPanel("agents", subagentRows([agent()]));
    const actions = screen.getAllByTestId("feature-action");
    expect(actions.map((b) => b.dataset.action)).toEqual(["Inspect", "Message", "Stop"]);
    expect(actions.map((b) => b.textContent)).toEqual(["確認", "メッセージ", "停止"]);
    expect(screen.getByTestId("feature-refresh")).toHaveTextContent("更新");
    expect(screen.getByRole("button", { name: "完了" })).toBeVisible();
    expect(screen.getByTestId("feature-hint")).toHaveTextContent("このタスクが開始したサブエージェントです。");
  });

  it("show no English action label in the skills or agent definitions panels", () => {
    setLanguage("ja");
    seed([task("t1", "Task", { sessionID: "s1" })]);
    const skills = featureRows("skills", { skills: [{ name: "review", display_name: "Review", path: "/u/review/SKILL.md", scope: "user" }] });
    const { unmount } = openPanel("skills", skills);
    const english = ["Use", "Refresh", "Done"];
    for (const text of buttonTexts(screen.getByTestId("feature-panel"))) expect(english, text).not.toContain(text);
    expect(screen.getByTestId("feature-action")).toHaveTextContent("使用");
    unmount();
    openPanel("agentDefinitions", featureRows("agentDefinitions", { agents: ["explore"] }));
    expect(screen.getByTestId("feature-action")).toHaveTextContent("確認");
    expect(screen.getByTestId("feature-action")).toHaveAttribute("data-action", "Inspect");
  });

  it("ask for a skill's arguments in the interface language, then run the English action", async () => {
    setLanguage("ja");
    seed([task("t1", "Task", { sessionID: "s1" })]);
    openPanel("skills", featureRows("skills", { skills: [{ name: "review", path: "/u/review/SKILL.md", scope: "user" }] }));
    await userEvent.click(screen.getByRole("button", { name: "使用" }));
    const input = screen.getByTestId("feature-action-input");
    expect(input).toHaveAttribute("placeholder", "引数（任意）");
    const submit = screen.getByTestId("feature-action-submit");
    expect(submit).toHaveTextContent("使用");
    expect(submit).toHaveAttribute("data-action", "Use");
    await userEvent.type(input, "the diff");
    await userEvent.click(submit);
    // Only the English "Use" leaves the skill's command in the composer.
    expect(useStore.getState().draft).toBe("/user:review the diff");
    expect(useStore.getState().featurePanel).toBeNull();
  });

  it("ask for a subagent message in the interface language", async () => {
    setLanguage("de");
    seed([task("t1", "Task", { sessionID: "s1" })]);
    openPanel("agents", subagentRows([agent()]));
    await userEvent.click(screen.getByRole("button", { name: actionLabel("Message") }));
    expect(screen.getByTestId("feature-action-input")).toHaveAttribute("placeholder", "Nachricht an den Subagenten");
    expect(screen.getByTestId("feature-action-submit")).toHaveTextContent("Nachricht");
    expect(screen.getByTestId("feature-action-submit")).toBeDisabled();
  });

  it("still say the English ids in English", () => {
    setLanguage("en");
    seed([task("t1", "Task", { sessionID: "s1" })]);
    openPanel("agents", subagentRows([agent()]));
    expect(screen.getAllByTestId("feature-action").map((b) => b.textContent)).toEqual(["Inspect", "Message", "Stop"]);
    expect(screen.getByTestId("feature-refresh")).toHaveTextContent("Refresh");
  });
});

describe("the goal bar and the subagent sheets' buttons", () => {
  const goal = (status: string): GoalState => ({ id: "g", objective: "Ship it", status, phase: "working", tokensUsed: 0, elapsedMS: 0, detail: "" });

  it("say Pause, Resume and Details in the interface language", () => {
    setLanguage("ja");
    const { unmount } = render(<GoalBar goal={goal("active")} />);
    expect(buttonTexts(screen.getByTestId("goal-bar"))).toEqual(["一時停止", "詳細"]);
    unmount();
    setLanguage("fr");
    render(<GoalBar goal={goal("user_paused")} />);
    expect(buttonTexts(screen.getByTestId("goal-bar"))).toEqual(["Reprendre", "Détails"]);
  });

  it("say Answer and Copy answer in the interface language", () => {
    setLanguage("zh-Hans");
    seed([task("t1", "Task", { sessionID: "s1" })]);
    const answered = agent({ status: "completed", detail: "## Done", detailIsAnswer: true });
    useStore.setState((s) => ({ runs: { ...s.runs, t1: { ...s.runs.t1!, subagents: [answered] } } }));
    useStore.setState({ sheet: { kind: "tasks" } });
    const { unmount } = render(<Sheets />);
    expect(screen.getByTestId("tasks-subagent-answer")).toHaveTextContent("回答");
    unmount();
    useStore.setState({ sheet: { kind: "subagentAnswer", id: "a1" } });
    render(<Sheets />);
    expect(screen.getByTestId("subagent-answer-copy")).toHaveTextContent("拷贝回答");
  });
});
