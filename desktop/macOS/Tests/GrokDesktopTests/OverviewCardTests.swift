import AppKit
import Vision
import SwiftUI
import XCTest
@testable import GrokDesktop

/// The Overview card that floats over the conversation's top-right corner: the session's cost, the
/// changes to review, the branch's pull requests, and the task's subagents.
///
/// - Unit tests cover the cost ledger, the card's content and folded summary, and its saved mode.
/// - Component tests render the card in a window, read it back with Vision's text recognition (as a
///   person reads the screen), and click it with the mouse.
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


    // MARK: - Unit: the transcript beside the card

    func testTheTranscriptMakesRoomForTheOpenCard() {
        let reserved = OverviewCardHost.reservedWidth
        XCTAssertEqual(reserved, OverviewCard.width + 2 * OverviewCardHost.edgeInset)

        let alone = TranscriptMetrics.column(in: 1_100)
        XCTAssertEqual(alone.x, 150)
        XCTAssertEqual(alone.width, 800)

        // Wide enough: the column moves left, as wide as ever, to end where the card's band begins.
        let wide = TranscriptMetrics.column(in: 1_400, coveredTrailing: reserved)
        XCTAssertEqual(wide.width, 800)
        XCTAssertEqual(wide.x + wide.width, 1_400 - reserved)

        // Wider still: in the middle, it already clears the card.
        let wider = TranscriptMetrics.column(in: 1_800, coveredTrailing: reserved)
        XCTAssertEqual(wider.x, 500)
        XCTAssertEqual(wider.width, 800)

        // A laptop's window: the column narrows beside the card.
        let laptop = TranscriptMetrics.column(in: 900, coveredTrailing: reserved)
        XCTAssertEqual(laptop.x, TranscriptMetrics.horizontalPadding)
        XCTAssertEqual(laptop.x + laptop.width, 900 - reserved)
        XCTAssertGreaterThanOrEqual(laptop.width, TranscriptMetrics.minimumBesideWidth)

        // Too narrow for a readable column beside it: the column stays, and the card lies over it.
        let narrow = TranscriptMetrics.column(in: 760, coveredTrailing: reserved)
        XCTAssertEqual(narrow.x, TranscriptMetrics.column(in: 760).x)
        XCTAssertEqual(narrow.width, TranscriptMetrics.column(in: 760).width)
    }

    func testTheTranscriptKeepsClearOfTheCardInEachMode() {
        func cover(_ mode: OverviewCardMode, findBar: CGFloat? = nil) -> [CGFloat] {
            let cover = OverviewCardHost.transcriptCover(mode: mode, findBar: findBar)
            return [cover.top, cover.trailing]
        }
        XCTAssertEqual(cover(.hidden), [0, 0])
        XCTAssertEqual(cover(.hidden, findBar: 62), [62, 0], "the find bar covers the top as before")
        XCTAssertEqual(cover(.expanded), [0, OverviewCardHost.reservedWidth], "open, the card takes the right side")
        XCTAssertEqual(cover(.expanded, findBar: 62), [62, OverviewCardHost.reservedWidth])

        // Folded, the first rows rest 8 pt below the summary rather than under it.
        let folded = cover(.collapsed)
        XCTAssertEqual(folded[0] + TranscriptMetrics.topPadding, OverviewCardHost.edgeInset + OverviewSummaryPill.height + 8)
        XCTAssertEqual(folded[1], 0, "folded, the transcript has its whole width")
        // Below the find bar, the summary moves down with it.
        let searching = cover(.collapsed, findBar: 62)
        XCTAssertGreaterThanOrEqual(searching[0], 62)
        XCTAssertEqual(searching[0] + TranscriptMetrics.topPadding,
                       OverviewCardHost.top(findBarPresented: true) + OverviewSummaryPill.height + 8)
    }

    // MARK: - Component: the card in a window

    func testTheCardShowsTheCostReviewPullRequestsAndSubagents() async throws {
        let store = makeStore()
        let task = busyTask(in: store)
        let size = CGSize(width: 420, height: 1_000)
        let window = render(OverviewCardHost(availableHeight: size.height).desktopEnvironment(store), size: size)
        defer { close(window) }

        // The card read the task's cost on its own when it appeared.
        try await eventually(window) { store.features.overview.cost(for: task.id) != nil }
        let screen = try await eventuallyRead(window) { $0.contains("$0.42") }
        // The caption's small monospaced `$0.4213` is the one figure recognition misreads (as `$8.4213`).
        for text in ["Overview", "charlie/dev", "Session cost", "Estimated", ".4213", "Review", "+15", "Pull Requests", "#38",
                     "Float the overview card", "Current", "Subagents", "Inspect the fixtures", "Running", "Audit the tests", "Completed"] {
            XCTAssertTrue(screen.contains(text), "the card lacks \(text); it reads:\n\(screen.text)")
        }
        for removed in ["Files", "Terminal", "Side chat", "Browser", "Plugins"] {
            XCTAssertFalse(screen.contains(removed), "the card no longer links to \(removed)")
        }
        // Top to bottom: the cost, the review, the pull requests, then the subagents, running ones first.
        let order = ["Session cost", "Review", "Pull Requests", "Subagents", "Inspect the fixtures", "Audit the tests"]
            .compactMap { screen.line(containing: $0)?.frame.minY }
        XCTAssertEqual(order.count, 6)
        XCTAssertEqual(order, order.sorted(), "the sections are out of order")
        // In the corner, and no wider than the card.
        XCTAssertTrue(screen.lines.allSatisfy { $0.frame.minX >= size.width - OverviewCardHost.reservedWidth }, "the card strays from its corner")
        let card = NSHostingView(rootView: OverviewCard(content: OverviewCardContent(store: store, sessions: store.features.sessions,
                                                                                     meters: store.features.tokens, overview: store.features.overview),
                                                        store: store, maxHeight: 600).desktopEnvironment(store))
        XCTAssertEqual(card.fittingSize.width, OverviewCard.width, accuracy: 0.5)
        try writeSnapshot(window, named: "card-dark")
    }

    func testTheCardFoldsHidesAndOpensWithTheMouse() async throws {
        let store = makeStore()
        let task = busyTask(in: store)
        let overview = store.features.overview
        overview.noteCost(SessionCost(ticks: 4_213_000_000, modelCalls: 12), conversationID: task.id)
        let size = CGSize(width: 420, height: 900)
        let window = render(OverviewCardHost(availableHeight: size.height).desktopEnvironment(store), size: size)
        defer { close(window) }
        try await eventuallyRead(window) { $0.contains("Session cost") }

        // The header's buttons, from the right: hide, fold, refresh (window coordinates, from the bottom).
        let header = size.height - (OverviewCardHost.edgeInset + OverviewCard.headerHeight / 2)
        let hide = CGPoint(x: size.width - OverviewCardHost.edgeInset - 7 - 11, y: header)
        let fold = CGPoint(x: hide.x - 22 - 6, y: header)

        // The chevron folds the card into a line under the toolbar: the cost first, then the rest.
        try await click(window, at: fold) { store.overviewCard == .collapsed }
        let folded = try await eventuallyRead(window) { !$0.contains("Session cost") && $0.contains("$0.42") }
        XCTAssertTrue(folded.contains("+15"))
        XCTAssertTrue(folded.contains("#38"))
        XCTAssertTrue(folded.lines.allSatisfy { $0.frame.maxY <= OverviewCardHost.edgeInset + 34 }, "folded, it takes one line")
        let summary = folded.lines.sorted { $0.frame.minX < $1.frame.minX }.map(\.text).joined(separator: " ")
        let costAt = try XCTUnwrap(summary.range(of: "$0.42")), prAt = try XCTUnwrap(summary.range(of: "#38"))
        XCTAssertLessThan(costAt.lowerBound, prAt.lowerBound, "the cost leads the summary: \(summary)")
        let cost = try XCTUnwrap(folded.line(containing: "$0.42"))
        try writeSnapshot(window, named: "summary-dark")

        // A click on the summary opens the card again.
        try await click(window, at: cost.point) { store.overviewCard == .expanded }
        let reopened = try await eventuallyRead(window) { $0.contains("Session cost") }

        // The cost opens Session usage.
        let costSection = try XCTUnwrap(reopened.line(containing: "Session cost"))
        try await click(window, at: costSection.point) { store.sheet == .usage(.usage) }

        // The close button hides the card; ⌥⌘O's toggle brings it back.
        try await click(window, at: hide) { store.overviewCard == .hidden }
        try await eventuallyRead(window) { $0.lines.isEmpty }
        overview.toggleCard()
        try await eventuallyRead(window) { $0.contains("Session cost") }
        XCTAssertEqual(defaults.string(forKey: OverviewCardMode.defaultsKey), "expanded")
    }

    func testTheCardStaysAwayWithoutAProjectOrInMinimalMode() async throws {
        let store = makeStore()
        // A new store adopts the Git repository it runs in as its project; this one has none.
        store.state = DesktopState()
        XCTAssertNil(store.project)
        let window = render(OverviewCardHost(availableHeight: 800).desktopEnvironment(store), size: CGSize(width: 420, height: 800))
        defer { close(window) }
        try await settle(window)
        let blank = try ScreenText(window)
        XCTAssertTrue(blank.lines.isEmpty, "no project, no card; the window reads:\n\(blank.text)")

        openTask(in: store)
        let empty = try await eventuallyRead(window) { $0.contains("Session cost") }
        XCTAssertTrue(empty.contains("No usage recorded yet"))
        XCTAssertTrue(empty.contains("No changes"))
        XCTAssertTrue(empty.contains("No subagents in this task yet"))

        store.minimalMode = true
        try await eventuallyRead(window) { $0.lines.isEmpty }
        XCTAssertEqual(store.overviewCard, .expanded, "minimal mode hides the card without forgetting it")
        store.minimalMode = false
        try await eventuallyRead(window) { $0.contains("Session cost") }
    }

    func testTheCardSpeaksTheInterfaceLanguage() async throws {
        L10n.setLanguage(.zhHans)
        let store = makeStore()
        let task = busyTask(in: store)
        store.features.overview.noteCost(SessionCost(ticks: 4_213_000_000), conversationID: task.id)
        let size = CGSize(width: 420, height: 1_000)
        let window = render(OverviewCardHost(availableHeight: size.height).desktopEnvironment(store), size: size)
        defer { close(window) }
        let screen = try await eventuallyRead(window, languages: ["zh-Hans", "en-US"]) { $0.contains("会话花费") }
        for text in ["概览", "$0.42", "审查", "拉取请求", "子代理"] {
            XCTAssertTrue(screen.contains(text), "the card lacks \(text); it reads:\n\(screen.text)")
        }
        XCTAssertFalse(screen.contains("Session cost"))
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
        let window = render(ConversationColumn(availableHeight: size.height).desktopEnvironment(store), size: size)
        defer { close(window) }
        // The card's band: the conversation's top-right corner, above the composer.
        let band = CGRect(x: size.width - OverviewCardHost.reservedWidth, y: 0,
                          width: OverviewCardHost.reservedWidth, height: size.height - OverviewCardHost.composerRoom)
        try await eventuallyRead(window, in: band) { $0.contains("Start a task to track its cost") }

        // 1. A turn spawns a subagent and keeps working: the card lists it as running, beside the
        //    transcript rather than over it.
        try await readyToSend(window, store)
        store.send(displayText: "fixture:subagents fixture:wait")
        try await eventually(window, timeout: 15) { store.run.isRunning && store.run.subagents.contains { $0.status == "running" } }
        let id = try XCTUnwrap(store.state.selectedConversationID)
        let running = try await eventuallyRead(window, in: band) { $0.contains("Inspect offline fixtures") }
        XCTAssertTrue(running.contains("Running"))
        try await eventually(window) { self.transcriptClearsTheCard(window, store: store) == true }
        try writeSnapshot(window, named: "e2e-running")

        // Folded meanwhile, the summary counts it, and the transcript has its whole width again.
        let overview = store.features.overview
        let content = { OverviewCardContent(store: store, sessions: store.features.sessions, meters: store.features.tokens, overview: overview) }
        overview.collapseCard()
        try await eventually(window) { self.transcriptClearsTheCard(window, store: store) == false }
        XCTAssertEqual(content().summary(pullRequests: overview.prSnapshot?.pullRequests ?? []),
                       [.changes(additions: 3, deletions: 0), .subagents(running: 1, total: 1)])
        overview.expandCard()

        // 2. Stop: the subagent ends with the turn, and nothing was billed.
        store.cancel()
        try await eventually(window, timeout: 15) { !store.run.isRunning && store.run.subagents.first?.status == "cancelled" }
        try await eventuallyRead(window, in: band) { $0.contains("No usage recorded yet") }
        XCTAssertNil(overview.cost(for: id))

        // 3. A billed turn: the card reads the session's cost from the harness as the turn ends.
        try await readyToSend(window, store)
        store.send(displayText: "fixture:subagents fixture:cost")
        try await eventually(window, timeout: 15) { overview.cost(for: id)?.ticks == 123_400_000 }
        try await eventuallyRead(window, in: band) { $0.contains("$0.01") && $0.contains("67% cached") }
        XCTAssertEqual(overview.cost(for: id)?.precise, "$0.0123")

        // 4. The next turn adds to the session's total.
        try await readyToSend(window, store)
        store.send(displayText: "Once more, fixture:cost")
        try await eventually(window, timeout: 15) { overview.cost(for: id)?.ticks == 246_800_000 }
        let billed = try await eventuallyRead(window, in: band) { $0.contains("$0.02") }
        XCTAssertTrue(billed.contains("Completed"))
        XCTAssertTrue(billed.contains("+3"))
        XCTAssertTrue(content().isLive)
        XCTAssertEqual(content().changedFiles, 1)
        XCTAssertEqual(content().subagents.map(\.status), ["completed"])
        try writeSnapshot(window, named: "e2e-billed")

        // 5. Folded, the cost leads the summary; hidden, the card is gone; the toggle brings it back.
        overview.collapseCard()
        XCTAssertEqual(content().summary(pullRequests: []).first, OverviewSummaryItem.cost("$0.02"))
        let top = CGRect(x: band.minX, y: 0, width: band.width, height: OverviewCardHost.edgeInset + 36)
        // The transcript, scrolled to its end, runs under the summary here; recognition may run the
        // two together and lose the `$`, so the figure is matched by its digits.
        try await eventuallyRead(window, in: top) { $0.contains("0.02") && !$0.contains("Session cost") }
        try writeSnapshot(window, named: "e2e-summary")
        overview.hideCard()
        try await eventuallyRead(window, in: top) { !$0.contains("0.02") }
        overview.toggleCard()
        try await eventuallyRead(window, in: band) { $0.contains("Session cost") && $0.contains("$0.02") }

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
        let window = TestWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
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

    /// Lets SwiftUI lay the window out and run its tasks.
    private func settle(_ window: NSWindow) async throws {
        for _ in 0..<6 {
            try await Task.sleep(nanoseconds: 50_000_000)
            window.contentView?.layoutSubtreeIfNeeded()
        }
    }

    /// Waits until a prompt would be taken: the store drops one sent while the task's options are
    /// still being prepared, as the composer's send button is disabled then.
    private func readyToSend(_ window: NSWindow, _ store: AppStore, file: StaticString = #filePath, line: UInt = #line) async throws {
        try await eventually(window, timeout: 20, file: file, line: line) { !store.run.isConfiguring && !store.run.isRunning }
    }

    /// Waits for `condition`, letting the window update meanwhile; false if it never held.
    private func wait(_ window: NSWindow, timeout: TimeInterval, _ condition: () -> Bool) async throws -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while !condition() && Date() < deadline {
            try await Task.sleep(nanoseconds: 50_000_000)
            window.contentView?.layoutSubtreeIfNeeded()
        }
        return condition()
    }

    private func eventually(_ window: NSWindow, timeout: TimeInterval = 8, file: StaticString = #filePath, line: UInt = #line,
                            _ condition: () -> Bool) async throws {
        let reached = try await wait(window, timeout: timeout, condition)
        XCTAssertTrue(reached, "Condition was not reached before timeout", file: file, line: line)
    }

    /// Reads the window (or a part of it, in points from its top-left corner) until it shows what
    /// `condition` looks for.
    @discardableResult
    private func eventuallyRead(_ window: NSWindow, in region: CGRect? = nil, languages: [String] = ["en-US"], timeout: TimeInterval = 10,
                                file: StaticString = #filePath, line: UInt = #line,
                                _ condition: (ScreenText) -> Bool) async throws -> ScreenText {
        let deadline = Date().addingTimeInterval(timeout)
        var screen = try ScreenText(window, region: region, languages: languages)
        while !condition(screen) && Date() < deadline {
            try await Task.sleep(nanoseconds: 200_000_000)
            window.contentView?.layoutSubtreeIfNeeded()
            screen = try ScreenText(window, region: region, languages: languages)
        }
        XCTAssertTrue(condition(screen), "The window never showed what was expected. It reads:\n\(screen.text)", file: file, line: line)
        return screen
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

    /// Whether the newest prompt's row in the transcript ends left of the open card's band; nil while
    /// it is not laid out.
    private func transcriptClearsTheCard(_ window: NSWindow, store: AppStore) -> Bool? {
        guard let content = window.contentView, let list = Self.transcriptList(in: content),
              let prompt = store.conversation?.messages.last(where: { $0.kind == .user }),
              let row = list.rowView(for: prompt.id), let document = row.superview else { return nil }
        return row.frame.maxX <= document.bounds.width - OverviewCardHost.reservedWidth + 0.5
    }

    private static func transcriptList(in view: NSView) -> TranscriptListView? {
        if let list = view as? TranscriptListView { return list }
        for subview in view.subviews {
            if let found = transcriptList(in: subview) { return found }
        }
        return nil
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

/// A borderless window that can take the keyboard, so a test can click in it as in the app's own.
private final class TestWindow: NSWindow {
    override var canBecomeKey: Bool { true }
}

// MARK: - Reading a window

/// The words a window shows, read back from a picture of it with Vision's text recognition, as a
/// person reads the screen. Frames are in points from the window's top-left corner.
@MainActor
struct ScreenText {
    struct Line {
        let text: String
        let frame: CGRect
        /// The middle of the line in window coordinates, where a click on it lands.
        let point: CGPoint
    }

    let lines: [Line]

    /// Reads the window, or the part of it in `region`, drawn at twice its size for small type.
    init(_ window: NSWindow, region: CGRect? = nil, languages: [String] = ["en-US"]) throws {
        let view = try XCTUnwrap(window.contentView)
        view.layoutSubtreeIfNeeded()
        let bounds = view.bounds
        let scale: CGFloat = 2
        let rep = try XCTUnwrap(NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(bounds.width * scale), pixelsHigh: Int(bounds.height * scale),
                                                 bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                                 colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0))
        rep.size = bounds.size
        view.cacheDisplay(in: bounds, to: rep)
        var image = try XCTUnwrap(rep.cgImage)
        let area = (region ?? bounds).intersection(bounds)
        if region != nil {
            image = try XCTUnwrap(image.cropping(to: CGRect(x: area.minX * scale, y: area.minY * scale,
                                                            width: area.width * scale, height: area.height * scale)))
        }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        request.recognitionLanguages = languages
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        let height = bounds.height
        lines = (request.results ?? []).compactMap { observation in
            guard let text = observation.topCandidates(1).first?.string else { return nil }
            // Vision's box is a fraction of the picture, from its bottom-left corner.
            let box = observation.boundingBox
            let frame = CGRect(x: area.minX + box.minX * area.width, y: area.minY + (1 - box.maxY) * area.height,
                               width: box.width * area.width, height: box.height * area.height)
            return Line(text: text, frame: frame, point: CGPoint(x: frame.midX, y: height - frame.midY))
        }
    }

    var text: String { lines.map(\.text).joined(separator: "\n") }

    /// Whether a line shows `phrase`, spaces aside: recognition does not always keep them.
    func contains(_ phrase: String) -> Bool { line(containing: phrase) != nil }

    /// The top-most line that shows `phrase`.
    func line(containing phrase: String) -> Line? {
        let wanted = Self.squeezed(phrase)
        return lines.filter { Self.squeezed($0.text).contains(wanted) }.min { $0.frame.minY < $1.frame.minY }
    }

    private static func squeezed(_ text: String) -> String { text.filter { !$0.isWhitespace } }
}
