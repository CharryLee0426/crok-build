// Agent names as a person sees them. The harness's Build agents keep their upstream ids (`grok-build`,
// `grok-build-plan`, …) in config.toml, sessions and the wire; Crok shows them as `crok-build…`, as the
// terminal and Crok Desktop for macOS do (AgentCatalog.displayName).

/** Every built-in name the harness resolves whose id starts `grok-build`. */
export const BUILD_AGENT_IDS: readonly string[] = [
  "grok-build", "grok-build-concise", "grok-build-plan", "grok-build-plan-no-subagents", "grok-build-ask-user",
  "grok-build-orchestrator",
];

/** The name to show for the agent `name`; a person's own `grok-build-mine` is shown as it is. */
export function displayAgentName(name: string): string {
  return BUILD_AGENT_IDS.includes(name) ? `crok${name.slice("grok".length)}` : name;
}

/** The id of an agent named the way it is shown: `crok-build-plan` is `grok-build-plan`. */
export function canonicalAgentName(name: string): string {
  if (!name.startsWith("crok-build")) return name;
  const id = `grok${name.slice("crok".length)}`;
  return BUILD_AGENT_IDS.includes(id) ? id : name;
}
