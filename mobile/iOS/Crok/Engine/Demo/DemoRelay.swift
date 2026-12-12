import Foundation

/// The relay facades over `DemoWorld`, for `-CrokDemo YES` and the UI tests. No network.
final class DemoRelay: RelayBackend, SessionsAPI, CommandsAPI, DevicesAPI, AccountAPI, FilesAPI, @unchecked Sendable {
    let world: DemoWorld

    @MainActor
    init(world: DemoWorld = DemoWorld()) {
        self.world = world
        DemoMedia.seed()
    }

    var sessions: any SessionsAPI { self }
    var commands: any CommandsAPI { self }
    var devices: any DevicesAPI { self }
    var account: any AccountAPI { self }
    var files: any FilesAPI { self }
    let o11y: any O11yAPI = DemoO11y()

    private let lock = NSLock()
    private var signalSinks: [UUID: AsyncStream<ConnectionSignal>.Continuation] = [:]
    private var refreshes = 0
    private var replacements = 0

    /// How often the engine asked for a fresh token and a new client (the connection keeper at work).
    var refreshCount: Int { lock.withLock { refreshes } }
    var replaceCount: Int { lock.withLock { replacements } }

    func connectionSignals() -> AsyncStream<ConnectionSignal> {
        AsyncStream { continuation in
            let id = UUID()
            lock.withLock { signalSinks[id] = continuation }
            continuation.yield(.network(available: true))
            continuation.yield(.socket(connected: true))
            continuation.yield(.synced)
            continuation.onTermination = { [weak self] _ in
                self?.lock.withLock { _ = self?.signalSinks.removeValue(forKey: id) }
            }
        }
    }

    private func broadcast(_ signals: ConnectionSignal...) {
        let sinks = lock.withLock { Array(signalSinks.values) }
        for sink in sinks { for signal in signals { sink.yield(signal) } }
    }

    func start() async {}
    func shutdown() async {}

    /// Always connected: a new token gets fresh results at once, as from a live socket.
    func refreshAuth() async throws {
        lock.withLock { refreshes += 1 }
        broadcast(.synced)
    }

    func replaceClient() async {
        lock.withLock { replacements += 1 }
        broadcast(.socket(connected: false), .socket(connected: true), .synced)
    }

    /// How long a query's first answer takes, as over a network (`-CrokDemoLatency <ms>`; 0 = at once).
    private static var firstAnswerLatency: Duration {
        .milliseconds(max(0, UserDefaults.standard.integer(forKey: "CrokDemoLatency")))
    }

    /// Emits `compute(world)` now (or after `firstAnswerLatency`) and after every change, skipping repeats.
    private func observe<T: Sendable & Equatable>(_ compute: @escaping @MainActor (DemoWorld) throws -> T) -> RelayStream<T> {
        let world = self.world
        return AsyncThrowingStream { continuation in
            let id = UUID()
            Task { @MainActor in
                if Self.firstAnswerLatency > .zero { try? await Task.sleep(for: Self.firstAnswerLatency) }
                var last: T?
                let emit: @MainActor () -> Void = {
                    do {
                        let value = try compute(world)
                        if value != last {
                            last = value
                            continuation.yield(value)
                        }
                    } catch {
                        continuation.finish(throwing: error)
                    }
                }
                world.addObserver(id, emit)
                emit()
            }
            continuation.onTermination = { _ in
                Task { @MainActor in world.removeObserver(id) }
            }
        }
    }

    private func mutate<T: Sendable>(_ delay: Duration = .milliseconds(150), _ body: @escaping @MainActor (DemoWorld) throws -> T)
        async throws -> T
    {
        try await Task.sleep(for: delay)
        let world = self.world
        return try await MainActor.run {
            let result = try body(world)
            world.changed()
            return result
        }
    }

    // MARK: SessionsAPI

    func groups() -> RelayStream<[ProjectGroup]> { observe { $0.groups() } }

    func list(archived: Bool) -> RelayStream<[SessionRow]> { observe { $0.rows(archived: archived) } }

    func get(_ sessionDocId: DocID) -> RelayStream<SessionDetail> {
        observe { world in world.detail(world.sessions[try world.index(of: sessionDocId)]) }
    }

