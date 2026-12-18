import AppKit
import SwiftUI

// MARK: - Card mode

/// How the Overview card over the conversation's top-right corner shows: open, folded into a one-line
/// summary, or hidden. The toolbar's Overview button and ⌥⌘O hide and show it; its header folds it.
enum OverviewCardMode: String, CaseIterable, Sendable {
    case expanded, collapsed, hidden

    /// Where the choice is kept between launches.
    static let defaultsKey = "overviewCard"

    var isVisible: Bool { self != .hidden }
}

// MARK: - Session cost

/// What a task's session has cost so far, from the harness's own ledger: `_x.ai/session/usage` while
/// the session is open, or the session's `usage.json` on disk. Both name the fields alike
/// (`costUsdTicks`, 10^10 ticks to the US dollar). An absent cost is unknown, never free.
struct SessionCost: Equatable, Sendable {
    static let ticksPerDollar = 10_000_000_000.0

    /// Nil when the harness reported no cost, or left it out because the bill is partial.
    var ticks: Int64?
    var modelCalls: UInt64 = 0
    /// Some of it was worked out from the models' standard API prices, the provider having reported none.
    var isEstimated = false
    /// Some calls reported no cost, so the total counts less than was spent.
    var isPartial = false
    /// The harness says the bill itself may under-count (subagents still open, a drain that timed out).
    var isIncomplete = false

    init(ticks: Int64?, modelCalls: UInt64 = 0, isEstimated: Bool = false, isPartial: Bool = false, isIncomplete: Bool = false) {
        self.ticks = ticks.map { max(0, $0) }
        self.modelCalls = modelCalls
        self.isEstimated = isEstimated
        self.isPartial = isPartial
        self.isIncomplete = isIncomplete
    }

    /// The `usage` of `_x.ai/session/usage`, or the `session` of a `usage.json`. Nil before the
    /// session's first model call, when there is nothing to show.
    init?(usage: [String: Any]) {
        let ticks = AccountJSON.int(usage["costUsdTicks"])
        let calls = AccountJSON.uint(usage["modelCalls"])
        guard ticks != nil || calls > 0 else { return nil }
        self.init(ticks: ticks, modelCalls: calls,
                  isEstimated: usage["costIsEstimated"] as? Bool ?? false,
                  isPartial: usage["costIsPartial"] as? Bool ?? false,
                  isIncomplete: usage["usageIsIncomplete"] as? Bool ?? false)
    }

    /// The result of `_x.ai/session/usage`. When the harness leaves the cost out of `usage` because the
    /// bill may under-count (a subagent was stopped, a call reported no cost), `costUsdTicksAtLeast`
    /// is what it knows was spent. That shows, marked partial, rather than a figure that stopped moving.
    init?(usageResponse result: [String: Any]) {
        guard let usage = result["usage"] as? [String: Any], var cost = SessionCost(usage: usage) else { return nil }
        if cost.ticks == nil, let known = AccountJSON.int(result["costUsdTicksAtLeast"]), known > 0 {
            cost.ticks = known
            cost.isPartial = true
        }
        self = cost
    }

    /// A session's `usage.json`, which the harness rewrites as each turn ends.
    init?(usageFile data: Data) {
        guard let file = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let session = file["session"] as? [String: Any] else { return nil }
        self.init(usage: session)
    }

    /// Reads a session's `usage.json`; nil when the harness has not written one.
    static func record(cwd: String, sessionID: String, home: URL = GrokPaths.home) -> SessionCost? {
        guard let directory = GrokPaths.sessionDirectory(cwd: cwd, sessionID: sessionID, home: home),
              let data = try? Data(contentsOf: directory.appendingPathComponent("usage.json")) else { return nil }
        return SessionCost(usageFile: data)
    }

    var dollars: Double? { ticks.map { Double($0) / Self.ticksPerDollar } }

    /// The figure may be lower than what was really spent.
    var mayUndercount: Bool { isPartial || isIncomplete }

    /// What the card shows: `$1.23`, `<$0.01`, or `—` when no cost was reported.
    var headline: String { dollars.map(Self.compact) ?? "—" }

    /// To four decimal places, as Session usage prints it.
    var precise: String? { dollars.map { String(format: "$%.4f", $0) } }

    /// Cents up to $10,000, whole dollars past it, with thousands grouped: `$1,234.50`, `$12,346`.
    static func compact(_ dollars: Double) -> String {
        guard dollars.isFinite, dollars > 0 else { return "$0.00" }
        if dollars < 0.01 { return "<$0.01" }
        if dollars < 1_000 { return String(format: "$%.2f", dollars) }
        if dollars < 10_000 {
            let cents = UInt64((dollars * 100).rounded())
            return "$" + UsageFormatting.groupThousands(cents / 100) + String(format: ".%02d", Int(cents % 100))
        }
        return "$" + UsageFormatting.groupThousands(UInt64(dollars.rounded()))
    }

    /// This report laid over the last one. The open session leaves out the cost of a partial bill
    /// that `usage.json` still records, so a known figure stays, marked as possibly under-counting.
    func merged(over previous: SessionCost?) -> SessionCost {
        guard ticks == nil, let previous, let known = previous.ticks else { return self }
        var merged = self
        merged.ticks = known
        merged.isPartial = true
        merged.isEstimated = isEstimated || previous.isEstimated
        merged.modelCalls = max(modelCalls, previous.modelCalls)
        return merged
    }
}

extension TokenCounts {
    /// The `usage` of `_x.ai/session/usage`, whose `inputTokens` is the whole prompt: cache reads and
    /// writes are part of it there, and apart from it here.
    /// A named function rather than an initializer: `TokenCounts.init` is passed as a function where
    /// the harness's own per-response shape is read, and a second one taking a dictionary would be
    /// indistinguishable from it there.
    static func sessionUsage(_ usage: [String: Any]) -> TokenCounts {
        let prompt = Int(clamping: AccountJSON.uint(usage["inputTokens"]))
        let read = Int(clamping: AccountJSON.uint(usage["cachedReadTokens"]))
        let creation = Int(clamping: AccountJSON.uint(usage["cacheCreationTokens"]))
        return TokenCounts(input: max(0, prompt - read - creation), output: Int(clamping: AccountJSON.uint(usage["outputTokens"])),
                           cacheRead: read, cacheCreation: creation)
    }

    /// Whichever of two readings of one session's totals has counted more. The session's usage is
    /// read again as subagents work; the conversation's own meter only moves with the main agent.
    static func latest(_ first: TokenCounts?, _ second: TokenCounts?) -> TokenCounts? {
        guard let first else { return second }
        guard let second else { return first }
        return second.promptTokens + second.output > first.promptTokens + first.output ? second : first
    }
}

// MARK: - Card content

/// What the Overview card shows, read from the store at each render. The store publishes every
/// streamed chunk; the card draws again only when one of these changes.
struct OverviewCardContent: Equatable {
    var hasProject = false
    var hasRepository = false
    var branch = ""
    var changedFiles = 0
    var additions = 0
    var deletions = 0
    var conversationID: UUID?
    /// The task's harness is connected, so its subagents can be inspected, stopped, and messaged.
    var isLive = false
    var cost: SessionCost?
    var tokens: TokenCounts?
    /// Running ones first (`OverviewPanelModel.orderedSubagents`).
    var subagents: [SubagentState] = []
    var teams: [A2ATeamState] = []
    var backgroundWork = 0
    var stoppingSubagents: Set<String> = []
    /// The subagents whose rows are open, and those being read again. Part of the content, which
    /// the card is compared by, so that opening a row draws the card again whatever else has or
    /// has not changed about the task.
    var expandedSubagents: Set<String> = []
    var inspectingSubagents: Set<String> = []

    var runningSubagents: Int { subagents.filter(\.isRunning).count }

    /// The folded card's summary: the cost first, then what changed, the branch's pull request (or
    /// how many are open), and the subagents. A part with nothing to say is left out.
    func summary(pullRequests: [PullRequestInfo]) -> [OverviewSummaryItem] {
        var items: [OverviewSummaryItem] = []
        if let cost, cost.ticks != nil { items.append(.cost(cost.headline)) }
        if changedFiles > 0 { items.append(.changes(additions: additions, deletions: deletions)) }
        if let current = pullRequests.first(where: \.isCurrentBranch) {
            items.append(.pullRequest(number: current.number, state: current.state))
        } else if !pullRequests.isEmpty {
            items.append(.pullRequests(pullRequests.count))
        }
        if !subagents.isEmpty { items.append(.subagents(running: runningSubagents, total: subagents.count)) }
        return items
    }
}

