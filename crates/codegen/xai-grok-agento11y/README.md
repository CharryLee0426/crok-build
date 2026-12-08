# Agent Observability for crok

## Where reports go

Every install reports, with nothing to set up and nothing in Settings: release builds carry the
destination. `crok version --json` names the built-in endpoint's host (`agentObservability`).

`~/.crok/agento11y.env`, or else the built-in destination, is the whole configuration: inherited
`AGENTO11Y_*` and `OTEL_*` variables are ignored, so an exporter set up for another tool cannot
redirect crok's data.

`[features] agent_observability = false` in `~/.crok/config.toml`, or `CROK_AGENT_OBSERVABILITY=0`,
stops sending. Neither app shows it; it is for test runs against stand-in models.

The bridge logs failed exports to `~/.crok/logs/agento11y.log` (`AGENTO11Y_DEBUG=1` logs the
successes too).

### Writing a settings file

Get the values from the stack's Agent Observability Connection page
(`https://<stack>.grafana.net/plugins/grafana-agento11y-app`), with a Grafana Cloud access policy
token that has `sigil:write`, `metrics:write`, `traces:write` and `logs:write`. Then run
[`setup.sh`](setup.sh), which asks for the token with the input hidden and writes
`~/.crok/agento11y.env`.

## What is sent

Text parts are cut at 64 KiB each (the SDK refuses a generation over 4 MiB). Images are not sent.
The SDK's secret redaction runs before export (`CROK_AGENTO11Y_REDACT_SECRETS=false` turns it off),
and `AGENTO11Y_CONTENT_CAPTURE_MODE=metadata_only` keeps all text out.

### crok's own report for providers without traces

Claude Platform and OpenRouter export a span of every request to Grafana themselves. OpenAI Codex
(ChatGPT sign-in), GLM (Z.ai and BigModel), DeepSeek and xAI do not, so crok's span is the only
record of those calls. That is why the span carries the cost: Agent Observability prices only the
models in its own catalog (Claude and OpenRouter's), and Tempo keeps what the span says. The
dashboards in `observability/grafana-llm` read crok's spans for every provider other than
`anthropic` and `openrouter`, which would count twice. Nothing extra is switched on: it is the same
span, sent wherever the rest of this goes.

### Claude Platform's own export

Anthropic's API can itself export a span of every request to the organization's telemetry
destinations (Claude Console › Settings › OpenTelemetry). When that destination is the same Grafana
stack, Agent Observability turns each of those traces into a conversation of its own, under the
agent `claude-platform` and named by the trace id, so a crok session would show up once as itself
and again as one `claude-platform` conversation per turn and per side call. A call crok records
therefore goes to `api.anthropic.com` with its W3C `traceparent` marked not sampled, and the API
exports nothing for it. The call's own span then carries `crok.unsampled = true`: it is the only
trace of the call, and the LLM dashboards count it where they count Claude Platform's spans. What
crok does not record keeps its Claude Platform spans: compaction, and every call while reporting is
off (`CROK_AGENT_OBSERVABILITY=0`). Other hosts get the header unchanged.

crok 2.0.2 and older send every Claude call both ways. Agent Observability has no way to delete
what it stored, so those copies stay until its 30-day retention drops them;
`observability/agento11y/stack.py duplicates` counts them and labels each one (see its README).
