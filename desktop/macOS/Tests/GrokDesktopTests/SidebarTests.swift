import AppKit
import SwiftUI
import XCTest
@testable import GrokDesktop

@MainActor
final class SidebarTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("grok-sidebar-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: directory) }

    private func makeStore() -> (AppStore, Project, Project) {
        let store = AppStore(stateFile: directory.appendingPathComponent("state.json"), binaryPath: "/usr/bin/false")
        let app = Project(path: "/tmp/grok-desktop"), api = Project(path: "/tmp/billing-api")
        let now = Date()
        store.state.projects = [app, api]
        store.state.selectedProjectID = app.id
        store.state.conversations = [
            Conversation(projectID: app.id, title: "Oldest app task", updatedAt: now.addingTimeInterval(-9 * 86_400)),
            Conversation(projectID: api.id, title: "Fix invoice rounding", updatedAt: now.addingTimeInterval(-3_600)),
            Conversation(projectID: app.id, title: "Render tables and math", updatedAt: now.addingTimeInterval(-120)),
            Conversation(projectID: app.id, title: "Pinned design notes", updatedAt: now.addingTimeInterval(-2 * 86_400), isPinned: true),
            Conversation(projectID: api.id, title: "Archived migration", updatedAt: now, isArchived: true),
            Conversation(projectID: api.id, title: "Review webhook retries", updatedAt: now.addingTimeInterval(-40 * 86_400)),
        ]
        return (store, app, api)
    }

    func testProjectFoldersListTheirTasksNewestFirstIgnoringPins() {
        let (store, app, api) = makeStore()
        XCTAssertEqual(store.conversations(inProject: app.id).map(\.title), ["Render tables and math", "Pinned design notes", "Oldest app task"])
        XCTAssertEqual(store.conversations(inProject: api.id).map(\.title), ["Fix invoice rounding", "Review webhook retries"])
    }

    func testRecentsCoverEveryProjectNewestFirstAndStartFolded() {
        let (store, _, _) = makeStore()
        XCTAssertFalse(store.recentsExpanded)
        XCTAssertEqual(store.recentConversations.map(\.title), [
            "Render tables and math", "Fix invoice rounding", "Pinned design notes", "Oldest app task", "Review webhook retries"
        ])
        XCTAssertEqual(store.pinnedConversations.map(\.title), ["Pinned design notes"])
        XCTAssertEqual(store.archivedConversations.map(\.title), ["Archived migration"])
    }

    func testSearchSpansProjectsAndFollowsArchiveToggle() {
        let (store, _, _) = makeStore()
        store.search = "i"
        XCTAssertTrue(store.searchResults.allSatisfy { !$0.isArchived })
        XCTAssertTrue(store.searchResults.contains { $0.title == "Fix invoice rounding" })
        store.showArchived = true
        XCTAssertEqual(store.searchResults.map(\.title), ["Archived migration"])
    }

    func testFolderFoldingPersistsAcrossLaunches() throws {
        let (store, app, _) = makeStore()
        XCTAssertTrue(store.isProjectExpanded(app.id))
        store.toggleProjectExpanded(app.id)
        XCTAssertFalse(store.isProjectExpanded(app.id))
        store.flush()
        let reopened = AppStore(stateFile: directory.appendingPathComponent("state.json"), binaryPath: "/usr/bin/false")
        XCTAssertFalse(reopened.isProjectExpanded(app.id))
        XCTAssertFalse(reopened.recentsExpanded, "Recents starts folded on every launch")
    }

    func testRemovingAProjectTakesItsTasksAndLeavesTheRest() throws {
        let (store, app, api) = makeStore()
        let appTasks = store.state.conversations.filter { $0.projectID == app.id }
        store.state.conversations[2].sessionID = "app-session"
        store.selectConversation(store.state.conversations[2])
        store.moveTask(appTasks[0].id, to: 0, in: .project(app.id))
        store.state.pinnedOrder = [appTasks[2].id]
        store.toggleProjectExpanded(app.id)
        store.unreadConversationIDs = [appTasks[0].id]
        store.drafts[.newTask(app.id)] = "An unsent prompt"
        var asked: [String] = []
        store.confirmRemoveProject = { project, taskCount, completion in asked.append("\(project.name): \(taskCount)"); completion(false) }
        store.requestRemoveProject(app.id)
        XCTAssertEqual(asked, ["grok-desktop: 3"])
        XCTAssertEqual(store.state.projects, [app, api], "Cancel keeps the project")

        store.confirmRemoveProject = { _, _, completion in completion(true) }
        store.requestRemoveProject(app.id)
        XCTAssertEqual(store.state.projects, [api])
        XCTAssertEqual(store.state.conversations.map(\.projectID), [api.id, api.id, api.id], "Other projects keep their tasks, archived ones too")
        XCTAssertEqual(store.state.selectedProjectID, api.id, "The selection moves to a project that is still open")
        XCTAssertNil(store.state.selectedConversationID)
        XCTAssertTrue(store.pinnedConversations.isEmpty)
        XCTAssertTrue(store.state.taskOrder.isEmpty && store.state.pinnedOrder.isEmpty && store.state.collapsedProjectIDs.isEmpty)
        XCTAssertTrue(store.unreadConversationIDs.isEmpty && store.drafts.isEmpty)
        XCTAssertTrue(store.state.deletedSessionIDs.isEmpty, "Its sessions stay in the harness and can be imported again")

        store.flush()
        let reopened = AppStore(stateFile: directory.appendingPathComponent("state.json"), binaryPath: "/usr/bin/false")
        XCTAssertEqual(reopened.state.projects, [api])
        XCTAssertEqual(reopened.state.conversations.count, 3)

        store.removeProject(api.id)
        XCTAssertTrue(store.state.projects.isEmpty && store.state.conversations.isEmpty)
        XCTAssertNil(store.state.selectedProjectID)
    }

    func testAProjectWithAWorkingTaskIsNotRemoved() {
        let (store, app, api) = makeStore()
        store.runs[store.state.conversations[1].id, default: RunState()].isRunning = true
        store.removeProject(api.id)
        XCTAssertEqual(store.state.projects, [app, api])
        XCTAssertEqual(store.state.conversations.count, 6)
        XCTAssertEqual(store.banner, "Stop the tasks working in billing-api before removing it")
    }

    func testSelectingATaskClearsItsUnreadMark() {
        let (store, _, _) = makeStore()
        let task = store.state.conversations[1]
        store.unreadConversationIDs = [task.id]
        store.selectConversation(task)
        XCTAssertTrue(store.unreadConversationIDs.isEmpty)
    }

    func testInboxRanksRequestsAcrossFoldersAndPreservesDrafts() throws {
        let (store, app, _) = makeStore()
        let tasks = store.state.conversations
        let now = Date()
        store.toggleProjectExpanded(app.id)
        store.unreadConversationIDs = Set(tasks.map(\.id))
        store.runs[tasks[0].id] = RunState(isRunning: true, questions: [
            QuestionRequest(requestedAt: now, requestID: 1, questions: [], toolCallID: "question")
        ])
        let device = DeviceCall(rawInput: ["variant": "Computer", "action": "type", "text": "private"])
        store.runs[tasks[1].id] = RunState(isRunning: true, approvals: [
            Approval(requestedAt: now.addingTimeInterval(-60), requestID: 2, title: "Type", detail: "private",
                     options: [], device: device, toolCallID: "type")
        ])
        store.runs[tasks[3].id] = RunState(isRunning: true)
        store.runs[tasks[5].id] = RunState(phase: "Needs attention")
        let inbox = store.sessionInbox
        XCTAssertEqual(inbox.items.map(\.reason), [.computer, .question, .failed, .unread])
        XCTAssertEqual(inbox.working.map(\.taskID), [tasks[3].id])
        XCTAssertEqual(inbox.next(excluding: tasks[1].id)?.taskID, tasks[0].id)
        XCTAssertFalse(String(describing: inbox).contains("private"))

        store.selectConversation(tasks[3])
        store.draft = "Still editing"
        store.openInboxItem(try XCTUnwrap(inbox.items.first))
        XCTAssertEqual(store.state.selectedConversationID, tasks[1].id)
        XCTAssertEqual(store.run.approvals.count, 1, "Opening the task never approves a request")
        XCTAssertEqual(store.sessionInbox.items.first?.reason, .computer)
        store.dropAnsweredApproval(["toolCallId": "type"], id: tasks[1].id)
        XCTAssertEqual(store.sessionInbox.items.first?.reason, .question)
        store.openInboxItem(inbox.items[2])
        XCTAssertFalse(store.sessionInbox.items.contains { $0.reason == .failed })
        store.selectConversation(tasks[3])
        XCTAssertEqual(store.draft, "Still editing")
    }

    func testInboxCombinesRemoteViewersAndFiltersStaleWaits() throws {
        let (store, _, _) = makeStore()
        func payload(online: Bool) -> [String: Any] {
            let rows: [[String: Any]] = [
                ["sessionId": "relay:a", "status": "waiting", "pendingKind": "question", "running": true],
                ["sessionId": "relay:b", "status": "waiting", "running": false],
                ["sessionId": "relay:c", "status": "idle", "unread": 4, "lastActivityAt": 10_000],
                ["sessionId": "relay:d", "status": "error", "unread": 1],
                ["sessionId": "relay:e", "status": "running", "running": true],
            ]
            return ["computers": [["deviceId": "other", "deviceName": "Laptop", "online": online,
                                  "projects": [["key": "api", "name": "API", "sessions": rows]]]]]
        }
        store.noteRemoteComputers(payload(online: true))
        let inbox = store.sessionInbox
        XCTAssertEqual(inbox.items.map(\.reason), [.question, .failed, .unread])
        XCTAssertEqual(inbox.working.map(\.id), ["relay:e"])
        let question = try XCTUnwrap(inbox.items.first)
        store.openInboxItem(question)
        XCTAssertEqual(store.conversation?.sessionID, "relay:a")
        XCTAssertEqual(store.sessionInbox.items.map(\.id), ["relay:a", "relay:d", "relay:c"])
        store.openInboxItem(inbox.items[2])
        store.noteRemoteComputers(payload(online: false))
        XCTAssertEqual(store.sessionInbox.items.map(\.id), ["relay:d"])
        XCTAssertTrue(store.sessionInbox.working.isEmpty)
        store.openInboxItem(question)
        XCTAssertEqual(store.conversation?.sessionID, "relay:c", "A stale click must not reopen the old session")
    }

    func testInboxIncludesThisMacsPhoneStartedRequests() throws {
        let (store, _, _) = makeStore()
        let session = try XCTUnwrap(StartedHereSession(json: [
            "sessionId": "local", "title": "Phone task", "cwd": "/tmp/billing-api",
            "status": "waiting", "pendingKind": "permission", "running": true,
        ]))
        store.noteStartedHere([session])
        let waiting = try XCTUnwrap(store.sessionInbox.items.first)
        XCTAssertEqual(waiting.reason, .permission)
        store.openInboxItem(waiting)
        XCTAssertEqual(store.conversation?.sessionID, "local")
        XCTAssertNil(store.conversation?.remote)
    }

    func testCompanionStopOnlyCancelsLocalComputerTurns() {
        let (store, _, _) = makeStore()
        let tasks = store.state.conversations
        store.selectConversation(tasks[0])
        for task in tasks.prefix(3) { _ = store.beginOperation(task.id, phase: "Working") }
        let call: [String: Any] = ["sessionUpdate": "tool_call_update", "toolCallId": "t1",
                                   "rawInput": ["variant": "Computer", "action": "click"]]
        store.enqueueTranscriptUpdate(call, id: tasks[1].id)
        store.state.conversations[2].remote = RemoteTaskInfo(computer: "Laptop", deviceID: "other", cwd: "/api")
        store.enqueueTranscriptUpdate(call, id: tasks[2].id)
        store.runs[tasks[1].id]?.questions = [QuestionRequest(requestID: 3, questions: [])]
        store.cancelComputerTurns(includingWaiting: false)
        XCTAssertEqual(store.runs[tasks[1].id]?.isRunning, true, "Ordinary input while answering leaves a paused task alone")
        store.cancelComputerTurns()
        XCTAssertEqual(store.runs[tasks[1].id]?.phase, "Stopped")
        XCTAssertTrue(store.run.isRunning)
        XCTAssertEqual(store.runs[tasks[2].id]?.isRunning, true)
        _ = store.beginOperation(tasks[1].id, phase: "Working")
        store.cancelComputerTurns()
        XCTAssertEqual(store.runs[tasks[1].id]?.isRunning, true, "A previous turn's tool use is not inherited")
    }

    func testRelativeTimesAreCompact() {
        L10n.setLanguage(.en)
        defer { L10n.setLanguage(.auto) }
        let now = Date()
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-20), now: now), "now")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-5 * 60), now: now), "5m")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-3 * 3_600), now: now), "3h")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-2 * 86_400), now: now), "2d")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-15 * 86_400), now: now), "2w")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-70 * 86_400), now: now), "2mo")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-800 * 86_400), now: now), "2y")
    }

    func testRelativeTimesFollowTheInterfaceLanguage() {
        L10n.setLanguage(.zhHans)
        defer { L10n.setLanguage(.auto) }
        let now = Date()
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-20), now: now), "刚刚")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-60 * 60), now: now), "1小时")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-9 * 3_600), now: now), "9小时")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-6 * 86_400), now: now), "6天")
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-8 * 86_400), now: now), "1周")
        L10n.setLanguage(.ja)
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-6 * 86_400), now: now), "6日")
        L10n.setLanguage(.de)
        XCTAssertEqual(RelativeTime.short(now.addingTimeInterval(-3 * 3_600), now: now), "3 Std")
    }

    /// Writes PNGs of the sidebar when CROK_DESKTOP_SNAPSHOT_DIR is set, for visual review.
    func testRenderSidebarSnapshots() throws {
        guard let output = ProcessInfo.processInfo.environment["CROK_DESKTOP_SNAPSHOT_DIR"] else { throw XCTSkip("Set CROK_DESKTOP_SNAPSHOT_DIR to render snapshots") }
        let (store, _, _) = makeStore()
        store.state.selectedConversationID = store.state.conversations[2].id
        store.unreadConversationIDs = [store.state.conversations[1].id]
        defer { L10n.setLanguage(.auto) }
        for (name, expanded, appearance, language) in [("sidebar-folded-light", false, NSAppearance.Name.aqua, AppLanguage.en),
                                                       ("sidebar-recents-dark", true, .darkAqua, .en),
                                                       ("sidebar-recents-zh-Hans", true, .aqua, .zhHans)] {
            store.recentsExpanded = expanded
            L10n.setLanguage(language)
            try SnapshotRenderer.write(SidebarView().environmentObject(store).frame(width: 280, height: 760),
                                       size: CGSize(width: 280, height: 760), appearance: appearance,
                                       to: URL(fileURLWithPath: output).appendingPathComponent(name + ".png"))
        }
    }
}

/// Renders a SwiftUI view offscreen (xctest windows never become key, but drawing works).
@MainActor
enum SnapshotRenderer {
    static func write<V: View>(_ view: V, size: CGSize, appearance: NSAppearance.Name, to url: URL) throws {
        let host = NSHostingView(rootView: view.background(Theme.canvas))
        host.frame = CGRect(origin: .zero, size: size)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = NSAppearance(named: appearance)
        window.contentView = host
        host.layoutSubtreeIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.4))
        host.layoutSubtreeIfNeeded()
        guard let bitmap = host.bitmapImageRepForCachingDisplay(in: host.bounds) else { throw XCTSkip("No bitmap") }
        host.cacheDisplay(in: host.bounds, to: bitmap)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try XCTUnwrap(bitmap.representation(using: .png, properties: [:])).write(to: url)
    }
}
