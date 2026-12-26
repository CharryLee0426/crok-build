import Foundation

/// The demo relay's state: two computers, several projects with sessions in every state (some only on a computer's
/// disk, one waiting on a permission request), and a transcript with every event kind. Launch with `-CrokDemo YES` to
/// use it; prompts (also to sessions nobody runs on the online computer), Stop, session info, answering the permission
/// request, fetching a listed session's history and reordering are simulated.
@MainActor
final class DemoWorld {
    struct Session {
        var detail: SessionDetail
        var events: [TranscriptEvent]
        var commands: [PromptCommand]
        var preview: String?
        var previewKind: EventKind?
        var turn: Task<Void, Never>?
        /// The project folder (`projectPath`); the session's own folder when nil.
        var projectPath: String?
        /// Placed by hand within its project.
        var position: Double?
        /// For a session listed from the computer's disk: the transcript it sends when someone opens the session.
        var historyOnComputer: [TranscriptEvent] = []
        /// The pending request has an answer the computer has not taken yet; a second one is `EXPIRED`.
        var answered = false
        /// For a session started from the phone (`sessions:create`): its client id, so a resend is the same session.
        var createdClientId: String?
    }

    var sessions: [Session] = []
    var devices: [DeviceRow] = []
    var me: AccountInfo
    var infoCommands: [DocID: CommandRecord] = [:]
    /// Hand-placed projects, by key.
    var projectPositions: [String: Double] = [:]
    /// What each computer can run (`devices:models` and `sessions:get` → `models`, while it is online). A computer
    /// without an entry runs an older crok that publishes no list.
    var modelsByDevice: [DocID: [ModelChoice]] = [:]
    /// When set, the computer refuses every model or thinking-level change with this reason (`-CrokDemoConfigFails`).
    var configFailure: String?
    /// When set, the computer fails every answer to a pending request with this reason and the request stays: its
    /// crok no longer waits on what the relay still shows (tests).
    var answerFailure: String?
    /// What the demo's file storage holds (`files:uploadUrl` uploads), by storage id: its type and size.
    var uploads: [String: (mimeType: String, size: Double)] = [:]
    let currentDeviceId = "demo-phone"
    private var observers: [UUID: @MainActor () -> Void] = [:]
    private var nextId = 1000

    init(now: Date = Date()) {
        me = AccountInfo(
            userId: "demo-user", name: "Charlie Lee", email: "charlie@example.com", imageUrl: nil,
            device: .init(deviceId: "demo-phone", kind: .phone, name: "Charlie's iPhone", platform: "iOS 26.0", client: AppInfo.clientName))
        build(now: now)
    }

    // MARK: Observation

    func addObserver(_ id: UUID, _ callback: @escaping @MainActor () -> Void) { observers[id] = callback }
    func removeObserver(_ id: UUID) { observers[id] = nil }
    func changed() { for observer in Array(observers.values) { observer() } }

    func newId(_ prefix: String) -> DocID {
        nextId += 1
        return "\(prefix)-\(nextId)"
    }

    // MARK: Queries

    func rows(archived: Bool) -> [SessionRow] {
        sessions
            .filter { $0.detail.archived == archived }
            .map(row)
            .sorted { a, b in a.pinned != b.pinned ? a.pinned : a.lastActivityAt > b.lastActivityAt }
    }

    static func projectKey(deviceId: DocID, path: String) -> String { "\(deviceId):\(path)" }

    func projectPath(of session: Session) -> String {
        session.projectPath ?? session.detail.cwd
    }

    func row(_ session: Session) -> SessionRow {
        let d = session.detail
        let plan = d.plan.isEmpty
            ? nil : PlanProgress(done: Double(d.plan.filter { $0.status == "completed" }.count), total: Double(d.plan.count))
        let device = devices.first(where: { $0.id == d.deviceId })
        let path = projectPath(of: session)
        return SessionRow(
            id: d.id, sessionId: d.sessionId, title: d.title, cwd: d.cwd, model: d.model, status: d.status, online: d.online,
            app: d.app, deviceId: d.deviceId, deviceName: device?.name ?? d.deviceName, deviceOnline: device?.online ?? false,
            preview: session.preview, previewKind: session.previewKind, lastActivityAt: d.lastActivityAt, pinned: d.pinned,
            archived: d.archived, unread: d.unread, plan: plan, projectKey: Self.projectKey(deviceId: d.deviceId, path: path),
            projectPath: path, projectName: PathText.lastComponent(path), historyState: d.historyState,
            starting: Self.isStarting(d), pendingKind: d.pending?.kind)
    }

    static func isStarting(_ detail: SessionDetail) -> Bool { detail.sessionId.hasPrefix("pending:") }

