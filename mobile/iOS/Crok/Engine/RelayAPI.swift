import Foundation

// The typed facades screens use (Telegram's TelegramEngine idea: `engine.sessions`, `engine.commands`, …). A live
// relay (ConvexMobile) and the demo relay both implement them, so every screen runs unchanged in demo mode.

/// A live query: a new value whenever the relay's result changes. It ends by throwing a `RelayError` when the query
/// fails (ConvexMobile completes a subscription on its first error); `LiveQuery` subscribes again.
typealias RelayStream<T> = AsyncThrowingStream<T, Error>

protocol SessionsAPI: Sendable {
    /// The main list: every non-archived session, grouped by project, in the order shared by every client.
    func groups() -> RelayStream<[ProjectGroup]>
    /// A flat list; the app uses it for the Archived tab.
    func list(archived: Bool) -> RelayStream<[SessionRow]>
    func get(_ sessionDocId: DocID) -> RelayStream<SessionDetail>
    /// Some project keys (all, or one computer's) in their new order.
    func reorderProjects(_ keys: [String]) async throws
    /// Some of one project's sessions in their new order.
    func reorderSessions(projectKey: String, _ sessionDocIds: [DocID]) async throws
    /// With a key, that project's sessions go back to most recent first; without, the projects do.
    func resetOrder(projectKey: String?) async throws
    /// A part of the transcript (`sessions:transcript`), newest first, thoughts and tool calls without their text.
    func transcript(_ sessionDocId: DocID, range: TranscriptRange) -> RelayStream<TranscriptChunk>
    func markRead(_ sessionDocId: DocID) async throws
    func watch(_ sessionDocId: DocID) async throws
    func setPinned(_ sessionDocId: DocID, _ pinned: Bool) async throws
    func setArchived(_ sessionDocId: DocID, _ archived: Bool) async throws
    func remove(_ sessionDocId: DocID) async throws
    /// Starts a session in `path` on a computer (`sessions:create`); the relay lists it at once (`starting`) and a crok
    /// there opens it, applies `model` and `effort` (a model id and a level's option id from `devices:models`; nil for
    /// the computer's default) and runs `text` as its first prompt. The same `clientId` returns the same session.
    /// `attachments`: uploads for the first prompt (sent only when there are some; the text may then be empty).
    func create(
        deviceId: DocID, path: String, text: String?, model: String?, effort: String?, clientId: String,
        attachments: [AttachmentInput]
    ) async throws -> CreatedSession
    /// The session's slash commands as its computer advertises them (`sessions:commands`).
    func slashCommands(_ sessionDocId: DocID) -> RelayStream<SlashCommandList>
    /// Refresh (`sessions:refresh`): every online computer lists all its sessions again now, so the list catches up on
    /// sessions made, renamed or deleted there that the relay missed.
    func refresh() async throws -> RefreshAnswer
    /// The computers still listing for the refresh asked for at `since` (`sessions:refreshState`, `RefreshAnswer.at`).
    func refreshState(since: Double) -> RelayStream<RefreshState>
}

extension SessionsAPI {
    func create(deviceId: DocID, path: String, text: String?, model: String?, effort: String?, clientId: String)
        async throws -> CreatedSession
    {
        try await create(
            deviceId: deviceId, path: path, text: text, model: model, effort: effort, clientId: clientId, attachments: [])
    }
}

protocol CommandsAPI: Sendable {
    /// Throws `OFFLINE` only when the session's computer is offline: a session nobody runs is opened there.
    /// `attachments`: uploads from `FilesAPI`, in order (sent only when there are some; the text may then be empty).
    func sendPrompt(_ sessionDocId: DocID, text: String, clientId: String, attachments: [AttachmentInput])
        async throws -> DocID
    func stop(_ sessionDocId: DocID) async throws -> DocID
    func requestInfo(_ sessionDocId: DocID) async throws -> DocID
    /// Answers the session's pending request; `EXPIRED` once it is no longer pending (another device or the computer
    /// answered first). A permission request takes one of its options; the agent's questions take `"answer"` with
    /// `answers` (nil for anything else), or `"skip"`. `INVALID` for an answer that does not fit the request.
    func answer(_ sessionDocId: DocID, interactionId: String, optionId: String, answers: [QuestionAnswer]?)
        async throws -> DocID
    /// Sets the session's model or thinking level on its computer; the command's `result` holds `{model, effort}`
    /// once applied. `INVALID` for a value its computer does not offer.
    func setConfig(_ sessionDocId: DocID, configId: ConfigOption, value: String) async throws -> DocID
    func get(_ commandId: DocID) -> RelayStream<CommandRecord?>
    func forSession(_ sessionDocId: DocID) -> RelayStream<[PromptCommand]>
    func retry(_ commandId: DocID) async throws
    func discard(_ commandId: DocID) async throws
    func sendA2uiAction(
        _ sessionDocId: DocID,
        surfaceId: String,
        name: String,
        sourceComponentId: String,
        contextJson: String?,
        dataModelJson: String?,
        clientId: String
    ) async throws -> DocID
}

extension CommandsAPI {
    func answer(_ sessionDocId: DocID, interactionId: String, optionId: String) async throws -> DocID {
        try await answer(sessionDocId, interactionId: interactionId, optionId: optionId, answers: nil)
    }

    func sendPrompt(_ sessionDocId: DocID, text: String, clientId: String) async throws -> DocID {
        try await sendPrompt(sessionDocId, text: text, clientId: clientId, attachments: [])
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
        let fallback = "[A2UI Action] \(name) on \(surfaceId) (\(sourceComponentId)) \(contextJson ?? "{}")"
        return try await sendPrompt(sessionDocId, text: fallback, clientId: clientId, attachments: [])
    }
}