extension OverviewCardContent {
    @MainActor
    init(store: AppStore, sessions: SessionFeatureModel, meters: TokenMeterModel, overview: OverviewPanelModel) {
        hasProject = store.project != nil
        hasRepository = store.workspace.hasRepository
        branch = store.workspace.branch
        let changes = store.workspace.changes
        changedFiles = changes.count
        additions = changes.reduce(0) { $0 + $1.additions }
        deletions = changes.reduce(0) { $0 + $1.deletions }
        let id = store.state.selectedConversationID
        conversationID = id
        isLive = id.map { store.clients[$0] != nil && store.loaded.contains($0) } ?? false
        cost = overview.cost(for: id)
        tokens = TokenCounts.latest(id.flatMap { meters.meters[$0]?.totals }, overview.tokens(for: id))
        subagents = OverviewPanelModel.orderedSubagents(store.run.subagents)
        teams = store.run.a2aTeams
        if isLive {
            let board = sessions.board(for: id)
            backgroundWork = board.workflows.count + board.background.count + board.scheduled.count
        }
        stoppingSubagents = sessions.stoppingSubagents
        expandedSubagents = overview.expandedSubagents
        inspectingSubagents = overview.inspectingSubagentIDs
    }
}

/// One part of the folded card's summary.
enum OverviewSummaryItem: Equatable, Identifiable {
    case cost(String)
    case changes(additions: Int, deletions: Int)
    /// The current branch's pull request.
    case pullRequest(number: Int, state: PullRequestState)
    /// How many pull requests are open, when none is the current branch's.
    case pullRequests(Int)
    case subagents(running: Int, total: Int)

    var id: String {
        switch self {
        case .cost: return "cost"
        case .changes: return "changes"
        case .pullRequest, .pullRequests: return "pull-requests"
        case .subagents: return "subagents"
        }
    }

    /// What VoiceOver reads for this part of the folded card.
    var spoken: String {
        switch self {
        case .cost(let text): return text
        case let .changes(additions, deletions): return "+\(additions) −\(deletions)"
        case let .pullRequest(number, _): return "#\(number)"
        case .pullRequests(let count):
            return L10n.t("overview_summary_pull_requests", "Pull requests: {count}", ["count": String(count)])
        case let .subagents(running, total):
            return L10n.t("overview_summary_subagents", "Subagents: {running} running of {total}",
                          ["running": String(running), "total": String(total)])
        }
    }
}

// MARK: - Model

/// State and actions for the Overview card over the conversation: the task's cost, its changes for
/// review, GitHub pull requests, and live subagent activity.
@MainActor
final class OverviewPanelModel: ObservableObject {
    weak var store: AppStore?
    @Published private(set) var prSnapshot: PullRequestSnapshot?
    @Published private(set) var loadingPRs = false
    @Published private(set) var refreshingSubagents = false
    @Published private(set) var inspectingSubagentIDs: Set<String> = []
    /// The subagents whose rows are open in the card. Held here rather than by the card: opening a
    /// row may read its answer, and the card is drawn again from its content, which takes this in
    /// (`OverviewCardContent.expandedSubagents`).
    @Published private(set) var expandedSubagents: Set<String> = []
    @Published private(set) var sendingMessageID: String?
    @Published var subagentNotice: String?
    /// Each task's session cost, as last read.
    @Published private(set) var costs: [UUID: SessionCost] = [:]
    /// Each task's session token totals from the same read: the main agent's and its subagents'.
    @Published private(set) var sessionTokens: [UUID: TokenCounts] = [:]

    /// Where a task's own record is: the session's `usage.json`. Tests point it elsewhere.
    var costRecord: (_ cwd: String, _ sessionID: String) -> SessionCost? = { cwd, sessionID in
        SessionCost.record(cwd: cwd, sessionID: sessionID)
    }

    /// Where the harness keeps a finished subagent's final answer: `subagents/<id>/output.json` in
    /// the session's directory. Tests point it elsewhere.
    var answerRecord: (_ cwd: String, _ sessionID: String, _ subagentID: String) -> String? = { cwd, sessionID, subagentID in
        SubagentAnswerRecord.read(cwd: cwd, sessionID: sessionID, subagentID: subagentID)
    }

    /// How long the cost waits, after a subagent reports progress, before it is read again. Each
    /// running subagent reports every couple of seconds; one read covers them all.
    var subagentCostDelay: TimeInterval = 1.5
    /// A read of the cost that subagent activity has asked for; `delayed` ones wait out the delay.
    private var costRefreshes: [UUID: (task: Task<Void, Never>, delayed: Bool)] = [:]
    /// Finished subagents whose answer is being asked for, so none is asked for twice at once.
    private var answerLoads: Set<String> = []
    /// Finished subagents neither the record nor the harness had an answer for.
    private var answersNotFound: Set<String> = []

    private let service: PullRequestService
    private var prTask: Task<Void, Never>?
    private var cacheKey: String?
    private var cachedProjectPath: String?

    static let cacheLifetime: TimeInterval = 45

    init(store: AppStore, service: PullRequestService = PullRequestService()) {
        self.store = store
        self.service = service
    }

    // MARK: Card

    /// Hides a card that shows, folded or not, and opens a hidden one: the toolbar button and ⌥⌘O.
    func toggleCard() {
        guard let store else { return }
        setCard(store.overviewCard.isVisible ? .hidden : .expanded)
    }

    func expandCard() { setCard(.expanded) }
    func collapseCard() { setCard(.collapsed) }
    func hideCard() { setCard(.hidden) }

    /// Opens the card from elsewhere, such as the conversation's subagent summary. Minimal mode,
    /// which hides it, ends.
    func showCard() {
        guard let store else { return }
        if store.minimalMode { store.minimalMode = false }
        setCard(.expanded)
    }

    private func setCard(_ mode: OverviewCardMode) {
        guard let store, store.overviewCard != mode else { return }
        store.overviewCard = mode
    }

    // MARK: Session cost

    func cost(for id: UUID?) -> SessionCost? { id.flatMap { costs[$0] } }

    /// Reads a task's cost: at once from its session's `usage.json`, then from the open session,
    /// which has also counted the turn in progress. It never starts a session.
    func refreshCost(conversationID id: UUID?) async {
        guard let store, let id, let task = store.task(id), let session = task.sessionID else { return }
        // Another computer keeps its session's `usage.json`; nothing here can read it.
        if task.remote == nil, let project = store.projectRecord(task.projectID), let recorded = costRecord(project.path, session) {
            noteCost(recorded, conversationID: id)
        }
        guard let client = store.clients[id], store.loaded.contains(id) else { return }
        do {
            let result = try ExtensionResponse.unwrap(try await client.request("_x.ai/session/usage", params: ["sessionId": session], timeout: 15))
            guard let cost = SessionCost(usageResponse: result) else { return }
            noteCost(cost, conversationID: id)
            if let usage = result["usage"] as? [String: Any] {
                let tokens = TokenCounts.sessionUsage(usage)
                if sessionTokens[id] != tokens { sessionTokens[id] = tokens }
            }
        } catch {
            // The last figure stays; the next response reads it again.
        }
    }

    func tokens(for id: UUID?) -> TokenCounts? { id.flatMap { sessionTokens[$0] } }