    /// `sessions:get`, with the computer's current state and the project fields.
    func detail(_ session: Session) -> SessionDetail {
        var d = session.detail
        let device = devices.first(where: { $0.id == d.deviceId })
        let path = projectPath(of: session)
        d.deviceName = device?.name ?? d.deviceName
        d.deviceOnline = device?.online ?? false
        d.projectKey = Self.projectKey(deviceId: d.deviceId, path: path)
        d.projectPath = path
        d.projectName = PathText.lastComponent(path)
        d.starting = Self.isStarting(d)
        d.models = device?.online == true ? modelsByDevice[d.deviceId] : nil
        return d
    }

    /// `devices:models`: what a computer can run while it is online; null for an offline one and for one whose crok
    /// publishes no list (an older version).
    func deviceModels(_ deviceId: DocID) -> [ModelChoice]? {
        guard devices.first(where: { $0.id == deviceId })?.online == true else { return nil }
        return modelsByDevice[deviceId]
    }

    /// `sessions:groups`, ordered like the relay (`relay/convex/lib/projects.ts`): never-placed items first, most
    /// recent first, then placed ones by position; pinned sessions lead their project.
    func groups() -> [ProjectGroup] {
        var groups: [String: ProjectGroup] = [:]
        var positions: [DocID: Double] = [:]
        for session in sessions where !session.detail.archived {
            guard let device = devices.first(where: { $0.id == session.detail.deviceId }) else { continue }
            let row = row(session)
            let key = row.projectKey ?? ""
            positions[row.id] = session.position
            var group = groups[key] ?? ProjectGroup(
                key: key, deviceId: device.id, deviceName: device.name, deviceOnline: device.online,
                path: row.projectPath ?? "", name: row.projectName ?? "", placed: projectPositions[key] != nil,
                lastActivityAt: row.lastActivityAt, sessions: [])
            group.lastActivityAt = max(group.lastActivityAt, row.lastActivityAt)
            group.sessions.append(row)
            groups[key] = group
        }
        typealias Place = (position: Double?, activity: Double, id: String)
        func placeOrder(_ a: Place, _ b: Place) -> Bool {
            if (a.position == nil) != (b.position == nil) { return a.position == nil }
            if let pa = a.position, let pb = b.position, pa != pb { return pa < pb }
            return a.activity != b.activity ? a.activity > b.activity : a.id < b.id
        }
        let projectPositions = self.projectPositions
        return groups.values
            .sorted { a, b in
                placeOrder((projectPositions[a.key], a.lastActivityAt, a.key), (projectPositions[b.key], b.lastActivityAt, b.key))
            }
            .map { group in
                var sorted = group
                sorted.sessions = group.sessions.sorted { a, b in
                    if a.pinned != b.pinned { return a.pinned }
                    return placeOrder((positions[a.id], a.lastActivityAt, a.id), (positions[b.id], b.lastActivityAt, b.id))
                }
                return sorted
            }
    }

    // MARK: Order

    func reorderProjects(_ keys: [String]) {
        let order = ProjectOrder.reorderWithin(groups().map(\.key), keys)
        for (index, key) in order.enumerated() { projectPositions[key] = Double(index) }
    }

    func reorderSessions(projectKey: String, _ ids: [DocID]) throws {
        guard let group = groups().first(where: { $0.key == projectKey }) else {
            throw RelayError(.notFound, "No such project.")
        }
        let order = ProjectOrder.reorderWithin(group.sessions.map(\.id), ids)
        for (index, id) in order.enumerated() {
            if let i = sessions.firstIndex(where: { $0.detail.id == id }) { sessions[i].position = Double(index) }
        }
    }

    func resetOrder(projectKey: String?) {
        guard let projectKey else {
            projectPositions = [:]
            return
        }
        for i in sessions.indices where row(sessions[i]).projectKey == projectKey { sessions[i].position = nil }
    }

    // MARK: History

