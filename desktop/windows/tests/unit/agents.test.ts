// Agent names as shown (macOS AgentCatalog.displayName; ExtensionFeatureTests.testBuildAgentsAreShownAsCrokBuild).
import { describe, expect, it } from "vitest";
import { BUILD_AGENT_IDS, canonicalAgentName, displayAgentName } from "@shared/agents";
import { actionRequests, featureRows, subagentRows } from "@shared/features";
import type { SubagentState } from "@shared/session";

describe("agent names", () => {
  it("shows the harness's Build agents as crok-build", () => {
    expect(displayAgentName("grok-build")).toBe("crok-build");
    expect(displayAgentName("grok-build-plan")).toBe("crok-build-plan");
    expect(displayAgentName("grok-build-plan-no-subagents")).toBe("crok-build-plan-no-subagents");
    expect(displayAgentName("grok-build-orchestrator")).toBe("crok-build-orchestrator");
    for (const id of BUILD_AGENT_IDS) {
      const shown = displayAgentName(id);
      expect(shown).not.toMatch(/grok/i);
      expect(canonicalAgentName(shown)).toBe(id);
    }
  });

  it("leaves every other name as it is", () => {
    for (const name of ["explore", "general-purpose", "plan", "researcher", "tools:reviewer", "grok-build-mine", "grok-builder", "crok-build", ""]) {
      expect(displayAgentName(name)).toBe(name);
    }
    expect(canonicalAgentName("crok-build-mine")).toBe("crok-build-mine");
    expect(canonicalAgentName("explore")).toBe("explore");
    expect(canonicalAgentName("grok-build")).toBe("grok-build");
  });

  it("titles an agent definition by its shown name and inspects it by its id", () => {
    const [build, explore] = featureRows("agentDefinitions", { agents: ["grok-build", "explore"] });
    expect(build).toMatchObject({ id: "bundled:grok-build", title: "crok-build", payload: { name: "grok-build" } });
    expect(explore.title).toBe("explore");
    expect(actionRequests("agentDefinitions", build, "Inspect", "s")[0].params).toEqual({ kind: "agents", name: "grok-build" });
  });

  it("labels a subagent with the shown name of its type", () => {
    const agent: SubagentState = { id: "a1", title: "Fix", agentType: "grok-build", status: "running", toolCalls: 0, tokensUsed: 0, turns: 0, detail: "" };
    expect(subagentRows([agent])[0].subtitle).toBe("crok-build · running · 0 tools · 0 tokens");
  });
});