    func reorderProjects(_ keys: [String]) async throws {
        try await mutate { world in world.reorderProjects(keys) }
    }

    func reorderSessions(projectKey: String, _ sessionDocIds: [DocID]) async throws {
        try await mutate { world in try world.reorderSessions(projectKey: projectKey, sessionDocIds) }
    }

    func resetOrder(projectKey: String?) async throws {
        try await mutate { world in world.resetOrder(projectKey: projectKey) }
    }

    func transcript(_ sessionDocId: DocID, range: TranscriptRange) -> RelayStream<TranscriptChunk> {
        observe { try $0.transcript(sessionDocId, range: range) }
    }

    func markRead(_ sessionDocId: DocID) async throws {
        try await mutate(.zero) { world in world.sessions[try world.index(of: sessionDocId)].detail.unread = 0 }
    }

    func watch(_ sessionDocId: DocID) async throws {
        try await mutate(.zero) { world in world.requestHistory(sessionDocId) }
    }

    func setPinned(_ sessionDocId: DocID, _ pinned: Bool) async throws {
        try await mutate { world in world.sessions[try world.index(of: sessionDocId)].detail.pinned = pinned }
    }

    func setArchived(_ sessionDocId: DocID, _ archived: Bool) async throws {
        try await mutate { world in
            let i = try world.index(of: sessionDocId)
            world.sessions[i].detail.archived = archived
            if archived { world.sessions[i].detail.pinned = false }
        }
    }

    func remove(_ sessionDocId: DocID) async throws {
        try await mutate { world in
            let i = try world.index(of: sessionDocId)
            if world.sessions[i].detail.online {
                throw RelayError(.invalid, "Close the session on the computer first, or archive it.")
            }
            world.sessions.remove(at: i)
        }
    }

    func create(
        deviceId: DocID, path: String, text: String?, model: String?, effort: String?, clientId: String,
        attachments: [AttachmentInput]
    ) async throws -> CreatedSession {
        try await mutate(.milliseconds(350)) { world in
            try world.createSession(
                deviceId: deviceId, path: path, text: text, model: model, effort: effort, clientId: clientId,
                attachments: attachments)
        }
    }

    func slashCommands(_ sessionDocId: DocID) -> RelayStream<SlashCommandList> {
        observe { world in try world.slashCommands(for: sessionDocId) }
    }

    /// The online computers answer at once: the demo's lists are always current.
    func refresh() async throws -> RefreshAnswer {
        try await mutate(.milliseconds(300)) { world in
            let computers = world.devices.filter { $0.kind == .computer }
            let online = computers.filter(\.online).count
            return RefreshAnswer(
                asked: Double(online), offline: Double(computers.count - online), at: Date().timeIntervalSince1970 * 1000)
        }
    }

    func refreshState(since: Double) -> RelayStream<RefreshState> {
        observe { _ in RefreshState(pending: []) }
    }

    // MARK: CommandsAPI

    func sendPrompt(_ sessionDocId: DocID, text: String, clientId: String, attachments: [AttachmentInput])
        async throws -> DocID
    {
        try await mutate(.milliseconds(350)) { world in
            let i = try world.index(of: sessionDocId)
            if let existing = world.sessions[i].commands.first(where: { $0.clientId == clientId }) { return existing.id }
            // A session nobody runs is opened by a crok on its computer; only an offline computer refuses.
            guard world.isComputerOnline(i) else {
                throw RelayError(.offline, "\(world.sessions[i].detail.deviceName) is offline: start crok or Crok Desktop there.")
            }
            let id = world.newId("command")
            let now = Date().milliseconds
            let files = world.attachments(from: attachments)
            world.sessions[i].commands.insert(
                PromptCommand(
                    id: id, clientId: clientId, text: text, status: .pending, error: nil, fromLabel: "Charlie's iPhone",
                    fromDeviceId: world.currentDeviceId, mine: true, attachments: files, createdAt: now, updatedAt: now),
                at: 0)
            world.runPrompt(sessionId: sessionDocId, commandId: id, text: text, attachments: files)
            return id
        }
    }

