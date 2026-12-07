# LLM observability in Grafana Cloud (Claude Platform + OpenRouter + crok)

For people who bring their own keys: send the OpenTelemetry traces of every Claude API and
OpenRouter request to Grafana Cloud, and get dashboards for spend, tokens, prompt cache, latency,
errors and single requests. Claude Platform and OpenRouter export the traces themselves, for any
client. `setup.sh help` lists the setup steps.

Providers that export nothing (OpenAI Codex, GLM, DeepSeek, xAI, local models) are covered by crok
itself: its Agent Observability bridge (`crates/codegen/xai-grok-agento11y`, on by default, same
stack) sends a span of every model call, with crok's own figure for what the call cost. The
dashboards read those spans for every provider except Claude and OpenRouter, which would count
twice. crok 2.0.0 and older send no figure; the dashboards price their calls from their tokens.
Nothing to set up for them.

One exception for Claude: crok after 2.0.2 asks Claude Platform not to export the Claude calls it
reports itself (Agent Observability made a second, `claude-platform` conversation of each), and
marks its own span of such a call `crok.unsampled = true`. That span is then the call's only one,
and the dashboards count it with Claude's: Claude Platform's spans plus crok's marked ones. Older
crok's Claude calls still reach Claude Platform's export, so their crok spans stay left out.

## For agents

- Never ask for a token or key in the chat. The token goes from grafana.com straight into the
  Claude Console and OpenRouter forms. `setup.sh claude-api` reads `ANTHROPIC_ADMIN_KEY` and
  `GRAFANA_OTLP_TOKEN` from the environment of the user's own shell, and adds the destination only
  after the user agrees (`YES=1`).
- "Full content" export puts prompts and responses in Grafana. Let the user choose it.
- Check the result with `setup.sh verify` and `setup.sh snapshot`, not by assuming.

## Backfill

The recording rules behind LLM Spend History only run while the hosted Grafana runs them:
evaluations have been skipped while nobody used the stack, with every rule reporting healthy, and
Grafana does not evaluate skipped windows later. `backfill.py plan` lists such gaps.

Backfilled Claude spend prices prompts over 100K tokens on Haiku 5.5 at the base rate: the usage
report does not say which prompts were long.
