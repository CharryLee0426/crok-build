import AppKit
import SwiftUI
import XCTest
@testable import GrokDesktop

@MainActor
final class A2UITests: XCTestCase {
    // MARK: - Unit Tests

    func testA2UIValueCodableRoundTrip() throws {
        let original: A2UIValue = .object([
            "null": .null,
            "flag": .bool(true),
            "count": .number(42),
            "ratio": .number(3.5),
            "name": .string("Crok"),
            "tags": .array([.string("a2ui"), .number(1)]),
            "nested": .object(["ok": .bool(false)]),
        ])
        let data = try JSONEncoder().encode(original)
        let decoded = try JSONDecoder().decode(A2UIValue.self, from: data)
        XCTAssertEqual(decoded, original)
        XCTAssertEqual(decoded.objectValue?["count"]?.stringValue, "42")
        XCTAssertEqual(decoded.objectValue?["flag"]?.boolValue, true)
    }

    func testA2UIPointerResolveSetEscapeDeleteAndFunctions() {
        var model: A2UIValue = .object([:])
        model = A2UIPointer.set(model, pointer: "/user/email", value: .string("dev@example.com"))
        model = A2UIPointer.set(model, pointer: "/meta/a~1b/c~0d", value: .string("escaped"))
        model = A2UIPointer.set(model, pointer: "/count", value: .number(25))

        XCTAssertEqual(A2UIPointer.resolve(model, pointer: "/user/email"), .string("dev@example.com"))
        XCTAssertEqual(A2UIPointer.resolve(model, pointer: "/meta/a~1b/c~0d"), .string("escaped"))

        // Deletion via .null
        model = A2UIPointer.set(model, pointer: "/meta/a~1b/c~0d", value: .null)
        XCTAssertEqual(A2UIPointer.resolve(model, pointer: "/meta/a~1b/c~0d"), .null)

        // Built-in Basic Catalog functions
        let reqPass = A2UIPointer.resolveDynamic(
            A2UIValue(any: ["@call": "required", "args": ["value": ["@path": "/user/email"]]]),
            dataModel: model
        )
        XCTAssertEqual(reqPass, .bool(true))

        let emailPass = A2UIPointer.resolveDynamic(
            A2UIValue(any: ["@call": "email", "args": ["value": ["@path": "/user/email"]]]),
            dataModel: model
        )
        XCTAssertEqual(emailPass, .bool(true))

        let lenFail = A2UIPointer.resolveDynamic(
            A2UIValue(any: ["@call": "length", "args": ["value": "hi", "min": 5]]),
            dataModel: model
        )
        XCTAssertEqual(lenFail, .bool(false))

        let numPass = A2UIPointer.resolveDynamic(
            A2UIValue(any: ["@call": "numeric", "args": ["value": ["@path": "/count"], "min": 10, "max": 50]]),
            dataModel: model
        )
        XCTAssertEqual(numPass, .bool(true))

        let numFail = A2UIPointer.resolveDynamic(
            A2UIValue(any: ["@call": "numeric", "args": ["value": ["@path": "/count"], "max": 10]]),
            dataModel: model
        )
        XCTAssertEqual(numFail, .bool(false))

        let andPass = A2UIPointer.resolveDynamic(
            A2UIValue(any: ["@call": "and", "args": ["values": [true, ["@call": "not", "args": ["value": false]]]]]),
            dataModel: model
        )
        XCTAssertEqual(andPass, .bool(true))

        let orPass = A2UIPointer.resolveDynamic(
            A2UIValue(any: ["@call": "or", "args": ["values": [false, ["@call": "equal", "args": ["a": 25, "b": ["@path": "/count"]]]]]]),
            dataModel: model
        )
        XCTAssertEqual(orPass, .bool(true))

        let formatted = A2UIPointer.resolveDynamic(
            A2UIValue(any: ["@call": "formatString", "args": ["value": "Contact: ${/user/email} (${/count})"]]),
            dataModel: model
        )
        XCTAssertEqual(formatted, .string("Contact: dev@example.com (25)"))

        XCTAssertFalse(A2UIPointer.isSafeURL("javascript:alert(1)"))
        XCTAssertFalse(A2UIPointer.isSafeURL("vbscript:msgbox(1)"))
        XCTAssertFalse(A2UIPointer.isSafeURL("data:text/html,<script>"))
        XCTAssertTrue(A2UIPointer.isSafeURL("https://example.com/card.png"))
    }