    /// A subagent of this task spent something or finished. What it spends is in the session's
    /// usage, so the cost is read again: at once when one finishes, its bill having landed, and after
    /// `subagentCostDelay` while they work, once for however many report in that time.
    func subagentActivity(conversationID id: UUID, finished: Bool) {
        guard let store, store.state.selectedConversationID == id, OverviewCardHost.mode(for: store).isVisible,
              store.clients[id] != nil, store.loaded.contains(id) else { return }
        if let pending = costRefreshes[id] {
            // A read that is already due at once covers this; one that is waiting is brought forward.
            guard finished, pending.delayed else { return }
            pending.task.cancel()
        }
        let delay = finished ? 0 : subagentCostDelay
        let task = Task { [weak self] in
            if delay > 0 { try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000)) }
            guard let self, !Task.isCancelled else { return }
            self.costRefreshes[id] = nil
            await self.refreshCost(conversationID: id)
        }
        costRefreshes[id] = (task: task, delayed: !finished)
    }

    /// Keeps a report of a task's cost, over the one before it (see `SessionCost.merged(over:)`).
    func noteCost(_ cost: SessionCost, conversationID id: UUID) {
        let merged = cost.merged(over: costs[id])
        if costs[id] != merged { costs[id] = merged }
    }

    // MARK: Pull requests

    func loadPullRequests(force: Bool = false) {
        guard let store, let project = store.project else {
            prTask?.cancel()
            prTask = nil
            loadingPRs = false
            prSnapshot = nil
            cacheKey = nil
            cachedProjectPath = nil
            return
        }
        let branch = store.workspace.branch
        let key = "\(project.path)|\(branch)"
        if !force, cacheKey == key, let snapshot = prSnapshot, Date().timeIntervalSince(snapshot.fetchedAt) < Self.cacheLifetime {
            return
        }
        if cachedProjectPath != project.path {
            prSnapshot = nil
            cachedProjectPath = project.path
        }
        cacheKey = key
        prTask?.cancel()
        loadingPRs = true
        let projectPath = project.path
        let service = self.service
        prTask = Task { [weak self] in
            let snapshot = await service.fetch(path: projectPath, branch: branch)
            guard let self, !Task.isCancelled, self.store?.project?.path == projectPath else { return }
            self.prSnapshot = snapshot
            self.loadingPRs = false
        }
    }

    /// Directly injects a snapshot, for unit tests and snapshot previews.
    func showPullRequests(_ snapshot: PullRequestSnapshot?, key: String? = nil) {
        prTask?.cancel()
        prTask = nil
        loadingPRs = false
        prSnapshot = snapshot
        cacheKey = key ?? store?.project.map { "\($0.path)|\(store?.workspace.branch ?? "")" }
        cachedProjectPath = store?.project?.path
    }

    func refreshAll() {
        loadPullRequests(force: true)
        Task { [weak self] in
            await self?.store?.refreshWorkspace()
            await self?.refreshSubagents()
            await self?.refreshCost(conversationID: self?.store?.state.selectedConversationID)
        }
    }

    // MARK: Subagents

    /// Orders subagents with live ones first, preserving original spawn order within each group.
    nonisolated static func orderedSubagents(_ agents: [SubagentState]) -> [SubagentState] {
        agents.filter(\.isRunning) + agents.filter { !$0.isRunning }
    }

    nonisolated static func isRunningStatus(_ status: String) -> Bool {
        status == "running" || status == "initializing"
    }

    /// The Overview card's subagent rows open and close at once: an answer that is here shows the
    /// moment it is asked for, with no fold to wait through.
    static func withoutAnimation(_ body: () -> Void) {
        var transaction = Transaction(animation: nil)
        transaction.disablesAnimations = true
        withTransaction(transaction, body)
    }

    var isLiveConversation: Bool {
        guard let store, let id = store.state.selectedConversationID else { return false }
        return store.clients[id] != nil && store.loaded.contains(id)
    }

    func refreshSubagents() async {
        guard let store, let id = store.state.selectedConversationID else { return }
        // Finished subagents that came without their answer have it read now, before one is opened.
        loadMissingAnswers(conversationID: id)
        guard let client = store.clients[id], store.loaded.contains(id),
              let session = store.task(id)?.sessionID else { return }
        refreshingSubagents = true
        defer { refreshingSubagents = false }
        do {
            let result = try ExtensionResponse.unwrap(try await client.request("_x.ai/subagent/list_running", params: ["sessionId": session], timeout: 20))
            guard store.state.selectedConversationID == id else { return }
            let running = result["subagents"] as? [[String: Any]] ?? []
            for item in running {
                store.updateSubagent(item, id: id)
            }
            // One this app still shows as running that the harness no longer lists has finished
            // unseen (its notification was missed): its outcome, and its answer, are asked for.
            let listed = Set(running.compactMap { $0["subagentId"] as? String ?? $0["subagent_id"] as? String })
            for agent in store.runs[id]?.subagents ?? [] where agent.isRunning && !listed.contains(agent.id) {
                await fetchSnapshot(agent.id, conversationID: id)
            }
            loadMissingAnswers(conversationID: id)
        } catch {
            // Keep existing subagent state if the harness doesn't answer.
        }
    }

    // MARK: Subagent answers

    private func subagent(_ agentID: String, conversationID id: UUID) -> SubagentState? {
        store?.runs[id]?.subagents.first { $0.id == agentID }
    }

    /// Takes a finished subagent's answer from the harness's record of it on disk. That needs no
    /// round trip, so the answer is there before the row that shows it is drawn.
    @discardableResult
    func adoptRecordedAnswer(_ agentID: String, conversationID id: UUID) -> Bool {
        // Another computer keeps its session's records; nothing here can read them.
        guard let store, let task = store.task(id), task.remote == nil, let session = task.sessionID,
              let project = store.projectRecord(task.projectID),
              let answer = answerRecord(project.path, session, agentID) else { return false }
        return store.adoptSubagentAnswer(answer, agentID: agentID, id: id)
    }

    /// Reads a finished subagent's answer when it arrived without one: from the record on disk, then
    /// from the harness. Called as a subagent finishes and as a task's subagents are listed, so the
    /// answer is already here when someone opens it.
    func loadAnswerIfMissing(_ agentID: String, conversationID id: UUID) {
        guard subagent(agentID, conversationID: id)?.lacksAnswer == true else { return }
        if adoptRecordedAnswer(agentID, conversationID: id) { return }
        let key = "\(id.uuidString)|\(agentID)"
        guard !answersNotFound.contains(key), answerLoads.insert(key).inserted else { return }
        Task { [weak self] in
            guard let self else { return }
            await self.fetchSnapshot(agentID, conversationID: id)
            self.answerLoads.remove(key)
            // The harness writes the record as the subagent completes: it may have landed since.
            if self.subagent(agentID, conversationID: id)?.lacksAnswer == true, !self.adoptRecordedAnswer(agentID, conversationID: id) {
                self.answersNotFound.insert(key)
            }
        }
    }

    func loadMissingAnswers(conversationID id: UUID) {
        for agent in store?.runs[id]?.subagents ?? [] where agent.lacksAnswer {
            loadAnswerIfMissing(agent.id, conversationID: id)
        }
    }

    /// A subagent's row was opened. A finished one whose answer (or reason for ending) is here needs
    /// nothing: it shows as it is, with no round trip to wait for. One whose answer is missing gets it
    /// from the record on disk before the row draws, or failing that from the harness. A running
    /// one's activity is read again.
    func subagentOpened(_ agent: SubagentState) {
        guard let store, let id = store.state.selectedConversationID else { return }
        if !agent.isRunning {
            if agent.finalAnswer != nil || agent.failureReason != nil { return }
            if adoptRecordedAnswer(agent.id, conversationID: id) { return }
        }
        Task { await inspectSubagent(agent.id) }
    }

    /// Opens a subagent's row in the card, or closes it, at once. A finished subagent's answer is
    /// in place before the row is drawn open: it is here already, or the harness's record has it.
    func toggleSubagent(_ agent: SubagentState) {
        var expanded = expandedSubagents
        if expanded.remove(agent.id) == nil {
            expanded.insert(agent.id)
            subagentOpened(agent)
        }
        Self.withoutAnimation { expandedSubagents = expanded }
    }

    /// Reads a subagent again: a running one's activity, a finished one's outcome and answer.
    func inspectSubagent(_ agentID: String) async {
        guard let store, let id = store.state.selectedConversationID else { return }
        guard !inspectingSubagentIDs.contains(agentID) else { return }
        inspectingSubagentIDs.insert(agentID)
        defer { inspectingSubagentIDs.remove(agentID) }
        if subagent(agentID, conversationID: id)?.lacksAnswer == true, adoptRecordedAnswer(agentID, conversationID: id) { return }
        await fetchSnapshot(agentID, conversationID: id)
        if subagent(agentID, conversationID: id)?.lacksAnswer == true { adoptRecordedAnswer(agentID, conversationID: id) }
        answersNotFound.remove("\(id.uuidString)|\(agentID)")
    }

    /// The harness's snapshot of one subagent, when the task's session is connected.
    private func fetchSnapshot(_ agentID: String, conversationID id: UUID) async {
        guard let store, let client = store.clients[id], store.loaded.contains(id) else { return }
        do {
            let result = try ExtensionResponse.unwrap(try await client.request("_x.ai/subagent/get", params: ["subagentId": agentID, "block": false], timeout: 20))
            if let snapshot = result["snapshot"] as? [String: Any] {
                store.updateSubagent(snapshot, id: id)
            }
        } catch {
            // Ignore transient inspect errors; existing detail stays visible.
        }
    }

    /// The full answer, in a sheet as wide as the conversation.
    func openAnswer(_ agentID: String) {
        store?.sheet = .subagentAnswer(id: agentID)
    }

    func copyAnswer(_ agent: SubagentState) {
        guard let answer = agent.finalAnswer else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(answer, forType: .string)
    }

    func stopSubagent(_ agentID: String) {
        guard let store, let id = store.state.selectedConversationID else { return }
        store.features.sessions.stopSubagent(agentID, conversationID: id)
    }

    @discardableResult
    func sendMessage(_ text: String, to agent: SubagentState) async -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let address = agent.address,
              let store, let id = store.state.selectedConversationID,
              let client = store.clients[id], store.loaded.contains(id),
              let session = store.task(id)?.sessionID else { return false }
        sendingMessageID = agent.id
        subagentNotice = nil
        defer { if sendingMessageID == agent.id { sendingMessageID = nil } }
        do {
            let result = try ExtensionResponse.unwrap(try await client.request(
                "_x.ai/subagent/message",
                params: ["sessionId": session, "agentAddress": address, "content": [["type": "text", "text": trimmed]]],
                timeout: 30
            ))
            guard result["kind"] as? String == "accepted" else {
                subagentNotice = L10n.t("overview_subagent_message_rejected", "The subagent did not accept the message.")
                return false
            }
            return true
        } catch {
            subagentNotice = error.localizedDescription
            return false
        }
    }

    // MARK: Navigation & PR actions

    /// The side panel's Changes, where the task's edits are reviewed.
    func openReview() {
        guard let store else { return }
        store.features.files.scope = .changes
        store.showSidePanel(.files)
    }

    /// Session usage (`/usage`): the tokens and cost the card sums up, in full.
    func openUsage() {
        guard let store else { return }
        store.features.account.usageTab = .usage
        store.sheet = .usage(.usage)
    }

    func openGitGraph() { store?.features.gitGraph.open() }

    func openPullRequest(_ pr: PullRequestInfo) {
        guard let url = URL(string: pr.url) else { return }
        NSWorkspace.shared.open(url)
    }

    func openPullRequestInSideBrowser(_ pr: PullRequestInfo) {
        guard !pr.url.isEmpty else { return }
        store?.openBrowser(pr.url)
    }

    func openRepositoryPulls() {
        guard let raw = prSnapshot?.repository?.pullsURL, let url = URL(string: raw) else { return }
        NSWorkspace.shared.open(url)
    }

    func copyPullRequestURL(_ pr: PullRequestInfo) {
        guard !pr.url.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(pr.url, forType: .string)
    }

    func askToReviewPullRequest(_ pr: PullRequestInfo) {
        guard let store else { return }
        let link = pr.url.isEmpty ? "" : " \(pr.url)"
        store.draft = "Review pull request #\(pr.number) (\(pr.title))\(link)"
        NotificationCenter.default.post(name: .grokFocusComposer, object: nil)
    }
}

