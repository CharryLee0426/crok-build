import AppKit
import Combine
import SwiftUI

/// The few flags the menu bar depends on. They are published apart from the store, which
/// changes many times a second while output streams, so menus are rebuilt only when they change.
@MainActor
final class MenuState: ObservableObject {
    @Published fileprivate(set) var isRunning = false
    @Published fileprivate(set) var hasProject = false
    @Published fileprivate(set) var isSyncing = false
}

/// The composer's text. Published apart from the store so a keystroke redraws the composer and
/// its command menu, not every view that observes the store (the sidebar, the transcript, the panels).
@MainActor
final class ComposerDraft: ObservableObject {
    @Published var text = ""
}

/// The sidebar's search text, published apart from the store for the same reason.
@MainActor
final class SidebarSearch: ObservableObject {
    @Published var text = ""
}

@MainActor
final class AppStore: ObservableObject {
    @Published var state = DesktopState()
    @Published var runs: [UUID: RunState] = [:]
    let composerDraft = ComposerDraft()
    let sidebarSearch = SidebarSearch()
    /// The composer's text. Reading it in a view's body needs `@EnvironmentObject var composerDraft`.
    var draft: String {
        get { composerDraft.text }
        set { if composerDraft.text != newValue { composerDraft.text = newValue } }
    }
    /// The sidebar's search text. Reading it in a view's body needs `@EnvironmentObject var sidebarSearch`.
    var search: String {
        get { sidebarSearch.text }
        set { if sidebarSearch.text != newValue { sidebarSearch.text = newValue } }
    }
    /// The command list ranked for the composer menu and the palette, kept while its inputs stand.
    var commandIndexCache: (key: CommandIndexKey, index: CommandIndex)?
    /// When the catalog was last fetched from a harness of its own, per project.
    var commandCatalogRefreshedAt: [UUID: Date] = [:]
    @Published var showSearch = false
    @Published var showInbox = false
    @Published var showSettings = false
    /// The section Settings scrolls to when it opens (`/remote`); it is cleared once shown.
    @Published var settingsFocus: SettingsFocus?
    /// Settings › Remote control: this Mac's link to the relay, signing in and out with `crok remote`.
    lazy var remoteControl = RemoteControlModel(runner: .crok(environment: RemoteControlModel.defaultEnvironment) { [weak self] in self?.binaryPath ?? "" })
    /// The remote-control bridge's link, as the task harnesses report it (`x.ai/remote/status`): the
    /// best of them, nil while no task's harness has said.
    @Published var remoteLink: RemoteBridgeStatus?
    /// Each connected task's bridge, which `remoteLink` combines.
    var remoteStatuses: [UUID: RemoteBridgeStatus] = [:]
    /// Tasks running a prompt that a phone or the web sent, by its prompt id (`remote-…`).
    var remoteTurns: [UUID: String] = [:]
    /// The person's other computers and their sessions, from the remote host (see `RemoteSessions.swift`).
    @Published var remoteComputers: [RemoteComputer] = []
    /// Sidebar › Other computers › Refresh is under way (`refreshRemoteSessions`).
    @Published var remoteRefreshing = false
    /// Activity in this Mac's sessions started from another device, keyed by local session id.
    @Published var startedHereActivity: [String: RemoteSessionActivity] = [:]
    /// Last failure or reply opened on this Mac. Pending requests stay until resolved.
    var reviewedActivity: [UUID: Date] = [:]
    /// The background harness that keeps this Mac reachable and lists the other computers.
    var remoteHost: ACPClient?
    /// The host's key among the bridges `remoteLink` combines.
    let remoteHostID = UUID()
    var remoteHostReady = false
    var remoteHostLoop: Task<Void, Never>?
    var remoteHostRetryAt: Date?
    var remoteSessionsAskedAt: Date?
    /// Sidebar › Other computers › a folder › New task: where the new task on screen starts, while
    /// the remote tasks' project is selected with no task (see `RemoteSessions.swift`).
    @Published var remoteNewTask: RemoteNewTask? {
        didSet {
            guard oldValue?.deviceID != remoteNewTask?.deviceID else { return }
            remoteStartModelID = ""; remoteStartReasoningID = ""
            if let device = remoteNewTask?.deviceID { Task { await fetchRemoteModels(deviceID: device) } }
        }
    }
    /// The model and thinking level picked for that new task, from its computer's list; empty is
    /// that computer's own choice. They go with the first prompt (`x.ai/remote/new_session`).
    @Published var remoteStartModelID = ""
    @Published var remoteStartReasoningID = ""
    /// New tasks of other computers whose first prompt is on its way there, by task: the text sent,
    /// which the viewer announces again when that computer starts the turn (see `startRemoteTurn`).
    var remoteFirstPrompts: [UUID: String] = [:]
    @Published var showRename = false
    /// The command sheet on screen, if any.
    @Published var sheet: DesktopSheet?
    /// A secondary window a command asked to open; the main window opens it.
    @Published var windowRequest: DesktopWindow?
    /// The images the viewer is showing over the window, if it is open.
    @Published var imageViewer: ImageViewerRequest?
    /// How transcript images open the viewer; one value, so rows need not redraw for a new one.
    lazy var openImageAction = OpenImageAction { [weak self] in self?.openImage($0) }
    /// `/minimal`: the conversation alone, without the sidebar, inspector, or toolbar.
    @Published var minimalMode = false
    /// What the harness reported about itself and the signed-in account.
    @Published var harnessMeta = HarnessMeta()
    lazy var features = DesktopFeatures(store: self)
    /// Check for Updates: the bundled `crok upgrade`, which updates this app and its crok together, in place.
    lazy var softwareUpdate: SoftwareUpdateModel = {
        let model = SoftwareUpdateModel()
        model.terminate = { [weak self] in self?.quitForUpdate() }
        model.runningTasks = { [weak self] in self?.runningLocalTaskCount ?? 0 }
        model.present = { [weak self] in
            self?.showSettings = false
            self?.sheet = .softwareUpdate
        }
        return model
    }()
    /// The window the conversation is in, which ⌘W leaves open and its close button only hides.
    weak var mainWindow: NSWindow? {
        didSet { if let mainWindow { mainWindowKeeper.keep(mainWindow) } }
    }
    private let mainWindowKeeper = MainWindowKeeper()
    /// The side panel beside the conversation: files, side chat, terminal, and browser.
    @Published var showInspector = false
    @Published var sidePanelTab: SidePanelTab = .files {
        didSet { defaults.set(sidePanelTab.rawValue, forKey: "sidePanelTab") }
    }
    /// The Overview card floating over the conversation's top-right corner: open, folded to a summary, or hidden.
    @Published var overviewCard: OverviewCardMode = .expanded {
        didSet { if overviewCard != oldValue { defaults.set(overviewCard.rawValue, forKey: OverviewCardMode.defaultsKey) } }
    }
    @Published var showArchived = false
    /// Recents lists every project's tasks, so it starts folded each launch.
    @Published var recentsExpanded = false
    /// Tasks whose turn finished while another task was on screen.
    @Published var unreadConversationIDs: Set<UUID> = []
    @Published var workspace = GitWorkspaceSnapshot(branch: "", changes: [])
    @Published var selectedFile: String?
    @Published var diffText = ""
    /// Most failures reach the user here, so each new banner is logged with the task it was shown over.
    /// It goes by itself after a few seconds (see `BannerRow`).
    @Published var banner: String? {
        didSet {
            if banner != nil { bannerRevision &+= 1 }
            guard let banner, banner != oldValue else { return }
            DesktopLog.info("ui.banner", session: selectedSessionID, ["text": banner])
        }
    }
    /// Counts banners shown, so the same message shown again stays its full time again.
    private(set) var bannerRevision = 0
    @Published var syncing = false
    @Published var loginLog = ""
    @Published var loginRunning = false
    /// Whether the running sign-in is saving a pasted API key rather than waiting on the browser.
    @Published private(set) var loginUsesKey = false
    /// Why the last sign-in or sign-out did not finish, in the CLI's words.
    @Published var loginFailure: String?
    /// Counts sign-outs, so Settings reads the saved accounts again.
    @Published private(set) var accountsChanged = 0
    /// The sign-in in progress or last finished, what its CLI wrote, and whether it exited with a failure.
    private var loginRun = UUID()
    private var loginOutput = ""
    private var loginFailed = false
    @Published var showCommandPalette = false
    @Published var featurePanel: FeaturePanel?
    @Published var featureRows: [FeatureRow] = []
    @Published var featureLoading = false
    @Published var featureError: String? {
        didSet {
            guard let featureError, featureError != oldValue else { return }
            DesktopLog.warn("ui.feature_error", ["text": featureError, "panel": featurePanel.map { String(describing: $0) }])
        }
    }
    @Published var savedPlanContent: String?
    @Published var savedPlanLoading = false
    @Published var savedPlanError: String?
    @Published var advancedContent: String?
    @Published var advancedLoading = false
    @Published var advancedError: String?
    @Published var advancedTitle = "Details"
    @Published var showAdvancedPanel = false
    var advancedRequestID: UUID?
    var savedPlanRequestID: UUID?
    @Published var rewindPoints: [RewindCheckpoint] = []
    @Published var rewindPreview: RewindPreview?
    var rewindConversationID: UUID?
    var pendingRecap: (conversationID: UUID, requestID: UUID)?
    var featureRequestID: UUID?
    var featureNotificationRefresh: Task<Void, Never>?
    var auxiliaryClients: [UUID: ACPClient] = [:]
    var pendingModes: [UUID: String] = [:]
    private(set) var binaryPath: String = ""
    @Published var catalogRun = RunState()
    var catalogProjectID: UUID?
    var commandCatalogProjectID: UUID?
    private var catalogLoadingProjectID: UUID?
    private var catalogClient: ACPClient?
    private let stateFile: URL
    var stateFileDirectory: URL { stateFile.deletingLastPathComponent() }
    /// The browser's history, bookmarks, and open tabs, beside the state file.
    var browserDirectory: URL { stateFile.deletingLastPathComponent().appendingPathComponent("browser", isDirectory: true) }
    private let defaults: UserDefaults
    enum DraftLocation: Hashable {
        case conversation(UUID)
        case newTask(UUID?)
        /// A new task on another computer, in one of its folders.
        case remoteNewTask(RemoteNewTask)
    }
    var drafts: [DraftLocation: String] = [:]
    var draftLocation: DraftLocation {
        if let id = state.selectedConversationID { return .conversation(id) }
        if state.selectedProjectID == RemoteSessions.projectID, let target = remoteNewTask { return .remoteNewTask(target) }
        return .newTask(state.selectedProjectID)
    }
    var clients: [UUID: ACPClient] = [:]
    var loaded: Set<UUID> = []
    var replaying: Set<UUID> = []
    var operations: [UUID: Task<Void, Never>] = [:]
    var operationIDs: [UUID: UUID] = [:]
    var cancellationFallbacks: [UUID: Task<Void, Never>] = [:]
    var cancellationRequested: Set<UUID> = []
    var importBuffers: [UUID: [Message]] = [:]
    /// Tasks connecting in the background behind a transcript that is already on screen.
    var warming: Set<UUID> = []
    /// Tasks whose saved transcript is known to be out of date (after a rewind): the next load
    /// shows its progress and takes the harness's history as it is, even when that is empty.
    var staleTranscripts: Set<UUID> = []
    var pendingPrompts: [UUID: Message] = [:]
    private var historyClient: ACPClient?
    private var saveTask: Task<Void, Never>?
    private var saveDeadline: Date?
    /// Serializes state writes so the newest snapshot always lands last.
    private let persistence = DispatchQueue(label: "dev.chenli.crok.desktop.state", qos: .utility)
    /// Transcripts live in files of their own; see `TranscriptArchive`.
    private let archive: TranscriptArchive
    private var pendingTranscript: [UUID: [[String: Any]]] = [:]
    private var transcriptFlush: Task<Void, Never>?
    private var transcriptRevisions: [UUID: Int] = [:]
    /// Per transcript, the first message each of its latest revisions changed, oldest first (see `transcriptFirstChange`).
    private var transcriptChanges: [UUID: [(revision: Int, index: Int)]] = [:]
    let menuState = MenuState()
    private var menuStateObserver: AnyCancellable?
    private var menuStateUpdateScheduled = false
    private var loginProcess: Process?
    private let git = WorkspaceService()