/// Uploads for photos and files: `files:uploadUrl`, then a `POST` of the bytes.
protocol FilesAPI: Sendable {
    /// Uploads one file and returns its storage id; `progress` gets the share sent (0…1) as it goes.
    func upload(_ data: Data, contentType: String, progress: @escaping @Sendable (Double) -> Void) async throws -> String
}

/// A relay that takes no uploads (test doubles).
struct NoFiles: FilesAPI {
    func upload(_ data: Data, contentType: String, progress: @escaping @Sendable (Double) -> Void) async throws -> String {
        throw RelayError(.invalid, String(localized: "Upload failed"))
    }
}

protocol DevicesAPI: Sendable {
    func list() -> RelayStream<[DeviceRow]>
    /// What a computer can run (`devices:models`), for the model and thinking pickers of new and open sessions alike;
    /// null while it is offline or before its crok published a list. It changes only with that list. An older relay
    /// without the query fails it: callers fall back to `sessions:get`'s `models`.
    func models(_ deviceId: DocID) -> RelayStream<[ModelChoice]?>
    func rename(_ deviceId: DocID, name: String) async throws
    func revoke(_ deviceId: DocID) async throws
    func revokeOthers() async throws -> Int
}

protocol AccountAPI: Sendable {
    func me() -> RelayStream<AccountInfo?>
    func pendingLogin(userCode: String) -> RelayStream<PendingLoginInfo?>
    func approve(userCode: String) async throws -> ApprovedDevice
    func deny(userCode: String) async throws
}

/// The o11y tab's pages: the cached page, and a request for a newer one that arrives
/// through the same subscription.
protocol O11yAPI: Sendable {
    func page(_ id: String, range: String?, lang: String) -> RelayStream<O11yPageState>
    /// Rebuilds the page from Grafana when it is stale (`force`: pull to refresh). `FORBIDDEN` / `NOT_CONFIGURED`
    /// for an account that may not see it or a relay without a token.
    func refresh(_ id: String, range: String?, lang: String, force: Bool) async throws -> O11yRefreshResult
}

/// What the backend reports about its link to the relay.
enum ConnectionSignal: Sendable, Equatable {
    case network(available: Bool)
    /// The network switched (Wi-Fi to cellular, another Wi-Fi) while staying available.
    case pathChanged
    case socket(connected: Bool)
    /// Query results arrived over the socket (not from a cache or a replay): the connection is live.
    case synced
}

/// One signed-in account's link to the relay. `CrokEngine` owns exactly one and tears it down on sign-out.
protocol RelayBackend: AnyObject, Sendable {
    var sessions: any SessionsAPI { get }
    var commands: any CommandsAPI { get }
    var devices: any DevicesAPI { get }
    var account: any AccountAPI { get }
    var o11y: any O11yAPI { get }
    var files: any FilesAPI { get }

    /// Network and socket changes, starting with the current state.
    func connectionSignals() -> AsyncStream<ConnectionSignal>
    /// Authenticates (retrying while offline) and lets queries run. Returns when authenticated or revoked.
    func start() async
    /// Signs the client out and stops every subscription.
    func shutdown() async
    /// Fetches a fresh access token and hands it to the live client (a live socket answers with fresh results).
    func refreshAuth() async throws
    /// Drops the WebSocket client for a new one; live queries subscribe again on it and keep their values meanwhile,
    /// and calls waiting on the old one are sent again on the new one.
    func replaceClient() async
}

extension RelayBackend {
    /// Backends without a socket (the demo relay, test doubles) have nothing to refresh or replace.
    func refreshAuth() async throws {}
    func replaceClient() async {}
    /// Test doubles serve no o11y: the tab says it is not set up.
    var o11y: any O11yAPI { UnconfiguredO11y() }
    /// Test doubles take no uploads.
    var files: any FilesAPI { NoFiles() }
}

/// A relay with no o11y for this account.
struct UnconfiguredO11y: O11yAPI {
    func page(_ id: String, range: String?, lang: String) -> RelayStream<O11yPageState> {
        AsyncThrowingStream { continuation in
            continuation.yield(O11yPageState(state: .unconfigured))
        }
    }

    func refresh(_ id: String, range: String?, lang: String, force: Bool) async throws -> O11yRefreshResult {
        O11yRefreshResult(status: "failed", builtAt: nil, error: nil)
    }
}

/// The device sign-in calls, made over the HTTP API (no auth needed).
protocol DeviceAuthService: Sendable {
    func start(kind: DeviceKind, name: String, platform: String, client: String) async throws -> DeviceAuthStart
    func poll(deviceCode: String) async throws -> DeviceAuthPoll
    func logout(refreshToken: String) async throws
}

struct LiveDeviceAuthService: DeviceAuthService {
    var http: ConvexHTTPClient

    func start(kind: DeviceKind, name: String, platform: String, client: String) async throws -> DeviceAuthStart {
        try await http.mutation(
            "deviceAuth:start",
            ["kind": .string(kind.rawValue), "name": .string(name), "platform": .string(platform), "client": .string(client)])
    }

    func poll(deviceCode: String) async throws -> DeviceAuthPoll {
        try await http.mutation("deviceAuth:poll", ["deviceCode": .string(deviceCode)])
    }

    func refresh(refreshToken: String) async throws -> DeviceAccessToken {
        try await http.mutation("deviceAuth:refresh", ["refreshToken": .string(refreshToken)])
    }

    func logout(refreshToken: String) async throws {
        let _: Nothing = try await http.mutation("deviceAuth:logout", ["refreshToken": .string(refreshToken)])
    }
}