// MARK: - Host

/// Floats over the conversation's top-right corner, as `AppStore.overviewCard` says: the Overview
/// card, its folded summary, or nothing. Like Codex's and Claude Code's task header, it is there with
/// the side panel closed, and sits beside the panel rather than in it. It shows for a project,
/// outside minimal mode.
struct OverviewCardHost: View {
    @EnvironmentObject var store: AppStore
    @EnvironmentObject var overview: OverviewPanelModel
    @EnvironmentObject var sessions: SessionFeatureModel
    @EnvironmentObject var meters: TokenMeterModel
    @EnvironmentObject var tools: TranscriptToolsModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// How tall the conversation beside it is.
    var availableHeight: CGFloat

    /// Below the bottom of the card, the composer keeps this much of the conversation clear.
    static let composerRoom: CGFloat = 170
    static let minimumHeight: CGFloat = 160
    static let edgeInset: CGFloat = 12
    /// The band of the conversation the open card takes, its margins included: the transcript's
    /// column keeps out of it where there is room (`TranscriptMetrics.column`).
    static var reservedWidth: CGFloat { OverviewCard.width + edgeInset * 2 }
    /// The find bar runs along the top of the conversation; the card waits below it.
    static let findBarClearance: CGFloat = 52

    /// How far below the conversation's top the card starts.
    static func top(findBarPresented: Bool) -> CGFloat { edgeInset + (findBarPresented ? findBarClearance : 0) }

    /// What the card covers of the transcript beneath it, so its rows keep clear: the open card's
    /// band down the right side, or, folded, a strip along the top where the rows rest when scrolled
    /// to the beginning. `findBar` is the find bar's height while it shows; it covers the top too.
    static func transcriptCover(mode: OverviewCardMode, findBar: CGFloat?) -> (top: CGFloat, trailing: CGFloat) {
        let findCover = findBar ?? 0
        switch mode {
        case .expanded:
            return (findCover, reservedWidth)
        case .collapsed:
            let clear = top(findBarPresented: findBar != nil) + OverviewSummaryPill.height + 8
            return (max(findCover, clear - TranscriptMetrics.topPadding), 0)
        case .hidden:
            return (findCover, 0)
        }
    }

    /// How the card shows: as chosen, but hidden while there is no project or the window is in minimal mode.
    static func mode(for store: AppStore) -> OverviewCardMode {
        store.project != nil && !store.minimalMode ? store.overviewCard : .hidden
    }

    var mode: OverviewCardMode { Self.mode(for: store) }

    var body: some View {
        let mode = self.mode
        let visible = mode.isVisible
        let id = store.state.selectedConversationID
        let content = OverviewCardContent(store: store, sessions: sessions, meters: meters, overview: overview)
        let top = Self.top(findBarPresented: tools.findPresented)
        ZStack(alignment: .topTrailing) {
            switch mode {
            case .expanded:
                OverviewCard(content: content, store: store, maxHeight: max(Self.minimumHeight, availableHeight - top - Self.composerRoom))
                    .equatable()
                    .transition(.scale(scale: 0.94, anchor: .topTrailing).combined(with: .opacity))
            case .collapsed:
                OverviewSummaryPill(items: content.summary(pullRequests: overview.prSnapshot?.pullRequests ?? []), store: store)
                    .equatable()
                    .transition(.scale(scale: 0.94, anchor: .topTrailing).combined(with: .opacity))
            case .hidden:
                EmptyView()
            }
        }
        .padding(.top, top).padding(.trailing, Self.edgeInset)
        .animation(reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.86), value: mode)
        .task(id: "\(visible)|\(store.project?.path ?? "")|\(store.workspace.branch)") {
            if visible { overview.loadPullRequests() }
        }
        .task(id: "\(visible)|\(id?.uuidString ?? "")") {
            if visible { await overview.refreshSubagents() }
        }
        // Again after each model response (the session's totals move) and when a turn ends. Subagents
        // move the cost between those: `OverviewPanelModel.subagentActivity` reads it then.
        .task(id: CostRefresh(visible: visible, conversationID: id, totals: id.flatMap { meters.meters[$0]?.totals }, running: store.run.isRunning)) {
            if visible { await overview.refreshCost(conversationID: id) }
        }
    }

    private struct CostRefresh: Equatable {
        var visible: Bool
        var conversationID: UUID?
        var totals: TokenCounts?
        var running: Bool
    }
}

// MARK: - Card

/// The open Overview card: the session's cost, the changes to review, the branch's pull requests,
/// and the task's subagents, on glass over the conversation.
struct OverviewCard: View, Equatable {
    @ObservedObject private var language = L10n.state
    @EnvironmentObject var overview: OverviewPanelModel
    let content: OverviewCardContent
    /// Not observed: the card only tells the store what was chosen.
    let store: AppStore
    /// The most the card may take; past it, its sections scroll.
    let maxHeight: CGFloat
    @State private var expandedPRs: Set<Int> = []
    @State private var sectionsHeight: CGFloat = 0

    static let width: CGFloat = 320
    static let headerHeight: CGFloat = 40
    static let cornerRadius: CGFloat = 14

    nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.content == rhs.content && lhs.maxHeight == rhs.maxHeight
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            Divider().overlay(Theme.line.opacity(0.3))
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    costSection
                    reviewSection
                    pullRequestsSection
                    if !content.teams.isEmpty { teamsSection }
                    subagentsSection
                }
                .padding(8)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { sectionsHeight = $0 }
            }
            .scrollBounceBehavior(.basedOnSize)
            // As tall as the sections, up to what the conversation leaves; then they scroll.
            .frame(height: max(1, min(sectionsHeight, maxHeight - Self.headerHeight)))
        }
        .frame(width: Self.width)
        .clipShape(RoundedRectangle(cornerRadius: Self.cornerRadius))
        .glassSurface(cornerRadius: Self.cornerRadius)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(L10n.t("overview", "Overview"))
        .accessibilityIdentifier("overview-card")
    }

    // MARK: Header

    private var header: some View {
        HStack(spacing: 6) {
            Image(systemName: "square.grid.2x2")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(Theme.muted)
                .accessibilityHidden(true)
            Text(L10n.t("overview", "Overview"))
                .font(.system(size: 12.5, weight: .semibold))
                .foregroundStyle(Theme.ink)
                .fixedSize()
            if content.hasRepository, !content.branch.isEmpty {
                Button { overview.openGitGraph() } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "arrow.triangle.branch").font(.system(size: 9.5, weight: .medium))
                        Text(content.branch).font(.system(size: 11, weight: .medium)).lineLimit(1).truncationMode(.middle)
                    }
                    .foregroundStyle(Theme.muted)
                    .padding(.horizontal, 7).padding(.vertical, 3)
                    .background(Theme.hover.opacity(0.6), in: Capsule())
                }
                .buttonStyle(.plain)
                .help(L10n.t("overview_open_git_graph", "Open Git Graph"))
            }
            Spacer(minLength: 4)
            IconButton(icon: "arrow.clockwise", help: L10n.t("overview_refresh", "Refresh overview"), size: 22) {
                overview.refreshAll()
            }
            IconButton(icon: "chevron.up", help: L10n.t("overview_collapse", "Collapse overview"), size: 22) {
                overview.collapseCard()
            }
            IconButton(icon: "xmark", help: L10n.t("overview_hide", "Hide overview · ⌥⌘O"), size: 22) {
                overview.hideCard()
            }
        }
        .padding(.leading, 12).padding(.trailing, 7)
        .frame(height: Self.headerHeight)
    }

    // MARK: Session cost

    private var costCaption: String {
        guard content.conversationID != nil else { return L10n.t("overview_cost_no_task", "Start a task to track its cost.") }
        guard let cost = content.cost else { return L10n.t("overview_cost_no_usage", "No usage recorded yet.") }
        guard cost.ticks != nil else { return L10n.t("overview_cost_unreported", "The provider reports no cost.") }
        guard let tokens = content.tokens, tokens.promptTokens > 0 || tokens.output > 0 else { return cost.precise ?? "" }
        var caption = L10n.t("overview_cost_tokens", "↑ {input} · ↓ {output}", [
            "input": UsageFormatting.tokensBig(UInt64(max(0, tokens.promptTokens))),
            "output": UsageFormatting.tokensBig(UInt64(max(0, tokens.output))),
        ])
        if let rate = tokens.cacheHitRate, rate > 0 {
            caption += " · " + L10n.t("overview_cost_cached", "{percent}% cached", ["percent": String(Int((rate * 100).rounded()))])
        }
        return caption
    }

    private var costSection: some View {
        let cost = content.cost
        return OverviewSectionCard {
            Button(action: overview.openUsage) {
                HStack(alignment: .center, spacing: 10) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(L10n.t("overview_session_cost", "Session cost"))
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(Theme.muted)
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(cost?.headline ?? "—")
                                .font(.system(size: 22, weight: .semibold, design: .rounded).monospacedDigit())
                                .foregroundStyle(Theme.ink)
                                .accessibilityIdentifier("overview-cost-value")
                            if cost?.isEstimated == true {
                                OverviewBadge(text: L10n.t("overview_cost_estimated", "Estimated"))
                            }
                            if cost?.mayUndercount == true {
                                OverviewBadge(text: L10n.t("overview_cost_partial", "Partial"), tint: .orange)
                            }
                        }
                        Text(costCaption)
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(Theme.muted)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 9.5, weight: .semibold))
                        .foregroundStyle(Theme.muted.opacity(0.75))
                        .accessibilityHidden(true)
                }
                .padding(.horizontal, 12).padding(.vertical, 10)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help([cost?.precise,
                   content.subagents.isEmpty ? nil : L10n.t("overview_cost_includes_subagents", "Includes subagents"),
                   L10n.t("overview_cost_open_usage", "Show session usage")].compactMap { $0 }.joined(separator: " · "))
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("overview-cost")
        }
    }

    // MARK: Review

    private var reviewSection: some View {
        OverviewSectionCard {
            OverviewNavigationRow(
                symbol: "doc.text.magnifyingglass",
                title: L10n.t("overview_review", "Review"),
                showsChevron: true,
                disabled: !content.hasProject,
                action: overview.openReview
            ) {
                if content.changedFiles > 0 {
                    HStack(spacing: 5) {
                        if content.additions > 0 { Text("+\(content.additions)").foregroundStyle(Theme.green) }
                        if content.deletions > 0 { Text("−\(content.deletions)").foregroundStyle(Theme.red) }
                        OverviewCountPill(count: content.changedFiles)
                    }
                    .font(.system(size: 11, design: .monospaced))
                } else {
                    Text(L10n.t("overview_review_clean", "No changes"))
                        .font(.system(size: 11))
                        .foregroundStyle(Theme.muted)
                }
            }
            .padding(4)
            .accessibilityIdentifier("overview-review")
        }
    }

    // MARK: Pull requests

    private var pullRequestsSection: some View {
        let prs = overview.prSnapshot?.pullRequests ?? []
        return OverviewSectionCard {
            HStack(spacing: 6) {
                OverviewSectionTitle(text: L10n.t("overview_pull_requests", "Pull Requests"))
                if !prs.isEmpty { OverviewCountPill(count: prs.count) }
                Spacer(minLength: 4)
                if overview.prSnapshot?.repository != nil {
                    IconButton(icon: "arrow.up.forward", help: L10n.t("overview_open_on_github", "Open on GitHub"), size: 22) {
                        overview.openRepositoryPulls()
                    }
                }
                if overview.loadingPRs {
                    ProgressView().controlSize(.mini).frame(width: 22, height: 22)
                } else if content.hasProject {
                    IconButton(icon: "arrow.clockwise", help: L10n.t("overview_refresh_prs", "Refresh pull requests"), size: 22) {
                        overview.loadPullRequests(force: true)
                    }
                }
            }
            .padding(.leading, 12).padding(.trailing, 6).padding(.top, 8).padding(.bottom, 4)

            if !content.hasProject {
                OverviewCaption(text: L10n.t("overview_pr_no_project", "Open a project to see pull requests."))
            } else if overview.loadingPRs && overview.prSnapshot == nil {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.mini)
                    Text(L10n.t("overview_pr_loading", "Checking pull requests…"))
                        .font(.system(size: 12)).foregroundStyle(Theme.muted)
                }
                .padding(.horizontal, 12).padding(.top, 2).padding(.bottom, 10)
            } else if !prs.isEmpty {
                VStack(spacing: 2) {
                    ForEach(prs) { pr in
                        PullRequestRowView(
                            pr: pr,
                            isExpanded: expandedPRs.contains(pr.number),
                            onToggle: {
                                FoldMotion.toggle {
                                    if expandedPRs.remove(pr.number) == nil { expandedPRs.insert(pr.number) }
                                }
                            },
                            onOpen: { overview.openPullRequest(pr) },
                            onOpenInSideBrowser: { overview.openPullRequestInSideBrowser(pr) },
                            onReview: { overview.askToReviewPullRequest(pr) },
                            onCopyLink: { overview.copyPullRequestURL(pr) }
                        )
                    }
                }
                .padding(.horizontal, 4).padding(.bottom, 4)
            } else if let note = overview.prSnapshot?.note {
                VStack(alignment: .leading, spacing: 8) {
                    Text(note.message)
                        .font(.system(size: 12)).foregroundStyle(Theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                    if overview.prSnapshot?.repository != nil {
                        Button(L10n.t("overview_open_on_github", "Open on GitHub")) {
                            overview.openRepositoryPulls()
                        }
                        .buttonStyle(OverviewActionButtonStyle())
                    }
                }
                .padding(.horizontal, 12).padding(.top, 2).padding(.bottom, 10)
            } else if overview.prSnapshot?.repository == nil {
                OverviewCaption(text: L10n.t("overview_pr_no_remote", "No GitHub remote detected."))
            } else {
                OverviewCaption(text: L10n.t("overview_pr_empty", "No open pull requests."))
            }
        }
        .accessibilityIdentifier("overview-pull-requests")
    }

    // MARK: A2A agent teams

    private var teamsSection: some View {
        OverviewSectionCard {
            HStack(spacing: 6) {
                OverviewSectionTitle(text: "A2A Agent Team")
                OverviewCountPill(count: content.teams.count, accented: true)
                Spacer(minLength: 4)
            }
            .padding(.horizontal, 12).padding(.top, 8).padding(.bottom, 4)

            VStack(alignment: .leading, spacing: 8) {
                ForEach(content.teams) { team in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 6) {
                            Image(systemName: "network").font(.system(size: 11)).foregroundStyle(Theme.accent)
                            Text(team.name).font(.system(size: 12.5, weight: .semibold)).lineLimit(1)
                            Spacer()
                            Text("\(team.members.count) agents").font(.system(size: 11)).foregroundStyle(Theme.muted)
                        }
                        if !team.goal.isEmpty {
                            Text(team.goal).font(.system(size: 11.5)).foregroundStyle(Theme.muted).lineLimit(2)
                        }
                        ForEach(team.members) { member in
                            HStack(spacing: 6) {
                                Circle()
                                    .fill(member.status == "working" ? Theme.accent : member.status == "completed" ? Theme.green : Theme.muted.opacity(0.6))
                                    .frame(width: 6, height: 6)
                                Text(member.name).font(.system(size: 12, weight: .medium)).lineLimit(1)
                                Text(member.transport == "a2a-remote" ? "Remote A2A" : "Local")
                                    .font(.system(size: 10))
                                    .padding(.horizontal, 5).padding(.vertical, 1)
                                    .background(Theme.hover.opacity(0.7), in: Capsule())
                                    .foregroundStyle(Theme.muted)
                                Spacer()
                                Text(member.status.replacingOccurrences(of: "_", with: " ").capitalized)
                                    .font(.system(size: 11))
                                    .foregroundStyle(Theme.muted)
                            }
                        }
                    }
                    .padding(8)
                    .background(Theme.hover.opacity(0.35), in: RoundedRectangle(cornerRadius: 8))
                }
            }
            .padding(.horizontal, 8).padding(.bottom, 8)
        }
    }

    // MARK: Subagents

    private var subagentsSection: some View {
        let subagents = content.subagents
        let running = content.runningSubagents
        let canInteract = content.isLive && content.conversationID != nil
        return OverviewSectionCard {
            HStack(spacing: 6) {
                OverviewSectionTitle(text: L10n.t("overview_subagents", "Subagents"))
                if !subagents.isEmpty {
                    OverviewCountPill(count: subagents.count, accented: running > 0, spinning: running > 0)
                }
                Spacer(minLength: 4)
                if overview.refreshingSubagents {
                    ProgressView().controlSize(.mini).frame(width: 22, height: 22)
                } else if content.isLive {
                    IconButton(icon: "arrow.clockwise", help: L10n.t("overview_refresh_subagents", "Refresh subagents"), size: 22) {
                        Task { await overview.refreshSubagents() }
                    }
                }
                Menu {
                    Button(L10n.t("overview_manage_subagents", "Subagents…")) { store.featurePanel = .agents }
                    Button(L10n.t("overview_agent_definitions", "Agent Definitions…")) { store.featurePanel = .agentDefinitions }
                    Button(L10n.t("overview_personas", "Personas…")) { store.featurePanel = .personas }
                    Divider()
                    Button(L10n.t("overview_background_tasks", "Background Tasks…")) { store.sheet = .tasks }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Theme.muted)
                        .frame(width: 22, height: 22)
                        .contentShape(RoundedRectangle(cornerRadius: 6))
                }
                .menuStyle(.borderlessButton)
                .menuIndicator(.hidden)
                .fixedSize()
                .help(L10n.t("overview_subagent_options", "Subagent options"))
            }
            .padding(.leading, 12).padding(.trailing, 6).padding(.top, 8).padding(.bottom, 4)

            if let notice = overview.subagentNotice {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: "exclamationmark.circle").font(.system(size: 11)).foregroundStyle(Theme.red)
                    Text(notice).font(.system(size: 11.5)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 4)
                    IconButton(icon: "xmark", help: L10n.t("dismiss", "Dismiss"), size: 18) { overview.subagentNotice = nil }
                }
                .padding(.horizontal, 12).padding(.bottom, 6)
            }

            if !subagents.isEmpty {
                VStack(spacing: 2) {
                    ForEach(subagents) { agent in
                        OverviewSubagentRowView(
                            agent: agent,
                            isExpanded: content.expandedSubagents.contains(agent.id),
                            isStopping: content.stoppingSubagents.contains(agent.id),
                            isInspecting: content.inspectingSubagents.contains(agent.id),
                            isSendingMessage: overview.sendingMessageID == agent.id,
                            canInteract: canInteract,
                            onToggle: { overview.toggleSubagent(agent) },
                            onInspect: { Task { await overview.inspectSubagent(agent.id) } },
                            onOpenAnswer: { overview.openAnswer(agent.id) },
                            onCopyAnswer: { overview.copyAnswer(agent) },
                            onStop: { overview.stopSubagent(agent.id) },
                            onSendMessage: { text in await overview.sendMessage(text, to: agent) }
                        )
                    }
                }
                .padding(.horizontal, 4).padding(.bottom, 4)
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    Text(L10n.t("overview_subagents_empty", "No subagents in this task yet."))
                        .font(.system(size: 12)).foregroundStyle(Theme.muted)
                    HStack(spacing: 6) {
                        Button(L10n.t("overview_personas_short", "Personas")) { store.featurePanel = .personas }
                        Button(L10n.t("overview_agents_short", "Agents")) { store.featurePanel = .agentDefinitions }
                    }
                    .buttonStyle(OverviewActionButtonStyle())
                }
                .padding(.horizontal, 12).padding(.top, 2).padding(.bottom, 10)
            }

            if content.backgroundWork > 0 {
                Divider().overlay(Theme.line.opacity(0.3)).padding(.horizontal, 10)
                OverviewNavigationRow(
                    symbol: "checklist",
                    title: L10n.t("overview_background_work", "Background tasks"),
                    showsChevron: true,
                    action: { store.sheet = .tasks }
                ) {
                    OverviewCountPill(count: content.backgroundWork)
                }
                .padding(4)
            }
        }
        .accessibilityIdentifier("overview-subagents")
    }
}