    /// `sessions:watch` on a session listed from its computer's disk: while the computer is online, a crok there
    /// "reads" the transcript and sends it a moment later.
    func requestHistory(_ id: DocID) {
        guard let s = try? index(of: id), !sessions[s].detail.online,
            sessions[s].detail.historyState == .notFetched,
            devices.first(where: { $0.id == sessions[s].detail.deviceId })?.online == true
        else { return }
        sessions[s].detail.historyState = .requested
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(3))
            // A prompt in the meantime opened the session, history and all.
            guard let self, let s = try? self.index(of: id), self.sessions[s].detail.historyState == .requested else { return }
            self.sessions[s].events = self.sessions[s].historyOnComputer
            self.sessions[s].detail.eventSeq = self.sessions[s].events.map(\.seq).max() ?? 0
            self.sessions[s].detail.historyState = .ready
            self.changed()
        }
    }

    /// A crok on the session's computer opens a session nobody runs, to take a prompt: it runs there from now on, with
    /// its transcript read from disk if the relay did not have it yet.
    func adopt(_ s: Int) {
        guard !sessions[s].detail.online else { return }
        if Self.isStarting(sessions[s].detail) {
            // A session started from the phone: the crok that claimed it opened it and swaps in its real id.
            sessions[s].detail.sessionId = "0199f\(nextId)-1b2c-7d3e-8f40-6a5b4c3d2e1f"
            let model = modelsByDevice[sessions[s].detail.deviceId]?.first
            sessions[s].detail.model = sessions[s].detail.model ?? model?.id
            if sessions[s].detail.effort == nil, let model {
                sessions[s].detail.effort = (model.efforts.first(where: { $0.id == model.defaultEffort }) ?? model.efforts.first)?.level
            }
        }
        if sessions[s].detail.historyState?.isOnComputerOnly == true {
            if sessions[s].events.isEmpty { sessions[s].events = sessions[s].historyOnComputer }
            sessions[s].detail.eventSeq = sessions[s].events.map(\.seq).max() ?? 0
            sessions[s].detail.historyState = .ready
        }
        sessions[s].detail.online = true
        sessions[s].detail.status = .idle
    }

    func isComputerOnline(_ s: Int) -> Bool {
        devices.first(where: { $0.id == sessions[s].detail.deviceId })?.online == true
    }

    func index(of id: DocID) throws -> Int {
        guard let index = sessions.firstIndex(where: { $0.detail.id == id }) else {
            throw RelayError(.notFound, "No such session.")
        }
        return index
    }

    /// `sessions:transcript`: the newest `limit` items of the range, thoughts and tool calls without their text (a tool
    /// without a title named by its detail's first line), as the relay answers.
    func transcript(_ id: DocID, range: TranscriptRange) throws -> TranscriptChunk {
        let inRange = sessions[try index(of: id)].events
            .filter { event in
                (range.afterSeq.map { event.seq > $0 } ?? true) && (range.throughSeq.map { event.seq <= $0 } ?? true)
            }
            .sorted { $0.seq > $1.seq }
        let events = inRange.prefix(range.limit).map { event -> TranscriptEvent in
            guard event.kind == .thought || event.kind == .tool else { return event }
            var slim = event
            if event.kind == .tool, slim.title?.isEmpty ?? true {
                slim.title = event.text.split(separator: "\n", maxSplits: 1).first.map { String($0.prefix(200)) }
            }
            slim.text = ""
            return slim
        }
        return TranscriptChunk(events: Array(events), more: inRange.count > events.count)
    }

    // MARK: Mutations

    func pushEvent(_ session: Int, kind: EventKind, text: String, title: String? = nil, toolKind: String? = nil,
                   status: String? = nil, origin: String? = nil, commandId: DocID? = nil, fromLabel: String? = nil,
                   attachments: [Attachment]? = nil, key: String? = nil) -> DocID
    {
        let seq = (sessions[session].events.map(\.seq).max() ?? 0) + 1
        let id = newId("event")
        let now = Date().milliseconds
        sessions[session].events.append(
            TranscriptEvent(
                id: id, seq: seq, key: key ?? id, kind: kind, text: text, title: title, toolKind: toolKind, status: status,
                origin: origin, commandId: commandId, fromLabel: fromLabel, attachments: attachments, at: now))
        sessions[session].detail.lastActivityAt = now
        sessions[session].detail.eventSeq = seq
        return id
    }

    func updateEvent(_ session: Int, id: DocID, text: String? = nil, status: String? = nil) {
        guard let index = sessions[session].events.firstIndex(where: { $0.id == id }) else { return }
        if let text { sessions[session].events[index].text = text }
        if let status { sessions[session].events[index].status = status }
    }

    func setCommand(_ session: Int, _ commandId: DocID, status: CommandStatus, error: String? = nil) {
        guard let index = sessions[session].commands.firstIndex(where: { $0.id == commandId }) else { return }
        sessions[session].commands[index].status = status
        sessions[session].commands[index].error = error
        sessions[session].commands[index].updatedAt = Date().milliseconds
    }

    /// The relay's attachments for uploads named in a prompt: type and size from the storage, as the relay claims them.
    func attachments(from inputs: [AttachmentInput]) -> [Attachment]? {
        guard !inputs.isEmpty else { return nil }
        return inputs.map { input in
            let stored = uploads[input.storageId]
            let mime = stored?.mimeType ?? "application/octet-stream"
            let image = ["image/png", "image/jpeg", "image/gif", "image/webp"].contains(mime)
            return Attachment(
                storageId: input.storageId, thumbId: image ? input.thumbId : nil, name: input.name, mimeType: mime,
                size: stored?.size ?? 0, kind: image ? .image : .file, width: image ? input.width.map(Double.init) : nil,
                height: image ? input.height.map(Double.init) : nil, url: DemoMedia.url(input.storageId),
                thumbUrl: image ? input.thumbId.map(DemoMedia.url) : nil)
        }
    }

    /// A prompt from the phone: queued, picked up, a tool call, a reply streamed in chunks, done.
    func runPrompt(sessionId: DocID, commandId: DocID, text: String, attachments: [Attachment]? = nil) {
        guard let s = try? index(of: sessionId) else { return }
        sessions[s].turn?.cancel()
        sessions[s].turn = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(900))
            guard let self, !Task.isCancelled, let s = try? self.index(of: sessionId) else { return }
            self.adopt(s)
            self.setCommand(s, commandId, status: .delivered)
            _ = self.pushEvent(
                s, kind: .user, text: text, origin: "remote", commandId: commandId, fromLabel: "Charlie's iPhone",
                attachments: attachments)
            self.sessions[s].detail.status = .running
            self.sessions[s].preview = text.isEmpty ? DemoMedia.preview(attachments ?? []) : text
            self.sessions[s].previewKind = .user
            self.changed()

            // Reasoning first ("Thinking…" while it is the newest item), then the tool call.
            let thought = self.pushEvent(s, kind: .thought, text: "")
            self.changed()
            for step in 1...3 {
                try? await Task.sleep(for: .milliseconds(450))
                guard !Task.isCancelled else { return }
                self.updateEvent(s, id: thought, text: String(repeating: "Look at the upload queue first. ", count: step))
                self.changed()
            }
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            let tool = self.pushEvent(
                s, kind: .tool, text: "Sources/Relay/Upload.swift", title: "Read Upload.swift", toolKind: "read",
                status: "in_progress")
            self.changed()
            try? await Task.sleep(for: .milliseconds(800))
            guard !Task.isCancelled else { return }
            self.updateEvent(s, id: tool, status: "completed")
            self.changed()

            // A prompt asking for the showcase gets it, streamed faster: a reply much taller than the screen.
            let long = text.localizedCaseInsensitiveContains("showcase")
            let reply = long ? DemoWorld.markdownShowcase : DemoWorld.streamedReply
            let answer = self.pushEvent(s, kind: .assistant, text: "")
            var shown = 0
            let words = reply.split(separator: " ", omittingEmptySubsequences: false)
            while shown < words.count {
                try? await Task.sleep(for: .milliseconds(long ? 250 : 450))
                guard !Task.isCancelled else { return }
                shown = min(words.count, shown + (long ? 30 : 9))
                self.updateEvent(s, id: answer, text: words.prefix(shown).joined(separator: " "))
                self.changed()
            }
            self.sessions[s].detail.status = .idle
            self.sessions[s].preview = reply
            self.sessions[s].previewKind = .assistant
            self.setCommand(s, commandId, status: .done)
            _ = self.pushEvent(s, kind: .system, text: "", status: "end_turn")
            self.changed()
        }
    }

    func stopTurn(sessionId: DocID) {
        guard let s = try? index(of: sessionId) else { return }
        sessions[s].turn?.cancel()
        sessions[s].turn = nil
        guard sessions[s].detail.online else {
            // Nobody runs it: nothing to stop, but prompts no computer picked up yet are dropped (settled at once).
            for command in sessions[s].commands where command.status == .pending {
                setCommand(s, command.id, status: .failed, error: "Stopped before it ran.")
            }
            changed()
            return
        }
        for i in sessions[s].events.indices where sessions[s].events[i].kind == .tool {
            if sessions[s].events[i].status == "in_progress" || sessions[s].events[i].status == "pending" {
                sessions[s].events[i].status = "failed"
            }
        }
        for i in sessions[s].commands.indices where sessions[s].commands[i].status == .delivered {
            sessions[s].commands[i].status = .done
        }
        sessions[s].detail.status = .idle
        _ = pushEvent(s, kind: .system, text: "", status: "cancelled")
        changed()
    }

    /// Fresh numbers from the crok running the session, or (`stored`) what its computer last sent, without a message
    /// count, as the relay keeps them.
    func info(for sessionId: DocID, stored: Bool = false) -> SessionInfoResult? {
        guard let s = try? index(of: sessionId) else { return nil }
        let d = sessions[s].detail
        return SessionInfoResult(
            model: d.model, effort: d.effort, cwd: d.cwd, gitBranch: d.gitBranch, title: d.title, createdAt: d.createdAt,
            usage: d.usage, contextUsed: d.usage?.contextTokens, contextWindow: d.usage?.contextWindow,
            messages: stored ? nil : Double(sessions[s].events.count), sessionId: d.sessionId, stored: stored)
    }

    // MARK: New sessions

    /// `sessions:create`: the session is listed at once (`starting`) with the model and thinking level asked for
    /// (checked against the computer's list), and a crok on the computer opens it a moment later and runs the prompt.
    func createSession(
        deviceId: DocID, path: String, text: String?, model: String? = nil, effort: String? = nil, clientId: String,
        attachments inputs: [AttachmentInput] = []
    ) throws -> CreatedSession {
        if let existing = sessions.first(where: { $0.createdClientId == clientId }) {
            return CreatedSession(
                sessionDocId: existing.detail.id, commandId: existing.commands.last?.id ?? existing.detail.id)
        }
        guard let device = devices.first(where: { $0.id == deviceId }) else {
            throw RelayError(.notFound, "No such computer.")
        }
        guard device.kind == .computer else { throw RelayError(.forbidden, "Sessions run on computers, not phones.") }
        let folder = path.trimmingCharacters(in: .whitespacesAndNewlines)
        guard folder.hasPrefix("/") else { throw RelayError(.invalid, "Choose a folder on the computer (a full path).") }
        guard device.online else {
            throw RelayError(.offline, "\(device.name) is offline: start crok or Crok Desktop there.")
        }
        let setup = try startSetup(on: device, model: model, effort: effort)
        let files = attachments(from: inputs)
        // Photos and files alone make a prompt too.
        let prompt = text?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty ?? (files == nil ? nil : "")
        let id = newId("session")
        let commandId = newId("command")
        let now = Date().milliseconds
        let detail = SessionDetail(
            id: id, sessionId: "pending:\(clientId)", title: Self.title(fromPrompt: prompt), cwd: folder,
            model: setup.model, effort: setup.level, gitBranch: nil, status: prompt == nil ? .idle : .running, online: false,
            app: device.client.hasPrefix("Crok Desktop") ? .desktop : .tui, deviceId: device.id, deviceName: device.name,
            devicePlatform: device.platform, deviceOnline: true, createdAt: now, lastActivityAt: now, plan: [], usage: nil,
            pinned: false, archived: false, unread: 0, eventSeq: 0)
        var session = Session(
            detail: detail, events: [], commands: [], preview: nil, previewKind: nil, projectPath: folder)
        session.createdClientId = clientId
        if let prompt {
            session.commands = [
                PromptCommand(
                    id: commandId, type: "create", clientId: clientId, text: prompt, status: .pending, error: nil,
                    fromLabel: "Charlie's iPhone", fromDeviceId: currentDeviceId, mine: true, attachments: files,
                    createdAt: now, updatedAt: now)
            ]
        }
        sessions.append(session)
        if let prompt {
            runPrompt(sessionId: id, commandId: commandId, text: prompt, attachments: files)
        } else {
            Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(1200))
                guard let self, let s = try? self.index(of: id) else { return }
                self.adopt(s)
                self.changed()
            }
        }
        return CreatedSession(sessionDocId: id, commandId: commandId)
    }

    /// A new session's model and level (the level it stands for, as the session row holds it), as the relay checks
    /// them against the computer's list: a model it offers, and one of that model's levels by option id or level (of
    /// the computer's default model when no model is given).
    private func startSetup(on device: DeviceRow, model: String?, effort: String?) throws -> (model: String?, level: String?) {
        let models = modelsByDevice[device.id] ?? []
        let wantedModel = model?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        let wantedEffort = effort?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        guard wantedModel != nil || wantedEffort != nil else { return (nil, nil) }
        guard !models.isEmpty else {
            throw RelayError(.invalid, "\(device.name) doesn't offer model choices yet. Update crok there.")
        }
        var chosen = models.first
        if let wantedModel {
            guard let found = models.first(where: { $0.id == wantedModel }) else {
                throw RelayError(.invalid, "\(device.name) doesn't offer the model “\(wantedModel)”.")
            }
            chosen = found
        }
        guard let wantedEffort else { return (wantedModel, nil) }
        guard let level = chosen?.efforts.first(where: { $0.id == wantedEffort || $0.level == wantedEffort }) else {
            throw RelayError(.invalid, "\(chosen?.name ?? "That model") has no thinking level “\(wantedEffort)”.")
        }
        return (wantedModel, level.level)
    }

    /// A new session's title until crok names it: its first prompt's first line.
    static func title(fromPrompt text: String?) -> String {
        guard let line = text?.split(separator: "\n").map({ $0.trimmingCharacters(in: .whitespaces) }).first(where: { !$0.isEmpty })
        else { return "New session" }
        return line.count > 80 ? String(line.prefix(79)) + "…" : line
    }

    // MARK: Model, thinking level, slash commands

    /// `commands:setConfig`: checked against the computer's models, applied a moment later as if picked there.
    func setConfig(sessionId: DocID, configId: ConfigOption, value: String) throws -> DocID {
        let s = try index(of: sessionId)
        let wanted = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !wanted.isEmpty else { throw RelayError(.invalid, "Choose a value.") }
        if Self.isStarting(sessions[s].detail) && !sessions[s].detail.online {
            throw RelayError(.invalid, "This session has not started on its computer yet.")
        }
        guard isComputerOnline(s) else {
            throw RelayError(.offline, "\(sessions[s].detail.deviceName) is offline: start crok or Crok Desktop there.")
        }
        let models = modelsByDevice[sessions[s].detail.deviceId] ?? []
        switch configId {
        case .model:
            guard models.contains(where: { $0.id == wanted }) else {
                throw RelayError(.invalid, "That model is not available on this computer.")
            }
        case .reasoningEffort:
            if let current = models.first(where: { $0.id == sessions[s].detail.model }),
                !current.efforts.contains(where: { $0.id == wanted })
            {
                throw RelayError(.invalid, "That thinking level is not available for this model.")
            }
        }
        let id = newId("command")
        infoCommands[id] = CommandRecord(id: id, type: "config", status: .pending)
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(900))
            guard let self, let s = try? self.index(of: sessionId) else { return }
            if let reason = self.configFailure {
                self.infoCommands[id] = CommandRecord(id: id, type: "config", status: .failed, error: reason)
                self.changed()
                return
            }
            self.adopt(s)
            var detail = self.sessions[s].detail
            switch configId {
            case .model:
                detail.model = wanted
                let model = models.first(where: { $0.id == wanted })
                if let model, !model.efforts.isEmpty {
                    if model.effort(matching: detail.effort) == nil {
                        let fallback = model.efforts.first(where: { $0.id == model.defaultEffort }) ?? model.efforts.first
                        detail.effort = fallback?.level
                    }
                } else {
                    detail.effort = nil
                }
            case .reasoningEffort:
                let model = models.first(where: { $0.id == detail.model })
                detail.effort = model?.efforts.first(where: { $0.id == wanted })?.level ?? wanted
            }
            self.sessions[s].detail = detail
            self.infoCommands[id] = CommandRecord(
                id: id, type: "config", status: .done, result: SessionInfoResult(model: detail.model, effort: detail.effort))
            self.changed()
        }
        return id
    }

    /// `sessions:commands`: the session's own list while a crok runs it, else its computer's latest.
    func slashCommands(for sessionId: DocID) throws -> SlashCommandList {
        let s = try index(of: sessionId)
        let detail = sessions[s].detail
        if detail.online && !Self.isStarting(detail) { return SlashCommandList(commands: Self.slashCommands, source: "session") }
        return SlashCommandList(commands: Self.slashCommands, source: "computer")
    }

    /// What crok advertises: its own commands, then skills and workflows (descriptions come from the computer).
    static let slashCommands: [SlashCommand] = [
        SlashCommand(name: "compact", description: "Summarize the conversation to free up context"),
        SlashCommand(name: "context", description: "Show what fills the context window"),
        SlashCommand(name: "memory", description: "Edit crok's memory files"),
        SlashCommand(name: "init", description: "Write a CROK.md for this project"),
        SlashCommand(name: "review-pr", description: "Review a pull request", hint: "<number>"),
        SlashCommand(name: "release-notes", description: "Write release notes in six languages", hint: "<version>"),
    ]

    /// The models the MacBook offers (its providers and sign-ins). One reports thinking levels whose ids differ from
    /// their canonical value, as some providers do.
    static let macModels: [ModelChoice] = [
        ModelChoice(
            id: "grok-code-fast-1", name: "Grok Code Fast 1", description: "Fast and cheap for everyday coding",
            efforts: [
                EffortChoice(id: "low", name: "Low"), EffortChoice(id: "medium", name: "Medium"),
                EffortChoice(id: "high", name: "High"),
            ],
            defaultEffort: "medium"),
        ModelChoice(
            id: "grok-4", name: "Grok 4", description: "xAI's most capable model",
            efforts: [EffortChoice(id: "low", name: "Low"), EffortChoice(id: "high", name: "High")], defaultEffort: "high"),
        ModelChoice(id: "grok-4-fast", name: "Grok 4 Fast", description: "Quick answers without extended thinking"),
        ModelChoice(
            id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", description: "Anthropic, with your API key",
            efforts: [
                EffortChoice(id: "thinking-low", name: "Low", value: "low"),
                EffortChoice(id: "thinking-medium", name: "Medium", value: "medium"),
                EffortChoice(id: "thinking-high", name: "High", value: "high"),
                EffortChoice(id: "thinking-max", name: "Max", value: "xhigh"),
            ],
            defaultEffort: "thinking-medium"),
    ]

    /// Other providers the MacBook has signed in (ids carry the provider: `deepseek/…`, OpenRouter's
    /// `openrouter/<vendor>/…`), after its own: Choose a Model's sections.
    static let providerModels: [ModelChoice] = [
        ModelChoice(id: "deepseek/deepseek-chat", name: "DeepSeek V3.2", description: "DeepSeek, with your API key"),
        ModelChoice(
            id: "openrouter/openai/gpt-5", name: "OpenAI: GPT-5",
            description: "OpenAI's flagship for coding, reasoning and agentic tasks",
            efforts: [
                EffortChoice(id: "minimal", name: "Minimal"), EffortChoice(id: "low", name: "Low"),
                EffortChoice(id: "medium", name: "Medium"), EffortChoice(id: "high", name: "High"),
            ],
            defaultEffort: "medium"),
        ModelChoice(
            id: "openrouter/google/gemini-2.5-pro", name: "Google: Gemini 2.5 Pro",
            description: "Google's state-of-the-art model for reasoning, coding and math",
            efforts: [EffortChoice(id: "low", name: "Low"), EffortChoice(id: "high", name: "High")], defaultEffort: "high"),
        ModelChoice(
            id: "openrouter/anthropic/claude-opus-4.1", name: "Anthropic: Claude Opus 4.1",
            description: "Anthropic's most capable model, through OpenRouter"),
        ModelChoice(
            id: "openrouter/moonshotai/kimi-k2", name: "MoonshotAI: Kimi K2",
            description: "A large mixture-of-experts model tuned for agentic coding"),
        ModelChoice(
            id: "openrouter/qwen/qwen3-coder", name: "Qwen: Qwen3 Coder",
            description: "Qwen's open coding model with a 256K context"),
        // A long name, as OpenRouter has many: the pill truncates it in the middle.
        ModelChoice(
            id: "openrouter/nvidia/llama-3.3-nemotron-super-49b-v1.5",
            name: "NVIDIA: Llama 3.3 Nemotron Super 49B v1.5 (reasoning)",
            description: "A reasoning model derived from Llama 3.3 70B",
            efforts: [EffortChoice(id: "low", name: "Low"), EffortChoice(id: "high", name: "High")], defaultEffort: "high"),
    ]

    // MARK: Permission requests

    /// `commands:answer`: the first answer to the pending request wins; one for a request that is no longer pending is
    /// `EXPIRED`. The computer takes it a moment later, the request goes, and the turn goes on (or ends, if denied).
    /// Returns the command's id; `commands:get` knows it only when the computer fails it (`answerFailure`).
    @discardableResult
    func answer(sessionId: DocID, interactionId: String, optionId: String, answers: [QuestionAnswer]? = nil) throws -> DocID {
        let s = try index(of: sessionId)
        guard sessions[s].detail.online, let pending = sessions[s].detail.pending, pending.id == interactionId,
            !sessions[s].answered
        else { throw RelayError(.expired, "That request was already answered.") }
        let id = newId("command")
        if let reason = answerFailure {
            infoCommands[id] = CommandRecord(id: id, type: "answer", status: .pending)
            Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(300))
                guard let self else { return }
                self.infoCommands[id] = CommandRecord(id: id, type: "answer", status: .failed, error: reason)
                self.changed()
            }
            return id
        }
        if let questions = pending.answerableQuestions {
            try answerQuestions(s, questions: questions, optionId: optionId, answers: answers)
            return id
        }
        guard let option = pending.options.first(where: { $0.optionId == optionId }) else {
            throw RelayError(.invalid, "No such choice.")
        }
        sessions[s].answered = true
        sessions[s].turn?.cancel()
        sessions[s].turn = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(700))
            guard let self, !Task.isCancelled, let s = try? self.index(of: sessionId) else { return }
            self.sessions[s].detail.pending = nil
            self.sessions[s].answered = false
            let tool = self.sessions[s].events.last(where: { $0.kind == .tool && $0.status == "pending" })?.id
            guard option.isAllow else {
                if let tool { self.updateEvent(s, id: tool, status: "failed") }
                self.finishTurn(s, reply: DemoWorld.deniedReply)
                return
            }
            self.sessions[s].detail.status = .running
            if let tool { self.updateEvent(s, id: tool, status: "in_progress") }
            self.sessions[s].preview = DemoWorld.installCommand
            self.sessions[s].previewKind = .tool
            self.changed()

            try? await Task.sleep(for: .milliseconds(1200))
            guard !Task.isCancelled else { return }
            if let tool { self.updateEvent(s, id: tool, text: DemoWorld.installOutput, status: "completed") }
            self.changed()
            try? await Task.sleep(for: .milliseconds(600))
            guard !Task.isCancelled else { return }
            self.finishTurn(s, reply: DemoWorld.allowedReply)
        }
        return id
    }

    // MARK: Questions

    /// The agent's questions in place of the permission request of `session` (the deps session): its last tool call
    /// becomes `ask_user_question`.
    static func askQuestions(_ session: inout Session, at: Double) {
        let questions = [
            PendingQuestion(
                question: "Which versions should I move the relay to?",
                options: [
                    PendingQuestionOption(
                        label: "Latest", description: "convex 1.27.3 and next 15.5.4; next changes its caching defaults"),
                    PendingQuestionOption(label: "Patch releases only", description: "Bug fixes, no behavior changes"),
                    PendingQuestionOption(label: "Only convex"),
                ]),
            PendingQuestion(
                question: "What should I run after the update?", multiSelect: true,
                options: [
                    PendingQuestionOption(label: "Unit tests", description: "npm test, about 40 s"),
                    PendingQuestionOption(label: "Type check", description: "tsc --noEmit"),
                    PendingQuestionOption(
                        label: "End-to-end against dev Convex", description: "Needs the dev deployment; about 3 min"),
                ]),
        ]
        session.preview = questions[0].question
        if let last = session.events.indices.last {
            session.events[last].title = "Ask: \(questions[0].question)"
            session.events[last].text = questions.map(\.question).joined(separator: "\n")
            session.events[last].toolKind = "other"
        }
        session.detail.pending = PendingInteraction(
            id: "call_deps_ask#1", kind: "question", title: "2 questions from Crok",
            detail: questions.map { q in
                ([q.question] + q.options.map { "- \($0.label)" }).joined(separator: "\n")
            }.joined(separator: "\n\n"),
            toolKind: "other", options: [PendingOption(optionId: "skip", name: "Skip", kind: "reject_once")],
            questions: questions, at: at)
    }

    /// `commands:answer` for the agent's questions: `"skip"`, or `"answer"` with answers that fit (as the relay checks
    /// them). A moment later the computer takes it and the agent replies with what it heard.
    private func answerQuestions(_ s: Int, questions: [PendingQuestion], optionId: String, answers: [QuestionAnswer]?)
        throws
    {
        let reply: String
        switch optionId {
        case "skip":
            reply = DemoWorld.questionsSkippedReply
        case "answer":
            let answers = answers ?? []
            for answer in answers {
                guard let question = questions.first(where: { $0.question == answer.question }) else {
                    throw RelayError(.invalid, "No such question.")
                }
                let labels = Set(question.options.map(\.label))
                guard answer.selected.allSatisfy(labels.contains), question.multiSelect || answer.selected.count <= 1
                else { throw RelayError(.invalid, "No such choice.") }
            }
            let given = answers.filter { !$0.selected.isEmpty || !($0.text ?? "").isEmpty }
            guard !given.isEmpty else { throw RelayError(.invalid, "Answer at least one question.") }
            reply = "Thanks. " + given.map { answer in
                let words = answer.selected + [answer.text].compactMap { $0 }
                return "**\(answer.question)** \(words.joined(separator: ", "))"
            }.joined(separator: " ")
        default:
            throw RelayError(.invalid, "No such choice.")
        }
        sessions[s].answered = true
        sessions[s].turn?.cancel()
        let sessionId = sessions[s].detail.id
        sessions[s].turn = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(700))
            guard let self, !Task.isCancelled, let s = try? self.index(of: sessionId) else { return }
            self.sessions[s].detail.pending = nil
            self.sessions[s].answered = false
            if let tool = self.sessions[s].events.last(where: { $0.kind == .tool && $0.status == "pending" })?.id {
                self.updateEvent(s, id: tool, status: optionId == "skip" ? "failed" : "completed")
            }
            self.finishTurn(s, reply: reply)
        }
    }

    static let questionsSkippedReply = "OK, I won't update anything for now. Tell me which versions you want."

    /// The reply, then the end of the turn.
    private func finishTurn(_ s: Int, reply: String) {
        _ = pushEvent(s, kind: .assistant, text: reply)
        _ = pushEvent(s, kind: .system, text: "", status: "end_turn")
        sessions[s].detail.status = .idle
        sessions[s].preview = reply
        sessions[s].previewKind = .assistant
        changed()
    }

    static let streamedReply = """
        The upload test flakes because `UploadQueue` retries on a **real** timer: when the CI machine is slow, the \
        second retry lands after the test's 2 s deadline.

        I changed the queue to take a clock, and the test now drives it:

        ```swift
        let clock = TestClock()
        let queue = UploadQueue(clock: clock)
        await clock.advance(by: .seconds(5))
        ```

        The retry delay doubles each time, so the $n$-th retry waits

        $$
        d_n = 2^n \\cdot d_0, \\qquad d_0 = 250\\,\\mathrm{ms}
        $$

        Ran the test 50 times in a row: all green.
        """

    /// The demo's permission request: the command the agent wants to run, and what it prints.
    static let installCommand = "npm install convex@1.27.3 next@15.5.4"
    static let installOutput = "\(installCommand)\nadded 3 packages, changed 2 packages in 4s"

    static let allowedReply = """
        Updated `convex` to 1.27.3 and `next` to 15.5.4. The relay builds and `npm test` passes; no code changes were \
        needed.
        """

    static let deniedReply = "OK, I left the dependencies as they are. Tell me if you want only one of them updated."
}

extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
