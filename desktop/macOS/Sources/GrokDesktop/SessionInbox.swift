import Foundation

/// The sidebar and keyboard shortcut use the same queue. Only lightweight session metadata
/// belongs here. In particular, a live tool request can contain a password, a file or a screen.
struct SessionInbox {
    enum Reason: Equatable {
        case permission, question, computer, waiting, failed, unread, working

        var priority: Int {
            switch self {
            case .permission, .question, .computer, .waiting: return 0
            case .failed: return 1
            case .unread: return 2
            case .working: return 3
            }
        }

        var title: String {
            switch self {
            case .permission: return L10n.t("inbox_permission", "Permission")
            case .question: return L10n.t("inbox_question", "Question")
            case .computer: return L10n.t("device_computer_use", "Computer use")
            case .waiting: return L10n.t("device_state_waiting", "Waiting for you")
            case .failed: return L10n.t("inbox_failed", "Failed")
            case .unread: return L10n.t("unread", "Unread")
            case .working: return L10n.t("device_state_working", "Working")
            }
        }
    }

    struct Item: Identifiable, Equatable {
        let id: String
        let title: String
        let location: String
        let reason: Reason
        let date: Date
        let taskID: UUID?
    }

    private(set) var items: [Item] = []
    private(set) var working: [Item] = []

    /// An open viewer and its relay row represent the same session. Keep one entry, preferring
    /// concrete requests from the live harness over the last status from the relay.
    mutating func add(task: Conversation?, run: RunState?, remote: RemoteSessionEntry? = nil,
                      activity: RemoteSessionActivity?, online: Bool, location: String,
                      unread: Bool, reviewed: Date?) {
        guard task?.isArchived != true else { return }
        let date = max(task?.updatedAt ?? .distantPast, activity?.lastActivityAt ?? .distantPast)
        let seen = reviewed.map { $0 >= date } ?? false
        let reason: Reason
        var since = date
        if online, let approval = run?.approvals.first {
            reason = approval.device?.computer == true ? .computer : .permission
            since = approval.requestedAt
        } else if online, let question = run?.questions.first {
            reason = .question
            since = question.requestedAt
        } else if let activity, activity.status == "waiting" {
            guard online && activity.running else { return }
            switch activity.pendingKind {
            case "permission": reason = .permission
            case "question": reason = .question
            default: reason = .waiting
            }
            since = activity.lastActivityAt
        } else if online && (activity?.isBusy == true || run?.isRunning == true || run?.isConfiguring == true) {
            reason = .working
        } else if run?.phase == "Needs attention" || activity?.status == "error" {
            guard !seen else { return }
            reason = .failed
        } else if activity?.starting == true {
            guard online else { return }
            reason = .working
        } else if (unread || (activity?.unread == true && !seen)),
                  (activity?.status ?? "idle") == "idle", run?.phase != "Stopped" {
            reason = .unread
        } else {
            return
        }
        guard let id = remote?.sessionID ?? task?.id.uuidString else { return }
        let item = Item(id: id, title: task?.title ?? remote?.title ?? "", location: location,
                        reason: reason, date: since, taskID: task?.id)
        if reason == .working { working.append(item) }
        else { items.append(item) }
    }

    mutating func order() {
        func before(_ lhs: Item, _ rhs: Item) -> Bool {
            if lhs.reason.priority != rhs.reason.priority { return lhs.reason.priority < rhs.reason.priority }
            if lhs.date != rhs.date { return lhs.reason.priority == 0 ? lhs.date < rhs.date : lhs.date > rhs.date }
            return lhs.id < rhs.id
        }
        items.sort(by: before)
        working.sort(by: before)
    }

    func next(excluding current: UUID?) -> Item? {
        guard let current, let index = items.firstIndex(where: { $0.taskID == current }) else { return items.first }
        guard items.count > 1 else { return nil }
        return items[(index + 1) % items.count]
    }
}

extension AppStore {
    var sessionInbox: SessionInbox {
        var inbox = SessionInbox()
        let connected = remoteLink == nil || remoteLink?.state == .connected
        let projects = Dictionary(state.projects.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
        var viewers: [String: Conversation] = [:]
        for task in state.conversations {
            if let session = task.sessionID, RemoteSessions.isRemote(session) {
                viewers[session] = task.listing
                continue
            }
            let relay = task.sessionID.flatMap { startedHereActivity[$0] }
            inbox.add(task: task, run: runs[task.id], activity: relay, online: relay == nil || connected || clients[task.id] != nil,
                      location: task.remote?.computer ?? projects[task.projectID] ?? "",
                      unread: unreadConversationIDs.contains(task.id), reviewed: reviewedActivity[task.id])
        }
        var seen = state.deletedSessionIDs
        for computer in remoteComputers {
            for project in computer.projects {
                let location = [computer.name, project.name].filter { !$0.isEmpty }.joined(separator: " · ")
                for entry in project.sessions where seen.insert(entry.sessionID).inserted {
                    let task = viewers[entry.sessionID]
                    let id = task?.id
                    let online = connected && computer.online
                    inbox.add(task: task, run: id.flatMap { runs[$0] }, remote: entry,
                              activity: entry.activity, online: online, location: location,
                              unread: id.map { unreadConversationIDs.contains($0) } ?? false,
                              reviewed: id.flatMap { reviewedActivity[$0] })
                }
            }
        }
        inbox.order()
        return inbox
    }

    /// Resolve again on activation. A phone might have already answered or the session may
    /// have disappeared. Selection preserves drafts and leaves approval to the existing cards.
    func openInboxItem(_ item: SessionInbox.Item) {
        showInbox = false
        let inbox = sessionInbox
        let list = item.reason == .working ? inbox.working : inbox.items
        guard let current = list.first(where: { $0.id == item.id }) else { return }
        if let id = current.taskID, let task = task(id) {
            selectConversation(task)
        } else {
            for computer in remoteComputers {
                if let entry = computer.sessions.first(where: { $0.sessionID == item.id }) {
                    openRemoteSession(entry, on: computer)
                    return
                }
            }
        }
    }
}