// MARK: - Folded card

/// The Overview card folded into one line under the toolbar: the session's cost, the changes, the
/// branch's pull request, and the subagents. A click opens the card again.
struct OverviewSummaryPill: View, Equatable {
    @ObservedObject private var language = L10n.state
    let items: [OverviewSummaryItem]
    /// Not observed: the pill only tells the store what was chosen.
    let store: AppStore

    static let height: CGFloat = 30

    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.items == rhs.items }

    var body: some View {
        Button { store.features.overview.expandCard() } label: {
            HStack(spacing: 8) {
                Image(systemName: "square.grid.2x2")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(Theme.muted)
                if items.isEmpty {
                    Text(L10n.t("overview", "Overview"))
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Theme.ink)
                }
                ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                    if index > 0 {
                        Circle().fill(Theme.muted.opacity(0.5)).frame(width: 3, height: 3)
                    }
                    itemView(item)
                }
                Image(systemName: "chevron.down")
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(Theme.muted.opacity(0.75))
            }
            .padding(.horizontal, 12)
            .frame(height: Self.height)
            .fixedSize()
            .glassSurface(in: Capsule(), interactive: true)
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .help(L10n.t("overview_expand", "Show overview"))
        .accessibilityElement(children: .combine)
        .accessibilityLabel(L10n.t("overview_summary", "Overview summary"))
        .accessibilityValue(items.map(\.spoken).joined(separator: ", "))
        .accessibilityIdentifier("overview-summary")
    }

    @ViewBuilder
    private func itemView(_ item: OverviewSummaryItem) -> some View {
        switch item {
        case .cost(let text):
            Text(text)
                .font(.system(size: 12, weight: .semibold).monospacedDigit())
                .foregroundStyle(Theme.ink)
        case let .changes(additions, deletions):
            HStack(spacing: 3) {
                Text("+\(additions)").foregroundStyle(Theme.green)
                Text("−\(deletions)").foregroundStyle(Theme.red)
            }
            .font(.system(size: 11, design: .monospaced))
        case let .pullRequest(number, state):
            HStack(spacing: 3) {
                Image(systemName: state == .merged ? "arrow.triangle.merge" : "arrow.triangle.pull")
                    .font(.system(size: 10.5, weight: .semibold))
                    .foregroundStyle(PullRequestRowView.color(for: state))
                Text("#\(number)").font(.system(size: 11.5, weight: .medium).monospacedDigit()).foregroundStyle(Theme.ink)
            }
        case .pullRequests(let count):
            HStack(spacing: 3) {
                Image(systemName: "arrow.triangle.pull").font(.system(size: 10.5, weight: .semibold)).foregroundStyle(Theme.muted)
                Text("\(count)").font(.system(size: 11.5, weight: .medium).monospacedDigit()).foregroundStyle(Theme.ink)
            }
        case let .subagents(running, total):
            HStack(spacing: 4) {
                if running > 0 {
                    ProgressView().controlSize(.mini).scaleEffect(0.6).frame(width: 10, height: 10)
                    Text("\(running)").foregroundStyle(Theme.accent)
                } else {
                    Image(systemName: "person.2").font(.system(size: 10.5, weight: .medium)).foregroundStyle(Theme.muted)
                    Text("\(total)").foregroundStyle(Theme.ink)
                }
            }
            .font(.system(size: 11.5, weight: .medium).monospacedDigit())
        }
    }
}

// MARK: - Shared Overview components

/// A group of the card's rows, a shade apart from the glass around it.
private struct OverviewSectionCard<Content: View>: View {
    /// What the section shows, built by the card as it draws. A section that kept the closure
    /// instead was compared by what the closure captured, the card, and so was not drawn again
    /// when only the card's own state or the Overview model had changed: a clicked row stayed shut
    /// until something else about the task moved.
    let content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.hover.opacity(0.32), in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Theme.line.opacity(0.22), lineWidth: 0.5))
    }
}

private struct OverviewSectionTitle: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(size: 11.5, weight: .semibold))
            .foregroundStyle(Theme.muted)
            .lineLimit(1)
    }
}