    var project: Project? { projectRecord(state.selectedProjectID) }
    var conversation: Conversation? { state.selectedConversationID.flatMap(task) }
    /// Tasks on this Mac that are working now. Tasks of other computers keep working there when
    /// this app quits, so only these stop at quit.
    var runningLocalTaskCount: Int {
        runs.reduce(0) { total, entry in
            guard entry.value.isRunning else { return total }
            return task(entry.key)?.remote == nil ? total + 1 : total
        }
    }
    var run: RunState {
        var catalog = catalogRun
        if commandCatalogProjectID != state.selectedProjectID { catalog.commands = []; catalog.commandsLoaded = false; catalog.availableTools = nil }
        if state.selectedProjectID == RemoteSessions.projectID {
            // Another computer's tasks choose among that computer's models, never this Mac's: a new
            // task there lists the ones its computer published (`x.ai/remote/models`).
            catalog.models = []; catalog.modelID = ""; catalog.reasoningOptions = []; catalog.reasoningID = ""
            if state.selectedConversationID == nil, let target = remoteNewTask {
                catalog.models = state.remoteModelCatalogs[target.deviceID] ?? []
                catalog.modelID = remoteStartModelID
                catalog.reasoningOptions = catalog.models.first { $0.id == remoteStartModelID }?.reasoningOptions ?? []
                catalog.reasoningID = remoteStartReasoningID
            }
        }
        guard let id = state.selectedConversationID else { return catalog }
        if let existing = runs[id], loaded.contains(id) { return existing }
        var shown = runs[id] ?? catalog
        if runs[id] == nil { shown.isConfiguring = false }
        guard let task = task(id) else { return shown }
        let saved = task.remote.map { state.remoteModelCatalogs[$0.deviceID] ?? [] } ?? catalogRun.models
        return Self.showingSavedOptions(shown, modelID: task.modelID, reasoningID: task.reasoningID, catalog: saved)
    }

    /// Until a task's harness has loaded its session, the composer shows the model and thinking
    /// level saved with the task. A harness that is connecting reports its own defaults first and
    /// restores the task's choices only after `session/load`, so its figures would flicker.
    nonisolated static func showingSavedOptions(_ run: RunState, modelID: String?, reasoningID: String?, catalog: [ModelOption]) -> RunState {
        var shown = run
        if shown.models.isEmpty { shown.models = catalog }
        guard let modelID, !modelID.isEmpty else { return shown }
        let model = shown.models.first { $0.id == modelID } ?? catalog.first { $0.id == modelID }
        if shown.modelID != modelID || shown.reasoningOptions.isEmpty {
            shown.reasoningOptions = model?.reasoningOptions ?? (shown.modelID == modelID ? shown.reasoningOptions : [])
        }
        shown.modelID = modelID
        shown.reasoningID = reasoningID ?? model?.defaultReasoningID ?? ""
        return shown
    }
    /// Tasks in a project folder: most recently updated first, or in the order the user dragged them.
    func conversations(inProject id: UUID) -> [Conversation] {
        Self.ordered(state.conversations.filter { $0.projectID == id && !$0.isArchived }, by: state.taskOrder[id.uuidString])
    }
    /// Every active task across all projects, most recently updated first.
    var recentConversations: [Conversation] { Self.newestFirst(state.conversations.filter { !$0.isArchived }) }
    var pinnedConversations: [Conversation] { Self.ordered(state.conversations.filter { $0.isPinned && !$0.isArchived }, by: state.pinnedOrder) }
    var archivedConversations: [Conversation] { Self.newestFirst(state.conversations.filter(\.isArchived)) }
    /// Search covers every project; the archive toggle chooses which tasks are searched.
    var searchResults: [Conversation] {
        Self.newestFirst(state.conversations.filter { $0.isArchived == showArchived && $0.title.localizedCaseInsensitiveContains(search) })
    }
    nonisolated static func newestFirst(_ tasks: [Conversation]) -> [Conversation] {
        tasks.sorted { $0.updatedAt == $1.updatedAt ? $0.id.uuidString < $1.id.uuidString : $0.updatedAt > $1.updatedAt }
    }
    /// Tasks in the user's order. Tasks it does not place yet, such as new ones, lead, newest first.
    nonisolated static func ordered(_ tasks: [Conversation], by order: [UUID]?) -> [Conversation] {
        guard let order, !order.isEmpty else { return newestFirst(tasks) }
        let rank = Dictionary(order.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        let placed = tasks.filter { rank[$0.id] != nil }.sorted { rank[$0.id]! < rank[$1.id]! }
        return newestFirst(tasks.filter { rank[$0.id] == nil }) + placed
    }

    // MARK: Sidebar order

    func tasks(in list: SidebarTaskList) -> [Conversation] {
        switch list {
        case .project(let id): return conversations(inProject: id)
        case .pinned: return pinnedConversations
        }
    }

    /// Whether the list follows an order the user dragged, rather than recent activity.
    func hasManualOrder(_ list: SidebarTaskList) -> Bool {
        switch list {
        case .project(let id): return !(state.taskOrder[id.uuidString] ?? []).isEmpty
        case .pinned: return !state.pinnedOrder.isEmpty
        }
    }

    /// Moves a project folder so it ends at `index` of the project list.
    func moveProject(_ id: UUID, to index: Int) {
        guard let from = state.projects.firstIndex(where: { $0.id == id }) else { return }
        let target = min(max(index, 0), state.projects.count - 1)
        guard target != from else { return }
        state.projects.insert(state.projects.remove(at: from), at: target)
        save()
    }

    /// Moves a task so it ends at `index` of the list, which from then on keeps the user's order.
    func moveTask(_ id: UUID, to index: Int, in list: SidebarTaskList) {
        var ids = tasks(in: list).map(\.id)
        guard let from = ids.firstIndex(of: id) else { return }
        let target = min(max(index, 0), ids.count - 1)
        guard target != from else { return }
        ids.insert(ids.remove(at: from), at: target)
        switch list {
        case .project(let project): state.taskOrder[project.uuidString] = ids
        case .pinned: state.pinnedOrder = ids
        }
        save()
    }

    /// Returns the list to newest first.
    func sortByRecentActivity(_ list: SidebarTaskList) {
        switch list {
        case .project(let id): state.taskOrder.removeValue(forKey: id.uuidString)
        case .pinned: state.pinnedOrder = []
        }
        save()
    }
    func isProjectExpanded(_ id: UUID) -> Bool { !state.collapsedProjectIDs.contains(id) }
    func toggleProjectExpanded(_ id: UUID) {
        if state.collapsedProjectIDs.remove(id) == nil { state.collapsedProjectIDs.insert(id) }
        save()
    }

    init(stateFile: URL = DesktopPaths.stateFile, defaults: UserDefaults = .standard, binaryPath: String? = nil) {
        self.stateFile = stateFile
        self.defaults = defaults
        archive = TranscriptArchive(stateFile: stateFile)
        ImageStore.directory = stateFile.deletingLastPathComponent().appendingPathComponent("images", isDirectory: true)
        switch Self.readState(stateFile) {
        case .success(var saved?):
            archive.load(into: &saved.conversations)
            state = saved
            // A history that was set aside still refers to its images, which this one does not know about.
            if !Self.hasUnreadableHistory(beside: stateFile) {
                ImageStore.sweep(keeping: ImageStore.referenced(by: saved.conversations))
            }
        case .success(nil): break
        case .failure(let error):
            banner = Self.setAsideUnreadableHistory(stateFile, transcripts: archive.directory, error: error)
        }
        if state.projects.isEmpty {
            var directory = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
            while directory.path != "/" {
                if FileManager.default.fileExists(atPath: directory.appendingPathComponent(".git").path) {
                    let project = Project(path: directory.path)
                    state.projects = [project]; state.selectedProjectID = project.id
                    break
                }
                directory.deleteLastPathComponent()
            }
        }
        self.binaryPath = binaryPath ?? ProcessInfo.processInfo.environment["CROK_DESKTOP_HARNESS"] ?? DesktopPaths.findHarness(in: state.projects.first?.path)
        if !state.modelCatalog.isEmpty {
            // The last catalog stands in until a harness answers, so the composer names its model at once.
            catalogRun.models = state.modelCatalog
            catalogRun.modelID = state.selectedModelID ?? ""
            updateCatalogReasoning(preferred: state.selectedReasoningID)
        }
        if state.projects.contains(where: { $0.id == state.selectedProjectID }) == false, state.selectedProjectID != RemoteSessions.projectID {
            state.selectedProjectID = state.projects.first?.id
        }
        // A new task on another computer is not kept between launches: without a task, its project gives way.
        if state.selectedProjectID == RemoteSessions.projectID, state.selectedConversationID.flatMap(task) == nil {
            state.selectedConversationID = nil
            state.selectedProjectID = state.projects.first?.id
        }
        // A tab that is gone (the Overview became a floating card) leaves the panel on Files.
        if let tab = defaults.string(forKey: "sidePanelTab").flatMap(SidePanelTab.init(rawValue:)) { sidePanelTab = tab }
        if let mode = defaults.string(forKey: OverviewCardMode.defaultsKey).flatMap(OverviewCardMode.init(rawValue:)) { overviewCard = mode }
        updateMenuState()
        menuStateObserver = objectWillChange.sink { [weak self] _ in
            MainActor.assumeIsolated {
                // The change has not landed yet; read it once the current burst is done.
                guard let self, !self.menuStateUpdateScheduled else { return }
                self.menuStateUpdateScheduled = true
                DispatchQueue.main.async { [weak self] in self?.updateMenuState() }
            }
        }
        // Only the app proper keeps a remote host; a store built for a test or a preview does not.
        if binaryPath == nil { startRemoteHost() }
    }

    private func updateMenuState() {
        menuStateUpdateScheduled = false
        let isRunning = run.isRunning, hasProject = project != nil
        if menuState.isRunning != isRunning { menuState.isRunning = isRunning }
        if menuState.hasProject != hasProject { menuState.hasProject = hasProject }
        if menuState.isSyncing != syncing { menuState.isSyncing = syncing }
    }

    /// Coalesces bursts of changes into one write, which is encoded off the main thread.
    func save() {
        let now = Date()
        // Streaming output would postpone a plain debounce indefinitely, so bound the wait.
        let deadline = saveDeadline ?? now.addingTimeInterval(5)
        saveDeadline = deadline
        let delay = max(0, min(0.25, deadline.timeIntervalSince(now)))
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            guard !Task.isCancelled, let self else { return }
            let snapshot = self.takeSnapshot()
            let archive = self.archive
            self.persistence.async { [weak self] in
                do { try Self.write(snapshot.state, archive: archive, to: snapshot.file) }
                catch {
                    let message = error.localizedDescription
                    DispatchQueue.main.async { self?.banner = "Could not save task history: \(message)" }
                }
            }
        }
    }

    /// Writes the current state before returning, after any write already queued.
    func flush() {
        let snapshot = takeSnapshot()
        do { try persistence.sync { try Self.write(snapshot.state, archive: archive, to: snapshot.file) } }
        catch { banner = "Could not save task history: \(error.localizedDescription)" }
    }

    /// The saved state, or nil when nothing was saved yet. A file that is there but cannot be read
    /// or decoded is an error, not a first launch: starting empty would overwrite it on the next
    /// save, and the launch after that would delete its transcripts as belonging to no task.
    nonisolated static func readState(_ file: URL) -> Result<DesktopState?, Error> {
        guard FileManager.default.fileExists(atPath: file.path) else { return .success(nil) }
        return Result { try JSONDecoder().decode(DesktopState.self, from: Data(contentsOf: file)) as DesktopState? }
    }

