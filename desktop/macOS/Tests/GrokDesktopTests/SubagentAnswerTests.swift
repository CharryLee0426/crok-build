import AppKit
import Combine
import SwiftUI
import XCTest
@testable import GrokDesktop

/// A final answer as a model writes one: a heading, emphasis, a list, a table, and code.
private let auditAnswer = """
## Audit findings

The fixtures are **ready** to ship.

- Two suites were read
- `read_fixture` ran clean

| Suite | Verdict |
| --- | --- |
| alpha | passed |
| beta | skipped |

```swift
let verdict = "ready"
```
"""

/// Subagents in the desktop app: what they spend is part of the session's usage, their final answers
/// are drawn as the conversation draws a reply, and a finished one's answer is there the moment its
/// row is opened.
///
/// - Unit tests cover a subagent's answer and the reason it ended, the harness's record of an answer
///   on disk, the session's cost and tokens with subagents counted, and Session usage's summary.
/// - Component tests render the Overview card, the answer sheet and the Tasks sheet in a window, read
///   them back with Vision's text recognition (as a person reads the screen), and click them.
/// - End-to-end tests drive a task through `mock-grok.py`'s ACP harness: a subagent that spends while
///   it works, finishes with a Markdown answer, is stopped, or finishes without sending its answer.
///
/// Set `CROK_DESKTOP_SNAPSHOT_DIR` to also write screenshots of what the component and end-to-end tests see.
@MainActor
final class SubagentAnswerTests: XCTestCase {
    private var directory: URL!
    private var defaultsName: String!
    private var defaults: UserDefaults!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("grok-subagent-answer-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defaultsName = "GrokDesktopTests.SubagentAnswer.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: defaultsName)
        L10n.setLanguage(.en)
    }

    override func tearDownWithError() throws {
        L10n.setLanguage(.auto)
        if let defaultsName { defaults?.removePersistentDomain(forName: defaultsName) }
        if let directory { try? FileManager.default.removeItem(at: directory) }
    }

    // MARK: - Fixtures

    private func makeStore() -> AppStore {
        AppStore(stateFile: directory.appendingPathComponent("state-\(UUID().uuidString).json"), defaults: defaults, binaryPath: "/usr/bin/false")
    }

    /// A project with one task, both selected, on a branch with nothing to review and no pull
    /// requests. No harness is connected, and nothing is on disk for the task.
    @discardableResult
    private func openTask(in store: AppStore) -> (Project, Conversation) {
        let project = Project(path: directory.path)
        let task = Conversation(projectID: project.id, title: "Audit the fixtures", sessionID: "session-1")
        store.state = DesktopState(projects: [project], conversations: [task], selectedProjectID: project.id, selectedConversationID: task.id)
        store.workspace = GitWorkspaceSnapshot(branch: "charlie/dev", changes: [], rootPath: directory.path)
        let overview = store.features.overview
        overview.costRecord = { _, _ in nil }
        overview.answerRecord = { _, _, _ in nil }
        // After the workspace, so the card's own load finds the snapshot fresh for this branch.
        overview.showPullRequests(PullRequestSnapshot(repository: GitHubRepository(owner: "CharryLee0426", name: "crok-build"),
                                                      pullRequests: [], source: .ghCLI))
        return (project, task)
    }

    /// A subagent that completed with `auditAnswer`.
    private func finishAudit(in store: AppStore, task: Conversation) {
        store.updateSubagent(["subagent_id": "audit", "description": "Audit the tests", "subagent_type": "review", "status": "completed",
                              "turns": 2, "tool_calls": 5, "tokens_used": 900, "output": auditAnswer], id: task.id)
    }

    private func agent(_ id: String, in store: AppStore) -> SubagentState? {
        store.run.subagents.first { $0.id == id }
    }

    /// `_x.ai/session/usage`'s result.
    private func usageResponse(_ usage: [String: Any], atLeast: Int64? = nil) -> [String: Any] {
        var result: [String: Any] = ["usage": usage]
        if let atLeast { result["costUsdTicksAtLeast"] = atLeast }
        return result
    }

    // MARK: - Unit: a subagent's answer, and why it ended

    func testASubagentKeepsItsAnswerApartFromWhyItEnded() {
        var agent = SubagentState(id: "audit", status: "running")
        XCTAssertTrue(agent.isRunning)
        XCTAssertNil(agent.finalAnswer)
        XCTAssertNil(agent.failureReason)
        XCTAssertFalse(agent.lacksAnswer, "a running subagent has no answer to miss")
        XCTAssertEqual(agent.row.detail, "0 turns · 0 tool calls · 0 tokens")
        XCTAssertFalse(agent.row.detailIsMarkdown)

        agent.update(["status": "completed", "output": auditAnswer, "turns": 2, "tool_calls": 5, "tokens_used": 900])
        XCTAssertFalse(agent.isRunning)
        XCTAssertEqual(agent.finalAnswer, auditAnswer)
        XCTAssertNil(agent.failureReason)
        XCTAssertFalse(agent.lacksAnswer)
        XCTAssertEqual(agent.metricsSummary, "2 turns · 5 tool calls · 900 tokens")
        XCTAssertEqual(agent.row.detail, auditAnswer)
        XCTAssertTrue(agent.row.detailIsMarkdown, "the Subagents panel draws it as Markdown")
        XCTAssertEqual(agent.row.actions, ["Inspect"])

        // A later report that carries no answer does not take it away: a snapshot from a harness
        // that no longer holds the output, or an error on a replayed finish.
        agent.update(["status": "completed", "output": SubagentState.answerUnavailable])
        agent.update(["status": "completed", "error": "late"])
        XCTAssertEqual(agent.finalAnswer, auditAnswer)

        // Started again, it has no answer yet.
        agent.clearOutcome()
        XCTAssertNil(agent.finalAnswer)
        XCTAssertEqual(agent.detail, "")
    }

    func testAFailedOrStoppedSubagentShowsItsReasonAsPlainText() {
        var failed = SubagentState(id: "failed", status: "running")
        failed.update(["status": "failed", "error": "The model **refused**."])
        XCTAssertNil(failed.finalAnswer)
        XCTAssertEqual(failed.failureReason, "The model **refused**.")
        XCTAssertFalse(failed.row.detailIsMarkdown, "an error is not drawn as Markdown")
        XCTAssertFalse(failed.lacksAnswer, "a failed subagent has no answer to look for")

        // A snapshot names the reason in its own fields; an empty one is passed over.
        var stopped = SubagentState(id: "stopped", status: "running")
        stopped.update(["status": "cancelled", "error": "", "cancelReason": "Stopped by the user."])
        XCTAssertEqual(stopped.failureReason, "Stopped by the user.")
        XCTAssertFalse(stopped.lacksAnswer)
        var crashed = SubagentState(id: "crashed", status: "running")
        crashed.update(["status": "failed", "failureError": "The child session ended early."])
        XCTAssertEqual(crashed.failureReason, "The child session ended early.")
    }

    func testACompletedSubagentWithoutItsAnswerLacksIt() {
        var quiet = SubagentState(id: "quiet", status: "running")
        quiet.update(["status": "completed", "turns": 1])
        XCTAssertTrue(quiet.lacksAnswer)
        XCTAssertEqual(quiet.row.detail, "1 turns · 0 tool calls · 0 tokens", "with no answer, the row shows what it did")
        XCTAssertFalse(quiet.row.detailIsMarkdown)

        // What the harness returns for an output it no longer holds is not an answer.
        quiet.update(["status": "completed", "output": SubagentState.answerUnavailable])
        XCTAssertNil(quiet.finalAnswer)
        XCTAssertNil(quiet.failureReason)
        XCTAssertTrue(quiet.lacksAnswer)
        XCTAssertNil(SubagentState.answer(in: ["output": "  \n"]))
        XCTAssertNil(SubagentState.answer(in: ["output": 7]))
        XCTAssertNil(SubagentState.answer(in: [:]))
        XCTAssertEqual(SubagentState.answer(in: ["output": "Done."]), "Done.")

        quiet.adoptAnswer(" \n")
        XCTAssertTrue(quiet.lacksAnswer, "an empty record is no answer")
        quiet.adoptAnswer(auditAnswer)
        XCTAssertEqual(quiet.finalAnswer, auditAnswer)
        XCTAssertFalse(quiet.lacksAnswer)
        XCTAssertTrue(quiet.row.detailIsMarkdown)
    }

    func testASubagentSpawnedAgainDropsItsLastAnswer() {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        finishAudit(in: store, task: task)
        XCTAssertEqual(agent("audit", in: store)?.finalAnswer, auditAnswer)

        store.updateSubagent(["sessionUpdate": "subagent_spawned", "subagent_id": "audit", "description": "Audit the tests"], id: task.id)
        XCTAssertEqual(agent("audit", in: store)?.status, "running")
        XCTAssertNil(agent("audit", in: store)?.finalAnswer, "the last run's answer is not this run's")
        XCTAssertEqual(store.run.subagents.count, 1)
    }

    // MARK: - Unit: the harness's record of an answer

    func testTheHarnesssRecordOfAnAnswerIsReadFromTheSessionsDirectory() throws {
        let home = directory.appendingPathComponent("crok-home", isDirectory: true)
        // Where the harness keeps a session: under its folder's percent-encoded path.
        let session = home.appendingPathComponent("sessions/%2FUsers%2Ftester%2Fproject/session-42", isDirectory: true)
        let record = session.appendingPathComponent("subagents/audit/output.json")
        try FileManager.default.createDirectory(at: record.deletingLastPathComponent(), withIntermediateDirectories: true)
        let written: [String: Any] = ["schema_version": 1, "output": auditAnswer]
        try JSONSerialization.data(withJSONObject: written).write(to: record)

        let cwd = "/Users/tester/project"
        XCTAssertEqual(SubagentAnswerRecord.read(cwd: cwd, sessionID: "session-42", subagentID: "audit", home: home), auditAnswer)
        XCTAssertEqual(SubagentAnswerRecord.url(cwd: cwd, sessionID: "session-42", subagentID: "audit", home: home)?.path, record.path)
        XCTAssertNil(SubagentAnswerRecord.read(cwd: cwd, sessionID: "session-42", subagentID: "other", home: home), "no record, no answer")
        XCTAssertNil(SubagentAnswerRecord.read(cwd: cwd, sessionID: "session-43", subagentID: "audit", home: home), "a session with no directory")
        XCTAssertNil(SubagentAnswerRecord.read(cwd: "/Users/tester/elsewhere", sessionID: "session-42", subagentID: "audit", home: home))

        // An id is one name in the session's directory: nothing that leads out of it.
        for id in ["", ".", "..", "../audit", "a/b", "a\\b"] {
            XCTAssertNil(SubagentAnswerRecord.url(cwd: cwd, sessionID: "session-42", subagentID: id, home: home), "\(id.debugDescription) names no record")
        }

        XCTAssertNil(SubagentAnswerRecord.answer(in: Data("not json".utf8)))
        XCTAssertNil(SubagentAnswerRecord.answer(in: Data(#"{"schema_version": 2, "output": "From a later schema"}"#.utf8)))
        XCTAssertNil(SubagentAnswerRecord.answer(in: Data(#"{"schema_version": 1, "output": "  "}"#.utf8)))
        XCTAssertNil(SubagentAnswerRecord.answer(in: Data(#"{"schema_version": 1}"#.utf8)))
        XCTAssertNil(SubagentAnswerRecord.answer(in: Data(#"{"output": "No schema"}"#.utf8)))
        XCTAssertEqual(SubagentAnswerRecord.answer(in: Data(#"{"schema_version": 1, "output": "Done."}"#.utf8)), "Done.")
    }

    // MARK: - Unit: answers reach a finished subagent without a round trip

    func testAFinishedSubagentsAnswerIsTakenFromTheHarnesssRecord() {
        let store = makeStore()
        defer { store.shutdown() }
        let (project, task) = openTask(in: store)
        let overview = store.features.overview
        var asked: [String] = []
        overview.answerRecord = { cwd, session, agent in
            asked.append("\(cwd)|\(session)|\(agent)")
            return agent == "audit" ? auditAnswer : nil
        }
        // Both completed, and neither's answer came with the news.
        store.updateSubagent(["subagent_id": "audit", "description": "Audit the tests", "status": "completed"], id: task.id)
        store.updateSubagent(["subagent_id": "lost", "description": "Lost", "status": "completed"], id: task.id)
        XCTAssertEqual(store.run.subagents.map(\.lacksAnswer), [true, true])

        XCTAssertTrue(overview.adoptRecordedAnswer("audit", conversationID: task.id))
        XCTAssertEqual(asked, ["\(project.path)|session-1|audit"])
        XCTAssertEqual(agent("audit", in: store)?.finalAnswer, auditAnswer)
        XCTAssertNil(store.clients[task.id], "reading the record starts no harness")

        XCTAssertFalse(overview.adoptRecordedAnswer("lost", conversationID: task.id), "nothing was recorded for it")
        XCTAssertNil(agent("lost", in: store)?.finalAnswer)
        XCTAssertFalse(overview.adoptRecordedAnswer("nobody", conversationID: task.id), "no such subagent")

        // An answer that is here is kept.
        XCTAssertFalse(store.adoptSubagentAnswer("Another answer", agentID: "audit", id: task.id))
        XCTAssertEqual(agent("audit", in: store)?.finalAnswer, auditAnswer)
    }

    func testASubagentThatFinishesWithoutItsAnswerHasItReadAtOnce() {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        store.features.overview.answerRecord = { _, _, agent in agent == "audit" ? auditAnswer : nil }
        func notify(_ update: [String: Any]) {
            XCTAssertTrue(store.receiveFeatureNotification("x.ai/session/update", params: ["sessionId": "session-1", "update": update], id: task.id))
        }

        notify(["sessionUpdate": "subagent_spawned", "subagent_id": "audit", "description": "Audit the tests", "subagent_type": "review"])
        XCTAssertEqual(agent("audit", in: store)?.status, "running")
        notify(["sessionUpdate": "subagent_progress", "subagent_id": "audit", "turn_count": 1, "tool_call_count": 3, "tokens_used": 400])
        XCTAssertNil(agent("audit", in: store)?.finalAnswer)

        // It finishes, and the news carries no answer: the record on disk has it, with no click
        // and no harness to ask.
        notify(["sessionUpdate": "subagent_finished", "subagent_id": "audit", "status": "completed", "turns": 2])
        XCTAssertEqual(agent("audit", in: store)?.finalAnswer, auditAnswer)
        XCTAssertNil(store.clients[task.id])
    }

    func testOpeningAFinishedSubagentAsksForNothingThatIsAlreadyHere() throws {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        let overview = store.features.overview
        var reads = 0
        overview.answerRecord = { _, _, _ in reads += 1; return nil }

        // Its answer came with the news: opening its row reads nothing, from the disk or the harness.
        finishAudit(in: store, task: task)
        XCTAssertTrue(overview.expandedSubagents.isEmpty, "rows start closed")
        overview.toggleSubagent(try XCTUnwrap(agent("audit", in: store)))
        XCTAssertEqual(overview.expandedSubagents, ["audit"], "the row is open at once")
        XCTAssertEqual(reads, 0)
        XCTAssertTrue(overview.inspectingSubagentIDs.isEmpty, "nothing is being asked for")

        // So does one that failed: its reason is here.
        store.updateSubagent(["subagent_id": "failed", "description": "Failed", "status": "failed", "error": "No model answered."], id: task.id)
        overview.toggleSubagent(try XCTUnwrap(agent("failed", in: store)))
        XCTAssertEqual(overview.expandedSubagents, ["audit", "failed"])
        XCTAssertEqual(reads, 0)
        XCTAssertTrue(overview.inspectingSubagentIDs.isEmpty)

        // One whose answer is missing has it from the record before its row is drawn open: when the
        // card hears that the row opened, the answer is already the subagent's.
        store.updateSubagent(["subagent_id": "quiet", "description": "Quiet", "status": "completed"], id: task.id)
        overview.answerRecord = { _, _, agent in agent == "quiet" ? auditAnswer : nil }
        var answersWhenOpened: [String?] = []
        let watch = overview.$expandedSubagents.dropFirst().sink { [weak store] _ in
            answersWhenOpened.append(store?.run.subagents.first { $0.id == "quiet" }?.finalAnswer)
        }
        defer { watch.cancel() }
        overview.toggleSubagent(try XCTUnwrap(agent("quiet", in: store)))
        XCTAssertEqual(answersWhenOpened, [auditAnswer])
        XCTAssertEqual(agent("quiet", in: store)?.finalAnswer, auditAnswer)
        XCTAssertTrue(overview.inspectingSubagentIDs.isEmpty)

        // A second click closes a row, and asks for nothing.
        overview.toggleSubagent(try XCTUnwrap(agent("audit", in: store)))
        XCTAssertEqual(overview.expandedSubagents, ["failed", "quiet"])
        XCTAssertEqual(reads, 0)
    }

    func testAnOpenRowIsPartOfWhatTheCardDraws() throws {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        let overview = store.features.overview
        finishAudit(in: store, task: task)
        store.updateSubagent(["subagent_id": "quiet", "description": "Quiet", "status": "completed"], id: task.id)
        func content() -> OverviewCardContent {
            OverviewCardContent(store: store, sessions: store.features.sessions, meters: store.features.tokens, overview: overview)
        }
        let closed = content()
        XCTAssertTrue(closed.expandedSubagents.isEmpty)
        XCTAssertTrue(closed.inspectingSubagents.isEmpty)

        // The card is compared by its content, so an open row is part of it: the card is drawn
        // again the moment a row opens. A row that opened without that stayed shut on screen until
        // something else about the task moved, which is how a finished subagent's answer came to
        // wait for a round trip to the harness.
        overview.toggleSubagent(try XCTUnwrap(agent("audit", in: store)))
        XCTAssertEqual(content().expandedSubagents, ["audit"])
        XCTAssertNotEqual(content(), closed, "opening a row changes what the card draws")

        overview.toggleSubagent(try XCTUnwrap(agent("audit", in: store)))
        XCTAssertEqual(content(), closed, "and closing it changes it back")
    }

    func testTheSubagentsPanelTakesARecordedAnswerWithoutAskingTheHarness() throws {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        store.features.overview.answerRecord = { _, _, agent in agent == "audit" ? auditAnswer : nil }
        store.updateSubagent(["subagent_id": "audit", "description": "Audit the tests", "status": "completed"], id: task.id)
        store.featurePanel = .agents
        store.featureRows = store.run.subagents.map(\.row)
        let row = try XCTUnwrap(store.featureRows.first)
        XCTAssertFalse(row.detailIsMarkdown)

        store.invokeFeature(row, panel: .agents, action: "Inspect")
        XCTAssertEqual(store.featureRows.first?.detail, auditAnswer)
        XCTAssertEqual(store.featureRows.first?.detailIsMarkdown, true)
        XCTAssertFalse(store.featureLoading, "nothing was asked of the harness")
        XCTAssertNil(store.clients[task.id])
    }

    // MARK: - Unit: the session's usage with subagents counted

    func testTheSessionsCostKeepsAFloorWhenTheBillMayUnderCount() throws {
        // A complete bill: the cost itself.
        let whole = try XCTUnwrap(SessionCost(usageResponse: usageResponse(["modelCalls": 3, "costUsdTicks": 4_000_000_000])))
        XCTAssertEqual(whole.ticks, 4_000_000_000)
        XCTAssertEqual(whole.headline, "$0.40")
        XCTAssertFalse(whole.mayUndercount)

        // A stopped subagent leaves the bill incomplete: the harness names no cost, only what it
        // knows was spent. That shows, as a figure that may be low, rather than nothing.
        let floor = try XCTUnwrap(SessionCost(usageResponse: usageResponse(["modelCalls": 5, "usageIsIncomplete": true], atLeast: 6_500_000_000)))
        XCTAssertEqual(floor.ticks, 6_500_000_000)
        XCTAssertEqual(floor.headline, "$0.65")
        XCTAssertTrue(floor.isPartial)
        XCTAssertTrue(floor.mayUndercount)

        // Without a floor, an unreported cost stays unknown; nothing known is not $0.00.
        let unknown = try XCTUnwrap(SessionCost(usageResponse: usageResponse(["modelCalls": 2, "costIsPartial": true])))
        XCTAssertNil(unknown.ticks)
        XCTAssertEqual(unknown.headline, "—")
        let nothing = try XCTUnwrap(SessionCost(usageResponse: usageResponse(["modelCalls": 2, "costIsPartial": true], atLeast: 0)))
        XCTAssertNil(nothing.ticks)

        // A reported cost is the cost, whatever floor comes with it.
        let both = try XCTUnwrap(SessionCost(usageResponse: usageResponse(["modelCalls": 1, "costUsdTicks": 100_000_000], atLeast: 9_000_000_000)))
        XCTAssertEqual(both.ticks, 100_000_000)
        XCTAssertFalse(both.isPartial)

        XCTAssertNil(SessionCost(usageResponse: [:]))
        XCTAssertNil(SessionCost(usageResponse: usageResponse(["modelCalls": 0])), "nothing to show before the first model call")
    }

    func testTheSessionsTokensCountWhatSubagentsUsed() {
        // The harness's `inputTokens` is the whole prompt; here cache reads and writes are apart from it.
        let session = TokenCounts.sessionUsage(["inputTokens": 5_000, "cachedReadTokens": 3_000, "cacheCreationTokens": 500, "outputTokens": 800])
        XCTAssertEqual(session, TokenCounts(input: 1_500, output: 800, cacheRead: 3_000, cacheCreation: 500))
        XCTAssertEqual(session.promptTokens, 5_000)
        XCTAssertEqual(TokenCounts.sessionUsage(["inputTokens": 100, "cachedReadTokens": 400]).input, 0, "never below zero")
        XCTAssertEqual(TokenCounts.sessionUsage([:]), TokenCounts())

        // The conversation's own meter counts the main agent; the session's usage its subagents too.
        let own = TokenCounts(input: 400, output: 300, cacheRead: 800)
        XCTAssertEqual(TokenCounts.latest(own, session), session)
        XCTAssertEqual(TokenCounts.latest(session, own), session)
        XCTAssertEqual(TokenCounts.latest(own, nil), own)
        XCTAssertEqual(TokenCounts.latest(nil, session), session)
        XCTAssertNil(TokenCounts.latest(nil, nil))
    }

    func testSessionUsageSaysWhatItIncludesAndWhatIsKnownOfAnIncompleteBill() {
        let usage: [String: Any] = ["inputTokens": 3_000, "outputTokens": 800, "totalTokens": 3_800, "modelCalls": 3,
                                    "apiDurationMs": 3_200, "costUsdTicks": 4_000_000_000]
        // A task with no subagents reads as it did.
        XCTAssertEqual(UsageSessionSummary(usage).rows.map(\.label), ["Input tokens", "Output tokens", "Total tokens", "Model calls", "Cost"])

        let done = SubagentState(id: "done", status: "completed")
        let working = SubagentState(id: "working", status: "running")
        let finished = UsageSessionSummary(usage, subagents: [done])
        XCTAssertEqual(finished.rows.last?.label, "Includes")
        XCTAssertEqual(finished.rows.last?.value, "1 subagent")
        XCTAssertEqual(finished.rows.first(where: { $0.label == "Cost" })?.value, "$0.4000")
        let running = UsageSessionSummary(usage, subagents: [done, working])
        XCTAssertEqual(running.rows.last?.value, "2 subagents (1 still running, counted so far)")
        XCTAssertTrue(running.text.contains("  Includes: 2 subagents (1 still running, counted so far)"))

        // An incomplete bill names no cost; what is known of it is a floor.
        let incomplete: [String: Any] = ["inputTokens": 5_000, "outputTokens": 1_300, "totalTokens": 6_300, "modelCalls": 5, "usageIsIncomplete": true]
        let floor = UsageSessionSummary(incomplete, costAtLeast: 6_500_000_000, subagents: [SubagentState(id: "stopped", status: "cancelled")])
        XCTAssertEqual(floor.rows.first(where: { $0.label == "Cost" })?.value, "at least $0.6500 (the bill may under-count)")
        XCTAssertEqual(floor.rows.last?.value, "1 subagent")
        XCTAssertTrue(floor.incomplete)
        XCTAssertEqual(UsageSessionSummary(incomplete).rows.last?.value, "not available (not reported)")

        XCTAssertEqual(UsageFormatting.cost(["costUsdTicks": 1_235_000_000], atLeast: 9_000_000_000), "$0.1235", "a reported cost is the cost")
        XCTAssertEqual(UsageFormatting.cost([:], atLeast: 0), "not available (not reported)")
        XCTAssertEqual(UsageFormatting.cost(["costIsPartial": true], atLeast: 2_500_000_000), "at least $0.2500 (the bill may under-count)")
    }

    // MARK: - Component: the Overview card

    func testTheCardDrawsAFinishedSubagentsAnswerAsMarkdownTheMomentItIsOpened() async throws {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        let overview = store.features.overview
        var reads = 0
        overview.answerRecord = { _, _, _ in reads += 1; return nil }
        finishAudit(in: store, task: task)
        let size = CGSize(width: 420, height: 900)
        let window = render(OverviewCardHost(availableHeight: size.height).desktopEnvironment(store), size: size)
        defer { close(window) }

        let closed = try await eventuallyRead(window) { $0.contains("Audit the tests") && $0.contains("Completed") }
        XCTAssertFalse(closed.contains("Audit findings"), "closed, the row is its title and its figures")
        XCTAssertTrue(replies(in: window, showing: "Audit findings").isEmpty)

        // One click: the row is open and the answer is in the card. There is no harness here to
        // ask, and nothing is read.
        let row = try XCTUnwrap(closed.line(containing: "Audit the tests"))
        try await clickRow(window, at: row.point, of: "audit", in: overview, opens: true)
        try await eventually(window, timeout: 2) { !self.replies(in: window, showing: "Audit findings").isEmpty }
        XCTAssertEqual(reads, 0, "the answer was already here")
        XCTAssertTrue(overview.inspectingSubagentIDs.isEmpty)

        // It is drawn by the conversation's renderer: the same text a reply of it would hold, with
        // a heading, bold, a list, a table and a code block, and none of their Markdown source.
        let reply = try XCTUnwrap(replies(in: window, showing: "Audit findings").first)
        let dark = reply.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        XCTAssertEqual(reply.string, MarkdownAttributedRenderer.reply(.subagentCard, dark: dark).render(MarkdownParser.parse(auditAnswer)).string)
        for source in ["##", "**", "```", "| ---", "`read_fixture`"] {
            XCTAssertFalse(reply.string.contains(source), "the Markdown source \(source) is shown")
        }
        XCTAssertTrue(reply.string.contains("•\t") || reply.string.contains("◦\t"), "the list has bullets")
        XCTAssertTrue(reply.string.contains("let verdict = \"ready\""), "the code is there, past where the card scrolls")
        let blocks = textBlocks(in: reply)
        XCTAssertTrue(blocks.contains { $0 is NSTextTableBlock }, "the table is a table")
        XCTAssertTrue(blocks.contains { $0 is MarkdownCodeCard }, "the code sits in a code card, as in a reply")

        let opened = try await eventuallyRead(window) { $0.contains("Audit findings") && $0.contains("skipped") }
        for text in ["fixtures are ready", "Two suites were read", "ran clean", "Suite", "Verdict", "alpha", "passed", "beta", "skipped", "Read in full"] {
            XCTAssertTrue(opened.contains(text), "the card lacks \(text); it reads:\n\(opened.text)")
        }
        XCTAssertFalse(opened.contains("##"), "a heading is not shown as its source")
        XCTAssertTrue(opened.lines.allSatisfy { $0.frame.minX >= size.width - OverviewCardHost.reservedWidth }, "the answer strays from the card")
        try writeSnapshot(window, named: "card-answer")

        // "Read in full" opens the answer at the conversation's size.
        let full = try XCTUnwrap(opened.line(containing: "Read in full"))
        try await click(window, at: full.point) { store.sheet == .subagentAnswer(id: "audit") }

        // A second click on the row closes it again.
        let title = try XCTUnwrap(opened.line(containing: "Audit the tests"))
        try await clickRow(window, at: title.point, of: "audit", in: overview, opens: false)
        try await eventually(window, timeout: 2) { self.replies(in: window, showing: "Audit findings").isEmpty }
    }

    func testTheCardShowsWhyASubagentEndedAndWhenNoAnswerWasRecorded() async throws {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        let overview = store.features.overview
        store.updateSubagent(["subagent_id": "failed", "description": "Check the licenses", "subagent_type": "review", "status": "failed",
                              "error": "The model **refused** it."], id: task.id)
        store.updateSubagent(["subagent_id": "quiet", "description": "Survey the renderers", "subagent_type": "explore", "status": "completed"], id: task.id)
        let size = CGSize(width: 420, height: 900)
        let window = render(OverviewCardHost(availableHeight: size.height).desktopEnvironment(store), size: size)
        defer { close(window) }

        // A failure's reason is plain text: its asterisks are the model's, not emphasis.
        let closed = try await eventuallyRead(window) { $0.contains("Check the licenses") && $0.contains("Survey the renderers") }
        try await clickRow(window, at: try XCTUnwrap(closed.line(containing: "Check the licenses")).point, of: "failed", in: overview, opens: true)
        let failed = try await eventuallyRead(window) { $0.contains("refused") }
        XCTAssertTrue(replies(in: window, showing: "refused").isEmpty, "a reason is not drawn as Markdown")
        XCTAssertFalse(failed.contains("Read in full"), "there is no answer to read")

        // A subagent that completed with no answer anywhere says so, rather than showing nothing.
        try await clickRow(window, at: try XCTUnwrap(failed.line(containing: "Survey the renderers")).point, of: "quiet", in: overview, opens: true)
        try await eventuallyRead(window) { $0.contains("No final answer was recorded") }
        try writeSnapshot(window, named: "card-no-answer")
    }

    // The card's sections once kept the closures that build them, and a section was drawn again
    // only when what its closure captured had changed: the task, not the card's own state or the
    // Overview model. These two hold the card to following both.

    func testTheCardShowsANoticeAboutASubagentAtOnce() async throws {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        finishAudit(in: store, task: task)
        let size = CGSize(width: 420, height: 900)
        let window = render(OverviewCardHost(availableHeight: size.height).desktopEnvironment(store), size: size)
        defer { close(window) }
        try await eventuallyRead(window) { $0.contains("Audit the tests") }

        // Nothing about the task moves: only the Overview model says something new.
        store.features.overview.subagentNotice = "The subagent did not accept the message."
        try await eventuallyRead(window) { $0.contains("did not accept") }
    }

    func testAPullRequestRowOpensWithAClickWhileNothingElseChanges() async throws {
        let store = makeStore()
        defer { store.shutdown() }
        openTask(in: store)
        let request = PullRequestInfo(number: 38, title: "Float the overview card", url: "https://github.com/CharryLee0426/crok-build/pull/38",
                                      state: .open, headBranch: "charlie/dev", baseBranch: "main", author: "charlie",
                                      reviewState: .reviewRequired, checkState: .passing, additions: 84, deletions: 12, changedFiles: 3,
                                      updatedAt: nil, isCurrentBranch: true)
        store.features.overview.showPullRequests(PullRequestSnapshot(repository: GitHubRepository(owner: "CharryLee0426", name: "crok-build"),
                                                                     pullRequests: [request], source: .ghCLI))
        let size = CGSize(width: 420, height: 900)
        let window = render(OverviewCardHost(availableHeight: size.height).desktopEnvironment(store), size: size)
        defer { close(window) }

        // Closed, the row is the request's number, title and badges; its author shows once open.
        let closed = try await eventuallyRead(window) { $0.contains("Float the overview card") }
        XCTAssertFalse(closed.contains("@charlie"))
        try await click(window, at: try XCTUnwrap(closed.line(containing: "Float the overview card")).point) {
            (try? ScreenText(window).contains("@charlie")) == true
        }
        try writeSnapshot(window, named: "card-pull-request-open")
    }

    // MARK: - Component: the answer in full, and the Tasks sheet

    func testTheAnswerSheetShowsTheWholeAnswerAndCopiesItsSource() async throws {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        finishAudit(in: store, task: task)
        store.sheet = .subagentAnswer(id: "audit")
        XCTAssertEqual(store.sheet?.id, "subagent-answer.audit")
        let size = CGSize(width: 820, height: 680)
        let window = render(SubagentAnswerSheet(subagentID: "audit").desktopEnvironment(store), size: size)
        defer { close(window) }

        let screen = try await eventuallyRead(window) { $0.contains("Audit findings") && $0.contains("verdict") }
        for text in ["Audit the tests", "review", "completed", "The fixtures are ready to ship", "Two suites were read", "alpha", "skipped",
                     "2 turns", "5 tool calls", "900 tokens", "Copy answer", "Done"] {
            XCTAssertTrue(screen.contains(text), "the sheet lacks \(text); it reads:\n\(screen.text)")
        }
        // At the conversation's own size, by its own renderer.
        let reply = try XCTUnwrap(replies(in: window, showing: "Audit findings").first)
        let dark = reply.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        XCTAssertEqual(reply.string, MarkdownAttributedRenderer.reply(.response, dark: dark).render(MarkdownParser.parse(auditAnswer)).string)
        try writeSnapshot(window, named: "answer-sheet")

        // Copy puts the answer's Markdown on the pasteboard.
        NSPasteboard.general.clearContents()
        try await click(window, at: try XCTUnwrap(screen.line(containing: "Copy answer")).point) {
            NSPasteboard.general.string(forType: .string) == auditAnswer
        }
        try await eventuallyRead(window) { $0.contains("Copied") }

        try await click(window, at: try XCTUnwrap(screen.line(containing: "Done")).point) { store.sheet == nil }
    }

    func testTheAnswerSheetSaysWhenThereIsNothingToRead() async throws {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        store.updateSubagent(["subagent_id": "failed", "description": "Check the licenses", "subagent_type": "review", "status": "failed",
                              "error": "No model answered."], id: task.id)
        let size = CGSize(width: 820, height: 680)
        let failed = render(SubagentAnswerSheet(subagentID: "failed").desktopEnvironment(store), size: size)
        defer { close(failed) }
        let reason = try await eventuallyRead(failed) { $0.contains("No model answered") }
        XCTAssertTrue(reason.contains("Check the licenses"))

        // A subagent that is gone from the task (another task was selected meanwhile).
        let gone = render(SubagentAnswerSheet(subagentID: "nobody").desktopEnvironment(store), size: size)
        defer { close(gone) }
        try await eventuallyRead(gone) { $0.contains("no longer in this task") && $0.contains("no final answer yet") }
    }

    func testTheTasksSheetOpensAFinishedSubagentsAnswer() async throws {
        let store = makeStore()
        defer { store.shutdown() }
        let (_, task) = openTask(in: store)
        finishAudit(in: store, task: task)
        store.updateSubagent(["subagent_id": "working", "description": "Survey the renderers", "subagent_type": "explore", "status": "running"], id: task.id)
        XCTAssertEqual(store.run.subagents.map { TasksSubagent($0, stopping: false).hasAnswer }, [true, false])
        let size = CGSize(width: 720, height: 600)
        let window = render(TasksSheet().desktopEnvironment(store), size: size)
        defer { close(window) }

        let screen = try await eventuallyRead(window) { $0.contains("Audit the tests") && $0.contains("Survey the renderers") }
        // Only the one with an answer offers it.
        let answers = screen.lines.filter { $0.text.trimmingCharacters(in: .whitespaces) == "Answer" }
        XCTAssertEqual(answers.count, 1, "the sheet reads:\n\(screen.text)")
        let button = try XCTUnwrap(answers.first)
        let finished = try XCTUnwrap(screen.line(containing: "Audit the tests"))
        XCTAssertEqual(button.frame.midY, finished.frame.midY, accuracy: 24, "the button is on the finished subagent's row")
        try writeSnapshot(window, named: "tasks-answer")
        try await click(window, at: button.point) { store.sheet == .subagentAnswer(id: "audit") }
    }

    // MARK: - End to end: a subagent's spend and answer through the ACP harness

    func testASubagentsSpendAndAnswerReachTheCardThroughTheHarness() async throws {
        let fixture = try ExtensionHarnessFixture()
        defer { fixture.cleanup() }
        let store = fixture.store
        let overview = store.features.overview
        overview.subagentCostDelay = 0.2
        let size = CGSize(width: 1_100, height: 960)
        let window = render(ConversationColumn(availableHeight: size.height).desktopEnvironment(store), size: size)
        defer { close(window) }
        // The card's band: the conversation's top-right corner, above the composer.
        let band = CGRect(x: size.width - OverviewCardHost.reservedWidth, y: 0,
                          width: OverviewCardHost.reservedWidth, height: size.height - OverviewCardHost.composerRoom)

        // 1. A turn spawns a subagent, which spends while the turn waits on an approval. The
        //    session's cost counts what it has spent so far: the main agent has billed nothing yet.
        try await eventually(window, timeout: 20) { !store.run.isConfiguring && !store.run.isRunning }
        store.send(displayText: "fixture:subagents fixture:subagent-bill fixture:permission")
        try await eventually(window, timeout: 15) { store.run.approvals.count == 1 && store.run.subagents.first?.status == "running" }
        let id = try XCTUnwrap(store.state.selectedConversationID)
        try await eventually(window, timeout: 15) { overview.cost(for: id)?.ticks == 2_500_000_000 }
        XCTAssertTrue(store.run.isRunning, "the turn is still going")
        XCTAssertEqual(overview.tokens(for: id), TokenCounts(input: 2_000, output: 500))
        let running = try await eventuallyRead(window, in: band) { $0.contains("$0.25") && $0.contains("Inspect offline fixtures") }
        XCTAssertTrue(running.contains("Running"), "the card reads:\n\(running.text)")
        try writeSnapshot(window, named: "e2e-running-cost")

        // 2. Approved, the turn goes on and the subagent completes: its final bill takes the place
        //    of what it had reported, and is not added to it.
        let approval = try XCTUnwrap(store.run.approvals.first)
        store.approve(approval, option: try XCTUnwrap(approval.options.first(where: { $0.id == "allow" })))
        try await eventually(window, timeout: 15) { !store.run.isRunning && store.run.subagents.first?.status == "completed" }
        try await eventually(window, timeout: 15) { overview.cost(for: id)?.ticks == 4_000_000_000 }
        XCTAssertEqual(overview.cost(for: id)?.precise, "$0.4000")
        XCTAssertEqual(overview.cost(for: id)?.mayUndercount, false)
        XCTAssertEqual(overview.tokens(for: id), TokenCounts(input: 3_000, output: 800))
        let billed = try await eventuallyRead(window, in: band) { $0.contains("$0.40") && $0.contains("Completed") }

        // 3. One click on the finished subagent: its answer is in the card, drawn as Markdown. It
        //    came with the news that the subagent finished, so the harness is never asked for it.
        let child = try XCTUnwrap(store.run.subagents.first)
        XCTAssertTrue(child.finalAnswer?.contains("Fixture findings") == true)
        let row = try XCTUnwrap(billed.line(containing: "Inspect offline fixtures"))
        try await clickRow(window, at: row.point, of: child.id, in: overview, opens: true)
        try await eventually(window, timeout: 2) { !self.replies(in: window, showing: "Fixture findings").isEmpty }
        let reply = try XCTUnwrap(replies(in: window, showing: "Fixture findings").first)
        XCTAssertFalse(reply.string.contains("##"))
        XCTAssertFalse(reply.string.contains("**"))
        XCTAssertTrue(reply.string.contains("let verdict = \"ready\""))
        XCTAssertTrue(textBlocks(in: reply).contains { $0 is NSTextTableBlock }, "the answer's table is a table")
        let answer = try await eventuallyRead(window, in: band) { $0.contains("Fixture findings") && $0.contains("skipped") }
        for text in ["inspection", "Two fixtures were read", "alpha", "passed", "skipped", "Read in full"] {
            XCTAssertTrue(answer.contains(text), "the card lacks \(text); it reads:\n\(answer.text)")
        }
        XCTAssertTrue(fixture.params(for: "_x.ai/subagent/get").isEmpty, "opening an answer that is here asks the harness for nothing")
        try writeSnapshot(window, named: "e2e-answer")

        // 4. Session usage counts the subagent, and says so.
        let account = store.features.account
        account.refreshUsage()
        try await eventually(window, timeout: 15) { account.usage.sessionUsage.value != nil }
        let rows = try XCTUnwrap(account.usage.sessionUsage.value?.rows)
        XCTAssertEqual(rows.first(where: { $0.label == "Cost" })?.value, "$0.4000")
        XCTAssertEqual(rows.first(where: { $0.label == "Total tokens" })?.value, "3,800")
        XCTAssertEqual(rows.last?.label, "Includes")
        XCTAssertEqual(rows.last?.value, "1 subagent")

        // 5. The main agent's own turn adds to the same total.
        try await eventually(window, timeout: 20) { !store.run.isConfiguring && !store.run.isRunning }
        store.send(displayText: "Once more, fixture:cost")
        try await eventually(window, timeout: 15) { overview.cost(for: id)?.ticks == 4_123_400_000 }
        try await eventuallyRead(window, in: band) { $0.contains("$0.41") }
    }

    func testAStoppedSubagentLeavesTheCostAsAFloor() async throws {
        let fixture = try ExtensionHarnessFixture()
        defer { fixture.cleanup() }
        let store = fixture.store
        let overview = store.features.overview
        overview.subagentCostDelay = 0.1

        store.draft = "fixture:subagents fixture:subagent-bill fixture:wait"
        store.send()
        try await eventually(timeout: 20) { store.run.subagents.first?.status == "running" }
        let id = try XCTUnwrap(store.state.selectedConversationID)
        try await eventually(timeout: 15) { overview.cost(for: id)?.ticks == 2_500_000_000 }
        XCTAssertEqual(overview.cost(for: id)?.mayUndercount, false)

        // Stopped before it could send a final bill: what it had reported is kept, and the bill is
        // marked as one that may under-count. The figure does not vanish.
        store.cancel()
        try await eventually(timeout: 15) { !store.run.isRunning && store.run.subagents.first?.status == "cancelled" }
        try await eventually(timeout: 15) { overview.cost(for: id)?.mayUndercount == true }
        XCTAssertEqual(overview.cost(for: id)?.ticks, 2_500_000_000)
        XCTAssertEqual(overview.cost(for: id)?.headline, "$0.25")
        XCTAssertNil(store.run.subagents.first?.finalAnswer, "a stopped subagent gave no answer")

        let account = store.features.account
        account.refreshUsage()
        try await eventually(timeout: 15) { account.usage.sessionUsage.value != nil }
        let summary = try XCTUnwrap(account.usage.sessionUsage.value)
        XCTAssertTrue(summary.incomplete)
        XCTAssertEqual(summary.rows.first(where: { $0.label == "Cost" })?.value, "at least $0.2500 (the bill may under-count)")
        XCTAssertEqual(summary.rows.last?.value, "1 subagent")
    }

    func testAnAnswerThatDidNotComeWithTheNewsIsReadFromTheHarnesssRecord() async throws {
        let fixture = try ExtensionHarnessFixture()
        defer { fixture.cleanup() }
        let store = fixture.store

        // The harness records the answer in the session's directory before it says the subagent
        // finished; this time the news itself carries none.
        store.draft = "fixture:subagents fixture:subagent-silent fixture:subagent-record"
        store.send()
        try await eventually(timeout: 20) { !store.run.isRunning && store.run.subagents.first?.status == "completed" }
        let child = try XCTUnwrap(store.run.subagents.first)
        XCTAssertTrue(child.finalAnswer?.contains("Fixture findings") == true, "the answer was read from the record as the subagent finished")
        XCTAssertTrue(fixture.params(for: "_x.ai/subagent/get").isEmpty, "the record needs no round trip to the harness")

        let session = try XCTUnwrap(store.conversation?.sessionID)
        let record = try XCTUnwrap(SubagentAnswerRecord.url(cwd: fixture.project.path, sessionID: session, subagentID: child.id, home: fixture.grokHome))
        XCTAssertTrue(FileManager.default.fileExists(atPath: record.path))
    }

    func testAnAnswerWithNoRecordIsAskedOfTheHarnessOnce() async throws {
        let fixture = try ExtensionHarnessFixture()
        defer { fixture.cleanup() }
        let store = fixture.store

        store.draft = "fixture:subagents fixture:subagent-silent"
        store.send()
        try await eventually(timeout: 20) { !store.run.isRunning && store.run.subagents.first?.status == "completed" }
        // Nobody opened it: the answer was asked for as the subagent finished.
        try await eventually(timeout: 15) { store.run.subagents.first?.finalAnswer != nil }
        XCTAssertTrue(store.run.subagents.first?.finalAnswer?.contains("Fixture findings") == true)
        let asked = fixture.params(for: "_x.ai/subagent/get")
        XCTAssertEqual(asked.count, 1)
        XCTAssertEqual(asked.first?["subagentId"] as? String, "fixture-child-1")
        XCTAssertEqual(asked.first?["block"] as? Bool, false)

        // Opening it now asks for nothing more.
        store.features.overview.subagentOpened(try XCTUnwrap(store.run.subagents.first))
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(fixture.params(for: "_x.ai/subagent/get").count, 1)
    }

    func testTheSubagentsPanelDrawsTheAnswerAndOpensItInFull() async throws {
        let fixture = try ExtensionHarnessFixture()
        defer { fixture.cleanup() }
        let store = fixture.store
        store.draft = "fixture:subagents"
        store.send()
        try await eventually(timeout: 20) { !store.run.isRunning && store.run.subagents.first?.status == "completed" }

        store.featurePanel = .agents
        let size = CGSize(width: 940, height: 780)
        let window = render(FeatureBrowser(panel: .agents).desktopEnvironment(store), size: size)
        defer { close(window) }
        try await eventually(window, timeout: 15) { store.featureRows.first?.detailIsMarkdown == true && !store.featureLoading }
        let listed = try await eventuallyRead(window) { $0.contains("Inspect offline fixtures") && $0.contains("Read in full") }
        XCTAssertTrue(listed.contains("Final answer"), "the panel reads:\n\(listed.text)")

        // "Read in full" opens the row's answer, drawn as Markdown, and the sheet with all of it.
        try await click(window, at: try XCTUnwrap(listed.line(containing: "Read in full")).point) {
            store.sheet == .subagentAnswer(id: "fixture-child-1")
        }
        try await eventually(window) { !self.replies(in: window, showing: "Fixture findings").isEmpty }
        let reply = try XCTUnwrap(replies(in: window, showing: "Fixture findings").first)
        XCTAssertFalse(reply.string.contains("##"))
        XCTAssertFalse(reply.string.contains("**"))
        XCTAssertTrue(reply.string.contains("let verdict = \"ready\""), "all of the answer is there; the panel scrolls to its end")
        XCTAssertTrue(textBlocks(in: reply).contains { $0 is NSTextTableBlock })
        XCTAssertTrue(textBlocks(in: reply).contains { $0 is MarkdownCodeCard })
        let opened = try await eventuallyRead(window) { $0.contains("Fixture findings") && $0.contains("skipped") }
        for text in ["inspection completed", "Two fixtures were read", "ran without errors", "alpha", "passed"] {
            XCTAssertTrue(opened.contains(text), "the panel lacks \(text); it reads:\n\(opened.text)")
        }
        XCTAssertTrue(fixture.params(for: "_x.ai/subagent/get").isEmpty, "an answer that is here is not asked for again")
        try writeSnapshot(window, named: "panel-answer")
    }

    // MARK: - Helpers

    private func render<V: View>(_ view: V, size: CGSize, appearance: NSAppearance.Name = .darkAqua) -> NSWindow {
        let host = NSHostingView(rootView: view.frame(width: size.width, height: size.height, alignment: .topTrailing).background(Theme.canvas))
        host.frame = CGRect(origin: .zero, size: size)
        let window = AnswerTestWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.appearance = NSAppearance(named: appearance)
        window.contentView = host
        window.orderFrontRegardless()
        window.makeKey()
        host.layoutSubtreeIfNeeded()
        return window
    }

    private func close(_ window: NSWindow) {
        window.orderOut(nil)
        window.contentView = nil
        window.close()
    }

    /// The reply text views in the window that hold `phrase`. An answer is one such view, the kind
    /// the conversation draws its replies in.
    private func replies(in window: NSWindow, showing phrase: String) -> [MarkdownSourceTextView] {
        func find(_ view: NSView) -> [MarkdownSourceTextView] {
            ((view as? MarkdownSourceTextView).map { [$0] } ?? []) + view.subviews.flatMap(find)
        }
        return (window.contentView.map(find) ?? []).filter { $0.string.contains(phrase) }
    }

    /// The TextKit blocks a text view's paragraphs sit in: a table's cells, a code block's card.
    private func textBlocks(in view: NSTextView) -> [NSTextBlock] {
        guard let text = view.textStorage else { return [] }
        var blocks: [NSTextBlock] = []
        text.enumerateAttribute(.paragraphStyle, in: NSRange(location: 0, length: text.length)) { value, _, _ in
            blocks += (value as? NSParagraphStyle)?.textBlocks ?? []
        }
        return blocks
    }

    /// Waits for `condition`, letting a window update meanwhile; false if it never held.
    private func wait(_ window: NSWindow?, timeout: TimeInterval, _ condition: () -> Bool) async throws -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while !condition() && Date() < deadline {
            try await Task.sleep(nanoseconds: 50_000_000)
            window?.contentView?.layoutSubtreeIfNeeded()
        }
        return condition()
    }

    private func eventually(_ window: NSWindow? = nil, timeout: TimeInterval = 8, file: StaticString = #filePath, line: UInt = #line,
                            _ condition: () -> Bool) async throws {
        let reached = try await wait(window, timeout: timeout, condition)
        XCTAssertTrue(reached, "Condition was not reached before timeout", file: file, line: line)
    }

    /// Reads the window (or a part of it, in points from its top-left corner) until it shows what
    /// `condition` looks for.
    @discardableResult
    private func eventuallyRead(_ window: NSWindow, in region: CGRect? = nil, timeout: TimeInterval = 10,
                                file: StaticString = #filePath, line: UInt = #line,
                                _ condition: (ScreenText) -> Bool) async throws -> ScreenText {
        let deadline = Date().addingTimeInterval(timeout)
        var screen = try ScreenText(window, region: region)
        while !condition(screen) && Date() < deadline {
            try await Task.sleep(nanoseconds: 200_000_000)
            window.contentView?.layoutSubtreeIfNeeded()
            screen = try ScreenText(window, region: region)
        }
        XCTAssertTrue(condition(screen), "The window never showed what was expected. It reads:\n\(screen.text)", file: file, line: line)
        return screen
    }

    /// Clicks a subagent's row in the card and waits for it to be open, or closed. One click moves
    /// it once: a row that opened and shut again would end as it began.
    private func clickRow(_ window: NSWindow, at point: CGPoint, of id: String, in overview: OverviewPanelModel, opens: Bool,
                          file: StaticString = #filePath, line: UInt = #line) async throws {
        var changes: [[String]] = []
        let watch = overview.$expandedSubagents.dropFirst().sink { changes.append($0.sorted()) }
        defer { watch.cancel() }
        try await click(window, at: point, file: file, line: line) { overview.expandedSubagents.contains(id) == opens }
        XCTAssertEqual(changes.count, 1, "one click on \(id)'s row at \(point) moved the open rows through \(changes)", file: file, line: line)
    }

    /// Clicks at a point in window coordinates, as the mouse would, and waits for `done`.
    private func click(_ window: NSWindow, at point: CGPoint, file: StaticString = #filePath, line: UInt = #line,
                       until done: () -> Bool) async throws {
        guard let content = window.contentView else { return XCTFail("The window has no content", file: file, line: line) }
        func event(_ type: NSEvent.EventType) -> NSEvent? {
            NSEvent.mouseEvent(with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                               windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1,
                               pressure: type == .leftMouseDown ? 1 : 0)
        }
        // Through the window, as AppKit delivers a click…
        if let down = event(.leftMouseDown) { window.sendEvent(down) }
        try await Task.sleep(nanoseconds: 30_000_000)
        if let up = event(.leftMouseUp) { window.sendEvent(up) }
        if try await wait(window, timeout: 2, done) { return }
        // …or straight to the view under the pointer, should the window keep a click for itself.
        let target = content.hitTest(content.superview?.convert(point, from: nil) ?? point) ?? content
        if let down = event(.leftMouseDown) { target.mouseDown(with: down) }
        try await Task.sleep(nanoseconds: 30_000_000)
        if let up = event(.leftMouseUp) { target.mouseUp(with: up) }
        try await eventually(window, file: file, line: line, done)
    }

    /// With `CROK_DESKTOP_SNAPSHOT_DIR` set, writes what the window shows as `subagent-<name>.png`.
    private func writeSnapshot(_ window: NSWindow, named name: String) throws {
        guard let folder = ProcessInfo.processInfo.environment["CROK_DESKTOP_SNAPSHOT_DIR"], !folder.isEmpty,
              let view = window.contentView else { return }
        view.layoutSubtreeIfNeeded()
        guard let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { return }
        view.cacheDisplay(in: view.bounds, to: bitmap)
        let url = URL(fileURLWithPath: folder, isDirectory: true).appendingPathComponent("subagent-\(name).png")
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try XCTUnwrap(bitmap.representation(using: .png, properties: [:])).write(to: url)
    }
}

/// A borderless window that can take the keyboard, so a test can click in it as in the app's own.
private final class AnswerTestWindow: NSWindow {
    override var canBecomeKey: Bool { true }
}