    func testA2UIMaterializerV08StreamingOrderAndWrappedComponents() {
        let envelopes: [[String: Any]] = [
            [
                "surfaceUpdate": [
                    "surfaceId": "weather_card",
                    "components": [
                        [
                            "id": "main_col",
                            "component": [
                                "Column": ["children": ["explicitList": ["hdr", "rows"]]],
                            ],
                        ],
                        [
                            "id": "hdr",
                            "component": [
                                "Text": ["text": ["literalString": "San Francisco"], "usageHint": "h2"],
                            ],
                        ],
                        [
                            "id": "rows",
                            "component": [
                                "List": ["children": ["template": ["componentId": "row_tpl", "dataBinding": "/days"]]],
                            ],
                        ],
                        [
                            "id": "row_tpl",
                            "component": [
                                "Text": ["text": ["literalString": "fallback", "path": "label"]],
                            ],
                        ],
                    ],
                ],
            ],
            [
                "dataModelUpdate": [
                    "surfaceId": "weather_card",
                    "path": "/",
                    "contents": [
                        ["key": "city", "valueString": "SF"],
                        ["key": "temp", "valueNumber": 68],
                        ["key": "sunny", "valueBoolean": true],
                    ],
                ],
            ],
            [
                "beginRendering": [
                    "surfaceId": "weather_card",
                    "root": "main_col",
                    "title": "SF Weather",
                ],
            ],
        ]

        let snaps = A2UIMaterializer.materialize(envelopes)
        XCTAssertEqual(snaps.count, 1)
        let snap = snaps[0]
        XCTAssertEqual(snap.surfaceID, "weather_card")
        XCTAssertEqual(snap.root, "main_col")
        XCTAssertEqual(snap.title, "SF Weather")
        XCTAssertEqual(snap.components.count, 4)
        XCTAssertEqual(snap.components[0].props["children"], .array([.string("hdr"), .string("rows")]))
        XCTAssertEqual(snap.components[1].props["text"], .string("San Francisco"))
        XCTAssertEqual(snap.components[1].props["variant"], .string("h2"))
        XCTAssertEqual(snap.components[2].props["children"], .object(["componentId": .string("row_tpl"), "path": .string("/days")]))
        XCTAssertEqual(snap.components[3].props["text"], .object(["@path": .string("label")]))
        XCTAssertEqual(A2UIPointer.resolve(snap.dataModel, pointer: "/city"), .string("SF"))
        XCTAssertEqual(A2UIPointer.resolve(snap.dataModel, pointer: "/temp"), .number(68))
        XCTAssertEqual(A2UIPointer.resolve(snap.dataModel, pointer: "/sunny"), .bool(true))
    }

    func testA2UIMarkdownExtractorFencedBlocksAndIgnoresPlainJSON() {
        let plainJSON = """
        Here is some config JSON:
        ```json
        {"version":"1.0","createSurface":{"surfaceId":"ignored","components":[{"id":"root","component":"Text","text":"No"}]}}
        ```
        """
        XCTAssertTrue(A2UIMarkdownExtractor.extractSurfaces(from: plainJSON).isEmpty, "regular json fences must not be hijacked")

        let a2uiFence = """
        Here is an interactive summary card:
        ```a2ui
        {"version":"1.0","createSurface":{"surfaceId":"inline_card","title":"Quick Summary","components":[{"id":"root","component":"Text","text":"All checks green!"}]}}
        ```
        """
        let extracted = A2UIMarkdownExtractor.extractSurfaces(from: a2uiFence)
        XCTAssertEqual(extracted.count, 1)
        XCTAssertEqual(extracted[0].surfaceID, "inline_card")
        XCTAssertEqual(extracted[0].title, "Quick Summary")
        XCTAssertEqual(extracted[0].components.first?.props["text"], .string("All checks green!"))
    }