    func stop(_ sessionDocId: DocID) async throws -> DocID {
        try await mutate { world in
            world.stopTurn(sessionId: sessionDocId)
            return world.newId("command")
        }
    }

    func requestInfo(_ sessionDocId: DocID) async throws -> DocID {
        try await mutate { world in
            let id = world.newId("command")
            // Nobody runs it: the relay answers at once with what the computer last sent.
            if !world.sessions[try world.index(of: sessionDocId)].detail.online {
                world.infoCommands[id] = CommandRecord(
                    id: id, type: "info", status: .done, result: world.info(for: sessionDocId, stored: true))
                return id
            }
            world.infoCommands[id] = CommandRecord(id: id, type: "info", status: .pending)
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(900))
                world.infoCommands[id] = CommandRecord(id: id, type: "info", status: .done, result: world.info(for: sessionDocId))
                world.changed()
            }
            return id
        }
    }

    func answer(_ sessionDocId: DocID, interactionId: String, optionId: String, answers: [QuestionAnswer]?)
        async throws -> DocID
    {
        try await mutate { world in
            try world.answer(sessionId: sessionDocId, interactionId: interactionId, optionId: optionId, answers: answers)
        }
    }

    func setConfig(_ sessionDocId: DocID, configId: ConfigOption, value: String) async throws -> DocID {
        try await mutate { world in try world.setConfig(sessionId: sessionDocId, configId: configId, value: value) }
    }

    func get(_ commandId: DocID) -> RelayStream<CommandRecord?> { observe { $0.infoCommands[commandId] } }

    func forSession(_ sessionDocId: DocID) -> RelayStream<[PromptCommand]> {
        observe { world in world.sessions[try world.index(of: sessionDocId)].commands }
    }

    func retry(_ commandId: DocID) async throws {
        try await mutate { world in
            guard let i = world.sessions.firstIndex(where: { $0.commands.contains(where: { $0.id == commandId }) }),
                let command = world.sessions[i].commands.first(where: { $0.id == commandId })
            else { throw RelayError(.notFound, "No such prompt.") }
            world.setCommand(i, commandId, status: .pending)
            world.runPrompt(
                sessionId: world.sessions[i].detail.id, commandId: commandId, text: command.text,
                attachments: command.attachments)
        }
    }

    func discard(_ commandId: DocID) async throws {
        try await mutate { world in
            for i in world.sessions.indices { world.sessions[i].commands.removeAll(where: { $0.id == commandId && $0.status == .failed }) }
        }
    }

    func sendA2uiAction(
        _ sessionDocId: DocID,
        surfaceId: String,
        name: String,
        sourceComponentId: String,
        contextJson: String?,
        dataModelJson: String?,
        clientId: String
    ) async throws -> DocID {
        try await mutate(.milliseconds(150)) { world in
            let i = try world.index(of: sessionDocId)
            var env = "staging"
            if let raw = contextJson?.data(using: .utf8),
               let obj = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
               let picked = obj["env"] as? String, !picked.isEmpty {
                env = picked
            } else if let raw = dataModelJson?.data(using: .utf8),
                      let obj = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
                      let picked = obj["env"] as? String, !picked.isEmpty {
                env = picked
            }
            let updatedPayload = """
            {"version":"1.0","surfaceId":"\(surfaceId)","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","sendDataModel":true,"root":"root","title":"Deploy Release","components":[{"id":"root","component":"Column","children":["hdr","status"]},{"id":"hdr","component":"Text","text":"Deployment Submitted","variant":"h2"},{"id":"status","component":"Text","text":"Action `\(name)` confirmed for **\(env)**.","variant":"body"}],"dataModel":{"env":"\(env)","confirmed":true},"deleted":false}
            """
            if let existing = world.sessions[i].events.last(where: { $0.kind == .a2ui && $0.key == "a2ui:\(surfaceId)" }) {
                world.updateEvent(i, id: existing.id, text: updatedPayload)
            }
            _ = world.pushEvent(i, kind: .assistant, text: "Confirmed `\(name)` for \(env).")
            return world.newId("command")
        }
    }

    // MARK: FilesAPI

    /// An upload that takes a moment and reports its progress, as over a network; the bytes stay on the phone.
    func upload(_ data: Data, contentType: String, progress: @escaping @Sendable (Double) -> Void) async throws -> String {
        let steps = 5
        for step in 1...steps {
            try await Task.sleep(for: .milliseconds(120))
            progress(Double(step) / Double(steps))
        }
        return try await mutate(.zero) { world in
            let id = world.newId("upload")
            world.uploads[id] = (contentType, Double(data.count))
            return id
        }
    }

    // MARK: DevicesAPI

    func list() -> RelayStream<[DeviceRow]> { observe { $0.devices } }

    func models(_ deviceId: DocID) -> RelayStream<[ModelChoice]?> { observe { $0.deviceModels(deviceId) } }

    func rename(_ deviceId: DocID, name: String) async throws {
        try await mutate { world in
            if let i = world.devices.firstIndex(where: { $0.id == deviceId }) { world.devices[i].name = name }
        }
    }

    func revoke(_ deviceId: DocID) async throws {
        try await mutate { world in
            world.devices.removeAll(where: { $0.id == deviceId })
            world.sessions.removeAll(where: { $0.detail.deviceId == deviceId })
        }
    }

    func revokeOthers() async throws -> Int {
        try await mutate { world in
            let others = world.devices.filter { !$0.isCurrent }
            for device in others {
                world.devices.removeAll(where: { $0.id == device.id })
                world.sessions.removeAll(where: { $0.detail.deviceId == device.id })
            }
            return others.count
        }
    }

    // MARK: AccountAPI

    func me() -> RelayStream<AccountInfo?> { observe { $0.me } }

    func pendingLogin(userCode: String) -> RelayStream<PendingLoginInfo?> {
        observe { _ in
            guard UserCode.normalize(userCode) != nil else { return nil }
            let now = Date().milliseconds
            return PendingLoginInfo(
                userCode: userCode, kind: .computer, name: "Linux workstation", platform: "Linux 6.8 x86_64",
                client: "crok 1.0.45", createdAt: now - 40_000, expiresAt: now + 560_000, status: "pending")
        }
    }

    func approve(userCode: String) async throws -> ApprovedDevice {
        try await mutate(.milliseconds(500)) { world in
            let id = world.newId("device")
            world.devices.append(
                DeviceRow(
                    id: id, kind: .computer, name: "Linux workstation", platform: "Linux 6.8 x86_64", client: "crok 1.0.45",
                    createdAt: Date().milliseconds, lastSeenAt: Date().milliseconds, online: false, isCurrent: false,
                    liveSessionCount: 0))
            return ApprovedDevice(deviceId: id, kind: .computer, name: "Linux workstation")
        }
    }

    func deny(userCode: String) async throws {}
}

