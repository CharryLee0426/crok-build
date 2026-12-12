import AppKit
import SwiftUI
import XCTest
@testable import GrokDesktop

/// The Overview card that floats over the conversation's top-right corner: the session's cost, the
/// changes to review, the branch's pull requests, and the task's subagents.
///
/// - Unit tests cover the cost ledger, the card's content and folded summary, and its saved mode.
/// - Component tests render the card in a window and read it the way VoiceOver does.
/// - End-to-end tests drive a task through `mock-grok.py`'s ACP harness and watch the card follow it.
///
/// Set `CROK_DESKTOP_SNAPSHOT_DIR` to also write screenshots of what the component and end-to-end tests see.
@MainActor
final class OverviewCardTests: XCTestCase {
    private var directory: URL!
    private var defaultsName: String!
    private var defaults: UserDefaults!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("grok-overview-card-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defaultsName = "GrokDesktopTests.OverviewCard.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: defaultsName)
        L10n.setLanguage(.en)
    }

    override func tearDownWithError() throws {
        L10n.setLanguage(.auto)
        if let defaultsName { defaults?.removePersistentDomain(forName: defaultsName) }
        if let directory { try? FileManager.default.removeItem(at: directory) }
    }

    // MARK: - Fixtures

    private func makeStore(binaryPath: String = "/usr/bin/false") -> AppStore {
        AppStore(stateFile: directory.appendingPathComponent("state-\(UUID().uuidString).json"), defaults: defaults, binaryPath: binaryPath)
    }

    /// A project with one task, both selected.
    @discardableResult
    private func openTask(in store: AppStore, sessionID: String? = "session-1") -> (Project, Conversation) {
        let project = Project(path: directory.path)
        let task = Conversation(projectID: project.id, title: "Float the overview", sessionID: sessionID)
        store.state = DesktopState(projects: [project], conversations: [task], selectedProjectID: project.id, selectedConversationID: task.id)
        return (project, task)
    }

    private func change(_ path: String, _ additions: Int, _ deletions: Int, status: String = " M") -> GitFileChange {
        GitFileChange(path: path, status: status, additions: additions, deletions: deletions, isBinary: false)
    }

    private func pullRequest(_ number: Int, title: String, current: Bool, state: PullRequestState = .open) -> PullRequestInfo {
        PullRequestInfo(number: number, title: title, url: "https://github.com/CharryLee0426/crok-build/pull/\(number)", state: state,
                        headBranch: current ? "charlie/dev" : "feature/other", baseBranch: "main", author: "charlie",
                        reviewState: .reviewRequired, checkState: .passing, additions: 84, deletions: 12, changedFiles: 3,
                        updatedAt: nil, isCurrentBranch: current)
    }

    /// A task on `charlie/dev` with two changed files, a pull request, one running and one finished
    /// subagent, and $0.4213 spent.
    private func busyTask(in store: AppStore) -> Conversation {
        let (_, task) = openTask(in: store)
        store.workspace = GitWorkspaceSnapshot(branch: "charlie/dev",
                                               changes: [change("Sources/Overview.swift", 12, 2), change("Tests/OverviewTests.swift", 3, 0, status: "??")],
                                               rootPath: directory.path)
        store.updateSubagent(["subagent_id": "audit", "description": "Audit the tests", "subagent_type": "review", "status": "completed"], id: task.id)
        store.updateSubagent(["subagent_id": "inspect", "description": "Inspect the fixtures", "subagent_type": "explore", "status": "running"], id: task.id)
        let overview = store.features.overview
        // The card asks for the task's cost itself; its record answers.
        overview.costRecord = { _, _ in SessionCost(ticks: 4_213_000_000, modelCalls: 12, isEstimated: true) }
        // After the workspace, so the card's own load finds the snapshot fresh for this branch.
        overview.showPullRequests(PullRequestSnapshot(repository: GitHubRepository(owner: "CharryLee0426", name: "crok-build"),
                                                      pullRequests: [pullRequest(38, title: "Float the overview card", current: true)],
                                                      source: .ghCLI))
        return task
    }

    // MARK: - Unit: session cost

    func testSessionCostReadsTheHarnessLedger() throws {
        let cost = try XCTUnwrap(SessionCost(usage: ["inputTokens": 52_000, "outputTokens": 3_100, "modelCalls": 12,
                                                     "costUsdTicks": 4_213_000_000, "costIsEstimated": true]))
        XCTAssertEqual(cost.ticks, 4_213_000_000)
        XCTAssertEqual(cost.modelCalls, 12)
        XCTAssertEqual(try XCTUnwrap(cost.dollars), 0.4213, accuracy: 1e-9)
        XCTAssertEqual(cost.headline, "$0.42")
        XCTAssertEqual(cost.precise, "$0.4213")
        XCTAssertTrue(cost.isEstimated)
        XCTAssertFalse(cost.mayUndercount)
    }

    func testAnAbsentCostIsUnknownRatherThanFree() throws {
        XCTAssertNil(SessionCost(usage: [:]), "nothing to show before the first model call")
        XCTAssertNil(SessionCost(usage: ["inputTokens": 0, "outputTokens": 0, "modelCalls": 0]))

        // The harness leaves the cost out of a partial bill.
        let partial = try XCTUnwrap(SessionCost(usage: ["modelCalls": 3, "costIsPartial": true]))
        XCTAssertNil(partial.ticks)
        XCTAssertNil(partial.dollars)
        XCTAssertNil(partial.precise)
        XCTAssertEqual(partial.headline, "—", "an unreported cost is never shown as $0.00")
        XCTAssertTrue(partial.mayUndercount)

        XCTAssertEqual(SessionCost(usage: ["costUsdTicks": "2500000000"])?.headline, "$0.25", "ticks may arrive as a string")
        XCTAssertEqual(SessionCost(ticks: -5).ticks, 0, "a negative figure is clamped")
        XCTAssertEqual(SessionCost(ticks: -5).headline, "$0.00")

        let incomplete = try XCTUnwrap(SessionCost(usage: ["costUsdTicks": 10_000_000_000, "usageIsIncomplete": true]))
        XCTAssertEqual(incomplete.headline, "$1.00")
        XCTAssertTrue(incomplete.mayUndercount, "subagents still running may add to the bill")
    }

    func testTheHeadlineStaysShort() {
        XCTAssertEqual(SessionCost.compact(0), "$0.00")
        XCTAssertEqual(SessionCost.compact(-1), "$0.00")
        XCTAssertEqual(SessionCost.compact(.nan), "$0.00")
        XCTAssertEqual(SessionCost.compact(.infinity), "$0.00")
        XCTAssertEqual(SessionCost.compact(0.004), "<$0.01")
        XCTAssertEqual(SessionCost.compact(0.01234), "$0.01")
        XCTAssertEqual(SessionCost.compact(3.5), "$3.50")
        XCTAssertEqual(SessionCost.compact(1_234.5), "$1,234.50")
        XCTAssertEqual(SessionCost.compact(12_345.6), "$12,346")
        XCTAssertEqual(SessionCost(ticks: 12_340_000_000).headline, "$1.23")
        XCTAssertEqual(SessionCost(ticks: 123_400_000).precise, "$0.0123")
    }

    func testALiveReportWithoutACostKeepsTheRecordedOne() {
        let recorded = SessionCost(ticks: 5_000_000_000, modelCalls: 4)
        let live = SessionCost(ticks: nil, modelCalls: 6, isPartial: true)
        let merged = live.merged(over: recorded)
        XCTAssertEqual(merged.ticks, 5_000_000_000, "the known figure stays")
        XCTAssertTrue(merged.isPartial, "marked as possibly under-counting")
        XCTAssertEqual(merged.modelCalls, 6)
        XCTAssertEqual(merged.headline, "$0.50")

        let newer = SessionCost(ticks: 7_000_000_000, modelCalls: 7)
        XCTAssertEqual(newer.merged(over: merged), newer, "a reported figure replaces the last one")
        XCTAssertEqual(live.merged(over: nil), live)
        XCTAssertEqual(live.merged(over: SessionCost(ticks: nil, modelCalls: 2)), live)
    }

    func testSessionCostReadsTheSessionsUsageFile() throws {
        let home = directory.appendingPathComponent("crok-home", isDirectory: true)
        let usage = #"{"session": {"inputTokens": 900, "outputTokens": 40, "modelCalls": 2, "costUsdTicks": 9876000000, "costIsPartial": true}, "turns": []}"#
        // Where the harness keeps a session: under its folder's percent-encoded path.
        let session = home.appendingPathComponent("sessions/%2FUsers%2Ftester%2Fproject/session-42", isDirectory: true)
        try FileManager.default.createDirectory(at: session, withIntermediateDirectories: true)
        try usage.write(to: session.appendingPathComponent("usage.json"), atomically: true, encoding: .utf8)

        let cost = try XCTUnwrap(SessionCost.record(cwd: "/Users/tester/project", sessionID: "session-42", home: home))
        XCTAssertEqual(cost.ticks, 9_876_000_000)
        XCTAssertEqual(cost.modelCalls, 2)
        XCTAssertEqual(cost.headline, "$0.99")
        XCTAssertTrue(cost.mayUndercount)
        XCTAssertNil(SessionCost.record(cwd: "/Users/tester/project", sessionID: "session-43", home: home), "no file, no cost")

        // A folder whose name was shortened is found by its `.cwd` sidecar.
        let named = home.appendingPathComponent("sessions/shortened", isDirectory: true)
        try FileManager.default.createDirectory(at: named.appendingPathComponent("session-7"), withIntermediateDirectories: true)
        try "/Users/tester/other\n".write(to: named.appendingPathComponent(".cwd"), atomically: true, encoding: .utf8)
        try #"{"session": {"modelCalls": 1, "costUsdTicks": 1000000000}}"#.write(to: named.appendingPathComponent("session-7/usage.json"), atomically: true, encoding: .utf8)
        XCTAssertEqual(SessionCost.record(cwd: "/Users/tester/other", sessionID: "session-7", home: home)?.headline, "$0.10")

        XCTAssertNil(SessionCost(usageFile: Data("not json".utf8)))
        XCTAssertNil(SessionCost(usageFile: Data(#"{"turns": []}"#.utf8)))
        XCTAssertNil(SessionCost(usageFile: Data(#"{"session": {"modelCalls": 0}}"#.utf8)))
    }

    // MARK: - Unit: the card's state

    func testTheCardModeIsKeptBetweenLaunches() {
        let store = makeStore()
        XCTAssertEqual(store.overviewCard, .expanded, "the card shows by default")
        let overview = store.features.overview

        overview.collapseCard()
        XCTAssertEqual(store.overviewCard, .collapsed)
        overview.toggleCard()
        XCTAssertEqual(store.overviewCard, .hidden, "⌥⌘O hides a folded card too")
        overview.toggleCard()
        XCTAssertEqual(store.overviewCard, .expanded, "and opens a hidden one")
        overview.hideCard()
        XCTAssertEqual(defaults.string(forKey: OverviewCardMode.defaultsKey), "hidden")
        XCTAssertEqual(makeStore().overviewCard, .hidden, "the choice outlasts a relaunch")

        overview.expandCard()
        XCTAssertEqual(makeStore().overviewCard, .expanded)
        defaults.set("sideways", forKey: OverviewCardMode.defaultsKey)
        XCTAssertEqual(makeStore().overviewCard, .expanded, "an unknown value falls back to the default")
        XCTAssertFalse(OverviewCardMode.hidden.isVisible)
        XCTAssertTrue(OverviewCardMode.collapsed.isVisible)
    }

    func testTheSidePanelNoLongerHoldsTheOverview() {
        XCTAssertEqual(SidePanelTab.allCases, [.files, .sideChat, .terminal, .browser])
        defaults.set("overview", forKey: "sidePanelTab")
        XCTAssertEqual(makeStore().sidePanelTab, .files, "a saved Overview tab opens Files instead")
    }

    func testShowingTheCardEndsMinimalMode() {
        let store = makeStore()
        store.minimalMode = true
        store.overviewCard = .hidden
        store.features.overview.showCard()
        XCTAssertFalse(store.minimalMode)
        XCTAssertEqual(store.overviewCard, .expanded)
    }

    func testTheFoldedSummaryPutsTheCostFirst() {
        var content = OverviewCardContent()
        XCTAssertEqual(content.summary(pullRequests: []), [], "an idle task folds to the card's name alone")
        content.cost = SessionCost(ticks: nil, modelCalls: 2, isPartial: true)
        XCTAssertEqual(content.summary(pullRequests: []), [], "an unreported cost is left out")

        content.cost = SessionCost(ticks: 4_213_000_000)
        content.changedFiles = 3
        content.additions = 120
        content.deletions = 8
        content.subagents = OverviewPanelModel.orderedSubagents([SubagentState(id: "a", status: "completed"), SubagentState(id: "b", status: "running")])
        let other = pullRequest(42, title: "Other", current: false)
        let current = pullRequest(38, title: "Current", current: true)

        let summary = content.summary(pullRequests: [other, current])
        XCTAssertEqual(summary, [.cost("$0.42"), .changes(additions: 120, deletions: 8), .pullRequest(number: 38, state: .open), .subagents(running: 1, total: 2)])
        XCTAssertEqual(Set(summary.map(\.id)).count, summary.count, "each part has its own identity")
        XCTAssertEqual(content.summary(pullRequests: [other]).dropFirst(2).first, OverviewSummaryItem.pullRequests(1), "without the branch's own, how many are open")

        XCTAssertEqual(summary.map(\.spoken), ["$0.42", "+120 −8", "#38", "Subagents: 1 running of 2"])
        XCTAssertEqual(OverviewSummaryItem.pullRequests(3).spoken, "Pull requests: 3")
        L10n.setLanguage(.zhHans)
        XCTAssertEqual(OverviewSummaryItem.subagents(running: 1, total: 2).spoken, "子代理：2 个中 1 个运行中")
    }

    func testTheCardContentReadsTheSelectedTask() {
        let store = makeStore()
        let task = busyTask(in: store)
        let overview = store.features.overview
        overview.noteCost(SessionCost(ticks: 4_213_000_000, modelCalls: 12), conversationID: task.id)

        let content = OverviewCardContent(store: store, sessions: store.features.sessions, meters: store.features.tokens, overview: overview)
        XCTAssertTrue(content.hasProject)
        XCTAssertTrue(content.hasRepository)
        XCTAssertEqual(content.branch, "charlie/dev")
        XCTAssertEqual(content.changedFiles, 2)
        XCTAssertEqual(content.additions, 15)
        XCTAssertEqual(content.deletions, 2)
        XCTAssertEqual(content.conversationID, task.id)
        XCTAssertFalse(content.isLive, "no harness is connected")
        XCTAssertEqual(content.cost?.headline, "$0.42")
        XCTAssertEqual(content.subagents.map(\.id), ["inspect", "audit"], "running subagents come first")
        XCTAssertEqual(content.runningSubagents, 1)

        // Another task keeps its own figure.
        let other = Conversation(projectID: task.projectID, title: "Another task", sessionID: "session-2")
        store.state.conversations.append(other)
        store.state.selectedConversationID = other.id
        let switched = OverviewCardContent(store: store, sessions: store.features.sessions, meters: store.features.tokens, overview: overview)
        XCTAssertNil(switched.cost)
        XCTAssertEqual(switched.subagents, [])
    }

    func testRefreshingTheCostReadsTheTasksRecordWithoutStartingASession() async {
        let store = makeStore()
        let (project, task) = openTask(in: store, sessionID: "session-9")
        let overview = store.features.overview
        var asked: [String] = []
        overview.costRecord = { cwd, session in
            asked.append("\(cwd)|\(session)")
            return SessionCost(ticks: 2_500_000_000, modelCalls: 3)
        }
        await overview.refreshCost(conversationID: task.id)
        XCTAssertEqual(asked, ["\(project.path)|session-9"])
        XCTAssertEqual(overview.cost(for: task.id)?.headline, "$0.25")
        XCTAssertNil(store.clients[task.id], "reading the cost starts no harness")

        // A task that has not started a session has nothing to read.
        let fresh = Conversation(projectID: project.id, title: "New task", sessionID: nil)
        store.state.conversations.append(fresh)
        await overview.refreshCost(conversationID: fresh.id)
        await overview.refreshCost(conversationID: nil)
        XCTAssertEqual(asked.count, 1)
        XCTAssertNil(overview.cost(for: fresh.id))
    }

    // MARK: - Component: the card in a window

    func testTheCardShowsTheCostReviewPullRequestsAndSubagents() async throws {
        let store = makeStore()
        let task = busyTask(in: store)
        let window = render(OverviewCardHost(availableHeight: 1_000).desktopEnvironment(store), size: CGSize(width: 420, height: 1_000))
        defer { close(window) }

        // The card read the task's cost on its own when it appeared.
        try await eventually(window) { store.features.overview.cost(for: task.id) != nil }
        try await eventually(window) { AccessibilitySnapshot(window).contains("$0.42") }
        let tree = AccessibilitySnapshot(window)
        XCTAssertTrue(tree.identifiers.isSuperset(of: ["overview-card", "overview-cost", "overview-review", "overview-pull-requests", "overview-subagents"]),
                      "found \(tree.identifiers.sorted())")
        XCTAssertFalse(tree.identifiers.contains("overview-summary"))
        for text in ["Overview", "charlie/dev", "Session cost", "Estimated", "Review", "+15", "−2", "Pull Requests", "#38",
                     "Float the overview card", "Subagents", "Inspect the fixtures", "Audit the tests"] {
            XCTAssertTrue(tree.contains(text), "the card lacks \(text)")
        }
        for removed in ["Files", "Terminal", "Side chat", "Browser", "Plugins"] {
            XCTAssertFalse(tree.labels.contains(removed), "the card no longer links to \(removed)")
        }
        // Running subagents are listed before finished ones.
        let inspect = try XCTUnwrap(tree.texts.firstIndex { $0.contains("Inspect the fixtures") })
        let audit = try XCTUnwrap(tree.texts.firstIndex { $0.contains("Audit the tests") })
        XCTAssertLessThan(inspect, audit)

        // The card keeps to the corner: as wide as designed, and below the toolbar's edge.
        let card = NSHostingView(rootView: OverviewCard(content: OverviewCardContent(store: store, sessions: store.features.sessions,
                                                                                     meters: store.features.tokens, overview: store.features.overview),
                                                        store: store, maxHeight: 600).desktopEnvironment(store))
        XCTAssertEqual(card.fittingSize.width, OverviewCard.width, accuracy: 0.5)
        try writeSnapshot(window, named: "card-dark")
    }

    func testTheCardFoldsHidesAndOpensFromItsHeader() async throws {
        let store = makeStore()
        let task = busyTask(in: store)
        let overview = store.features.overview
        overview.noteCost(SessionCost(ticks: 4_213_000_000, modelCalls: 12), conversationID: task.id)
        let window = render(OverviewCardHost(availableHeight: 900).desktopEnvironment(store), size: CGSize(width: 420, height: 900))
        defer { close(window) }
        try await eventually(window) { AccessibilitySnapshot(window).identifiers.contains("overview-card") }

        // The header's chevron folds the card, as a person would press it.
        let collapse = try XCTUnwrap(AccessibilitySnapshot(window).element(labeled: "Collapse overview"))
        XCTAssertTrue(collapse.press(), "the collapse button takes a press")
        try await eventually(window) { store.overviewCard == .collapsed }
        try await eventually(window) {
            let tree = AccessibilitySnapshot(window)
            return tree.identifiers.contains("overview-summary") && !tree.identifiers.contains("overview-card")
        }
        let pill = try XCTUnwrap(AccessibilitySnapshot(window).element("overview-summary"))
        XCTAssertEqual(pill.label, "Overview summary")
        XCTAssertEqual(pill.value, "$0.42, +15 −2, #38, Subagents: 1 running of 2")
        try writeSnapshot(window, named: "summary-dark")

        // Folded, it takes a line under the toolbar rather than the card's corner.
        let folded = NSHostingView(rootView: OverviewSummaryPill(items: [.cost("$0.42"), .pullRequest(number: 38, state: .open)], store: store)
            .desktopEnvironment(store))
        XCTAssertLessThan(folded.fittingSize.width, OverviewCard.width)
        XCTAssertLessThanOrEqual(folded.fittingSize.height, 34)

        // A press on the summary opens the card again.
        XCTAssertTrue(pill.press())
        try await eventually(window) { store.overviewCard == .expanded }
        try await eventually(window) { AccessibilitySnapshot(window).identifiers.contains("overview-card") }

        // Its close button hides it; ⌥⌘O's toggle brings it back.
        let hide = try XCTUnwrap(AccessibilitySnapshot(window).element(labeled: "Hide overview · ⌥⌘O"))
        XCTAssertTrue(hide.press())
        try await eventually(window) {
            let tree = AccessibilitySnapshot(window)
            return store.overviewCard == .hidden && !tree.identifiers.contains("overview-card") && !tree.identifiers.contains("overview-summary")
        }
        overview.toggleCard()
        try await eventually(window) { AccessibilitySnapshot(window).identifiers.contains("overview-card") }

        // The cost opens Session usage.
        XCTAssertTrue(try XCTUnwrap(AccessibilitySnapshot(window).element("overview-cost")).press())
        try await eventually(window) { store.sheet == .usage(.usage) }
    }

    func testTheCardStaysAwayWithoutAProjectOrInMinimalMode() async throws {
        let store = makeStore()
        let window = render(OverviewCardHost(availableHeight: 800).desktopEnvironment(store), size: CGSize(width: 420, height: 800))
        defer { close(window) }
        try await settle(window)
        XCTAssertFalse(AccessibilitySnapshot(window).identifiers.contains("overview-card"), "no project, no card")

        openTask(in: store)
        try await eventually(window) { AccessibilitySnapshot(window).identifiers.contains("overview-card") }
        let tree = AccessibilitySnapshot(window)
        XCTAssertTrue(tree.contains("No usage recorded yet."))
        XCTAssertTrue(tree.contains("No changes"))
        XCTAssertTrue(tree.contains("No subagents in this task yet."))

        store.minimalMode = true
        try await eventually(window) { !AccessibilitySnapshot(window).identifiers.contains("overview-card") }
        XCTAssertEqual(store.overviewCard, .expanded, "minimal mode hides the card without forgetting it")
        store.minimalMode = false
        try await eventually(window) { AccessibilitySnapshot(window).identifiers.contains("overview-card") }
    }

    func testTheCardSpeaksTheInterfaceLanguage() async throws {
        L10n.setLanguage(.zhHans)
        let store = makeStore()
        let task = busyTask(in: store)
        store.features.overview.noteCost(SessionCost(ticks: 4_213_000_000), conversationID: task.id)
        let window = render(OverviewCardHost(availableHeight: 1_000).desktopEnvironment(store), size: CGSize(width: 420, height: 1_000))
        defer { close(window) }
        try await eventually(window) { AccessibilitySnapshot(window).contains("会话花费") }
        let tree = AccessibilitySnapshot(window)
        XCTAssertTrue(tree.contains("概览"))
        XCTAssertTrue(tree.contains("$0.42"))
        try writeSnapshot(window, named: "card-zh")
    }

    // MARK: - End to end: a live task through the ACP harness

    func testTheCardFollowsALiveTaskThroughTheHarness() async throws {
        let harness = try mockHarness()
        // A Git project with one change to review.
        let folder = directory.appendingPathComponent("project", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try git(["init", "-q"], in: folder)
        try "one\ntwo\nthree\n".write(to: folder.appendingPathComponent("notes.txt"), atomically: true, encoding: .utf8)

        let store = makeStore(binaryPath: harness.path)
        defer { store.shutdown() }
        let project = Project(path: folder.path)
        store.state = DesktopState(projects: [project], conversations: [], selectedProjectID: project.id, selectedConversationID: nil)
        await store.refreshWorkspace()
        XCTAssertEqual(store.workspace.changes.count, 1)

        let size = CGSize(width: 1_100, height: 860)
        let window = render(ConversationColumn(availableHeight: size.height).desktopEnvironment(store).frame(width: size.width, height: size.height), size: size)
        defer { close(window) }
        try await eventually(window) { AccessibilitySnapshot(window).identifiers.contains("overview-card") }
        XCTAssertTrue(AccessibilitySnapshot(window).contains("Start a task to track its cost."))

        // 1. A turn spawns a subagent and keeps working: the card lists it as running.
        store.send(displayText: "fixture:subagents fixture:wait")
        try await eventually(window, timeout: 15) { store.run.isRunning && store.run.subagents.contains { $0.status == "running" } }
        let id = try XCTUnwrap(store.state.selectedConversationID)
        try await eventually(window) { AccessibilitySnapshot(window).contains("Inspect offline fixtures") }
        try writeSnapshot(window, named: "e2e-running")

        // Folded meanwhile, the summary counts it.
        let overview = store.features.overview
        overview.collapseCard()
        try await eventually(window) { AccessibilitySnapshot(window).element("overview-summary")?.value.contains("Subagents: 1 running of 1") == true }
        overview.expandCard()

        // 2. Stop: the subagent ends with the turn, and nothing was billed.
        store.cancel()
        try await eventually(window, timeout: 15) { !store.run.isRunning && store.run.subagents.first?.status == "cancelled" }
        try await eventually(window) { AccessibilitySnapshot(window).contains("No usage recorded yet.") }
        XCTAssertNil(overview.cost(for: id))

        // 3. A billed turn: the card reads the session's cost from the harness as the turn ends.
        store.send(displayText: "fixture:subagents fixture:cost")
        try await eventually(window, timeout: 15) { overview.cost(for: id)?.ticks == 123_400_000 }
        try await eventually(window) { AccessibilitySnapshot(window).element("overview-cost")?.label.contains("$0.01") == true }
        XCTAssertEqual(overview.cost(for: id)?.precise, "$0.0123")
        try await eventually(window) { AccessibilitySnapshot(window).contains("67% cached") }

        // 4. The next turn adds to the session's total.
        store.send(displayText: "Once more, fixture:cost")
        try await eventually(window, timeout: 15) { overview.cost(for: id)?.ticks == 246_800_000 }
        try await eventually(window) { AccessibilitySnapshot(window).element("overview-cost")?.label.contains("$0.02") == true }
        let content = OverviewCardContent(store: store, sessions: store.features.sessions, meters: store.features.tokens, overview: overview)
        XCTAssertTrue(content.isLive)
        XCTAssertEqual(content.changedFiles, 1)
        XCTAssertEqual(content.subagents.map(\.status), ["completed"])
        try writeSnapshot(window, named: "e2e-billed")

        // 5. Folded, the cost leads the summary; hidden, the card is gone; the toggle brings it back.
        overview.collapseCard()
        try await eventually(window) { AccessibilitySnapshot(window).element("overview-summary")?.value.hasPrefix("$0.02, +3 −0") == true }
        try writeSnapshot(window, named: "e2e-summary")
        overview.hideCard()
        try await eventually(window) {
            let tree = AccessibilitySnapshot(window)
            return !tree.identifiers.contains("overview-card") && !tree.identifiers.contains("overview-summary")
        }
        overview.toggleCard()
        try await eventually(window) { AccessibilitySnapshot(window).identifiers.contains("overview-card") }

        // 6. Review opens the side panel's Changes; the card stays over the conversation.
        overview.openReview()
        XCTAssertTrue(store.showInspector)
        XCTAssertEqual(store.sidePanelTab, .files)
        XCTAssertEqual(store.features.files.scope, .changes)
        XCTAssertEqual(store.overviewCard, .expanded)
        XCTAssertEqual(defaults.string(forKey: OverviewCardMode.defaultsKey), "expanded")
    }

    // MARK: - Helpers

    private func render<V: View>(_ view: V, size: CGSize, appearance: NSAppearance.Name = .darkAqua) -> NSWindow {
        let host = NSHostingView(rootView: view.frame(width: size.width, height: size.height, alignment: .topTrailing).background(Theme.canvas))
        host.frame = CGRect(origin: .zero, size: size)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.appearance = NSAppearance(named: appearance)
        window.contentView = host
        host.layoutSubtreeIfNeeded()
        return window
    }

    private func close(_ window: NSWindow) {
        window.contentView = nil
        window.close()
    }

    /// Lets SwiftUI lay the window out and run its tasks.
    private func settle(_ window: NSWindow) async throws {
        for _ in 0..<6 {
            try await Task.sleep(nanoseconds: 50_000_000)
            window.contentView?.layoutSubtreeIfNeeded()
        }
    }

    private func eventually(_ window: NSWindow, timeout: TimeInterval = 8, file: StaticString = #filePath, line: UInt = #line,
                            _ condition: () -> Bool) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while !condition() && Date() < deadline {
            try await Task.sleep(nanoseconds: 50_000_000)
            window.contentView?.layoutSubtreeIfNeeded()
        }
        XCTAssertTrue(condition(), "Condition was not reached before timeout", file: file, line: line)
    }

    /// With `CROK_DESKTOP_SNAPSHOT_DIR` set, writes what the window shows as `overview-<name>.png`.
    private func writeSnapshot(_ window: NSWindow, named name: String) throws {
        guard let folder = ProcessInfo.processInfo.environment["CROK_DESKTOP_SNAPSHOT_DIR"], !folder.isEmpty,
              let view = window.contentView else { return }
        view.layoutSubtreeIfNeeded()
        guard let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { return }
        view.cacheDisplay(in: view.bounds, to: bitmap)
        let url = URL(fileURLWithPath: folder, isDirectory: true).appendingPathComponent("overview-\(name).png")
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try XCTUnwrap(bitmap.representation(using: .png, properties: [:])).write(to: url)
    }

    private func mockHarness() throws -> URL {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Fixtures/mock-grok.py")
        guard FileManager.default.isExecutableFile(atPath: url.path) else { throw XCTSkip("Requires executable mock-grok.py fixture") }
        return url
    }

    private func git(_ arguments: [String], in folder: URL) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        process.arguments = ["git"] + arguments
        process.currentDirectoryURL = folder
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        try process.run()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw XCTSkip("git is unavailable") }
    }
}

// MARK: - Reading a window as VoiceOver does

/// Every accessibility element in a window, breadth first: what VoiceOver would find and read.
/// SwiftUI's elements are private classes, so their getters are called by selector.
@MainActor
struct AccessibilitySnapshot {
    struct Element {
        let object: NSObject
        let label: String
        let value: String
        let title: String
        let identifier: String

        /// Presses the element as VoiceOver would; false when it is not something to press.
        @discardableResult
        func press() -> Bool {
            let selector = NSSelectorFromString("accessibilityPerformPress")
            guard object.responds(to: selector) else { return false }
            _ = object.perform(selector)
            return true
        }
    }

    let elements: [Element]

    init(_ window: NSWindow, limit: Int = 8_000) {
        self.init(root: window.contentView ?? NSView(), limit: limit)
    }

    init(root: NSObject, limit: Int = 8_000) {
        var found: [Element] = []
        var queue: [NSObject] = [root]
        var seen: Set<ObjectIdentifier> = []
        var index = 0
        while index < queue.count, found.count < limit {
            let object = queue[index]
            index += 1
            guard seen.insert(ObjectIdentifier(object)).inserted else { continue }
            found.append(Element(object: object,
                                 label: Self.text(object, "accessibilityLabel"),
                                 value: Self.text(object, "accessibilityValue"),
                                 title: Self.text(object, "accessibilityTitle"),
                                 identifier: Self.text(object, "accessibilityIdentifier")))
            if let children = Self.call(object, "accessibilityChildren") as? [Any] {
                queue.append(contentsOf: children.compactMap { $0 as? NSObject })
            }
        }
        elements = found
    }

    var identifiers: Set<String> { Set(elements.map(\.identifier).filter { !$0.isEmpty }) }
    var labels: [String] { elements.map(\.label).filter { !$0.isEmpty } }
    var texts: [String] { elements.flatMap { [$0.label, $0.value, $0.title] }.filter { !$0.isEmpty } }

    func contains(_ text: String) -> Bool { texts.contains { $0.contains(text) } }
    func element(_ identifier: String) -> Element? { elements.first { $0.identifier == identifier } }
    func element(labeled label: String) -> Element? { elements.first { $0.label == label } }

    private static func call(_ object: NSObject, _ name: String) -> Any? {
        let selector = NSSelectorFromString(name)
        guard object.responds(to: selector) else { return nil }
        return object.perform(selector)?.takeUnretainedValue()
    }

    private static func text(_ object: NSObject, _ name: String) -> String {
        guard let value = call(object, name) else { return "" }
        if let text = value as? String { return text }
        if let text = value as? NSAttributedString { return text.string }
        return ""
    }
}