    func testTranscriptReducerAppliesA2UISurfaceRawOutputAndDeduplicates() {
        var messages: [Message] = []
        let snapshotDict: [String: Any] = [
            "version": "1.0",
            "surfaceId": "deploy_card",
            "root": "root",
            "title": "Deploy",
            "components": [
                ["id": "root", "component": "Text", "text": "Staging"],
            ],
            "dataModel": ["env": "staging"],
            "deleted": false,
        ]

        // 1. Live a2ui_surface update inserts an inline .a2ui message.
        let idx1 = TranscriptReducer.apply([
            "sessionUpdate": "a2ui_surface",
            "surface_id": "deploy_card",
            "title": "Deploy",
            "snapshot": snapshotDict,
            "deleted": false,
        ], to: &messages)
        XCTAssertEqual(idx1, 0)
        XCTAssertEqual(messages.count, 1)
        XCTAssertEqual(messages[0].kind, .a2ui)
        XCTAssertEqual(messages[0].toolID, "a2ui:deploy_card")
        XCTAssertEqual(messages[0].a2uiSurface?.revision, 1)

        // 2. Subsequent tool_call_update carrying the identical rawOutput snapshot does NOT duplicate or churn revision.
        _ = TranscriptReducer.apply([
            "sessionUpdate": "tool_call_update",
            "toolCallId": "call-1",
            "title": "Render UI",
            "status": "completed",
            "rawOutput": [
                "type": "RenderA2ui",
                "ok": true,
                "surface_ids": ["deploy_card"],
                "message": "Rendered",
                "snapshots": [snapshotDict],
            ],
        ], to: &messages)
        XCTAssertEqual(messages.filter { $0.kind == .a2ui }.count, 1)
        XCTAssertEqual(messages.first { $0.kind == .a2ui }?.a2uiSurface?.revision, 1)

        // 3. Updated dataModel bumps revision in place.
        var updatedSnap = snapshotDict
        updatedSnap["dataModel"] = ["env": "prod"]
        _ = TranscriptReducer.apply([
            "sessionUpdate": "a2ui_surface",
            "surface_id": "deploy_card",
            "title": "Deploy",
            "snapshot": updatedSnap,
            "deleted": false,
        ], to: &messages)
        XCTAssertEqual(messages.filter { $0.kind == .a2ui }.count, 1)
        XCTAssertEqual(messages[0].a2uiSurface?.revision, 2)
        XCTAssertEqual(A2UIPointer.resolve(messages[0].a2uiSurface!.dataModel, pointer: "/env"), .string("prod"))

        // 4. TranscriptReducer.sameContent distinguishes differing A2UI snapshots.
        var copy = messages
        XCTAssertTrue(TranscriptReducer.sameContent(messages, copy))
        copy[0].a2uiSurface?.dataModel = .object(["env": .string("canary")])
        XCTAssertFalse(TranscriptReducer.sameContent(messages, copy))
    }

    func testTranscriptArchivePersistsAndReloadsA2UICards() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("a2ui-archive-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }

        let archive = TranscriptArchive(stateFile: dir.appendingPathComponent("state.json"))
        let surface = A2UISurfaceSnapshot(
            surfaceID: "persisted_card",
            title: "Persisted Card",
            components: [
                A2UIComponent(id: "root", component: "Column", props: ["children": .array([.string("t")])]),
                A2UIComponent(id: "t", component: "Text", props: ["text": .string("Hello Archive"), "variant": .string("h2")]),
            ],
            dataModel: .object(["step": .number(3)])
        )
        let convID = UUID()
        let projectID = UUID()
        let msg = Message(kind: .a2ui, text: "Persisted Card", toolID: "a2ui:persisted_card", status: "active", a2uiSurface: surface)
        try archive.save([Conversation(id: convID, projectID: projectID, messages: [msg])])

        var loaded = [Conversation(id: convID, projectID: projectID, messages: [])]
        archive.load(into: &loaded)
        XCTAssertEqual(loaded[0].messages.count, 1)
        XCTAssertEqual(loaded[0].messages[0].kind, .a2ui)
        XCTAssertEqual(loaded[0].messages[0].a2uiSurface, surface)
    }