/// Device sign-in without a server: shows a code and, when asked to, approves it after a few seconds.
final class DemoDeviceAuthService: DeviceAuthService, @unchecked Sendable {
    private let approveAfter: TimeInterval?
    private let lock = NSLock()
    private var startedAt: Date?

    init(approveAfter: TimeInterval?) {
        self.approveAfter = approveAfter
    }

    func start(kind: DeviceKind, name: String, platform: String, client: String) async throws -> DeviceAuthStart {
        try await Task.sleep(for: .milliseconds(400))
        lock.withLock { startedAt = Date() }
        return DeviceAuthStart(
            deviceCode: "crd_demo", userCode: "BCDF-GHJK", verificationUrl: "https://crok.example/link",
            verificationUrlComplete: "https://crok.example/link?code=BCDF-GHJK", expiresAt: Date().milliseconds + 600_000,
            interval: 2)
    }

    func poll(deviceCode: String) async throws -> DeviceAuthPoll {
        let started = lock.withLock { startedAt ?? Date() }
        if let approveAfter, Date().timeIntervalSince(started) >= approveAfter {
            return .approved(
                DeviceApproval(
                    deviceId: "demo-phone", refreshToken: "crr_demo", accessToken: "demo.jwt.token",
                    accessTokenExpiresAt: Date().milliseconds + 3_600_000,
                    user: AccountUser(name: "Charlie Lee", email: "charlie@example.com", imageUrl: nil)))
        }
        return .pending
    }

    func logout(refreshToken: String) async throws {}
}