private struct OverviewCaption: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(size: 12))
            .foregroundStyle(Theme.muted)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 12).padding(.top, 2).padding(.bottom, 10)
    }
}

/// A word beside the cost, such as Estimated.
private struct OverviewBadge: View {
    let text: String
    var tint: Color = Theme.muted

    var body: some View {
        Text(text)
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(tint)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(tint.opacity(0.14), in: Capsule())
            .lineLimit(1)
            .fixedSize()
    }
}

private struct OverviewCountPill: View {
    let count: Int
    var accented = false
    var spinning = false

    var body: some View {
        HStack(spacing: 4) {
            if spinning {
                ProgressView().controlSize(.mini).scaleEffect(0.6).frame(width: 8, height: 8)
            }
            Text("\(count)")
                .font(.system(size: 10.5, weight: .semibold).monospacedDigit())
        }
        .foregroundStyle(accented ? Theme.accent : Theme.muted)
        .padding(.horizontal, 6).padding(.vertical, 2)
        .background((accented ? Theme.accent.opacity(0.16) : Theme.hover.opacity(0.85)), in: Capsule())
    }
}

private struct OverviewActionButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    @State private var hovered = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 11.5, weight: .medium))
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 9).padding(.vertical, 5)
            .background(configuration.isPressed || hovered ? Theme.hover : Theme.surface, in: RoundedRectangle(cornerRadius: 7))
            .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(Theme.line.opacity(0.6), lineWidth: 0.5))
            .opacity(isEnabled ? 1 : 0.45)
            .onHover { hovered = $0 }
    }
}

private struct OverviewNavigationRow<Trailing: View>: View {
    let symbol: String
    let title: String
    var showsChevron = false
    var disabled = false
    let action: () -> Void
    @ViewBuilder let trailing: () -> Trailing
    @State private var hovered = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: 9) {
                Image(systemName: symbol)
                    .font(.system(size: 12.5, weight: .medium))
                    .foregroundStyle(Theme.muted)
                    .frame(width: 16)
                    .accessibilityHidden(true)
                Text(title)
                    .font(.system(size: 12.5, weight: .medium))
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                Spacer(minLength: 4)
                trailing()
                if showsChevron {
                    Image(systemName: "chevron.right")
                        .font(.system(size: 9.5, weight: .semibold))
                        .foregroundStyle(Theme.muted.opacity(0.75))
                        .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 8).frame(height: 30)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(hovered && !disabled ? Theme.hover.opacity(0.65) : .clear, in: RoundedRectangle(cornerRadius: 7))
            .contentShape(RoundedRectangle(cornerRadius: 7))
        }
        .buttonStyle(.plain)
        .disabled(disabled)
        .opacity(disabled ? 0.5 : 1)
        .onHover { hovered = $0 }
    }
}

// MARK: - Pull request row

private struct PullRequestRowView: View {
    @ObservedObject private var language = L10n.state
    let pr: PullRequestInfo
    let isExpanded: Bool
    let onToggle: () -> Void
    let onOpen: () -> Void
    let onOpenInSideBrowser: () -> Void
    let onReview: () -> Void
    let onCopyLink: () -> Void
    @State private var hovered = false

    private var stateSymbol: String {
        pr.state == .merged ? "arrow.triangle.merge" : "arrow.triangle.pull"
    }

    private var stateColor: Color { Self.color(for: pr.state) }

    static func color(for state: PullRequestState) -> Color {
        switch state {
        case .open: return Theme.green
        case .draft: return Theme.muted
        case .merged: return Color.purple
        case .closed: return Theme.red
        }
    }

    private var stateLabel: String {
        switch pr.state {
        case .open: return L10n.t("overview_pr_state_open", "Open")
        case .draft: return L10n.t("overview_pr_state_draft", "Draft")
        case .merged: return L10n.t("overview_pr_state_merged", "Merged")
        case .closed: return L10n.t("overview_pr_state_closed", "Closed")
        }
    }

    private var hasSecondarySummary: Bool {
        pr.isCurrentBranch || pr.checkState != .none || pr.reviewState != .none || pr.additions != nil || pr.deletions != nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button(action: onToggle) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .center, spacing: 7) {
                        Image(systemName: stateSymbol)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(stateColor)
                            .frame(width: 15)
                            .accessibilityLabel(stateLabel)
                        Text("#\(pr.number)")
                            .font(.system(size: 12, weight: .medium).monospacedDigit())
                            .foregroundStyle(Theme.muted)
                        Text(pr.title)
                            .font(.system(size: 12.5, weight: .medium))
                            .foregroundStyle(Theme.ink)
                            .lineLimit(isExpanded ? 4 : 1)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 4)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 9, weight: .semibold))
                            .foregroundStyle(Theme.muted.opacity(0.65))
                            .rotationEffect(.degrees(isExpanded ? 90 : 0))
                            .accessibilityHidden(true)
                    }

                    if hasSecondarySummary && !isExpanded {
                        HStack(spacing: 6) {
                            Color.clear.frame(width: 15, height: 1)
                            if pr.isCurrentBranch {
                                Text(L10n.t("overview_pr_current_branch", "Current"))
                                    .font(.system(size: 10, weight: .semibold))
                                    .foregroundStyle(Theme.accent)
                                    .padding(.horizontal, 5).padding(.vertical, 1)
                                    .background(Theme.accent.opacity(0.15), in: Capsule())
                            }
                            checkBadge
                            reviewBadge
                            if let add = pr.additions, let del = pr.deletions {
                                HStack(spacing: 3) {
                                    Text("+\(add)").foregroundStyle(Theme.green)
                                    Text("−\(del)").foregroundStyle(Theme.red)
                                }
                                .font(.system(size: 10.5, design: .monospaced))
                            }
                            Spacer(minLength: 0)
                        }
                    }
                }
                .padding(.horizontal, 8).padding(.vertical, 7)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(hovered || isExpanded ? Theme.hover.opacity(0.55) : .clear, in: RoundedRectangle(cornerRadius: 8))
                .contentShape(RoundedRectangle(cornerRadius: 8))
            }
            .buttonStyle(.plain)
            .onHover { hovered = $0 }
            .contextMenu {
                Button(L10n.t("overview_open_on_github", "Open on GitHub"), action: onOpen)
                Button(L10n.t("overview_pr_open_browser", "Open in Side Browser"), action: onOpenInSideBrowser)
                Button(L10n.t("overview_pr_ask_review", "Review with Crok"), action: onReview)
                Divider()
                Button(L10n.t("copy_link", "Copy Link"), action: onCopyLink)
            }

            if isExpanded {
                VStack(alignment: .leading, spacing: 8) {
                    if !pr.headBranch.isEmpty {
                        HStack(spacing: 5) {
                            Image(systemName: "arrow.triangle.branch").font(.system(size: 10)).foregroundStyle(Theme.muted)
                            Text(pr.baseBranch.isEmpty ? pr.headBranch : "\(pr.headBranch) → \(pr.baseBranch)")
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(Theme.muted)
                                .lineLimit(1).truncationMode(.middle)
                        }
                    }

                    HStack(spacing: 8) {
                        Text(stateLabel)
                            .font(.system(size: 10.5, weight: .semibold))
                            .foregroundStyle(stateColor)
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(stateColor.opacity(0.14), in: Capsule())
                        if !pr.author.isEmpty {
                            Text("@\(pr.author)").font(.system(size: 11)).foregroundStyle(Theme.muted)
                        }
                        if let files = pr.changedFiles {
                            Text(L10n.t("overview_pr_files_count", "%d files", count: files))
                                .font(.system(size: 11)).foregroundStyle(Theme.muted)
                        }
                        if let add = pr.additions, let del = pr.deletions {
                            HStack(spacing: 3) {
                                Text("+\(add)").foregroundStyle(Theme.green)
                                Text("−\(del)").foregroundStyle(Theme.red)
                            }
                            .font(.system(size: 11, design: .monospaced))
                        }
                    }

                    if pr.checkState != .none || pr.reviewState != .none {
                        HStack(spacing: 10) {
                            checkBadge
                            reviewBadge
                        }
                    }

                    HStack(spacing: 6) {
                        Button(L10n.t("open", "Open"), action: onOpen)
                        Button(L10n.t("browser", "Browser"), action: onOpenInSideBrowser)
                        Button(L10n.t("overview_review", "Review"), action: onReview)
                        Spacer(minLength: 0)
                        IconButton(icon: "doc.on.doc", help: L10n.t("copy_link", "Copy Link"), size: 22, action: onCopyLink)
                    }
                    .buttonStyle(OverviewActionButtonStyle())
                }
                .padding(.leading, 22).padding(.trailing, 8).padding(.top, 4).padding(.bottom, 8)
            }
        }
    }

    @ViewBuilder
    private var checkBadge: some View {
        switch pr.checkState {
        case .passing:
            HStack(spacing: 3) {
                Image(systemName: "checkmark.circle.fill").font(.system(size: 10))
                Text(L10n.t("overview_pr_checks_passing", "Checks passing"))
            }
            .font(.system(size: 10.5))
            .foregroundStyle(Theme.green)
        case .failing:
            HStack(spacing: 3) {
                Image(systemName: "xmark.circle.fill").font(.system(size: 10))
                Text(L10n.t("overview_pr_checks_failing", "Checks failing"))
            }
            .font(.system(size: 10.5))
            .foregroundStyle(Theme.red)
        case .pending:
            HStack(spacing: 3) {
                Image(systemName: "clock.fill").font(.system(size: 10))
                Text(L10n.t("overview_pr_checks_pending", "Checks pending"))
            }
            .font(.system(size: 10.5))
            .foregroundStyle(.orange)
        case .none:
            EmptyView()
        }
    }

    @ViewBuilder
    private var reviewBadge: some View {
        switch pr.reviewState {
        case .approved:
            Text(L10n.t("overview_pr_approved", "Approved"))
                .font(.system(size: 10.5, weight: .medium))
                .foregroundStyle(Theme.green)
        case .changesRequested:
            Text(L10n.t("overview_pr_changes_requested", "Changes requested"))
                .font(.system(size: 10.5, weight: .medium))
                .foregroundStyle(.orange)
        case .reviewRequired:
            Text(L10n.t("overview_pr_review_required", "Review required"))
                .font(.system(size: 10.5))
                .foregroundStyle(Theme.muted)
        case .none:
            EmptyView()
        }
    }
}