    // MARK: - Component Tests

    func testTranscriptA2UIRowRendersFullHeightWithoutCollapsing() throws {
        let surface = A2UISurfaceSnapshot(
            surfaceID: "layout_card",
            title: "Deployment Options",
            components: [
                A2UIComponent(id: "root", component: "Column", props: ["children": .array([.string("h"), .string("p"), .string("b")])]),
                A2UIComponent(id: "h", component: "Text", props: ["text": .string("Choose a release channel"), "variant": .string("h2")]),
                A2UIComponent(id: "p", component: "ChoicePicker", props: [
                    "label": .string("Environment"),
                    "variant": .string("mutuallyExclusive"),
                    "options": .array([
                        .object(["label": .string("Staging"), "value": .string("staging")]),
                        .object(["label": .string("Production"), "value": .string("prod")]),
                    ]),
                    "value": .object(["@path": .string("/env")]),
                ]),
                A2UIComponent(id: "b", component: "Button", props: [
                    "label": .string("Deploy Now"),
                    "variant": .string("primary"),
                    "action": .object(["event": .object(["name": .string("deploy")])]),
                ]),
            ],
            dataModel: .object(["env": .string("staging")])
        )
        let activeMsg = Message(kind: .a2ui, text: "Deployment Options", toolID: "a2ui:layout_card", status: "active", a2uiSurface: surface)
        var deletedSurface = surface
        deletedSurface.surfaceID = "closed_card"
        deletedSurface.deleted = true
        let deletedMsg = Message(kind: .a2ui, text: "Closed Card", toolID: "a2ui:closed_card", status: "deleted", a2uiSurface: deletedSurface)
        let messages = [Message(kind: .user, text: "Show deploy card"), activeMsg, deletedMsg]

        let list = TranscriptListView(frame: NSRect(x: 0, y: 0, width: 900, height: 1200))
        let window = NSWindow(contentRect: list.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = list
        defer { window.contentView = nil }

        list.apply(messages: messages, display: TranscriptDisplay(conversation: UUID()))
        list.layoutSubtreeIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))

        let activeRow = try XCTUnwrap(list.rowView(for: activeMsg.id) as? TranscriptA2UIRow)
        let activeFrame = try XCTUnwrap(list.rowFrame(for: activeMsg.id))
        XCTAssertGreaterThan(activeRow.frame.height, 120, "inline A2UI card must take full intrinsic height, never collapse")
        XCTAssertEqual(activeRow.frame.height, activeFrame.height)