    nonisolated private static let unreadableMarker = ".unreadable-"

    /// Moves a history that cannot be read, and its transcripts, out of the way of the next save.
    /// Returns what to tell the user.
    nonisolated static func setAsideUnreadableHistory(_ file: URL, transcripts: URL, error: Error, now: Date = Date()) -> String {
        let suffix = unreadableMarker + String(Int(now.timeIntervalSince1970))
        let copy = URL(fileURLWithPath: file.path + suffix)
        let fm = FileManager.default
        let moved = (try? fm.moveItem(at: file, to: copy)) != nil
        if fm.fileExists(atPath: transcripts.path) {
            try? fm.moveItem(at: transcripts, to: URL(fileURLWithPath: transcripts.path + suffix, isDirectory: true))
        }
        DesktopLog.error("state.load_failed", ["file": file.path, "copy": moved ? copy.path : nil, "error": String(describing: error)])
        return moved
            ? "Could not read the saved task history. It was kept as \(copy.lastPathComponent) and a new history was started."
            : "Could not read the saved task history: \(error.localizedDescription)"
    }

    /// Whether a history set aside by `setAsideUnreadableHistory` is still next to the state file.
    nonisolated static func hasUnreadableHistory(beside file: URL) -> Bool {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: file.deletingLastPathComponent().path)) ?? []
        return names.contains { $0.hasPrefix(file.lastPathComponent + unreadableMarker) }
    }

    private func takeSnapshot() -> (state: DesktopState, file: URL) {
        saveTask?.cancel(); saveTask = nil; saveDeadline = nil
        return (state, stateFile)
    }

    nonisolated private static func write(_ state: DesktopState, archive: TranscriptArchive, to file: URL) throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        // Transcripts first: the state file never lists a task whose messages were not written.
        try archive.save(state.conversations)
        var tasks = state
        for index in tasks.conversations.indices { tasks.conversations[index].messages = [] }
        let encoder = JSONEncoder(); encoder.outputFormatting = [.sortedKeys]
        try encoder.encode(tasks).write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }

    func addProject() {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true; panel.canChooseFiles = false
        panel.prompt = "Open project"; panel.message = "Choose the folder Crok will work in."
        guard panel.runModal() == .OK, let url = panel.url else { return }
        let path = url.resolvingSymlinksInPath().path
        let project = state.projects.first(where: { $0.path == path }) ?? Project(path: path)
        if !state.projects.contains(where: { $0.id == project.id }) { state.projects.append(project) }
        selectProject(project.id)
    }

    /// Asks before a project leaves the app. The app shows an alert; tests answer directly.
    var confirmRemoveProject: (_ project: Project, _ taskCount: Int, _ completion: @escaping (Bool) -> Void) -> Void = { project, taskCount, completion in
        AppStore.presentRemoveProjectAlert(project: project, taskCount: taskCount, completion: completion)
    }

    func requestRemoveProject(_ id: UUID) {
        guard let project = state.projects.first(where: { $0.id == id }) else { return }
        confirmRemoveProject(project, state.conversations.filter { $0.projectID == id }.count) { [weak self] confirmed in
            if confirmed { self?.removeProject(id) }
        }
    }

    /// Takes a project and its tasks out of the app. Its folder is not touched, and its tasks'
    /// sessions stay in the harness without a tombstone: opening the project again and importing
    /// its harness tasks brings them back.
    func removeProject(_ id: UUID) {
        guard let index = state.projects.firstIndex(where: { $0.id == id }) else { return }
        let project = state.projects[index]
        let tasks = state.conversations.filter { $0.projectID == id }.map(\.id)
        guard !tasks.contains(where: { runs[$0]?.isRunning == true || runs[$0]?.isConfiguring == true }) else {
            banner = "Stop the tasks working in \(project.name) before removing it"; return
        }
        for task in tasks { forgetTask(task) }
        state.conversations.removeAll { $0.projectID == id }
        state.projects.remove(at: index)
        state.collapsedProjectIDs.remove(id)
        state.taskOrder.removeValue(forKey: id.uuidString)
        state.pinnedOrder.removeAll(where: tasks.contains)
        drafts.removeValue(forKey: .newTask(id))
        features.terminals.close(project)
        if state.selectedProjectID == id {
            // The folder that took its place in the list, or the one before it.
            state.selectedProjectID = (state.projects.indices.contains(index) ? state.projects[index] : state.projects.last)?.id
            state.selectedConversationID = nil
            draft = drafts[draftLocation] ?? ""; selectedFile = nil; diffText = ""
            workspace = GitWorkspaceSnapshot(branch: "", changes: [])
            Task { await refreshWorkspace() }
        }
        save()
    }

    static func presentRemoveProjectAlert(project: Project, taskCount: Int, completion: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "Remove “\(project.name)” from Crok Desktop?"
        let kept = "The folder and its files are not touched."
        alert.informativeText = taskCount == 0 ? kept
            : "Its \(taskCount == 1 ? "task leaves" : "\(taskCount) tasks leave") the sidebar with it. \(kept) The tasks' sessions stay in the harness: open the project again and import its harness tasks to bring them back."
        alert.addButton(withTitle: "Remove").hasDestructiveAction = true
        alert.addButton(withTitle: "Cancel")
        if let window = NSApp.keyWindow ?? NSApp.mainWindow {
            alert.beginSheetModal(for: window) { response in completion(response == .alertFirstButtonReturn) }
        } else {
            completion(alert.runModal() == .alertFirstButtonReturn)
        }
    }

    func selectProject(_ id: UUID) {
        drafts[draftLocation] = draft
        remoteNewTask = nil
        state.selectedProjectID = id; state.selectedConversationID = nil
        draft = drafts[draftLocation] ?? ""; search = ""; showArchived = false; selectedFile = nil; diffText = ""
        workspace = GitWorkspaceSnapshot(branch: "", changes: [])
        save(); Task { await refreshWorkspace() }
    }

    func selectConversation(_ task: Conversation) {
        drafts[draftLocation] = draft
        if state.selectedProjectID != task.projectID {
            workspace = GitWorkspaceSnapshot(branch: "", changes: [])
            selectedFile = nil; diffText = ""
        }
        // Remote tasks share one project here; another task may be in another repository on that computer.
        if task.remote != nil, state.selectedConversationID != task.id {
            workspace = GitWorkspaceSnapshot(branch: "", changes: [])
            selectedFile = nil; diffText = ""
        }
        state.selectedConversationID = task.id; state.selectedProjectID = task.projectID
        remoteNewTask = nil
        unreadConversationIDs.remove(task.id)
        features.tokens.restore(conversationID: task.id)
        reviewedActivity[task.id] = task.updatedAt
        if let session = task.sessionID {
            let entry = remoteEntry(sessionID: session)
            if let activity = entry?.activity ?? startedHereActivity[session] {
                reviewedActivity[task.id] = max(task.updatedAt, activity.lastActivityAt)
            }
            if let entry { applyRemoteEntry(entry, to: task.id) }
        }
        draft = drafts[draftLocation] ?? ""; save(); Task { await refreshWorkspace() }
    }

    func newTask() {
        drafts[draftLocation] = draft
        let leavingRemote = state.selectedProjectID == RemoteSessions.projectID
        if state.selectedProjectID == RemoteSessions.projectID {
            // Beside a task of another computer, a new task starts on that computer in the same folder.
            if let remote = conversation?.remote {
                remoteNewTask = RemoteNewTask(deviceID: remote.deviceID, computer: remote.computer, path: remote.cwd)
            } else if remoteNewTask == nil {
                state.selectedProjectID = state.projects.first?.id
            }
        }
        state.selectedConversationID = nil
        // A new task has no session there yet: no branch or Git Graph until its first prompt starts one.
        if leavingRemote {
            workspace = GitWorkspaceSnapshot(branch: "", changes: [])
        }
        draft = drafts[draftLocation] ?? ""; showArchived = false; save()
    }
    func renameConversation(_ id: UUID, title: String) {
        let title = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty, let i = state.conversations.firstIndex(where: { $0.id == id }) else { return }
        state.conversations[i].title = String(title.prefix(200)); save()
    }
    func togglePin(_ id: UUID) {
        guard let i = state.conversations.firstIndex(where: { $0.id == id }) else { return }
        state.conversations[i].isPinned.toggle(); save()
    }
    func archive(_ id: UUID) {
        guard runs[id]?.isRunning != true, let i = state.conversations.firstIndex(where: { $0.id == id }) else { return }
        state.conversations[i].isArchived.toggle()
        if state.selectedConversationID == id { newTask() }
        stopOperation(id, phase: "Ready"); save()
    }

    func deleteConversation(_ id: UUID) {
        guard runs[id]?.isRunning != true, runs[id]?.isConfiguring != true,
              let conversation = task(id) else { return }
        if let session = conversation.sessionID { state.deletedSessionIDs.insert(session) }
        forgetTask(id)
        state.conversations.removeAll { $0.id == id }
        if state.selectedConversationID == id {
            state.selectedConversationID = nil
            if state.selectedProjectID == RemoteSessions.projectID, remoteNewTask == nil { state.selectedProjectID = state.projects.first?.id }
            draft = drafts[draftLocation] ?? ""
        }
        // A tombstone must reach disk before a later history import can discover this session.
        flush()
    }

    /// Drops what the app holds for a task that is leaving it, apart from its record.
    private func forgetTask(_ id: UUID) {
        stopOperation(id, phase: "Ready")
        drafts.removeValue(forKey: .conversation(id))
        runs.removeValue(forKey: id)
        transcriptRevisions.removeValue(forKey: id)
        transcriptChanges.removeValue(forKey: id)
        unreadConversationIDs.remove(id)
        reviewedActivity.removeValue(forKey: id)
    }

    func prepareSessionOptions() async {
        guard let project else { return }
        // At launch the selected task was never chosen in the sidebar, so its figures are restored here.
        if let id = state.selectedConversationID { features.tokens.restore(conversationID: id) }
        if conversation != nil {
            await loadImportedConversation()
            return
        }
        // A new task on another computer: that computer's models come with its session.
        guard project.id != RemoteSessions.projectID else { return }
        guard !(catalogRun.isConfiguring && catalogLoadingProjectID == project.id),
              catalogProjectID != project.id || catalogRun.models.isEmpty else { return }
        catalogRun.isConfiguring = true
        catalogLoadingProjectID = project.id
        let client = ACPClient()
        client.onNotification = { [weak self] method, params in
            self?.features.handleGlobal(method: method.hasPrefix("_") ? String(method.dropFirst()) : method, params: params)
        }
        catalogClient?.stop(); catalogClient = client
        defer {
            client.stop()
            if catalogClient === client { catalogClient = nil; catalogLoadingProjectID = nil; catalogRun.isConfiguring = false }
        }
        do {
            try client.start(executable: binaryPath, cwd: project.path, environment: ACPClient.helperEnvironment)
            let initial = try await initialize(client)
            try await authenticate(client, initial: initial)
            let response = try await client.request("_x.ai/models/list", timeout: 60)
            if let error = response["error"] as? String { throw DesktopError.message(error) }
            if let error = response["error"] as? [String: Any] {
                throw DesktopError.message(error["message"] as? String ?? "The runtime could not load its models.")
            }
            guard let models = response["result"] as? [String: Any] else {
                throw DesktopError.message("The runtime returned an invalid model catalog.")
            }
            try Task.checkCancellation()
            guard self.project?.id == project.id else { return }
            catalogProjectID = project.id
            catalogRun.models = SessionOptions.models(models)
            rememberModelCatalog(catalogRun.models)
            let preferred = state.selectedModelID.flatMap { selected in
                catalogRun.models.first { $0.id == selected }?.id
            }
            catalogRun.modelID = preferred ?? models["currentModelId"] as? String ?? ""
            updateCatalogReasoning(preferred: state.selectedReasoningID)
            state.selectedModelID = catalogRun.modelID.isEmpty ? nil : catalogRun.modelID
            state.selectedReasoningID = catalogRun.reasoningID.isEmpty ? nil : catalogRun.reasoningID
            do {
                let commands = try ExtensionResponse.unwrap(try await client.request("_x.ai/commands/list", params: ["cwd": project.path]))
                guard self.project?.id == project.id else { return }
                catalogRun.commands = SlashCommand.parse(commands["commands"] as? [[String: Any]] ?? [])
                catalogRun.commandsLoaded = true
                catalogRun.availableTools = commands["tools"] as? [String]
                commandCatalogProjectID = project.id
                commandCatalogRefreshedAt[project.id] = Date()
            } catch { /* Model selection still works with an older harness. */ }
            save()
        } catch {
            if !(error is CancellationError), self.project?.id == project.id {
                banner = "Could not load model choices: \(error.localizedDescription)"
            }
        }
    }

    func send(displayText: String? = nil, promptText: String? = nil, requiredTool: String? = nil, bypassDesktopCommands: Bool = false) {
        let prompt = (displayText ?? draft).trimmingCharacters(in: .whitespacesAndNewlines)
        let commandDraftLocation = draftLocation
        // Attachments belong to the composer's draft; text sent from elsewhere leaves them in place.
        let pendingAttachments = displayText == nil ? features.attachments.drafts[commandDraftLocation] ?? [] : []
        if promptText == nil, !bypassDesktopCommands, let command = SlashCommand.split(prompt) {
            // Mid-turn, native panels open at once; commands that need an idle task keep the draft.
            let policy: DesktopCommands.TurnPolicy = run.isRunning ? DesktopCommands.turnPolicy(command.name, arguments: command.arguments) : .runNow
            if policy == .waitForIdle {
                banner = "Wait for the current turn to finish or stop it before running /\(command.name)."
                return
            }
            if policy == .runNow, handleDesktopCommand(command.name, arguments: command.arguments) {
                drafts.removeValue(forKey: commandDraftLocation)
                if draftLocation == commandDraftLocation, draft.trimmingCharacters(in: .whitespacesAndNewlines) == prompt { draft = "" }
                return
            }
        }
        if let command = SlashCommand.split(prompt), command.name == "goal", run.isRunning,
           ["status", "pause", "resume", "clear"].contains(command.arguments) {
            draft = ""; drafts.removeValue(forKey: commandDraftLocation)
            goalAction(command.arguments); return
        }
        if pendingAttachments.contains(where: \.isPreparing) {
            banner = "Images are still being prepared. Send again in a moment."
            return
        }
        if !prompt.isEmpty || !pendingAttachments.isEmpty, run.isRunning, let id = state.selectedConversationID,
           features.composer.enqueue(prompt, attachments: pendingAttachments, conversationID: id) {
            if displayText == nil { draft = ""; drafts.removeValue(forKey: commandDraftLocation) }
            _ = features.attachments.take(from: commandDraftLocation)
            return
        }
        guard !prompt.isEmpty || !pendingAttachments.isEmpty, let project, !run.isRunning, !run.isConfiguring else { return }
        // A new task on another computer, or one whose start there failed: the prompt starts its session there.
        if let target = remoteStartTarget {
            startRemoteTask(prompt, sending: promptText ?? prompt, target: target, attachments: pendingAttachments,
                            draftLocation: commandDraftLocation, clearsDraft: displayText == nil)
            return
        }
        if promptText == nil, !bypassDesktopCommands, let command = SlashCommand.split(prompt), run.commandsLoaded,
           !run.commands.contains(where: { $0.name == command.name || $0.aliases.contains(command.name) }) {
            banner = "Unknown command /\(command.name). Open the command menu to see commands available in this project."
            return
        }
        guard FileManager.default.isExecutableFile(atPath: binaryPath) else {
            banner = "The bundled Crok runtime is missing. Reinstall Crok Desktop to start a task."; return
        }
        let sentDraftLocation = draftLocation
        let attachments = displayText == nil ? features.attachments.take(from: sentDraftLocation) : []
        var id = state.selectedConversationID
        if id == nil {
            let title = prompt.isEmpty ? attachments.first?.name ?? "New task" : prompt
            let task = Conversation(projectID: project.id, title: String(title.prefix(64)), modelID: state.selectedModelID, reasoningID: state.selectedReasoningID)
            state.conversations.insert(task, at: 0); id = task.id; state.selectedConversationID = task.id
        }
        guard let id else { return }
        let optimisticPrompt = Message(kind: .user, text: prompt, createdAt: Date(), attachments: attachments.isEmpty ? nil : attachments.map(\.messageAttachment))
        append(optimisticPrompt, to: id)
        pendingPrompts[id] = optimisticPrompt
        // Text sent from elsewhere (a dashboard reply, a media command) leaves the draft alone.
        if displayText == nil {
            drafts.removeValue(forKey: sentDraftLocation)
            drafts.removeValue(forKey: .conversation(id))
            draft = ""
        }
        banner = nil
        let operationID = beginOperation(id, phase: "Connecting")
        runs[id]?.usesComputer = requiredTool == "computer" && task(id)?.remote == nil
        operations[id] = Task {
            defer { finishOperation(id, operationID: operationID) }
            do {
                let client = try await connect(id: id, project: project, operationID: operationID)
                try checkOperation(id, operationID: operationID)
                guard let session = task(id)?.sessionID else { throw DesktopError.message("The harness did not return a session ID.") }
                if let requiredTool, runs[id]?.availableTools?.contains(requiredTool) != true {
                    throw DesktopError.message("This runtime does not provide the \(requiredTool) tool required by \(prompt.components(separatedBy: " ").first ?? "this command").")
                }
                if promptText == nil, let command = SlashCommand.split(prompt),
                   runs[id]?.commands.contains(where: { $0.name == command.name || $0.aliases.contains(command.name) }) != true {
                    throw DesktopError.message("Command /\(command.name) is not available in this session.")
                }
                pendingPrompts.removeValue(forKey: id)
                runs[id]?.phase = "Working"
                let blocks = PromptBlocks.make(text: promptText ?? prompt, meta: promptText != nil ? ["displayText": prompt] : nil, attachments: attachments)
                let result = try await client.request("session/prompt", params: ["sessionId": session, "prompt": blocks], timeout: nil)
                try checkOperation(id, operationID: operationID)
                flushTranscript(id)
                let stopped = cancellationRequested.contains(id) || result["stopReason"] as? String == "cancelled"
                runs[id]?.phase = stopped ? "Stopped" : "Ready"
                runs[id]?.isRunning = false
                if let i = state.conversations.firstIndex(where: { $0.id == id }) { state.conversations[i].updatedAt = Date() }
                if state.selectedConversationID != id { unreadConversationIDs.insert(id) }
                save()
                features.composer.turnDidFinish(conversationID: id, stopped: stopped)
                await refreshWorkspace()
            } catch {
                guard operationIDs[id] == operationID else { return }
                let stopped = error is CancellationError || cancellationRequested.contains(id)
                let phase = runs[id]?.phase
                runs[id]?.phase = stopped ? "Stopped" : "Needs attention"
                if !stopped {
                    var context = DesktopLog.context(for: error)
                    context["phase"] = phase; context["task"] = id.uuidString; context["project"] = project.path
                    DesktopLog.error("task.failed", session: task(id)?.sessionID, context)
                    append(Message(kind: .system, text: error.localizedDescription, createdAt: Date()), to: id)
                    if SlashCommand.split(prompt) != nil { banner = error.localizedDescription }
                }
                discardConnection(id)
            }
        }
    }

    func connect(id: UUID, project: Project, operationID: UUID) async throws -> ACPClient {
        try checkOperation(id, operationID: operationID)
        if let client = clients[id], loaded.contains(id) {
            if let mode = pendingModes[id] {
                _ = try await client.request("session/set_mode", params: ["sessionId": task(id)?.sessionID ?? "", "modeId": mode])
                try checkOperation(id, operationID: operationID)
                pendingModes.removeValue(forKey: id); runs[id]?.modeID = mode
            }
            return client
        }
        // A task of another computer that has no session there yet starts it with its first prompt
        // (`startRemoteTask`); a session of this Mac's own would run here instead.
        if let remote = task(id)?.remote, task(id)?.sessionID == nil {
            throw DesktopError.message(L10n.t("remote_task_not_started", "This task has not started on {computer} yet. Send a prompt to start it.", ["computer": remote.computer]))
        }
        let client = ACPClient()
        client.onNotification = { [weak self, weak client] method, params in
            guard let self, let client, self.clients[id] === client else { return }
            self.receive(method, params: params, id: id)
        }
        client.onRequest = { [weak self, weak client] requestID, method, params in
            guard let self, let client, self.clients[id] === client else { return }
            self.handleRequest(requestID, method: method, params: params, id: id, client: client)
        }
        client.onDisconnect = { [weak self, weak client] _ in
            guard let self, let client, self.clients[id] === client else { return }
            self.loaded.remove(id)
            self.forgetRemote(id)
            self.runs[id]?.phase = "Disconnected"
            self.runs[id]?.approvals = []; self.runs[id]?.questions = []
        }
        clients[id] = client
        features.tokens.harnessDidStart(conversationID: id)
        try client.start(executable: binaryPath, cwd: project.path)
        // The host of an adopted session can answer only through the relay. Loading the
        // local file directly would show a transcript without the pending decision.
        if let local = task(id)?.sessionID, let activity = startedHereActivity[local],
           activity.isBusy, let relay = activity.relayID {
            client.localViewer = (local, relay)
        }
        let initial = try await initialize(client)
        try checkOperation(id, operationID: operationID)
        // This harness's own models are this Mac's; another computer's session brings that computer's with its load.
        if task(id)?.remote == nil, let modelState = (initial["_meta"] as? [String: Any])?["modelState"] as? [String: Any] { applyModels(modelState, id: id) }
        if let commands = (initial["_meta"] as? [String: Any])?["availableCommands"] as? [[String: Any]] {
            runs[id, default: RunState()].commands = SlashCommand.parse(commands)
        }
        if task(id)?.remote == nil && client.localViewer == nil {
            try await authenticate(client, initial: initial)
        } else {
            // A session of another computer runs its model there: no provider needs to be signed in here.
            try? await authenticate(client, initial: initial)
        }
        try checkOperation(id, operationID: operationID)
        var params: [String: Any] = ["cwd": project.path, "mcpServers": []]
        let sessionMeta = features.composer.sessionMeta()
        if !sessionMeta.isEmpty { params["_meta"] = sessionMeta }
        let result: [String: Any]
        if let session = task(id)?.sessionID {
            params["sessionId"] = session
            importBuffers[id] = []
            replaying.insert(id)
            defer { if operationIDs[id] == operationID { replaying.remove(id) } }
            result = try await client.request("session/load", params: params, timeout: 120)
            try checkOperation(id, operationID: operationID)
            if RemoteSessions.isRemote(session) || client.localViewer != nil,
               let prompt = (result["_meta"] as? [String: Any])?["x.ai/runningPromptId"] as? String,
               !prompt.isEmpty, remoteTurns[id] == nil {
                remoteTurns[id] = prompt
            }
            if let index = state.conversations.firstIndex(where: { $0.id == id }) {
                // The harness owns persisted history. Keep the visible prompt that has not been sent yet.
                pendingTranscript.removeValue(forKey: id)
                var pending = pendingPrompts[id].map { [$0] } ?? []
                // A new task's first prompt on another computer is in the history already when that computer was quick to start it.
                if let first = remoteFirstPrompts[id], (importBuffers[id] ?? []).contains(where: { $0.kind == .user && RemoteSessions.samePrompt($0.text, first) }) {
                    pending = []
                    remoteFirstPrompts.removeValue(forKey: id)
                }
                let replayed = (importBuffers[id] ?? []) + pending
                // A replay that matches the local copy keeps it, so the transcript neither re-renders nor jumps.
                // An empty replay of a task with a saved transcript is a harness that lost the session; keep the copy.
                let lost = !staleTranscripts.contains(id) && (importBuffers[id] ?? []).isEmpty && !state.conversations[index].messages.isEmpty
                staleTranscripts.remove(id)
                if !lost, !TranscriptReducer.sameContent(state.conversations[index].messages, replayed) {
                    state.conversations[index].messages = replayed
                    transcriptChanged(id, from: 0)
                }
            }
        } else {
            result = try await client.request("session/new", params: params, timeout: 120)
            try checkOperation(id, operationID: operationID)
            guard let session = result["sessionId"] as? String else { throw DesktopError.message("The harness did not return a session ID.") }
            if let i = state.conversations.firstIndex(where: { $0.id == id }) { state.conversations[i].sessionID = session }
        }
        try checkOperation(id, operationID: operationID)
        if let mode = (result["_meta"] as? [String: Any])?["x.ai/memoryMode"] as? String {
            features.extensions.memory.recordSessionMode(mode, conversationID: id)
        }
        if let models = result["models"] as? [String: Any] { applyModels(models, id: id) }
        if let modes = result["modes"] as? [String: Any] {
            runs[id, default: RunState()].modes = (modes["availableModes"] as? [[String: Any]] ?? []).compactMap {
                guard let value = $0["id"] as? String else { return nil }; return ModelOption(id: value, name: $0["name"] as? String ?? value)
            }
            runs[id]?.modeID = modes["currentModeId"] as? String ?? ""
        }
        if let options = result["configOptions"] as? [[String: Any]] { applyConfigOptions(options, id: id) }
        // Another computer's session keeps the model it has there, which may have been changed on any device since.
        let restoresChoices = task(id)?.remote == nil && client.localViewer == nil
        if let remote = task(id)?.remote { rememberRemoteModels(runs[id]?.models ?? [], deviceID: remote.deviceID) }
        if restoresChoices, let desired = task(id)?.modelID, desired != runs[id]?.modelID {
            try await updateConfig(client, id: id, key: "model", value: desired)
            try checkOperation(id, operationID: operationID)
        }
        if restoresChoices, let desired = task(id)?.reasoningID, desired != runs[id]?.reasoningID,
           runs[id]?.reasoningOptions.contains(where: { $0.id == desired }) == true {
            try await updateConfig(client, id: id, key: "reasoning_effort", value: desired)
            try checkOperation(id, operationID: operationID)
        }
        if let mode = pendingModes.removeValue(forKey: id) {
            _ = try await client.request("session/set_mode", params: ["sessionId": task(id)?.sessionID ?? "", "modeId": mode])
            try checkOperation(id, operationID: operationID)
            runs[id]?.modeID = mode
        }
        do { try await loadCommands(client, id: id, project: project) }
        catch { /* AvailableCommandsUpdate remains authoritative if pull is unsupported. */ }
        if task(id)?.remote != nil, let session = task(id)?.sessionID {
            await noteRemoteInfo(client: client, session: session, conversationID: id)
        }
        loaded.insert(id); persistSessionOptions(id); save(); return client
    }

    func initialize(_ client: ACPClient) async throws -> [String: Any] {
        let result = try await client.request("initialize", params: [
            "protocolVersion": 1,
            "clientInfo": ["name": "grok-desktop", "title": "Crok Desktop", "version": DesktopVersion.current],
            "clientCapabilities": ["fs": ["readTextFile": false, "writeTextFile": false], "terminal": false,
                                   "_meta": ["x.ai/folderTrust": ["interactive": true]]],
            "_meta": ["clientType": "grok_desktop", "clientIdentifier": "grok-desktop", "clientVersion": DesktopVersion.current, "startupHints": ["nonInteractive": false]]
        ], timeout: 60)
        if let meta = result["_meta"] as? [String: Any] { harnessMeta.initialize = meta }
        if let methods = result["authMethods"] as? [[String: Any]] { harnessMeta.authMethods = methods }
        return result
    }

    func authenticate(_ client: ACPClient, initial: [String: Any]) async throws {
        let methods = initial["authMethods"] as? [[String: Any]] ?? []
        let preferred = (initial["_meta"] as? [String: Any])?["defaultAuthMethodId"] as? String
        let offered = Set(methods.compactMap { $0["id"] as? String })
        // `xai.api_key` is the harness's provider-credential method (OpenRouter, OpenAI Codex, DeepSeek, Meta Model API, GLM Coding Plan, Anthropic).
        let supported = ["xai.api_key"]
        let method = ([preferred].compactMap { $0 } + supported).first { supported.contains($0) && offered.contains($0) }
        guard let method else {
            throw DesktopError.message("No model provider is signed in. Open Settings and connect one under Accounts (OpenAI Codex, OpenRouter, DeepSeek, the Meta Model API, a GLM Coding Plan, or the Claude API), then try again.")
        }
        let result = try await client.request("authenticate", params: ["methodId": method, "_meta": ["headless": true]], timeout: 60)
        if let meta = result["_meta"] as? [String: Any], !meta.isEmpty { harnessMeta.authenticate = meta }
    }

    private func receive(_ method: String, params: [String: Any], id: UUID) {
        let method = method.hasPrefix("_") ? String(method.dropFirst()) : method
        let index = state.conversations.firstIndex { $0.id == id }
        if let session = params["sessionId"] as? String, let index, let expected = state.conversations[index].sessionID, session != expected { return }
        if receiveRemote(method, params: params, id: id) { return }
        if receiveFeatureNotification(method, params: params, id: id) { return }
        if method == "x.ai/models/update" {
            // This Mac's catalog changed; another computer's session lists that computer's models.
            guard task(id)?.remote == nil else { return }
            runs[id, default: RunState()].models = SessionOptions.models(params)
            rememberModelCatalog(runs[id]?.models ?? [])
            return
        }
        guard method == "session/update", let update = params["update"] as? [String: Any] else { return }
        let kind = update["sessionUpdate"] as? String ?? ""
        if kind == "available_commands_update" {
            runs[id, default: RunState()].commands = SlashCommand.parse(update["availableCommands"] as? [[String: Any]] ?? [])
            runs[id]?.commandsLoaded = true
            runs[id]?.availableTools = (update["_meta"] as? [String: Any])?["tools"] as? [String]
            return
        }
        if kind == "config_option_update", let options = update["configOptions"] as? [[String: Any]] {
            applyConfigOptions(options, id: id)
            if loaded.contains(id) { persistSessionOptions(id) }
        }
        if kind == "current_mode_update" { runs[id]?.modeID = update["currentModeId"] as? String ?? "" }
        if kind == "plan" {
            runs[id, default: RunState()].plan = (update["entries"] as? [[String: Any]] ?? []).enumerated().map {
                PlanEntry(id: $0.offset, content: $0.element["content"] as? String ?? "", status: $0.element["status"] as? String ?? "pending")
            }
        }
        // Recomputed: a feature notification above can add tasks.
        guard let i = state.conversations.firstIndex(where: { $0.id == id }) else { return }
        if kind == "session_info_update", let title = update["title"] as? String, !title.isEmpty { state.conversations[i].title = title }
        // Commit authoritative replay only once session/load succeeds; failed loads keep the local copy.
        if replaying.contains(id) {
            TranscriptReducer.apply(update, to: &importBuffers[id, default: []])
            return
        }
        if importing.contains(id) { return }
        // The user message is optimistically inserted when sending.
        if kind == "user_message_chunk", !replaying.contains(id) { return }
        enqueueTranscriptUpdate(update, id: id)
    }

    /// Routes a session update into either the replay buffer (`session/load`) or the coalesced live
    /// transcript queue, ensuring live and replayed updates (including `a2ui_surface`) share one path.
    func enqueueTranscriptUpdate(_ update: [String: Any], id: UUID) {
        if replaying.contains(id) {
            TranscriptReducer.apply(update, to: &importBuffers[id, default: []])
            return
        }
        if importing.contains(id) { return }
        if let kind = update["sessionUpdate"] as? String, kind == "tool_call" || kind == "tool_call_update",
           (update["rawInput"] as? [String: Any])?["variant"] as? String == "Computer",
           task(id)?.remote == nil, runs[id]?.usesComputer == false {
            runs[id]?.usesComputer = true
        }
        // Chunks can arrive hundreds of times a second. Applying each one would re-render every
        // view that observes the store, so apply them in batches, at most once per frame.
        pendingTranscript[id, default: []].append(update)
        if transcriptFlush == nil {
            transcriptFlush = Task { [weak self] in
                try? await Task.sleep(nanoseconds: 33_000_000)
                guard !Task.isCancelled else { return }
                self?.flushTranscript()
            }
        }
    }

    /// Removes a dismissed inline A2UI surface card from the conversation transcript and persists.
    func removeA2UISurfaceFromTranscript(_ surfaceID: String, id: UUID) {
        flushTranscript(id)
        let key = "a2ui:\(surfaceID)"
        guard let i = state.conversations.firstIndex(where: { $0.id == id }),
              let first = state.conversations[i].messages.firstIndex(where: { $0.kind == .a2ui && $0.toolID == key }) else { return }
        state.conversations[i].messages.removeAll { $0.kind == .a2ui && $0.toolID == key }
        transcriptChanged(id, from: first)
        save()
    }

    /// Applies buffered streaming updates for one conversation, or for all of them.
    /// Anything that reads or replaces a transcript at a turn boundary flushes first.
    func flushTranscript(_ only: UUID? = nil) {
        var changed = false
        for id in only.map({ [$0] }) ?? Array(pendingTranscript.keys) {
            guard let updates = pendingTranscript.removeValue(forKey: id),
                  let i = state.conversations.firstIndex(where: { $0.id == id }) else { continue }
            // Take the transcript out of the state while applying, so appending to a long one
            // edits it in place instead of copying every message.
            var messages = state.conversations[i].messages
            state.conversations[i].messages = []
            let now = Date()
            var first = Int.max
            for update in updates {
                if let index = TranscriptReducer.apply(update, to: &messages, date: now) { first = min(first, index) }
            }
            state.conversations[i].messages = messages
            transcriptChanged(id, from: first)
            changed = true
        }
        if pendingTranscript.isEmpty { transcriptFlush?.cancel(); transcriptFlush = nil }
        if changed { save() }
    }

    /// Changes whenever the conversation's transcript does. Views compare this instead of text.
    func transcriptRevision(of id: UUID?) -> Int { id.flatMap { transcriptRevisions[$0] } ?? 0 }

    /// A transcript has a new revision, in which the messages before `index` are as they were.
    /// `Int.max` is a revision that changed no message.
    private func transcriptChanged(_ id: UUID, from index: Int) {
        let revision = transcriptRevisions[id, default: 0] + 1
        transcriptRevisions[id] = revision
        var changes = transcriptChanges[id] ?? []
        if changes.count >= Self.trackedTranscriptChanges { changes.removeFirst(changes.count - Self.trackedTranscriptChanges + 1) }
        changes.append((revision, index))
        transcriptChanges[id] = changes
    }

    /// How many revisions back `transcriptFirstChange` can answer for.
    private static let trackedTranscriptChanges = 128

    /// The first message that differs from what a transcript held at `revision`: the messages
    /// before it are as they were, so a view that showed that revision looks only from there on.
    /// A streamed update changes the end of a task of thousands of messages, and comparing all of
    /// them for every update is what such a task would otherwise cost. `Int.max` when none
    /// changed; nil when the store no longer knows that far back, and any may have.
    func transcriptFirstChange(of id: UUID?, since revision: Int) -> Int? {
        guard let id else { return nil }
        let current = transcriptRevisions[id] ?? 0
        guard revision != current else { return Int.max }
        guard revision < current, let changes = transcriptChanges[id], let oldest = changes.first, oldest.revision <= revision + 1 else { return nil }
        var first = Int.max
        for change in changes where change.revision > revision { first = min(first, change.index) }
        return first
    }

    var importing: Set<UUID> = []
    private func handleRequest(_ requestID: Any, method: String, params: [String: Any], id: UUID, client: ACPClient) {
        let method = method.hasPrefix("_") ? String(method.dropFirst()) : method
        if method == "session/request_permission" {
            let tool = params["toolCall"] as? [String: Any] ?? [:]
            let options = (params["options"] as? [[String: Any]] ?? []).compactMap { value -> PermissionOption? in
                guard let optionID = value["optionId"] as? String else { return nil }
                return PermissionOption(id: optionID, name: value["name"] as? String ?? optionID, kind: value["kind"] as? String ?? "")
            }
            let device = DeviceCall(rawInput: tool["rawInput"])
            if device?.computer == true, task(id)?.remote == nil { runs[id, default: RunState()].usesComputer = true }
            let detail: String
            if let device {
                detail = device.approvalDetail
            } else if let input = tool["rawInput"], let data = try? JSONSerialization.data(withJSONObject: input, options: [.prettyPrinted, .fragmentsAllowed, .sortedKeys]) {
                detail = String(data: data, encoding: .utf8) ?? ""
            } else if let content = tool["content"] as? [[String: Any]],
                      let block = content.first?["content"] as? [String: Any], let text = block["text"] as? String, !text.isEmpty {
                detail = text
            } else { detail = "Crok needs your permission to continue." }
            runs[id, default: RunState()].approvals.append(Approval(requestID: requestID, title: tool["title"] as? String ?? "Permission required", detail: detail, options: options, device: device,
                                                                    toolCallID: tool["toolCallId"] as? String))
        } else if method == "x.ai/folder_trust/request" {
            let kinds = (params["configKinds"] as? [String] ?? []).joined(separator: ", ")
            runs[id, default: RunState()].approvals.append(Approval(requestID: requestID, title: "Trust project configuration?",
                detail: "\(params["cwd"] as? String ?? "This project")\n\nThis folder contains \(kinds.isEmpty ? "local agent configuration" : kinds). Trust it only if you know its contents.",
                options: [PermissionOption(id: "folder:reject", name: "Skip configuration", kind: "reject_once"), PermissionOption(id: "folder:trust", name: "Trust project", kind: "allow_once")]))
        } else if method == "x.ai/exit_plan_mode" {
            runs[id, default: RunState()].approvals.append(Approval(requestID: requestID, title: "Ready to implement this plan?",
                detail: params["planContent"] as? String ?? "Crok has finished planning and is ready to make changes.",
                options: [PermissionOption(id: "plan:cancelled", name: "Keep planning", kind: "reject_once"), PermissionOption(id: "plan:approved", name: "Approve plan", kind: "allow_once")]))
        } else if method == "x.ai/ask_user_question" {
            let questions = (params["questions"] as? [[String: Any]] ?? []).compactMap(AgentQuestion.init(params:))
            runs[id, default: RunState()].questions.append(QuestionRequest(requestID: requestID, questions: questions,
                                                                           toolCallID: params["toolCallId"] as? String))
        } else {
            try? client.respondError(id: requestID, code: -32601, message: "Unsupported client method: \(method)")
        }
    }

    func approve(_ approval: Approval, option: PermissionOption) {
        guard let id = state.selectedConversationID, let client = clients[id],
              runs[id]?.approvals.contains(where: { $0.id == approval.id }) == true else { return }
        do {
            if option.id.hasPrefix("folder:") { try client.respond(id: approval.requestID, result: ["outcome": option.id == "folder:trust" ? "trust" : "reject"]) }
            else if option.id.hasPrefix("plan:") { try client.respond(id: approval.requestID, result: ["outcome": String(option.id.dropFirst(5))]) }
            else { try client.respond(id: approval.requestID, result: ["outcome": ["outcome": "selected", "optionId": option.id]]) }
            runs[id]?.approvals.removeAll { $0.id == approval.id }
        } catch { banner = error.localizedDescription }
    }

    func answer(_ request: QuestionRequest, answers: [String: [String]], notes: [String: String] = [:], cancelled: Bool = false) {
        guard let id = state.selectedConversationID, let client = clients[id],
              runs[id]?.questions.contains(where: { $0.id == request.id }) == true else { return }
        do {
            try client.respond(id: request.requestID, result: cancelled ? ["outcome": "cancelled"] : request.response(answers: answers, notes: notes))
            runs[id]?.questions.removeAll { $0.id == request.id }
        } catch { banner = error.localizedDescription }
    }

    func cancel() {
        if let id = state.selectedConversationID { cancelTurn(id) }
    }

    /// A user can switch projects while a background task drives this Mac. The companion's
    /// stop signal applies to all local computer turns regardless of which task is selected.
    func cancelComputerTurns(includingWaiting: Bool = true) {
        let owners = runs.compactMap { id, run -> UUID? in
            guard run.isRunning, run.usesComputer else { return nil }
            if !includingWaiting && (!run.approvals.isEmpty || !run.questions.isEmpty) { return nil }
            return id
        }
        for id in owners where task(id)?.remote == nil { cancelTurn(id) }
    }

    private func cancelTurn(_ id: UUID) {
        guard runs[id]?.isRunning == true else { return }
        guard let client = clients[id], loaded.contains(id), !importing.contains(id), let session = task(id)?.sessionID else {
            stopOperation(id, phase: "Stopped")
            return
        }
        cancellationRequested.insert(id)
        do {
            try client.notify("session/cancel", params: ["sessionId": session])
            for approval in runs[id]?.approvals ?? [] {
                let folder = approval.options.contains { $0.id.hasPrefix("folder:") }
                let plan = approval.options.contains { $0.id.hasPrefix("plan:") }
                try? client.respond(id: approval.requestID, result: folder ? ["outcome": "reject"] : plan ? ["outcome": "cancelled"] : ["outcome": ["outcome": "cancelled"]])
            }
            for question in runs[id]?.questions ?? [] { try? client.respond(id: question.requestID, result: ["outcome": "cancelled"]) }
            runs[id]?.approvals = []; runs[id]?.questions = []; runs[id]?.phase = "Stopping"
            // Give ACP cancellation a chance to persist the turn, then recover from an unresponsive harness.
            let operationID = operationIDs[id]
            cancellationFallbacks[id]?.cancel()
            cancellationFallbacks[id] = Task { [weak self, weak client] in
                do { try await Task.sleep(nanoseconds: 3_000_000_000) } catch { return }
                guard let self, let client, self.operationIDs[id] == operationID,
                      self.clients[id] === client, self.runs[id]?.isRunning == true else { return }
                self.stopOperation(id, phase: "Stopped")
            }
        } catch { stopOperation(id, phase: "Stopped") }
    }

    func beginOperation(_ id: UUID, phase: String) -> UUID {
        // After the adopted turn, the next operation can use this Mac's own session again.
        if clients[id]?.localViewer != nil, remoteTurns[id] == nil { discardConnection(id) }
        // A background connection is superseded; this operation connects on its own.
        if warming.remove(id) != nil {
            discardConnection(id)
            replaying.remove(id); importing.remove(id); importBuffers.removeValue(forKey: id)
        }
        flushTranscript(id)
        let operationID = UUID()
        operationIDs[id] = operationID
        cancellationFallbacks.removeValue(forKey: id)?.cancel()
        cancellationRequested.remove(id)
        runs[id, default: RunState()].isRunning = true
        runs[id]?.usesComputer = false
        runs[id]?.phase = phase
        runs[id]?.approvals = []; runs[id]?.questions = []
        return operationID
    }

    func checkOperation(_ id: UUID, operationID: UUID) throws {
        try Task.checkCancellation()
        guard operationIDs[id] == operationID else { throw CancellationError() }
    }

    func finishOperation(_ id: UUID, operationID: UUID) {
        guard operationIDs[id] == operationID else { return }
        flushTranscript(id)
        operationIDs.removeValue(forKey: id)
        operations.removeValue(forKey: id)
        cancellationFallbacks.removeValue(forKey: id)?.cancel()
        cancellationRequested.remove(id)
        runs[id]?.isRunning = false; runs[id]?.isConfiguring = false
        replaying.remove(id); importing.remove(id); warming.remove(id); importBuffers.removeValue(forKey: id); pendingPrompts.removeValue(forKey: id)
        // A viewer can receive its permission request or question while session/load is
        // still returning. It belongs to the live turn and must survive finishing the load.
        if remoteTurns[id] != nil, clients[id] != nil {
            runs[id]?.isRunning = true
            runs[id]?.phase = "Working"
        } else {
            runs[id]?.approvals = []; runs[id]?.questions = []
        }
        features.composer.operationDidEnd(conversationID: id)
    }

    func discardConnection(_ id: UUID) {
        clients.removeValue(forKey: id)?.stop()
        loaded.remove(id)
        forgetRemote(id)
        runs[id]?.approvals = []; runs[id]?.questions = []
    }

    func stopOperation(_ id: UUID, phase: String) {
        // Invalidate first: continuations from the old client must not clean up a new run.
        flushTranscript(id)
        operationIDs.removeValue(forKey: id)
        operations.removeValue(forKey: id)?.cancel()
        cancellationFallbacks.removeValue(forKey: id)?.cancel()
        cancellationRequested.remove(id)
        discardConnection(id)
        replaying.remove(id); importing.remove(id); warming.remove(id); importBuffers.removeValue(forKey: id); pendingPrompts.removeValue(forKey: id)
        runs[id]?.isRunning = false; runs[id]?.isConfiguring = false; runs[id]?.phase = phase
        features.composer.operationDidEnd(conversationID: id)
    }

    func setModel(_ model: ModelOption) {
        guard !run.isRunning, !run.isConfiguring else { return }
        guard run.models.contains(where: { $0.id == model.id }) else {
            banner = "That model is no longer available. Reload the model choices and try again."; return
        }
        if state.selectedConversationID == nil, remoteStartTarget != nil {
            // A new task on another computer: the choice goes with its first prompt.
            remoteStartModelID = model.id; remoteStartReasoningID = ""
        } else if state.selectedConversationID == nil {
            catalogRun.modelID = model.id
            state.selectedModelID = model.id
            updateCatalogReasoning(preferred: state.selectedReasoningID)
            state.selectedReasoningID = catalogRun.reasoningID.isEmpty ? nil : catalogRun.reasoningID
            save()
        } else {
            setSessionOption(key: "model", value: model.id)
        }
    }

    func setReasoning(_ option: ModelOption) {
        guard !run.isRunning, !run.isConfiguring else { return }
        guard run.reasoningOptions.contains(where: { $0.id == option.id }) else {
            banner = "That thinking level is not supported by this model."; return
        }
        if state.selectedConversationID == nil, remoteStartTarget != nil {
            remoteStartReasoningID = option.id
        } else if state.selectedConversationID == nil {
            catalogRun.reasoningID = option.id
            state.selectedReasoningID = option.id
            save()
        } else {
            setSessionOption(key: "reasoning_effort", value: option.id)
        }
    }

    func setMode(_ mode: ModelOption) {
        if state.selectedConversationID == nil { _ = ensureConversation(title: "New task") }
        setSessionOption(key: "mode", value: mode.id)
    }

    private func updateCatalogReasoning(preferred: String?) {
        let model = catalogRun.models.first { $0.id == catalogRun.modelID }
        catalogRun.reasoningOptions = model?.reasoningOptions ?? []
        catalogRun.reasoningID = preferred.flatMap { candidate in
            catalogRun.reasoningOptions.first { $0.id == candidate }?.id
        } ?? model?.defaultReasoningID ?? ""
    }

    func setSessionOption(key: String, value: String) {
        guard let id = state.selectedConversationID, let project, !run.isRunning, !run.isConfiguring else { return }
        let operationID = beginOperation(id, phase: "Updating settings")
        runs[id]?.isConfiguring = true
        banner = nil
        operations[id] = Task {
            defer { finishOperation(id, operationID: operationID) }
            do {
                let client = try await connect(id: id, project: project, operationID: operationID)
                try checkOperation(id, operationID: operationID)
                if key == "mode" {
                    guard let session = task(id)?.sessionID else { throw DesktopError.message("The task has no session.") }
                    _ = try await client.request("session/set_mode", params: ["sessionId": session, "modeId": value])
                    try checkOperation(id, operationID: operationID)
                    runs[id]?.modeID = value
                } else {
                    try await updateConfig(client, id: id, key: key, value: value)
                    try checkOperation(id, operationID: operationID)
                    persistSessionOptions(id)
                    // Another computer's model is that task's alone: this Mac's defaults and catalog stay as they were.
                    guard task(id)?.remote == nil else { runs[id]?.phase = "Ready"; save(); return }
                    state.selectedModelID = runs[id]?.modelID
                    state.selectedReasoningID = runs[id]?.reasoningID.isEmpty == false ? runs[id]?.reasoningID : nil
                    catalogProjectID = project.id
                    catalogRun.models = runs[id]?.models ?? []
                    catalogRun.modelID = runs[id]?.modelID ?? ""
                    updateCatalogReasoning(preferred: state.selectedReasoningID)
                }
                runs[id]?.phase = "Ready"; save()
            } catch {
                guard operationIDs[id] == operationID else { return }
                runs[id]?.phase = "Needs attention"
                if !(error is CancellationError) { banner = "Could not change task settings: \(error.localizedDescription)" }
                // A timeout may have applied remotely. Reconnect before the next prompt to reconcile.
                discardConnection(id)
            }
        }
    }

    func updateConfig(_ client: ACPClient, id: UUID, key: String, value: String) async throws {
        guard let session = task(id)?.sessionID else { throw DesktopError.message("The task has no session.") }
        // Another computer applies the change itself and answers through the relay.
        let result = try await client.request("session/set_config_option", params: [
            "sessionId": session, "configId": key, "value": value
        ], timeout: task(id)?.remote == nil ? 30 : 90)
        guard task(id) != nil, clients[id] === client else { throw CancellationError() }
        guard let options = result["configOptions"] as? [[String: Any]] else {
            throw DesktopError.message("The runtime did not confirm the updated task settings.")
        }
        applyConfigOptions(options, id: id)
        let confirmed = key == "model" ? runs[id]?.modelID : runs[id]?.reasoningID
        guard confirmed == value else { throw DesktopError.message("The runtime did not apply the selected setting. Try another option.") }
    }

    /// Saves the footer's figures with the task, so they are there when it is opened again.
    func saveTokenUsage(_ usage: SavedTokenUsage, for id: UUID) {
        guard let index = state.conversations.firstIndex(where: { $0.id == id }), state.conversations[index].tokenUsage != usage else { return }
        state.conversations[index].tokenUsage = usage
        save()
    }

    func persistSessionOptions(_ id: UUID) {
        guard let index = state.conversations.firstIndex(where: { $0.id == id }), let run = runs[id] else { return }
        state.conversations[index].modelID = run.modelID.isEmpty ? nil : run.modelID
        state.conversations[index].reasoningID = run.reasoningID.isEmpty ? nil : run.reasoningID
        save()
    }

    /// Keeps the newest catalog with the saved state, for the next launch. Until the catalog's own
    /// harness has answered, it also names the models now: a task's harness answers first.
    func rememberModelCatalog(_ models: [ModelOption]) {
        guard !models.isEmpty else { return }
        if catalogRun.models.isEmpty {
            catalogRun.models = models
            if catalogRun.modelID.isEmpty { catalogRun.modelID = state.selectedModelID ?? "" }
            updateCatalogReasoning(preferred: state.selectedReasoningID)
        }
        guard state.modelCatalog != models else { return }
        state.modelCatalog = models
        save()
    }

    /// A model as the composer names it: from the run on screen, else from any catalog the app
    /// has, so a model a connecting harness has not listed yet still shows its display name.
    func modelOption(_ id: String) -> ModelOption? {
        guard !id.isEmpty else { return nil }
        // Another computer's model is named from that computer's list, not from this Mac's.
        if let device = selectedRemoteDeviceID {
            return run.models.first { $0.id == id } ?? state.remoteModelCatalogs[device]?.first { $0.id == id }
        }
        return run.models.first { $0.id == id }
            ?? catalogRun.models.first { $0.id == id }
            ?? state.modelCatalog.first { $0.id == id }
    }

    func applyModels(_ models: [String: Any], id: UUID) {
        runs[id, default: RunState()].models = SessionOptions.models(models)
        if let remote = task(id)?.remote { rememberRemoteModels(runs[id]?.models ?? [], deviceID: remote.deviceID) }
        else { rememberModelCatalog(runs[id]?.models ?? []) }
        runs[id]?.modelID = models["currentModelId"] as? String ?? ""
        let selected = runs[id]?.models.first { $0.id == runs[id]?.modelID }
        runs[id]?.reasoningOptions = selected?.reasoningOptions ?? []
        runs[id]?.reasoningID = selected?.defaultReasoningID ?? ""
    }

    func applyConfigOptions(_ options: [[String: Any]], id: UUID) {
        if let model = options.first(where: { $0["id"] as? String == "model" }) {
            let catalog = runs[id]?.models ?? []
            runs[id, default: RunState()].models = SessionOptions.choices(model).map { option in
                catalog.first(where: { $0.id == option.id }) ?? option
            }
            runs[id]?.modelID = model["currentValue"] as? String ?? ""
        }
        let effort = options.first { $0["id"] as? String == "reasoning_effort" }
        runs[id, default: RunState()].reasoningOptions = effort.map(SessionOptions.choices) ?? []
        runs[id]?.reasoningID = effort?["currentValue"] as? String ?? ""
    }

    /// Imports saved harness sessions for the given projects (the selected one by default).
    func syncHistory(projects requested: [Project]? = nil) {
        let targets = requested ?? project.map { [$0] } ?? []
        guard !targets.isEmpty, !syncing else { return }
        syncing = true
        Task {
            defer { syncing = false }
            var failures: [String] = []
            for project in targets where state.projects.contains(where: { $0.id == project.id }) {
                let client = ACPClient()
                historyClient = client
                defer { client.stop(); if historyClient === client { historyClient = nil } }
                do {
                    try client.start(executable: binaryPath, cwd: project.path, environment: ACPClient.helperEnvironment)
                    let initial = try await initialize(client)
                    try await authenticate(client, initial: initial)
                    var cursor: String?
                    repeat {
                        var params: [String: Any] = ["cwd": project.path]
                        if let cursor { params["cursor"] = cursor }
                        let response = try await client.request("session/list", params: params)
                        // The project can be removed while its sessions are being listed.
                        guard state.projects.contains(where: { $0.id == project.id }) else { break }
                        for session in response["sessions"] as? [[String: Any]] ?? [] {
                            guard let sessionID = session["sessionId"] as? String,
                                  !state.deletedSessionIDs.contains(sessionID),
                                  !state.conversations.contains(where: { $0.sessionID == sessionID }) else { continue }
                            let date = HarnessSessionRow.date(session["updatedAt"] as? String) ?? Date()
                            state.conversations.append(Conversation(projectID: project.id, title: session["title"] as? String ?? "Crok task", sessionID: sessionID, updatedAt: date))
                        }
                        cursor = response["nextCursor"] as? String
                    } while cursor != nil
                } catch {
                    failures.append(targets.count > 1 ? "\(project.name): \(error.localizedDescription)" : error.localizedDescription)
                }
            }
            save()
            if !failures.isEmpty { banner = "Could not import harness tasks: " + failures.joined(separator: "; ") }
        }
    }

    func loadImportedConversation() async {
        guard let task = conversation, !loaded.contains(task.id), let project, runs[task.id]?.isRunning != true else { return }
        // A saved transcript is shown as it is; only a task with nothing to show waits for its history.
        if !task.messages.isEmpty, !staleTranscripts.contains(task.id) { await warmConnection(task.id, project: project); return }
        banner = nil
        let operationID = beginOperation(task.id, phase: "Loading history")
        importing.insert(task.id)
        importBuffers[task.id] = []
        defer { finishOperation(task.id, operationID: operationID) }
        do {
            _ = try await connect(id: task.id, project: project, operationID: operationID)
            try checkOperation(task.id, operationID: operationID)
            runs[task.id]?.phase = "Ready"; save()
        } catch {
            guard operationIDs[task.id] == operationID else { return }
            runs[task.id]?.phase = error is CancellationError ? "Stopped" : "Needs attention"
            if !(error is CancellationError) { banner = error.localizedDescription }
            discardConnection(task.id)
        }
    }

    /// Connects a task whose transcript is already on screen without holding it up: no progress
    /// row, no Stop button, and the composer stays ready. Anything that starts an operation on the
    /// task meanwhile, such as sending a prompt, takes over (see `beginOperation`). A failure is
    /// silent here; the next operation connects again and reports it.
    func warmConnection(_ id: UUID, project: Project) async {
        // Stepping through the sidebar moves on before this wakes, and cancels it.
        try? await Task.sleep(nanoseconds: 150_000_000)
        guard !Task.isCancelled, operationIDs[id] == nil, clients[id] == nil, !loaded.contains(id),
              runs[id]?.isRunning != true, task(id)?.sessionID != nil else { return }
        let operationID = UUID()
        operationIDs[id] = operationID
        warming.insert(id)
        importing.insert(id)
        importBuffers[id] = []
        defer { finishOperation(id, operationID: operationID) }
        do {
            _ = try await connect(id: id, project: project, operationID: operationID)
            try checkOperation(id, operationID: operationID)
            runs[id]?.phase = "Ready"
        } catch {
            guard operationIDs[id] == operationID else { return }
            discardConnection(id)
        }
    }

    func refreshWorkspace() async {
        // Another computer's repository is not on this Mac; its figure comes from the relay's session list.
        if let task = conversation, task.remote != nil {
            applyRemoteSessionInfo(remoteComputers)
            return
        }
        guard let project else { return }
        let snapshot = await git.inspect(path: project.path)
        guard self.project?.id == project.id else { return }
        // This runs every few seconds; publishing an unchanged snapshot would re-render the window.
        if workspace != snapshot { workspace = snapshot }
        if let file = selectedFile { await selectFile(file, showsProgress: false) }
    }
    func selectFile(_ file: String, showsProgress: Bool = true) async {
        guard let project else { return }
        if selectedFile != file { selectedFile = file }
        if showsProgress { diffText = "Loading changes…" }
        let result = await git.diff(path: project.path, file: file)
        guard selectedFile == file, self.project?.id == project.id else { return }
        if diffText != result { diffText = result }
    }
    func revealProject() { if let project { NSWorkspace.shared.open(URL(fileURLWithPath: project.path)) } }

    /// The harness session of the task on screen, which log entries about the window are filed under.
    var selectedSessionID: String? { state.selectedConversationID.flatMap(task)?.sessionID }

    /// Shows the unified log in Finder. `crok logs` reads the same file.
    /// Crok Desktop › Check for Updates…: opens the Software Update sheet and checks again.
    func checkForUpdates() {
        showSettings = false
        sheet = .softwareUpdate
        if !softwareUpdate.isBusy { Task { await softwareUpdate.check() } }
    }

    /// Asks AppKit to quit; returns only when the quit was refused or cancelled. Tests replace it.
    var terminateApp: @MainActor () -> Void = { NSApp.terminate(nil) }

    /// Quits so `crok upgrade` can update the bundle. AppKit refuses to quit while a sheet is attached
    /// to a window ("App termination blocked by modal sheet"), and Software Update is itself a sheet,
    /// so the sheets close first. Without this the helper waited forever for a quit that never came.
    func quitForUpdate() {
        showSettings = false; showCommandPalette = false; featurePanel = nil
        showAdvancedPanel = false; showRename = false; sheet = nil
        Task { @MainActor in
            let windows = { NSApp?.windows ?? [] }
            for _ in 0..<60 where windows().contains(where: { $0.attachedSheet != nil }) {
                try? await Task.sleep(nanoseconds: 50_000_000)
            }
            for window in windows() {
                if let attached = window.attachedSheet { window.endSheet(attached) }
            }
            DesktopLog.info("update.quit")
            terminateApp()
            // Still here: the quit was refused or cancelled. The helper keeps waiting for the next one.
            DesktopLog.warn("update.quit_refused")
            softwareUpdate.quitDidNotHappen()
        }
    }

    /// At launch: an update that installed after the last quit says so in a banner; one that
    /// failed opens Software Update with the reason.
    func reportLastInstall() {
        if let version = softwareUpdate.reportLastInstall() {
            banner = L10n.t("update_installed", "Crok Desktop {version} is installed.").replacingOccurrences(of: "{version}", with: version)
        }
    }

    /// `CROK_DESKTOP_UPDATE=install` runs Check for Updates and installs what it finds without a
    /// click, so a release check can drive the whole update, quit and relaunch included.
    func installUpdateIfAsked(environment: [String: String] = ProcessInfo.processInfo.environment) {
        guard environment["CROK_DESKTOP_UPDATE"] == "install", !softwareUpdate.isBusy else { return }
        checkForUpdates()
        Task {
            while softwareUpdate.phase == .checking || softwareUpdate.phase == .idle { try? await Task.sleep(nanoseconds: 100_000_000) }
            softwareUpdate.install()
        }
    }

    func revealLog() {
        DesktopLog.shared.flush()
        let file = DesktopLog.shared.file
        if FileManager.default.fileExists(atPath: file.path) { NSWorkspace.shared.activateFileViewerSelecting([file]) }
        else { banner = "Nothing has been logged yet. The log will be at \(file.path)" }
    }

    /// Opens the side panel on a tab.
    func showSidePanel(_ tab: SidePanelTab) {
        sidePanelTab = tab
        if !showInspector { withAnimation(.easeInOut(duration: 0.18)) { showInspector = true } }
        if minimalMode { minimalMode = false }
    }

    func toggleSidePanel() {
        withAnimation(.easeInOut(duration: 0.18)) { showInspector.toggle() }
    }

    /// The side panel's browser: on the page or search given, or ready for an address.
    func openBrowser(_ address: String = "") {
        showSidePanel(.browser)
        let address = address.trimmingCharacters(in: .whitespacesAndNewlines)
        if address.isEmpty { features.browser.focusAddress() } else { features.browser.open(address) }
    }

    /// Brings the main window back after its close button hid it, or out of the Dock. Returns
    /// whether it was off screen.
    @discardableResult
    func showMainWindow() -> Bool { mainWindowKeeper.show() }

    /// ⌘W closes what is in front. In the main window that is the browser's tab, while the browser
    /// shows; the window itself stays (its close button hides it). Any other window closes.
    func closeFrontmost() { closeFrontmost(NSApp.keyWindow) }

    func closeFrontmost(_ window: NSWindow?) {
        // Nothing has the keyboard once the close button has hidden the main window, and its tabs stay.
        guard let window = window ?? (mainWindow?.isVisible == true ? mainWindow : nil) else { return }
        guard window !== mainWindow else { closeBrowserTab(); return }
        // A sheet or a popover has no close button, and asking one to close only sounds the alert.
        if window.styleMask.contains(.closable) { window.performClose(nil) }
    }

    /// Closes the tab the side panel's browser is showing. Returns whether it closed one.
    @discardableResult
    func closeBrowserTab() -> Bool {
        guard showInspector, sidePanelTab == .browser else { return false }
        return features.browser.closeTab()
    }

    /// The side panel's terminal, in the selected project or the given one.
    func openTerminal(projectID: UUID? = nil) {
        if let projectID, projectID != state.selectedProjectID { selectProject(projectID) }
        guard project != nil else { banner = "Open a project to use the terminal."; return }
        showSidePanel(.terminal)
        features.terminals.requestFocus()
    }
    /// Signs in through the bundled CLI: `crok login <provider>` opens the browser, and with `apiKey`
    /// it runs `crok login <provider> --with-api-key` and hands the key over on standard input, so
    /// the key never appears in a process argument.
    func login(provider: String, apiKey: String? = nil) {
        guard !loginRunning else { return }
        loginFailure = nil
        guard FileManager.default.isExecutableFile(atPath: binaryPath) else {
            loginLog = L10n.t("accounts_runtime_missing", "The bundled Crok runtime is missing. Reinstall Crok Desktop."); loginFailure = loginLog; return
        }
        let process = Process(); process.executableURL = URL(fileURLWithPath: binaryPath)
        process.currentDirectoryURL = URL(fileURLWithPath: project?.path ?? FileManager.default.homeDirectoryForCurrentUser.path, isDirectory: true)
        process.arguments = apiKey == nil ? ["login", provider] : ["login", provider, "--with-api-key"]
        let output = Pipe(); process.standardOutput = output; process.standardError = output
        let input = apiKey.map { _ in Pipe() }
        process.standardInput = input ?? FileHandle.nullDevice
        loginLog = apiKey == nil ? "Opening browser sign-in…" : "Checking the API key…"
        loginRunning = true; loginUsesKey = apiKey != nil; loginProcess = process
        // Output can arrive after the process has ended, and a later sign-in must not receive an earlier one's.
        let run = UUID()
        loginRun = run; loginOutput = ""; loginFailed = false
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            // End of output: nothing more will come, so stop watching.
            guard !data.isEmpty else { handle.readabilityHandler = nil; return }
            guard let text = String(data: data, encoding: .utf8) else { return }
            Task { @MainActor in
                guard let self, self.loginRun == run else { return }
                self.loginOutput = String((self.loginOutput + text).suffix(12_000))
                self.loginLog = String((self.loginLog + "\n" + text).suffix(12_000))
                // The reason for a failure is often the last thing written, and may land after the exit.
                if self.loginFailed { self.loginFailure = Self.loginFailureText(self.loginOutput) }
            }
        }
        process.terminationHandler = { [weak self] process in
            Task { @MainActor in
                guard let self, self.loginRun == run else { return }
                self.loginRunning = false; self.loginProcess = nil
                if process.terminationStatus == 0 {
                    self.loginLog += "\nSigned in. You can start a task."
                    self.refreshModelsAfterLogin()
                } else {
                    // A cancelled sign-in is not a failure to explain.
                    self.loginFailed = process.terminationReason == .exit
                    if self.loginFailed { self.loginFailure = Self.loginFailureText(self.loginOutput) }
                    self.loginLog += "\nSign-in exited (\(process.terminationStatus))."
                }
            }
        }
        do { try process.run() } catch {
            output.fileHandleForReading.readabilityHandler = nil
            loginRunning = false; loginProcess = nil; loginLog = error.localizedDescription; loginFailure = loginLog
            return
        }
        if let input, let apiKey {
            let handle = input.fileHandleForWriting
            // The CLI may have exited already; a write to its closed pipe must fail, not end this app.
            _ = Darwin.fcntl(handle.fileDescriptor, F_SETNOSIGPIPE, 1)
            try? handle.write(contentsOf: Data((apiKey + "\n").utf8))
            try? handle.close()
        }
    }
    /// The CLI's reason for a failed sign-in: the last line it wrote, without the `Error:` label.
    static func loginFailureText(_ log: String) -> String {
        let line = log.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.last { !$0.isEmpty } ?? ""
        let text = line.hasPrefix("Error: ") ? String(line.dropFirst(7)) : line
        return text.isEmpty ? L10n.t("accounts_sign_in_unfinished", "Sign-in did not finish.") : text
    }
    /// Removes one saved sign-in with `crok logout <provider>`. Keys set in the environment are not touched.
    func logout(provider: String) {
        guard !loginRunning else { return }
        loginFailure = nil
        let binary = binaryPath
        Task {
            do {
                let result = try await GrokCLI.run(binary, arguments: ["logout", provider], timeout: 30)
                if result.status == 0 { refreshModelsAfterLogin() } else {
                    loginFailure = Self.loginFailureText(result.stderr.isEmpty ? result.text : result.stderr)
                }
            } catch { loginFailure = error.localizedDescription }
            accountsChanged &+= 1
        }
    }
    private func refreshModelsAfterLogin() {
        catalogProjectID = nil
        commandCatalogProjectID = nil
        catalogClient?.stop(); catalogClient = nil
        catalogRun.isConfiguring = false; catalogLoadingProjectID = nil
        for id in Array(clients.keys) where runs[id]?.isRunning != true { discardConnection(id) }
        Task { await prepareSessionOptions() }
    }
    func cancelLogin() { loginProcess?.terminate() }
    func shutdown() {
        flushTranscript(); flush()
        featureNotificationRefresh?.cancel()
        for client in auxiliaryClients.values { client.stop() }
        auxiliaryClients.removeAll()
        for id in Set(clients.keys).union(operationIDs.keys) { stopOperation(id, phase: "Stopped") }
        historyClient?.stop(); historyClient = nil
        catalogClient?.stop(); catalogClient = nil
        loginProcess?.terminate()
        remoteControl.shutdown()
        remoteHostLoop?.cancel(); remoteHostLoop = nil
        stopRemoteHost()
        features.terminals.terminateAll()
        features.browser.shutdown()
        ComputerUseController.shared.shutdown()
    }
    /// Looks a task up by index: `first(where:)` would copy every task it passes, and this runs
    /// for each streamed update.
    func task(_ id: UUID) -> Conversation? { state.conversations.firstIndex { $0.id == id }.map { state.conversations[$0] } }
    /// Copies a reply's Markdown exactly as the model wrote it, with no rendering applied.
    func copyReplyMarkdown(_ message: Message) {
        guard !message.text.isEmpty else { return }
        let copied = TranscriptClipboard.setClipboard(message.text, pasteboard: .general)
        let stats = TranscriptClipboard.statsSuffix(message.text)
        banner = copied ? "Copied Markdown to clipboard\(stats)" : "Copy failed\(stats)"
    }

    /// Sets a reply's thumbs verdict and sends it to the shell. The row updates at once; a failed
    /// send puts the previous verdict back. `rating` nil takes the verdict back.
    func rateReply(_ message: Message, rating: Int?) {
        guard let id = state.selectedConversationID,
              let index = state.conversations.firstIndex(where: { $0.id == id }),
              let messageIndex = state.conversations[index].messages.firstIndex(where: { $0.id == message.id }),
              state.conversations[index].messages[messageIndex].kind == .assistant else { return }
        let previous = state.conversations[index].messages[messageIndex].rating
        guard previous != rating else { return }
        state.conversations[index].messages[messageIndex].rating = rating
        transcriptChanged(id, from: messageIndex)
        save()
        let messages = state.conversations[index].messages
        let turnNumber = Message.turnNumber(ofReplyAt: messageIndex, in: messages)
        Task { [weak self] in
            guard let self else { return }
            do {
                let (client, _, session) = try await self.featureSession()
                let params: [String: Any] = [
                    "session_id": session,
                    "turn_number": turnNumber,
                    "rating": rating ?? 0,
                ]
                _ = try await client.request("_x.ai/feedback/rating", params: params, timeout: 15)
            } catch {
                guard let current = self.state.conversations.firstIndex(where: { $0.id == id }),
                      let currentMessage = self.state.conversations[current].messages.firstIndex(where: { $0.id == message.id }) else { return }
                self.state.conversations[current].messages[currentMessage].rating = previous
                self.transcriptChanged(id, from: currentMessage)
                self.save()
                self.banner = "Couldn't save your feedback: \(AccountErrorText.describe(error))"
            }
        }
    }

    func append(_ message: Message, to id: UUID) {
        flushTranscript(id)
        guard let i = state.conversations.firstIndex(where: { $0.id == id }) else { return }
        // A system line is the app speaking in the transcript, and what it says is usually that something failed.
        if message.kind == .system {
            DesktopLog.info("ui.system_message", session: state.conversations[i].sessionID, ["text": DesktopLog.bounded(message.text, to: 2000), "task": id.uuidString])
        }
        // As in `flushTranscript`: appending in place, not to a copy of every message.
        var messages = state.conversations[i].messages
        state.conversations[i].messages = []
        messages.append(message)
        state.conversations[i].messages = messages
        state.conversations[i].updatedAt = Date(); save()
        transcriptChanged(id, from: messages.count - 1)
    }
}

enum DesktopError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case .message(let message) = self { return message }; return nil }
}
