import AppKit
import SwiftUI

/// State and actions for the side panel's Overview tab: workspace shortcuts, GitHub pull requests,
/// and live subagent activity for the selected task.
@MainActor
final class OverviewPanelModel: ObservableObject {
    weak var store: AppStore?
    @Published private(set) var prSnapshot: PullRequestSnapshot?
    @Published private(set) var loadingPRs = false
    @Published private(set) var refreshingSubagents = false
    @Published private(set) var inspectingSubagentIDs: Set<String> = []
    @Published private(set) var sendingMessageID: String?
    @Published var subagentNotice: String?

    private let service: PullRequestService
    private var prTask: Task<Void, Never>?
    private var cacheKey: String?
    private var cachedProjectPath: String?

    static let cacheLifetime: TimeInterval = 45

    init(store: AppStore, service: PullRequestService = PullRequestService()) {
        self.store = store
        self.service = service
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
        }
    }

    // MARK: Subagents

    /// Orders subagents with live ones first, preserving original spawn order within each group.
    nonisolated static func orderedSubagents(_ agents: [SubagentState]) -> [SubagentState] {
        let running = agents.filter { Self.isRunningStatus($0.status) }
        let settled = agents.filter { !Self.isRunningStatus($0.status) }
        return running + settled
    }

    nonisolated static func isRunningStatus(_ status: String) -> Bool {
        status == "running" || status == "initializing"
    }

    var isLiveConversation: Bool {
        guard let store, let id = store.state.selectedConversationID else { return false }
        return store.clients[id] != nil && store.loaded.contains(id)
    }

    func refreshSubagents() async {
        guard let store, let id = store.state.selectedConversationID,
              let client = store.clients[id], store.loaded.contains(id),
              let session = store.task(id)?.sessionID else { return }
        refreshingSubagents = true
        defer { refreshingSubagents = false }
        do {
            let result = try ExtensionResponse.unwrap(try await client.request("_x.ai/subagent/list_running", params: ["sessionId": session], timeout: 20))
            guard store.state.selectedConversationID == id else { return }
            for item in result["subagents"] as? [[String: Any]] ?? [] {
                store.updateSubagent(item, id: id)
            }
        } catch {
            // Keep existing subagent state if the harness doesn't answer.
        }
    }

    func inspectSubagent(_ agentID: String) async {
        guard let store, let id = store.state.selectedConversationID,
              let client = store.clients[id], store.loaded.contains(id) else { return }
        guard !inspectingSubagentIDs.contains(agentID) else { return }
        inspectingSubagentIDs.insert(agentID)
        defer { inspectingSubagentIDs.remove(agentID) }
        do {
            let result = try ExtensionResponse.unwrap(try await client.request("_x.ai/subagent/get", params: ["subagentId": agentID, "block": false], timeout: 20))
            if let snapshot = result["snapshot"] as? [String: Any] {
                store.updateSubagent(snapshot, id: id)
            }
        } catch {
            // Ignore transient inspect errors; existing detail stays visible.
        }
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

    func openReview() {
        guard let store else { return }
        store.features.files.scope = .changes
        store.showSidePanel(.files)
    }

    func openFiles() {
        guard let store else { return }
        store.features.files.scope = .all
        store.showSidePanel(.files)
    }

    func openTerminal() { store?.openTerminal() }

    func openSideChat() {
        guard let store else { return }
        store.showSidePanel(.sideChat)
        store.features.sideChat.requestFocus()
    }

    func openBrowser() { store?.openBrowser() }
    func openPlugins() { store?.featurePanel = .plugins }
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

// MARK: - Overview panel view

/// The Overview tab in the right side panel: workspace shortcuts, GitHub pull requests,
/// and live subagent activity, styled in compact translucent cards.
struct OverviewPanelView: View {
    @ObservedObject private var language = L10n.state
    @EnvironmentObject var store: AppStore
    @EnvironmentObject var overview: OverviewPanelModel
    @EnvironmentObject var sideChat: SideChatModel
    @EnvironmentObject var browser: BrowserModel
    @EnvironmentObject var sessions: SessionFeatureModel
    @State private var expandedPRs: Set<Int> = []
    @State private var expandedSubagents: Set<String> = []

    private var changesCount: Int { store.workspace.changes.count }
    private var totalAdditions: Int { store.workspace.changes.reduce(0) { $0 + $1.additions } }
    private var totalDeletions: Int { store.workspace.changes.reduce(0) { $0 + $1.deletions } }
    private var sideChatCount: Int {
        guard let id = store.state.selectedConversationID else { return 0 }
        return sideChat.thread(id).filter { $0.role == .question }.count
    }
    private var openBrowserTabs: Int { browser.pages.filter { $0.url != nil }.count }
    private var subagents: [SubagentState] { OverviewPanelModel.orderedSubagents(store.run.subagents) }
    private var runningSubagentCount: Int { subagents.filter { OverviewPanelModel.isRunningStatus($0.status) }.count }
    private var backgroundWorkCount: Int {
        let id = store.state.selectedConversationID
        let isLive = id.map { store.clients[$0] != nil && store.loaded.contains($0) } ?? false
        guard isLive else { return 0 }
        let board = sessions.board(for: id)
        return board.workflows.count + board.background.count + board.scheduled.count
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                overviewCard
                pullRequestsCard
                if !store.run.a2aTeams.isEmpty {
                    a2aTeamsCard
                }
                subagentsCard
            }
            .padding(12)
        }
        .task(id: "\(store.project?.path ?? "")|\(store.workspace.branch)") {
            overview.loadPullRequests()
        }
        .task(id: store.state.selectedConversationID) {
            await overview.refreshSubagents()
        }
    }

    // MARK: - Overview card

    private var overviewCard: some View {
        OverviewSectionCard {
            HStack(spacing: 6) {
                Text(L10n.t("overview", "Overview"))
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Theme.muted)
                Spacer(minLength: 4)
                if store.workspace.hasRepository, !store.workspace.branch.isEmpty {
                    Button { overview.openGitGraph() } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .medium))
                            Text(store.workspace.branch).font(.system(size: 11, weight: .medium)).lineLimit(1).truncationMode(.middle)
                        }
                        .foregroundStyle(Theme.muted)
                        .padding(.horizontal, 7).padding(.vertical, 3)
                        .background(Theme.hover.opacity(0.6), in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .help(L10n.t("overview_open_git_graph", "Open Git Graph"))
                }
                IconButton(icon: "arrow.clockwise", help: L10n.t("overview_refresh", "Refresh overview"), size: 22) {
                    overview.refreshAll()
                }
            }
            .padding(.horizontal, 12).padding(.top, 10).padding(.bottom, 6)

            VStack(spacing: 1) {
                OverviewNavigationRow(
                    symbol: "doc.text.magnifyingglass",
                    title: L10n.t("overview_review", "Review"),
                    disabled: store.project == nil,
                    action: overview.openReview
                ) {
                    if changesCount > 0 {
                        HStack(spacing: 5) {
                            if totalAdditions > 0 {
                                Text("+\(totalAdditions)").foregroundStyle(Theme.green)
                            }
                            if totalDeletions > 0 {
                                Text("−\(totalDeletions)").foregroundStyle(Theme.red)
                            }
                            OverviewCountPill(count: changesCount)
                        }
                        .font(.system(size: 11, design: .monospaced))
                    }
                }

                OverviewNavigationRow(
                    symbol: "folder",
                    title: L10n.t("files", "Files"),
                    disabled: store.project == nil,
                    action: overview.openFiles
                ) { EmptyView() }

                OverviewNavigationRow(
                    symbol: "terminal",
                    title: L10n.t("terminal", "Terminal"),
                    disabled: store.project == nil,
                    action: overview.openTerminal
                ) { EmptyView() }

                OverviewNavigationRow(
                    symbol: "bubble.left.and.text.bubble.right",
                    title: L10n.t("side_chat", "Side chat"),
                    action: overview.openSideChat
                ) {
                    if sideChatCount > 0 { OverviewCountPill(count: sideChatCount) }
                }

                OverviewNavigationRow(
                    symbol: "globe",
                    title: L10n.t("browser", "Browser"),
                    action: overview.openBrowser
                ) {
                    if openBrowserTabs > 0 { OverviewCountPill(count: openBrowserTabs) }
                }

                OverviewNavigationRow(
                    symbol: "puzzlepiece.extension",
                    title: L10n.t("overview_plugins", "Plugins"),
                    showsChevron: true,
                    action: overview.openPlugins
                ) { EmptyView() }

                if !store.run.plan.isEmpty {
                    let completed = store.run.plan.filter { $0.status == "completed" }.count
                    OverviewNavigationRow(
                        symbol: "list.bullet.clipboard",
                        title: L10n.t("overview_plan", "Plan"),
                        showsChevron: true,
                        action: { store.featurePanel = .plan }
                    ) {
                        Text("\(completed)/\(store.run.plan.count)")
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(Theme.muted)
                    }
                }

                if let goal = store.run.goal, goal.status != "cleared" {
                    OverviewNavigationRow(
                        symbol: "scope",
                        title: L10n.t("overview_goal", "Goal"),
                        showsChevron: true,
                        action: { store.featurePanel = .goals }
                    ) {
                        Text(goal.status.replacingOccurrences(of: "_", with: " ").capitalized)
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(goal.isActive ? Theme.accent : Theme.muted)
                    }
                }
            }
            .padding(.horizontal, 6).padding(.bottom, 6)
        }
    }

    // MARK: - Pull Requests card

    private var pullRequestsCard: some View {
        let prs = overview.prSnapshot?.pullRequests ?? []
        return OverviewSectionCard {
            HStack(spacing: 6) {
                Text(L10n.t("overview_pull_requests", "Pull Requests"))
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Theme.muted)
                if !prs.isEmpty {
                    OverviewCountPill(count: prs.count)
                }
                Spacer(minLength: 4)
                if overview.prSnapshot?.repository != nil {
                    IconButton(icon: "arrow.up.forward", help: L10n.t("overview_open_on_github", "Open on GitHub"), size: 22) {
                        overview.openRepositoryPulls()
                    }
                }
                if overview.loadingPRs {
                    ProgressView().controlSize(.mini).frame(width: 22, height: 22)
                } else if store.project != nil {
                    IconButton(icon: "arrow.clockwise", help: L10n.t("overview_refresh_prs", "Refresh pull requests"), size: 22) {
                        overview.loadPullRequests(force: true)
                    }
                }
            }
            .padding(.horizontal, 12).padding(.top, 10).padding(.bottom, 6)

            if store.project == nil {
                overviewEmptyCaption(L10n.t("overview_pr_no_project", "Open a project to see pull requests."))
            } else if overview.loadingPRs && overview.prSnapshot == nil {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.mini)
                    Text(L10n.t("overview_pr_loading", "Checking pull requests…"))
                        .font(.system(size: 12)).foregroundStyle(Theme.muted)
                }
                .padding(.horizontal, 12).padding(.vertical, 10)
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
                .padding(.horizontal, 6).padding(.bottom, 6)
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
                .padding(.horizontal, 12).padding(.top, 2).padding(.bottom, 12)
            } else if overview.prSnapshot?.repository == nil {
                overviewEmptyCaption(L10n.t("overview_pr_no_remote", "No GitHub remote detected."))
            } else {
                overviewEmptyCaption(L10n.t("overview_pr_empty", "No open pull requests."))
            }
        }
    }

    // MARK: - A2A Agent Teams card

    private var a2aTeamsCard: some View {
        OverviewSectionCard {
            HStack(spacing: 6) {
                Text("A2A Agent Team")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Theme.muted)
                OverviewCountPill(count: store.run.a2aTeams.count, accented: true, spinning: false)
                Spacer(minLength: 4)
            }
            .padding(.horizontal, 12).padding(.top, 10).padding(.bottom, 6)

            VStack(alignment: .leading, spacing: 10) {
                ForEach(store.run.a2aTeams) { team in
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
            .padding(.horizontal, 12).padding(.bottom, 12)
        }
    }

    // MARK: - Subagents card

    private var subagentsCard: some View {
        let conversationID = store.state.selectedConversationID
        return OverviewSectionCard {
            HStack(spacing: 6) {
                Text(L10n.t("overview_subagents", "Subagents"))
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Theme.muted)
                if !subagents.isEmpty {
                    OverviewCountPill(count: subagents.count, accented: runningSubagentCount > 0, spinning: runningSubagentCount > 0)
                }
                Spacer(minLength: 4)
                if overview.refreshingSubagents {
                    ProgressView().controlSize(.mini).frame(width: 22, height: 22)
                } else if overview.isLiveConversation {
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
            .padding(.horizontal, 12).padding(.top, 10).padding(.bottom, 6)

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
                        let isExpanded = expandedSubagents.contains(agent.id)
                        let stopping = sessions.stoppingSubagents.contains(agent.id)
                        OverviewSubagentRowView(
                            agent: agent,
                            isExpanded: isExpanded,
                            isStopping: stopping,
                            isInspecting: overview.inspectingSubagentIDs.contains(agent.id),
                            isSendingMessage: overview.sendingMessageID == agent.id,
                            canInteract: overview.isLiveConversation && conversationID != nil,
                            onToggle: {
                                FoldMotion.toggle {
                                    if expandedSubagents.remove(agent.id) == nil {
                                        expandedSubagents.insert(agent.id)
                                        if overview.isLiveConversation {
                                            Task { await overview.inspectSubagent(agent.id) }
                                        }
                                    }
                                }
                            },
                            onInspect: { Task { await overview.inspectSubagent(agent.id) } },
                            onStop: { overview.stopSubagent(agent.id) },
                            onSendMessage: { text in await overview.sendMessage(text, to: agent) }
                        )
                    }
                }
                .padding(.horizontal, 6).padding(.bottom, 6)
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
                .padding(.horizontal, 12).padding(.top, 2).padding(.bottom, 12)
            }

            if backgroundWorkCount > 0 {
                Divider().overlay(Theme.line.opacity(0.3)).padding(.horizontal, 10)
                OverviewNavigationRow(
                    symbol: "checklist",
                    title: L10n.t("overview_background_work", "Background tasks"),
                    showsChevron: true,
                    action: { store.sheet = .tasks }
                ) {
                    OverviewCountPill(count: backgroundWorkCount)
                }
                .padding(.horizontal, 6).padding(.vertical, 4)
            }
        }
    }

    private func overviewEmptyCaption(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 12))
            .foregroundStyle(Theme.muted)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 12).padding(.top, 2).padding(.bottom, 12)
    }
}

// MARK: - Shared Overview components

private struct OverviewSectionCard<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface.opacity(0.65), in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.line.opacity(0.32), lineWidth: 0.5))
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

    private var stateColor: Color {
        switch pr.state {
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
    let onStop: () -> Void
    let onSendMessage: (String) async -> Bool

    @State private var hovered = false
    @State private var messageDraft = ""

    private var effectiveStatus: String {
        isStopping && OverviewPanelModel.isRunningStatus(agent.status) ? "stopping" : agent.status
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
                                    Text(agent.agentType)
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
                    if !agent.detail.isEmpty {
                        ScrollView {
                            Text(agent.detail)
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

                    if canInteract {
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

    @ViewBuilder
    private var statusIndicator: some View {
        if isRunning {
            ProgressView().controlSize(.mini).scaleEffect(0.68)
        } else {
            let symbol: String
            switch effectiveStatus {
            case "completed", "done": symbol = "checkmark.circle.fill"
            case "failed": symbol = "xmark.circle.fill"
            default: symbol = "stop.circle.fill"
            }
            Image(systemName: symbol)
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