        let deletedRow = try XCTUnwrap(list.rowView(for: deletedMsg.id) as? TranscriptA2UIRow)
        XCTAssertGreaterThanOrEqual(deletedRow.frame.height, 40)
        XCTAssertLessThan(deletedRow.frame.height, activeRow.frame.height, "deleted A2UI card should render compactly")
    }

    func testA2UIChecksAndMarkdownExport() {
        let emailComp = A2UIComponent(
            id: "email",
            component: "TextField",
            props: ["label": .string("Email"), "value": .object(["@path": .string("/email")])],
            checks: [
                A2UIValue(any: ["condition": ["@call": "required", "args": ["value": ["@path": "/email"]]], "message": "Email required"]),
                A2UIValue(any: ["condition": ["@call": "email", "args": ["value": ["@path": "/email"]]], "message": "Invalid email"]),
            ]
        )
        XCTAssertEqual(A2UIPointer.evaluateChecks(emailComp, dataModel: .object(["email": .string("")])), ["Email required"])
        XCTAssertEqual(A2UIPointer.evaluateChecks(emailComp, dataModel: .object(["email": .string("not-an-email")])), ["Invalid email"])
        XCTAssertEqual(A2UIPointer.evaluateChecks(emailComp, dataModel: .object(["email": .string("ok@example.com")])), [])

        let surface = A2UISurfaceSnapshot(surfaceID: "s1", title: "Release Card", components: [emailComp])
        let exported = TranscriptMarkdownExport.render([
            Message(kind: .user, text: "Deploy"),
            Message(kind: .a2ui, text: "Release Card", toolID: "a2ui:s1", a2uiSurface: surface),
        ])
        XCTAssertTrue(exported.contains("[Interactive Card: Release Card]"))
    }

    // MARK: - End-to-End Tests (mock-grok.py ACP harness)

    private func eventually(_ predicate: () -> Bool, timeout: TimeInterval = 8, file: StaticString = #filePath, line: UInt = #line) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while !predicate() && Date() < deadline { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertTrue(predicate(), "Condition was not reached before timeout", file: file, line: line)
    }

    func testEndToEndZeroConfigA2UICardActionReconnectAndDismiss() async throws {
        let fixtureURL = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("Fixtures/mock-grok.py")
        guard FileManager.default.isExecutableFile(atPath: fixtureURL.path) else {
            throw XCTSkip("Requires executable mock-grok.py fixture")
        }

        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("a2ui-e2e-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let defaultsName = "GrokDesktopTests.A2UI.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: defaultsName)!
        let store = AppStore(stateFile: directory.appendingPathComponent("state.json"), defaults: defaults, binaryPath: fixtureURL.path)
        defer {
            store.shutdown()
            defaults.removePersistentDomain(forName: defaultsName)
            try? FileManager.default.removeItem(at: directory)
        }

        let project = Project(path: directory.path)
        store.state = DesktopState(projects: [project], conversations: [], selectedProjectID: project.id, selectedConversationID: nil)

        // 1. Send a normal prompt triggering A2UI with zero user configuration.
        store.send(displayText: "fixture:a2ui")
        try await eventually {
            guard let messages = store.conversation?.messages else { return false }
            return !store.run.isRunning && messages.contains { $0.kind == .a2ui && $0.a2uiSurface?.surfaceID == "fixture_deploy_card" }
        }

        let convID = try XCTUnwrap(store.state.selectedConversationID)
        let initialCard = try XCTUnwrap(store.conversation?.messages.first { $0.kind == .a2ui }?.a2uiSurface)
        XCTAssertEqual(initialCard.title, "Deploy Release")
        XCTAssertEqual(A2UIPointer.resolve(initialCard.dataModel, pointer: "/env"), .string("staging"))

        // 2. Simulate disconnected ACP client (e.g., reopened app) and trigger an A2UI action —
        //    sendA2UIAction must transparently reconnect, send _x.ai/a2ui/action, and update the card in place!
        store.discardConnection(convID)
        store.sendA2UIAction(
            surfaceID: "fixture_deploy_card",
            name: "deploy",
            sourceComponentID: "go",
            context: ["env": "prod"],
            dataModel: ["env": "prod"],
            conversationID: convID
        )
        try await eventually {
            guard !store.run.isRunning,
                  let card = store.conversation?.messages.first(where: { $0.kind == .a2ui && $0.toolID == "a2ui:fixture_deploy_card" })?.a2uiSurface else { return false }
            return A2UIPointer.resolve(card.dataModel, pointer: "/confirmed") == .bool(true)
        }
        let updatedCard = try XCTUnwrap(store.conversation?.messages.first { $0.kind == .a2ui }?.a2uiSurface)
        XCTAssertEqual(A2UIPointer.resolve(updatedCard.dataModel, pointer: "/env"), .string("prod"))
        XCTAssertGreaterThan(updatedCard.revision, initialCard.revision)
        XCTAssertTrue(store.conversation?.messages.contains { $0.kind == .assistant && $0.text.contains("Confirmed `deploy` for prod") } == true)

        // 3. Dismissing removes the card from both RunState and the persisted transcript.
        store.dismissA2UISurface("fixture_deploy_card", conversationID: convID)
        XCTAssertTrue(store.runs[convID]?.a2uiSurfaces.isEmpty ?? true)
        XCTAssertFalse(store.conversation?.messages.contains { $0.kind == .a2ui } ?? true)
    }

    func testReceiveWrappedSessionUpdateReplayPopulatesInlineA2UICard() {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("a2ui-replay-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let defaultsName = "GrokDesktopTests.A2UIReplay.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: defaultsName)!
        let store = AppStore(stateFile: directory.appendingPathComponent("state.json"), defaults: defaults, binaryPath: "/nonexistent")
        defer {
            store.shutdown()
            defaults.removePersistentDomain(forName: defaultsName)
            try? FileManager.default.removeItem(at: directory)
        }

        let project = Project(path: directory.path)
        let conv = Conversation(projectID: project.id, sessionID: "sess-replay-1")
        store.state = DesktopState(projects: [project], conversations: [conv], selectedProjectID: project.id, selectedConversationID: conv.id)
        store.replaying.insert(conv.id)

        // Leader-mode replay wraps `x.ai/session/update` in a nested `params` object.
        let wrappedParams: [String: Any] = [
            "params": [
                "sessionId": "sess-replay-1",
                "update": [
                    "sessionUpdate": "a2ui_surface",
                    "surface_id": "replayed_card",
                    "title": "Replayed Card",
                    "snapshot": [
                        "version": "1.0",
                        "surfaceId": "replayed_card",
                        "root": "root",
                        "title": "Replayed Card",
                        "components": [["id": "root", "component": "Text", "text": "Restored"]],
                        "dataModel": [:],
                        "deleted": false,
                    ],
                    "deleted": false,
                ],
            ],
        ]
        let handled = store.receiveFeatureNotification("x.ai/session/update", params: wrappedParams, id: conv.id)
        XCTAssertTrue(handled)
        XCTAssertEqual(store.importBuffers[conv.id]?.count, 1)
        XCTAssertEqual(store.importBuffers[conv.id]?.first?.kind, .a2ui)
        XCTAssertEqual(store.importBuffers[conv.id]?.first?.a2uiSurface?.surfaceID, "replayed_card")
    }

    // MARK: - Native macOS Desktop E2E Screenshots (`CROK_DESKTOP_SNAPSHOT_DIR`)

    private func captureDesktopView<V: View>(
        _ view: V,
        size: CGSize,
        appearance: NSAppearance.Name,
        to url: URL
    ) async throws {
        let host = NSHostingView(rootView: view.background(Theme.canvas))
        host.frame = CGRect(origin: .zero, size: size)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = NSAppearance(named: appearance)
        window.contentView = host
        defer { window.contentView = nil }

        host.layoutSubtreeIfNeeded()
        if let warmup = host.bitmapImageRepForCachingDisplay(in: host.bounds) {
            host.cacheDisplay(in: host.bounds, to: warmup)
        }
        try await Task.sleep(nanoseconds: 700_000_000)
        host.layoutSubtreeIfNeeded()
        try await Task.sleep(nanoseconds: 250_000_000)
        host.layoutSubtreeIfNeeded()

        guard let bitmap = host.bitmapImageRepForCachingDisplay(in: host.bounds) else {
            throw XCTSkip("No bitmap representation available")
        }
        host.cacheDisplay(in: host.bounds, to: bitmap)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try XCTUnwrap(bitmap.representation(using: .png, properties: [:])).write(to: url)
    }

    func testRenderA2UIDesktopE2ESnapshots() async throws {
        guard let outputDir = ProcessInfo.processInfo.environment["CROK_DESKTOP_SNAPSHOT_DIR"], !outputDir.isEmpty else {
            throw XCTSkip("Set CROK_DESKTOP_SNAPSHOT_DIR to capture macOS Desktop A2UI screenshots")
        }
        let fixtureURL = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("Fixtures/mock-grok.py")
        guard FileManager.default.isExecutableFile(atPath: fixtureURL.path) else {
            throw XCTSkip("Requires executable mock-grok.py fixture")
        }

        let outURL = URL(fileURLWithPath: outputDir, isDirectory: true)
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("a2ui-snap-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let defaultsName = "GrokDesktopTests.A2UISnap.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: defaultsName)!
        let store = AppStore(stateFile: directory.appendingPathComponent("state.json"), defaults: defaults, binaryPath: fixtureURL.path)
        defer {
            store.shutdown()
            defaults.removePersistentDomain(forName: defaultsName)
            try? FileManager.default.removeItem(at: directory)
        }

        let project = Project(path: directory.path)
        store.state = DesktopState(projects: [project], conversations: [], selectedProjectID: project.id, selectedConversationID: nil)

        // 1. Live mock-grok.py ACP zero-config turn -> inline A2UI card in real ConversationView!
        store.send(displayText: "Show me an interactive deployment card to choose the release environment.", promptText: "fixture:a2ui")
        try await eventually {
            guard let messages = store.conversation?.messages else { return false }
            return !store.run.isRunning && messages.contains { $0.kind == .a2ui && $0.a2uiSurface?.surfaceID == "fixture_deploy_card" }
        }
        let convID = try XCTUnwrap(store.state.selectedConversationID)
        let size = CGSize(width: 960, height: 820)
        try await captureDesktopView(
            ConversationView().desktopEnvironment(store).frame(width: size.width, height: size.height),
            size: size,
            appearance: .darkAqua,
            to: outURL.appendingPathComponent("desktop-a2ui-1-initial-dark.png")
        )

        // 2. Simulate reconnect + live _x.ai/a2ui/action round-trip updating card in place!
        store.discardConnection(convID)
        store.sendA2UIAction(
            surfaceID: "fixture_deploy_card",
            name: "deploy",
            sourceComponentID: "go",
            context: ["env": "prod"],
            dataModel: ["env": "prod"],
            conversationID: convID
        )
        try await eventually {
            guard !store.run.isRunning,
                  let card = store.conversation?.messages.first(where: { $0.kind == .a2ui && $0.toolID == "a2ui:fixture_deploy_card" })?.a2uiSurface else { return false }
            return A2UIPointer.resolve(card.dataModel, pointer: "/confirmed") == .bool(true)
        }
        try await captureDesktopView(
            ConversationView().desktopEnvironment(store).frame(width: size.width, height: size.height),
            size: size,
            appearance: .darkAqua,
            to: outURL.appendingPathComponent("desktop-a2ui-2-action-updated-dark.png")
        )

        // 3. Rich v0.8/v0.9 + v1.0 multi-widget card + compact closed banner in Light & Dark modes!
        let richEnvelopes: [[String: Any]] = [
            [
                "surfaceUpdate": [
                    "surfaceId": "release_readiness_card",
                    "components": [
                        ["id": "root_col", "component": ["Column": ["children": ["explicitList": ["hero", "subtitle", "tabs_panel", "actions_row"]]]]],
                        ["id": "hero", "component": ["Text": ["text": ["literalString": "Crok Desktop **v2.2.2** — Zero-Config A2UI"], "usageHint": "h2"]]],
                        ["id": "subtitle", "component": ["Text": ["text": ["literalString": "Native SwiftUI card inline in macOS transcript (`v1.0` + `v0.8`/`v0.9`)."], "usageHint": "caption"]]],
                        [
                            "id": "tabs_panel",
                            "component": "Tabs",
                            "tabs": [
                                ["title": "Rollout Settings", "child": "form_card"],
                                ["title": "Verification Summary", "child": "summary_card"],
                            ],
                        ],
                        ["id": "form_card", "component": "Card", "child": "form_col"],
                        ["id": "form_col", "component": "Column", "children": ["channel_picker", "rollout_slider", "email_field", "notify_check"]],
                        [
                            "id": "channel_picker",
                            "component": "ChoicePicker",
                            "label": "Release Channel",
                            "variant": "mutuallyExclusive",
                            "options": [
                                ["label": "Canary", "value": "canary"],
                                ["label": "Staging", "value": "staging"],
                                ["label": "Production", "value": "prod"],
                            ],
                            "value": ["@path": "/channel"],
                        ],
                        ["id": "rollout_slider", "component": "Slider", "label": "Traffic Percentage (%)", "min": 5, "max": 100, "step": 5, "value": ["@path": "/percent"]],
                        ["id": "email_field", "component": "TextField", "label": "On-Call Approver Email", "placeholder": "oncall@x.ai", "value": ["@path": "/approver"]],
                        ["id": "notify_check", "component": "CheckBox", "label": "Post release summary to #releases automatically", "value": ["@path": "/announce"]],
                        ["id": "summary_card", "component": "Card", "child": "summary_text"],
                        ["id": "summary_text", "component": "Text", "text": "All Rust, macOS, iOS, Android, and WebUI A2UI tests passed."],
                        ["id": "actions_row", "component": "Row", "justify": "end", "children": ["docs_btn", "ship_btn"]],
                        ["id": "docs_btn", "component": "Button", "label": "Open Changelog", "variant": "secondary", "action": ["functionCall": ["call": "openUrl", "args": ["url": "https://a2ui.org/specification/v1_0/"]]]],
                        ["id": "ship_btn", "component": "Button", "label": "Approve & Ship", "variant": "primary", "action": ["event": ["name": "ship_release"]]],
                    ],
                ],
            ],
            [
                "dataModelUpdate": [
                    "surfaceId": "release_readiness_card",
                    "path": "/",
                    "contents": [
                        ["key": "channel", "valueString": "prod"],
                        ["key": "percent", "valueNumber": 25],
                        ["key": "approver", "valueString": "oncall@x.ai"],
                        ["key": "announce", "valueBoolean": true],
                    ],
                ],
            ],
            ["beginRendering": ["surfaceId": "release_readiness_card", "root": "root_col", "title": "Release Readiness & Rollout"]],
        ]
        let richSnap = try XCTUnwrap(A2UIMaterializer.materialize(richEnvelopes).first)
        let closedSnap = A2UISurfaceSnapshot(surfaceID: "old_wizard", title: "Setup Wizard", deleted: true)
        let richConv = Conversation(
            projectID: project.id,
            title: "Release Readiness",
            sessionID: "sess-rich-snap",
            messages: [
                Message(kind: .user, text: "Build an interactive release readiness card with rollout controls."),
                Message(kind: .a2ui, text: "Setup Wizard", toolID: "a2ui:old_wizard", status: "deleted", a2uiSurface: closedSnap),
                Message(kind: .a2ui, text: "Release Readiness & Rollout", toolID: "a2ui:release_readiness_card", status: "active", a2uiSurface: richSnap),
            ]
        )
        store.state.conversations.append(richConv)
        store.state.selectedConversationID = richConv.id
        let tallSize = CGSize(width: 960, height: 960)
        try await captureDesktopView(
            ConversationView().desktopEnvironment(store).frame(width: tallSize.width, height: tallSize.height),
            size: tallSize,
            appearance: .aqua,
            to: outURL.appendingPathComponent("desktop-a2ui-3-rich-light.png")
        )
        try await captureDesktopView(
            ConversationView().desktopEnvironment(store).frame(width: tallSize.width, height: tallSize.height),
            size: tallSize,
            appearance: .darkAqua,
            to: outURL.appendingPathComponent("desktop-a2ui-4-rich-dark.png")
        )
    }
}

