# Session coordination and real-time computer use

Review baseline · `origin/charlie/dev` at `34970ecd`

## What to try

Give a parent conversation a goal with independently verifiable pieces.

```text
/coordinate Review the checkout flow. Have one child inspect the relay and another inspect the phone clients. Reproduce each failure, then bring me one list of decisions.
```

Follow progress in the conversation. Use `/coordinate status` in the same conversation for the last recorded states of its children. Open **Inbox** to switch to other sessions that need you. [Client shortcuts and setup](README.md#managing-several-sessions) cover the available entry points.

The two views answer different questions. The status report covers children owned by the current conversation, including earlier assignments. The Inbox covers sessions visible to that client, including unrelated projects. Opening a request takes you to its original session. It cannot grant permission, answer a question, or transfer control of a live screen.

## How the design relates to MiniMax

MiniMax calls the feature **Bunny**. The design draws on three parts of [MiniMax Code at 83d6ef82](https://github.com/MiniMax-AI/minimax-code/tree/83d6ef829e74471eef2ab0adfac9fad361c71967/packages/local-runtime-v2/src/service).

| Reference | Crok implementation |
| --- | --- |
| [Bunny conversation and worklines](https://github.com/MiniMax-AI/minimax-code/blob/83d6ef829e74471eef2ab0adfac9fad361c71967/packages/local-runtime-v2/src/service/bunny/contracts.ts) | Keep the goal, decisions and combined report in a normal parent conversation. Delegate independent pieces through Crok's [subagent tools](crates/codegen/xai-grok-pager/docs/user-guide/16-subagents.md). |
| [Assignment origin and review](https://github.com/MiniMax-AI/minimax-code/tree/83d6ef829e74471eef2ab0adfac9fad361c71967/packages/local-runtime-v2/src/service/assignment/state) | Use parent IDs for status and preserve the initiating session for responses. The [coordination instructions](crates/codegen/xai-grok-shell/src/session/coordinate.md) ask the agent to verify child work, follow up on failed checks and group decisions. |
| [Read state](https://github.com/MiniMax-AI/minimax-code/tree/83d6ef829e74471eef2ab0adfac9fad361c71967/packages/local-runtime-v2/src/service/bunny/read-state) | Derive attention from existing unread state and live requests. Keep streaming work visible without adding to the Inbox badge. |

This is an on-demand coordinator. The model decides which work to delegate and how to verify it. Crok continues to enforce tool availability and permissions. There is no new always-running supervisor, automatic permission policy, separate task database or mechanism for one session to take over arbitrary existing conversations. Long-running work still needs a running host. Children can consume additional tokens and share the workspace.

## Where state lives

- **Harness.** [Slash resolution](crates/codegen/xai-grok-shell/src/session/slash_commands.rs) expands a human objective only when the session exposes a subagent tool. The original command stays visible. A bare command or `status` uses the [host command handler](crates/codegen/xai-grok-shell/src/session/acp_session_impl/slash_exec.rs), without inference. The [snapshot reader](crates/codegen/xai-grok-shell/src/session/resume_status.rs) checks the parent ID in each `subagents/*/meta.json`, skips unreadable records and prints up to 20 IDs, descriptions and states, with failures first. It omits prompts, transcripts and raw errors. A saved “running” state can outlive a crashed worker.
- **Terminal.** The [dashboard](crates/codegen/xai-grok-pager/src/views/dashboard/row.rs) supplies the full-screen Inbox. It combines local sessions, live roster requests and [remote waits](crates/codegen/xai-grok-pager/src/remote_panel/here.rs) from the existing subscription. Opening a remote wait checks the current list and loads the relay session ID. Working sessions count separately. Local unread indicators last for the lifetime of the view model. The dashboard feature must be enabled.
- **Desktop.** [macOS](desktop/macOS/Sources/GrokDesktop/SessionInbox.swift) and [Windows](desktop/windows/src/renderer/store/inbox.ts) merge local runs and remote session activity, including sessions launched remotely on this computer. Each uses the existing task switcher and viewer. Drafts and approval controls belong to their original conversations.
- **Relay.** [Convex](relay/convex/sessions.ts) projects an optional `pendingKind` for a live waiting session. The [desktop viewer](crates/codegen/xai-grok-shell/src/remote_control/viewer.rs) carries the same field. The list gains no request bodies, permission options, images or additional transcript data. Old hosts can show a generic waiting label. The [web](relay/lib/computers.ts) and [phones](mobile/DESIGN.md#inbox) reuse the signed-in user's existing session groups across linked computers.

## When to interrupt

| Order | Signal | What a person can do |
| --- | --- | --- |
| 1 | A live request, oldest activity first | Review a permission, answer a question, or finish a local plan or authentication prompt. Computer confirmations may require the Mac itself. |
| 2 | A session failure, newest first | Inspect the failure or a failed remote start, then retry or archive as appropriate. |
| 3 | An unread finished reply, newest first | Open the result. One session counts once, even for a long reply. |
| Separate | Starting or working | Check progress when useful. No Inbox badge increment. |

Archived history and stale requests on disconnected hosts should not prompt a decision. A completed reply can still be read offline. Failure handling is client-specific. Desktop can acknowledge an activity locally, while a relay error can remain visible on web and mobile until its status changes or it is archived. A recoverable tool error within an otherwise successful turn is not a failed session. Existing per-project unread counters keep their original meaning.

## Project review

I traced the Rust session and tool paths, the terminal and desktop clients, ACP and the relay through to browser and mobile state. I also checked the surrounding build, localization, release, evaluation and observability checks. The deeper review focused on which session owns an action and what happens if the person changes sessions or stops work during a network round trip.

| Priority | Finding at the baseline | Change and remaining constraint |
| --- | --- | --- |
| High | A lost reply to a [bridge](crates/codegen/xai-grok-tools/src/implementations/grok_build/computer_use/bridge.rs) action could lead to a repeated click or keystroke. A cancelled read left a response on the shared connection. | Check response IDs, discard connections interrupted during a call, retry read-only methods only and avoid replay via local input. After an ambiguous failure, inspect the screen before retrying. |
| High | A process-wide [Live manager](crates/codegen/xai-grok-tools/src/implementations/grok_build/computer_use/live.rs) allowed commands from another tab. A delayed startup or command could outlive Stop. | Bind terminal Live commands to the originating agent and binding generation. Reject competing operations. Stop cancels the operation and socket worker, then releases held input. A rebound view drops stale results. Events already delivered to the OS cannot be recalled. |
| High | The [device claim](crates/codegen/xai-grok-tools/src/implementations/grok_build/device_use/mod.rs) previously read and wrote the owner in separate steps. Live observations bypassed the claim. | Lock the file during the read and renewal and check it before capturing Live frames. This coordinates participating Crok processes sharing the same home. It cannot isolate two operators on one OS desktop. |
| High | A streamed refusal could be followed by more commands or a misleading “done”. A split UTF-8 character or truncated stream could change typed text. | Decode complete SSE lines, stop on refusal and require a normal provider finish before dispatching an unterminated final command. [Session execution](crates/codegen/xai-grok-tools/src/implementations/grok_build/computer_use/session.rs) checks Stop around capture and confirmation, and refuses unconfirmed gated actions without a companion. |
| High | A desktop viewer could drop a request during load. Switching tasks could redirect a takeover cancellation, and overlapping confirmations could replace one another. | Keep prompts while loading, scope cancellation to computer use and guard confirmation and startup state in the [macOS companion](desktop/macOS/Sources/GrokDesktop/ComputerUseCompanion.swift). The overlay remains the place for local confirmation. |
| Medium | A busy project could hide a waiting session. A question and a permission could look identical. | Prefer actionable waits in mixed groups. Sort sessions individually across projects. The relay has a single pending request slot per session and a [2,000-session list bound](relay/convex/lib/projects.ts). Neither the badge nor the status report is an audit log. |
| Low | ShellCheck 0.12 flags an existing `grep -q` pipeline under `pipefail` in the [release verification script](.github/scripts/release/create-release.sh#L43). A producer losing its reader early can cause a spurious verification retry. | Left the release workflow unchanged. The check can read the entire short JSON response before matching the version. |

### Remaining release checks

1. On macOS, use a test account and a harmless window. Verify Accessibility, Screen Recording, drive consent and microphone controls separately. Confirm the [Live guide](crates/codegen/xai-grok-pager/docs/user-guide/28-browser-and-computer-use.md) matches the selected provider. Desktop and terminal have different voice capabilities.
2. Keep one session working while another asks a question and a third finishes. Check the badge counts two. Open the question from a different client. Answer once and confirm the other views clear the request. Disconnect the host and check that stale waiting entries disappear.
3. Start Live in terminal A. Attempt an action in terminal tab B. Verify it is refused, then stop from B during connection, streaming and confirmation in separate runs. Reopen B with a new binding and check that no old response appears there. Test physical takeover and the emergency stop on the Mac.
4. Interrupt the connection after a benign input. Verify that the action happens at most once. Observe again before retrying. Test with a live Gemini or OpenAI connection and the fast streaming backend. A successful mock transport test does not establish hardware or provider behavior.

Keep one operator per physical desktop. Switching to another session leaves screen sharing active. The TUI owner check covers the command path in that process. The ordinary tool path and native companion still share operating-system state. A stronger cross-client guarantee would require an exclusive owner and a revocable authorization tied to each operation at the input bridge.
