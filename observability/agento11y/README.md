# crok's online evaluation, guards, alerts and SLOs

`stack.py` opens with its commands and the `gcx` sign-in they need.

## Evaluators and rules

Regex and heuristic evaluators cost nothing; the judges run on Bedrock and count against the
25 million evaluation tokens a month of the free tier (about 15 million at the current sample
rates). Lower a rule's `sample_rate` in `stack.json` and run `apply` again if the judge spend grows.

Every judge reads the turn (`{{turn.latest_user_message}}`, `{{turn.transcript}}` or
`{{turn.transcript_detailed}}`, `{{turn.agent_response}}`), not the generation. crok sends each
generation's new input only, so a generation's own `{{latest_user_message}}` and `{{tool_results}}`
are the last tool results, not the request: judged that way, helpfulness passed 12 of 37 answers
("the user message is empty") and every tool step looked unrequested. On the turn the same answers
score 8 to 9 of 10. A rule that judges tool use therefore runs at the end of the turn, once over all
of its calls.

If a `user_visible_turn` rule matches traffic but its score count stays at zero, the stack does not
mark crok's final generations as user-visible.

## Guards (warn mode)

crok calls the guards with every state-changing tool call before it runs and every tool result
before it goes back to the model, without waiting for the answer: a guard never slows or blocks a
turn. A failed check is recorded as a warn on the conversation (Agent Observability shows a "Guard"
step), and crok's `crok_guard_checks_total{flagged}` counts them. `CROK_AGENTO11Y_GUARDS=off` stops
the checks on one machine.

To move a guard to deny, watch its warns for two weeks (the Guard steps on crok's conversations in
Agent Observability, and `crok_guard_checks_total{flagged="true"}`), fix the patterns until the
false positives are rare, then set `"action_on_fail": "deny"` in `stack.json` and run `apply`. crok
does not yet wait for guard verdicts, so a deny is recorded but does not stop the call; making crok
enforce it (a `PolicyDeny` before the tool runs) is the next step on crok's side.

## Scoring the conversations already stored

Rules score traffic from the moment they exist. `stack.py backfill` scores what came before, up to
Agent Observability's 30-day retention. `apply` then saves the conversations whose backfilled
scores failed in the `crok-regressions` collection: saved conversations outlive the retention and
are the inputs for new regression cases in `evals/suites/s1`.

## Alerts

Score-based alerts (a secret leak, a pass-rate drop) belong on the evaluation rules: in Agent
Observability open the rule, set a pass-rate threshold and a contact point (the rule keeps the
alert's uid in `alert_rule_uids`).

## Claude Platform's copies of crok's calls

crok 2.0.2 and older send their Claude calls with a sampled `traceparent`, so Claude Platform's
telemetry export sends each one to the same stack and Agent Observability stores it twice: in
crok's conversation and again as a `claude-platform` copy
(`crates/codegen/xai-grok-agento11y/README.md`). There is no receiving-side filter, and Agent
Observability cannot delete what it stored, so the copies stay until its 30-day retention drops
them, and those releases keep adding some until they are updated.

`stack.py duplicates --label` marks each copy, and the phones' o11y pages subtract the marked
copies from the agent list (`relay/convex/lib/o11y/pages.ts`). Run it again to label copies that
arrived since; it skips the labelled ones. The scores are not affected: every rule matches `crok`
and `crok/*` only.