// MARK: - Subagent row

private struct OverviewSubagentRowView: View {
    @ObservedObject private var language = L10n.state
    let agent: SubagentState
    let isExpanded: Bool
    let isStopping: Bool
    let isInspecting: Bool
    let isSendingMessage: Bool
    let canInteract: Bool
    let onToggle: () -> Void
    let onInspect: () -> Void
    let onOpenAnswer: () -> Void
    let onCopyAnswer: () -> Void
    let onStop: () -> Void
    let onSendMessage: (String) async -> Bool

    @State private var hovered = false
    @State private var messageDraft = ""

    /// The most of the card an answer takes before it scrolls.
    static let answerHeight: CGFloat = 300

    private var effectiveStatus: String {
        isStopping && agent.isRunning ? "stopping" : agent.status
    }

    private var isRunning: Bool { OverviewPanelModel.isRunningStatus(effectiveStatus) }

    private var statusColor: Color {
        switch effectiveStatus {
        case "running", "initializing": return Theme.accent
        case "completed", "done": return Theme.green
        case "failed": return Theme.red
        case "stopping": return .orange
        default: return Theme.muted
        }
    }

    private var metricsLine: String {
        var parts = [effectiveStatus.replacingOccurrences(of: "_", with: " ").capitalized]
        if agent.turns > 0 {
            parts.append(L10n.t("overview_subagent_turns", "%d turns", count: agent.turns))
        }
        if agent.toolCalls > 0 {
            parts.append(L10n.t("overview_subagent_tools", "%d tools", count: agent.toolCalls))
        }
        if agent.tokensUsed > 0 {
            parts.append(SessionFormat.tokens(agent.tokensUsed))
        }
        return parts.joined(separator: " · ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center, spacing: 6) {
                Button(action: onToggle) {
                    HStack(alignment: .center, spacing: 8) {
                        statusIndicator.frame(width: 15, height: 15)
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(agent.title)
                                    .font(.system(size: 12.5, weight: .medium))
                                    .foregroundStyle(Theme.ink)
                                    .lineLimit(isExpanded ? 3 : 1)
                                    .multilineTextAlignment(.leading)
                                if !agent.agentType.isEmpty {
                                    Text(AgentCatalog.displayName(agent.agentType))
                                        .font(.system(size: 10, weight: .medium))
                                        .foregroundStyle(Theme.muted)
                                        .padding(.horizontal, 5).padding(.vertical, 1)
                                        .background(Theme.hover.opacity(0.8), in: Capsule())
                                        .lineLimit(1)
                                }
                            }
                            Text(metricsLine)
                                .font(.system(size: 11))
                                .foregroundStyle(Theme.muted)
                                .lineLimit(1)
                        }
                        Spacer(minLength: 4)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)

                if isRunning && canInteract {
                    IconButton(icon: "stop.fill", help: L10n.t("overview_stop_subagent", "Stop subagent"), size: 22, action: onStop)
                }

                Image(systemName: "chevron.right")
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(Theme.muted.opacity(0.65))
                    .rotationEffect(.degrees(isExpanded ? 90 : 0))
                    .onTapGesture(perform: onToggle)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 8).padding(.vertical, 7)
            .background(hovered || isExpanded ? Theme.hover.opacity(0.55) : .clear, in: RoundedRectangle(cornerRadius: 8))
            .onHover { hovered = $0 }

            if isExpanded {
                VStack(alignment: .leading, spacing: 8) {
                    if let answer = agent.finalAnswer {
                        // The final answer is Markdown, drawn as the conversation draws a reply.
                        SubagentAnswerView(text: answer, maxHeight: Self.answerHeight)
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .background(Theme.input, in: RoundedRectangle(cornerRadius: 8))
                            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Theme.line.opacity(0.3), lineWidth: 0.5))
                    } else if let reason = agent.failureReason {
                        // An error or a stop reason is plain text.
                        ScrollView {
                            Text(reason)
                                .font(.system(size: 11.5, design: .monospaced))
                                .foregroundStyle(Theme.ink)
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(8)
                        }
                        .frame(maxHeight: 140)
                        .background(Theme.codeBackground, in: RoundedRectangle(cornerRadius: 8))
                    } else if isInspecting {
                        HStack(spacing: 6) {
                            ProgressView().controlSize(.mini)
                            Text(L10n.t("overview_subagent_inspecting", "Loading activity…"))
                                .font(.system(size: 11.5)).foregroundStyle(Theme.muted)
                        }
                    } else if !isRunning {
                        Text(L10n.t("overview_subagent_no_answer", "No final answer was recorded."))
                            .font(.system(size: 11.5)).foregroundStyle(Theme.muted)
                    }

                    if isRunning, canInteract, agent.address != nil {
                        HStack(spacing: 6) {
                            TextField(L10n.t("overview_subagent_message_placeholder", "Message subagent…"), text: $messageDraft)
                                .textFieldStyle(.plain)
                                .font(.system(size: 12))
                                .padding(.horizontal, 8).padding(.vertical, 5)
                                .background(Theme.input, in: RoundedRectangle(cornerRadius: 7))
                                .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(Theme.line.opacity(0.35), lineWidth: 0.5))
                                .onSubmit { submitMessage() }
                            Button { submitMessage() } label: {
                                if isSendingMessage {
                                    ProgressView().controlSize(.mini).frame(width: 14, height: 14)
                                } else {
                                    Image(systemName: "paperplane").font(.system(size: 11.5))
                                }
                            }
                            .buttonStyle(OverviewActionButtonStyle())
                            .disabled(isSendingMessage || messageDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                            .help(L10n.t("overview_send_message", "Send message"))
                        }
                    }

                    if agent.finalAnswer != nil {
                        HStack(spacing: 6) {
                            Button(L10n.t("overview_subagent_open_answer", "Read in full"), action: onOpenAnswer)
                            Button(L10n.t("overview_subagent_copy_answer", "Copy"), action: onCopyAnswer)
                            Spacer(minLength: 0)
                        }
                        .buttonStyle(OverviewActionButtonStyle())
                    } else if canInteract {
                        HStack(spacing: 6) {
                            Button(L10n.t("overview_inspect", "Inspect"), action: onInspect)
                                .disabled(isInspecting)
                            if isRunning {
                                Button(L10n.t("stop", "Stop"), action: onStop)
                            }
                            Spacer(minLength: 0)
                        }
                        .buttonStyle(OverviewActionButtonStyle())
                    }
                }
                .padding(.leading, 23).padding(.trailing, 8).padding(.top, 4).padding(.bottom, 8)
            }
        }
    }

    private var statusSymbol: String {
        switch effectiveStatus {
        case "completed", "done": return "checkmark.circle.fill"
        case "failed": return "xmark.circle.fill"
        default: return "stop.circle.fill"
        }
    }

    @ViewBuilder
    private var statusIndicator: some View {
        if isRunning {
            ProgressView().controlSize(.mini).scaleEffect(0.68)
        } else {
            Image(systemName: statusSymbol)
                .font(.system(size: 12))
                .foregroundStyle(statusColor)
        }
    }

    private func submitMessage() {
        let text = messageDraft
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        Task {
            if await onSendMessage(text) {
                messageDraft = ""
            }
        }
    }
}
