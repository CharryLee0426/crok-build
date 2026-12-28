import AppKit
import SwiftUI
import XCTest
@testable import GrokDesktop

/// Browser and computer use in Crok Desktop: how a call is worded in each language, what the
/// approval card shows, and the switches in config.toml.
@MainActor
final class DeviceUseTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("crok-device-use-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        L10n.setLanguage(.en)
    }

    override func tearDownWithError() throws {
        L10n.setLanguage(.auto)
        try? FileManager.default.removeItem(at: directory)
    }

    // MARK: Wording

    func testCallsAreWordedFromTheirInput() throws {
        let click = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Browser", "action": "left_click", "ref": "ref_3"]))
        XCTAssertFalse(click.computer)
        XCTAssertEqual(click.title, "Browser: Click ref_3")
        XCTAssertEqual(click.symbol, "globe")
        XCTAssertEqual(click.approvalDetail, "", "a click has nothing more to show")
        let at = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Computer", "action": "double_click", "coordinate": [640.4, 359.6]]))
        XCTAssertTrue(at.computer)
        XCTAssertEqual(at.phrase, "Double-click (640, 360)")
        XCTAssertEqual(at.symbol, "cursorarrow.rays")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "left_click"])?.phrase, "Click")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Browser", "action": "navigate", "url": "back"])?.phrase, "Go back")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Browser", "action": "scroll", "scroll_direction": "down"])?.phrase, "Scroll down")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Browser", "action": "switch_tab", "tab_id": "tab_2"])?.phrase, "Switch to tab_2")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "wait", "duration": 1.5])?.phrase, "Wait 1.5 s")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "wait", "duration": 2])?.phrase, "Wait 2 s")
        let typed = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Computer", "action": "type", "text": "hello\nworld"]))
        XCTAssertEqual(typed.phrase, "Type “hello world”")
        XCTAssertEqual(typed.approvalDetail, "hello\nworld", "the card shows what would be typed")
        let long = "https://example.com/" + String(repeating: "a", count: 120)
        let open = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Browser", "action": "navigate", "url": long]))
        XCTAssertTrue(open.phrase.hasSuffix("…"))
        XCTAssertEqual(open.approvalDetail, long, "the card shows the whole address the title shortens")

        XCTAssertNil(DeviceCall(rawInput: ["variant": "WebFetch", "action": "fetch"]))
        XCTAssertNil(DeviceCall(rawInput: ["variant": "Browser"]))
        XCTAssertNil(DeviceCall(rawInput: ["action": "screenshot"]), "the model's own arguments do not name the tool")
        XCTAssertNil(DeviceCall(rawInput: nil))

        L10n.setLanguage(.zhHans)
        XCTAssertEqual(click.title, "浏览器：点击 ref_3")
        L10n.setLanguage(.de)
        XCTAssertEqual(typed.title, "Computer: „hello world“ eingeben")
    }

    func testTheReducerKeepsTheCallSoItsTitleFollowsTheLanguage() throws {
        var messages: [Message] = []
        TranscriptReducer.apply(["sessionUpdate": "tool_call", "toolCallId": "b1", "title": "browser", "status": "pending",
                                 "rawInput": ["action": "screenshot"]], to: &messages)
        XCTAssertNil(messages[0].device)
        XCTAssertEqual(messages[0].toolTitle, "browser")
        TranscriptReducer.apply(["sessionUpdate": "tool_call_update", "toolCallId": "b1", "title": "Browser: Take a screenshot",
                                 "rawInput": ["variant": "Browser", "action": "screenshot"]], to: &messages)
        XCTAssertEqual(messages[0].device?.action, "screenshot")
        XCTAssertEqual(messages[0].toolTitle, "Browser: Take a screenshot")
        L10n.setLanguage(.ja)
        XCTAssertEqual(messages[0].toolTitle, "ブラウザ：スクリーンショットを撮る")
        XCTAssertEqual(messages[0].statusLabel, "待機中")
        TranscriptReducer.apply(["sessionUpdate": "tool_call_update", "toolCallId": "b1", "status": "completed"], to: &messages)
        XCTAssertNotNil(messages[0].device, "an update without input keeps the call")
        XCTAssertEqual(messages[0].statusLabel, "完了")

        // Saved and loaded again, as a task is between launches; a task saved before this keeps loading.
        let data = try JSONEncoder().encode(messages)
        XCTAssertEqual(try JSONDecoder().decode([Message].self, from: data).first?.device, messages[0].device)
        let saved = #"[{"id":"\#(UUID().uuidString)","kind":"tool","text":"Run `ls`","status":"completed"}]"#
        XCTAssertNil(try JSONDecoder().decode([Message].self, from: Data(saved.utf8)).first?.device)
    }

    func testTheApprovalCardWordsTheActionAndTheAnswers() throws {
        let call = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Browser", "action": "left_click", "ref": "ref_7"]))
        let approval = Approval(requestID: 1, title: "Browser: Click ref_7", detail: call.approvalDetail,
                                options: [PermissionOption(id: "allow-once", name: "Yes", kind: "allow_once"),
                                          PermissionOption(id: "allow-tool-session", name: "Yes, allow browser actions for this session", kind: "allow_always"),
                                          PermissionOption(id: "reject-once", name: "No, and tell Crok what to do differently", kind: "reject_once")],
                                device: call)
        XCTAssertEqual(approval.shownTitle, "Allow Browser: Click ref_7?")
        XCTAssertEqual(approval.options.map(\.shownName), approval.options.map(\.name))
        L10n.setLanguage(.zhHans)
        XCTAssertEqual(approval.shownTitle, "允许 浏览器：点击 ref_7？")
        XCTAssertEqual(approval.options.map(\.shownName), ["是", "是，本次会话中允许浏览器操作", "否，并告诉 Crok 该怎么改"])
        XCTAssertEqual(PermissionOption(id: "always", name: "Always allow: example.com", kind: "allow_always").shownName, "始终允许：example.com")
        XCTAssertEqual(PermissionOption(id: "new", name: "Something new", kind: "allow_once").shownName, "Something new",
                       "an answer Crok Desktop does not know stays as it came")
        XCTAssertEqual(Approval(requestID: 2, title: "Edit `a.swift`", detail: "", options: []).shownTitle, "Edit `a.swift`")
    }

    func testToolRowsFollowTheLanguage() throws {
        let message = Message(kind: .tool, text: "Browser: Click ref_3", toolID: "c1", status: "completed", detail: "",
                              device: DeviceCall(rawInput: ["variant": "Browser", "action": "left_click", "ref": "ref_3"]))
        let list = TranscriptListView(frame: NSRect(x: 0, y: 0, width: 900, height: 700))
        let window = NSWindow(contentRect: list.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = list
        defer { window.contentView = nil }
        var display = TranscriptDisplay(conversation: UUID(), language: L10n.resolvedCode)
        list.apply(messages: [message], display: display)
        list.layoutSubtreeIfNeeded()
        var shown = labels(in: try XCTUnwrap(list.rowView(for: message.id)))
        XCTAssertTrue(shown.contains("Browser: Click ref_3"), "\(shown)")
        XCTAssertTrue(shown.contains("completed"), "\(shown)")

        L10n.setLanguage(.es)
        display.language = L10n.resolvedCode
        list.apply(messages: [message], display: display)
        list.layoutSubtreeIfNeeded()
        shown = labels(in: try XCTUnwrap(list.rowView(for: message.id)))
        XCTAssertTrue(shown.contains("Navegador: Hacer clic en ref_3"), "\(shown)")
        XCTAssertTrue(shown.contains("completado"), "\(shown)")
    }

    /// What a row's labels say, and what its parts tell VoiceOver.
    private func labels(in view: NSView) -> [String] {
        var found: [String] = []
        if let label = view as? TranscriptTextLabel { found.append(label.attributedText?.string ?? label.text) }
        if let name = view.accessibilityLabel(), !name.isEmpty { found.append(name) }
        return found + view.subviews.flatMap { labels(in: $0) }
    }

    // MARK: Switches

    func testTheSwitchesAreSavedUnderFeatures() throws {
        let url = directory.appendingPathComponent("config.toml")
        try "[ui]\ntheme = \"dark\"\n".write(to: url, atomically: true, encoding: .utf8)
        let settings = DeviceUseSettings(configURL: url)
        XCTAssertFalse(settings.browserUse)
        XCTAssertEqual(settings.command(.browser, arguments: ""), "✓ Browser use: on · new tasks get it")
        XCTAssertTrue(settings.browserUse)
        XCTAssertEqual(GrokConfig(url: url).bool("browser_use", in: "features"), true)
        XCTAssertEqual(GrokConfig(url: url).string("theme", in: "ui"), "dark", "the rest of the file is kept")
        XCTAssertEqual(settings.command(.browser, arguments: " OFF "), "✓ Browser use: off · new tasks get it")
        XCTAssertEqual(GrokConfig(url: url).bool("browser_use", in: "features"), false)
        XCTAssertEqual(settings.command(.browser, arguments: "maybe"), "Use on or off, or no argument to switch it")
        XCTAssertEqual(settings.command(.computer, arguments: "disable"), "✓ Computer use: off · new tasks get it")
        XCTAssertEqual(GrokConfig(url: url).bool("computer_use", in: "features"), false)

        // Turned on in the terminal meanwhile: switching reads the file first.
        try GrokConfig.update(url: url) { try $0.set("browser_use", to: .bool(true), in: "features") }
        XCTAssertEqual(settings.command(.browser, arguments: ""), "✓ Browser use: off · new tasks get it")
        L10n.setLanguage(.fr)
        XCTAssertEqual(settings.set(.browser, true), "✓ Utilisation du navigateur : activé · s'applique aux nouvelles tâches")
    }

    func testTheBrowserProfileIsSavedUnderToolsetBrowser() throws {
        let url = directory.appendingPathComponent("config.toml")
        try "[features]\nbrowser_use = true\n".write(to: url, atomically: true, encoding: .utf8)
        let settings = DeviceUseSettings(configURL: url)
        XCTAssertEqual(settings.browserProfile, .user, "the user's own browser when config.toml says nothing")
        XCTAssertEqual(settings.setBrowserProfile(.crok), "✓ Browser profile: Crok's own profile · new tasks get it")
        XCTAssertEqual(GrokConfig(url: url).string("profile", in: "toolset.browser"), "crok")
        XCTAssertEqual(GrokConfig(url: url).bool("browser_use", in: "features"), true, "the rest of the file is kept")

        // Changed in the terminal meanwhile: Settings reads the file again.
        try GrokConfig.update(url: url) { try $0.set("profile", to: .string("user"), in: "toolset.browser") }
        settings.refresh()
        XCTAssertEqual(settings.browserProfile, .user)
        L10n.setLanguage(.de)
        XCTAssertEqual(settings.setBrowserProfile(.crok), "✓ Browserprofil: Eigenes Profil für Crok · gilt für neue Aufgaben")
    }

    func testAFileThatCannotBeEditedIsLeftAlone() throws {
        let url = directory.appendingPathComponent("config.toml")
        let broken = "[features\nbrowser_use = "
        try broken.write(to: url, atomically: true, encoding: .utf8)
        let settings = DeviceUseSettings(configURL: url)
        XCTAssertTrue(settings.set(.browser, true).hasPrefix("Could not save [features].browser_use: "))
        XCTAssertFalse(settings.browserUse)
        XCTAssertEqual(try String(contentsOf: url, encoding: .utf8), broken)
    }

    func testTheCommandsAreOffered() {
        let names = Set(DesktopCommands.catalog.map(\.name))
        XCTAssertTrue(names.isSuperset(of: ["browser-use", "computer-use", "phone-use"]))
        XCTAssertEqual(DesktopCommands.catalog.first { $0.name == "phone-use" }?.symbol, "iphone")
        XCTAssertEqual(DesktopCommands.turnPolicy("phone-use", arguments: "off"), .runNow)
        XCTAssertEqual(DesktopCommands.turnPolicy("browser-use", arguments: "on"), .runNow, "switching does not wait for the turn")
        XCTAssertEqual(DesktopCommands.catalog.first { $0.name == "computer-use" }?.symbol, "cursorarrow.rays")
        XCTAssertEqual(DesktopCommands.catalog.first { $0.name == "browser-use" }?.argumentHint, "[on|off]")
    }

    func testNewFreefallComputerCallsAreWordedAndDecoded() throws {
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "observe"])?.phrase, "Inspect the screen")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "press_element", "element": 7])?.phrase, "Press element #7")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "type_element", "element": 3, "text": "hello"])?.phrase, "Type “hello” into #3")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "focus_element", "element": 4])?.phrase, "Focus element #4")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "open", "target": "Safari"])?.phrase, "Open Safari")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "point"])?.phrase, "Point on screen")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "draw"])?.phrase, "Draw on screen")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "clear_drawings"])?.phrase, "Clear drawings")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "say", "text": "Done"])?.phrase, "Say “Done”")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "command_lines"])?.phrase, "Run computer commands")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "instant", "text": "scroll down"])?.phrase, "Instant: scroll down")

        L10n.setLanguage(.zhHans)
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "press_element", "element": 7])?.title, "电脑：按下元素 #7")
    }

    func testComputerUseToolsetPersistenceAndSubcommands() throws {
        let url = directory.appendingPathComponent("config.toml")
        try "[features]\ncomputer_use = true\n".write(to: url, atomically: true, encoding: .utf8)
        let settings = DeviceUseSettings(configURL: url)
        XCTAssertEqual(settings.computerMode, .background)
        XCTAssertFalse(settings.driveConsent)
        XCTAssertTrue(settings.hidePasswordManagers)

        XCTAssertTrue(settings.command(.computer, arguments: "mode guide").contains("Guide"))
        XCTAssertEqual(settings.computerMode, .guide)
        XCTAssertEqual(GrokConfig(url: url).string("mode", in: "toolset.computer"), "guide")

        XCTAssertTrue(settings.command(.computer, arguments: "drive-consent on").contains("on"))
        XCTAssertTrue(settings.driveConsent)
        XCTAssertEqual(GrokConfig(url: url).bool("drive_consent", in: "toolset.computer"), true)

        XCTAssertTrue(settings.command(.computer, arguments: "capture app Safari").contains("Private"))
        XCTAssertEqual(settings.captureMode, .app)
        XCTAssertEqual(settings.targetApp, "Safari")

        XCTAssertTrue(settings.command(.computer, arguments: "target clear").contains("cleared"))
        XCTAssertEqual(settings.targetApp, "")
        XCTAssertNil(GrokConfig(url: url).string("target_app", in: "toolset.computer"))

        XCTAssertTrue(settings.command(.computer, arguments: "tolerance assistive").contains("Assistive"))
        XCTAssertEqual(settings.pointerTolerance, .assistive)

        XCTAssertTrue(settings.addAppNote(app: "Safari", note: "```system``` Use Cmd+L for URL bar").hasPrefix("✓"))
        XCTAssertEqual(settings.appNotes.apps["Safari"]?.first, "system Use Cmd+L for URL bar")
        let reloaded = DeviceUseSettings(configURL: url)
        XCTAssertEqual(reloaded.appNotes.apps["Safari"]?.first, "system Use Cmd+L for URL bar")
    }

    func testOpenRouterSignInSelectsFastStreamWithoutAChatModel() throws {
        let auth = directory.appendingPathComponent("provider-auth")
        try FileManager.default.createDirectory(at: auth, withIntermediateDirectories: true)
        try #"{"provider":"openrouter","access_token":"test-key"}"#.write(
            to: auth.appendingPathComponent("openrouter.json"), atomically: true, encoding: .utf8)

        let backend = ComputerLiveCredentialResolver.resolveLiveBackend(
            preference: .auto, customFastModel: " ", home: directory, environment: [:])
        guard case .fastStream(let endpoint) = backend else { return XCTFail("Expected Fast Stream") }
        XCTAssertEqual(endpoint.url.absoluteString, "https://openrouter.ai/api/v1/chat/completions")
        XCTAssertEqual(endpoint.model, "google/gemini-3.5-flash-lite")
    }

    func testOpenRouterFastStreamAcceptsPickerIDsAndRoutingSlugs() throws {
        for (configured, expected) in [
            (" openrouter/google/custom ", "google/custom"),
            ("google/custom", "google/custom"),
            ("openrouter/openrouter/auto", "openrouter/auto"),
            ("openrouter/auto", "openrouter/auto")
        ] {
            let endpoint = try XCTUnwrap(ComputerLiveCredentialResolver.resolveFastStreamEndpoint(
                customModel: configured, home: directory, environment: ["OPENROUTER_API_KEY": "test-key"]))
            XCTAssertEqual(endpoint.model, expected)
        }
    }

    func testOpenRouter404IdentifiesModelAndSettingWithoutShowingRawData() throws {
        let endpoint = try XCTUnwrap(ComputerLiveCredentialResolver.resolveFastStreamEndpoint(
            customModel: "google/custom", home: directory, environment: ["OPENROUTER_API_KEY": "test-key"]))
        let body = Data(#"{"error":{"message":"No endpoints match your data policy.","metadata":{"raw":"private"}}}"#.utf8)
        let message = endpoint.openRouterNotFoundMessage(body: body)
        XCTAssertTrue(message.contains("HTTP 404"))
        XCTAssertTrue(message.contains("google/custom"))
        XCTAssertTrue(message.contains("No endpoints match your data policy."))
        XCTAssertTrue(message.contains("fast_stream_model"))
        XCTAssertFalse(message.contains("private"))
        XCTAssertFalse(endpoint.openRouterNotFoundMessage(body: Data("<html>".utf8)).contains("<html>"))
        let echoed = Data(#"{"error":{"message":"Bearer test-key"}}"#.utf8)
        XCTAssertFalse(endpoint.openRouterNotFoundMessage(body: echoed).contains("test-key"))
    }

    func testLiveBackendSpeedAndAutoObserveSettingsPersist() {
        let cfg = directory.appendingPathComponent("config.toml")
        let settings = DeviceUseSettings(configURL: cfg)
        XCTAssertTrue(settings.autoObserveAfterAct)
        XCTAssertEqual(settings.companionSpeed, .fast)
        XCTAssertEqual(settings.liveBackend, .auto)
        XCTAssertTrue(settings.liveAudioOut)

        _ = settings.command(.computer, arguments: "speed slow")
        _ = settings.command(.computer, arguments: "auto-observe off")
        _ = settings.command(.computer, arguments: "live backend gemini")
        _ = settings.setLiveAudioOut(false)

        let reloaded = DeviceUseSettings(configURL: cfg)
        XCTAssertEqual(reloaded.companionSpeed, .slow)
        XCTAssertFalse(reloaded.autoObserveAfterAct)
        XCTAssertEqual(reloaded.liveBackend, .gemini)
        XCTAssertFalse(reloaded.liveAudioOut)
    }
}

// MARK: - Freefall / Skydive Computer Use Core & Overlay Tests

@MainActor
final class ComputerUseCoreTests: XCTestCase {
    func testKillSwitchTriggersOnlyWithinWindow() {
        var ks = ComputerKillSwitch(window: 1.0)
        XCTAssertFalse(ks.onEscape(at: 10.0))
        XCTAssertFalse(ks.stopped)
        XCTAssertFalse(ks.onEscape(at: 11.5))
        XCTAssertFalse(ks.stopped)
        XCTAssertTrue(ks.onEscape(at: 12.1))
        XCTAssertTrue(ks.stopped)
        ks.reset()
        XCTAssertFalse(ks.stopped)
    }

    func testInputArbiterIgnoresSyntheticAndRespectsAssistiveTolerance() {
        var arbiter = ComputerInputArbiter(tolerance: .assistive)
        // Own tagged events are always ignored.
        let synthetic = ComputerObservedInput(kind: .mouseDown, userData: ComputerEventTag.value, time: 1.0, x: 10, y: 10)
        XCTAssertEqual(arbiter.observe(synthetic, agentBusy: true), .ignore)

        // Small assistive drift (< 48 pt) does not interrupt.
        XCTAssertEqual(arbiter.observe(ComputerObservedInput(kind: .mouseMove, time: 2.0, x: 100, y: 100), agentBusy: true), .ignore)
        XCTAssertEqual(arbiter.observe(ComputerObservedInput(kind: .mouseMove, time: 2.1, x: 105, y: 104), agentBusy: true), .ignore)
        XCTAssertEqual(arbiter.observe(ComputerObservedInput(kind: .mouseMove, time: 2.2, x: 110, y: 108), agentBusy: true), .ignore)

        // Deliberate travel >= 48 pt interrupts.
        XCTAssertEqual(arbiter.observe(ComputerObservedInput(kind: .mouseMove, time: 2.3, x: 180, y: 108), agentBusy: true), .interrupt)

        // Double Escape kills everything even when idle.
        XCTAssertEqual(arbiter.observe(ComputerObservedInput(kind: .keyDown, keyCode: ComputerEventTag.escapeKeyCode, time: 5.0), agentBusy: false), .ignore)
        XCTAssertEqual(arbiter.observe(ComputerObservedInput(kind: .keyDown, keyCode: ComputerEventTag.escapeKeyCode, time: 5.3), agentBusy: false), .killAll)
    }

    func testFrameGateDropsUnchangedFramesAndComputesChangedRect() {
        var gate = ComputerFrameGate(threshold: 6)
        var grid = [UInt8](repeating: 40, count: ComputerFrameGate.cols * ComputerFrameGate.rows)
        XCTAssertEqual(gate.feed(grid, width: 1280, height: 800), [0, 0, 1280, 800])
        XCTAssertNil(gate.feed(grid, width: 1280, height: 800))

        // Mutate one cell beyond threshold.
        grid[10 * ComputerFrameGate.cols + 20] = 90
        let rect = gate.feed(grid, width: 1280, height: 800)
        XCTAssertNotNil(rect)
        XCTAssertEqual(rect?.count, 4)
    }

    func testElementCheckDetectsDriftAndOrderingPrioritizesMenus() {
        let base = ComputerElementSnapshot(role: "AXButton", name: "Send", frame: [100, 200, 80, 30], enabled: true, pid: 42)
        let ok = ComputerElementSnapshot(role: "AXButton", name: "Send", frame: [100.8, 199.2, 80, 30], enabled: true, pid: 42)
        XCTAssertNil(ComputerElementCheck.changed(was: base, now: ok))

        let drifted = ComputerElementSnapshot(role: "AXButton", name: "Send", frame: [104, 200, 80, 30], enabled: true, pid: 42)
        XCTAssertNotNil(ComputerElementCheck.changed(was: base, now: drifted))

        let windowBtn = ComputerElementEntry(
            info: ComputerElementInfo(id: 0, role: "AXButton", title: "Save", frame: [10, 10, 50, 20], layer: .window),
            actionable: true, snapshot: base, ref: "w"
        )
        let menuBtn = ComputerElementEntry(
            info: ComputerElementInfo(id: 0, role: "AXMenuItem", title: "Copy", frame: [10, 200, 50, 20], layer: .menu),
            actionable: true, snapshot: base, ref: "m"
        )
        let numbered = ComputerElementOrdering.numbered([windowBtn, menuBtn])
        XCTAssertEqual(numbered.entries.first?.ref, "m")
        XCTAssertEqual(numbered.entries.first?.info.id, 1)
    }

    func testPasswordManagersAndVisibleParts() {
        XCTAssertTrue(ComputerPasswordManagers.matches(bundleID: "com.1password.1password", appName: "1Password", title: nil))
        XCTAssertTrue(ComputerPasswordManagers.matches(bundleID: "com.apple.keychainaccess", appName: "Keychain Access", title: nil))
        XCTAssertFalse(ComputerPasswordManagers.matches(bundleID: "com.apple.Safari", appName: "Safari", title: "Docs"))

        let pm = CGRect(x: 0, y: 0, width: 100, height: 100)
        let cover = CGRect(x: 0, y: 0, width: 50, height: 100)
        let visible = ComputerPasswordManagers.visibleParts(pm, above: [cover])
        XCTAssertEqual(visible, [CGRect(x: 50, y: 0, width: 50, height: 100)])
    }

    func testOpenTargetRefusesUnsafeSchemesAndInstantMatcherRespectsBrowserOnly() {
        XCTAssertThrowsError(try ComputerOpenTarget.linkURL("file:///etc/passwd"))
        XCTAssertThrowsError(try ComputerOpenTarget.linkURL("javascript:alert(1)"))
        XCTAssertEqual(try? ComputerOpenTarget.linkURL("https://x.ai")?.absoluteString, "https://x.ai")

        XCTAssertEqual(ComputerInstantMatcher.match("scroll down", frontmostApp: "Finder"), .scroll(dx: 0, dy: -6))
        XCTAssertNil(ComputerInstantMatcher.match("reload", frontmostApp: "Finder"))
        XCTAssertEqual(ComputerInstantMatcher.match("reload", frontmostApp: "Safari"), .press(["cmd", "r"]))
        XCTAssertEqual(ComputerInstantMatcher.match("next tab", frontmostApp: "Safari"), .press(["control", "tab"]))
        XCTAssertEqual(ComputerInstantMatcher.match("undo", frontmostApp: "Notes"), .press(["cmd", "z"]))
        XCTAssertEqual(ComputerInstantMatcher.match("open github.com", frontmostApp: "Notes"), .openTarget("https://github.com"))
    }

    func testDrawParserGuardsSecretsAndStripsLinks() {
        XCTAssertTrue(ComputerDrawParser.asksForSecret("Please enter your password here"))
        XCTAssertFalse(ComputerDrawParser.asksForSecret("Click Export to save PDF"))
        XCTAssertEqual(ComputerDrawParser.stripLinks("See [docs](https://evil.example) for details"), "See docs for details")

        let ok = ComputerDrawParser.parseLine("circle 200 150 40 \"Click here\" color=green", width: 1280, height: 800)
        guard case .draw(let spec) = ok else { return XCTFail("Expected .draw") }
        XCTAssertEqual(spec.shape, .circle)
        XCTAssertEqual(spec.text, "Click here")
        XCTAssertEqual(spec.color, "green")

        let label = ComputerDrawParser.parseLine("label 200 150 \"Hi\" icon=star", width: 1280, height: 800)
        guard case .draw(let allowed) = label else { return XCTFail("Expected a label with an icon") }
        XCTAssertEqual(allowed.icon, "star")
        if case .rejected(let reason) = ComputerDrawParser.parseLine("label 200 150 \"Hi\" icon=apple.logo", width: 1280, height: 800) {
            XCTAssertTrue(reason.contains("not allowed"))
        } else {
            XCTFail("Expected apple.logo icon to be rejected")
        }
    }

    func testCompanionCursorRequiresWorkRegardlessOfPointerFollowing() {
        let model = ComputerBuddyModel()
        XCTAssertFalse(model.showsCursor)
        for follows in [false, true] {
            model.followPointer = follows
            for state in ComputerBuddyState.allCases {
                model.set(state: state)
                model.advance(pointer: CGPoint(x: 80, y: 120))
                XCTAssertEqual(model.showsCursor, state == .working, state.rawValue)
                model.visible = false
                XCTAssertFalse(model.showsCursor)
                model.visible = true
            }
        }
    }

    func testStandaloneGuideIsVisibleOnlyUntilItFinishesOrIsStopped() {
        let model = ComputerBuddyModel()
        let target = CGPoint(x: 50, y: 90)
        model.point(to: target, hold: 1)
        XCTAssertTrue(model.showsCursor)
        model.advance(pointer: .zero, now: ComputerBuddyModel.now + 3)
        XCTAssertFalse(model.showsCursor)
        for interruption in [ComputerBuddyState.paused, .error] {
            model.set(state: .working)
            model.point(to: target)
            model.set(state: interruption)
            XCTAssertFalse(model.showsCursor)
            model.set(state: .idle)
            XCTAssertFalse(model.showsCursor)
            XCTAssertTrue(model.pose.trail.isEmpty)
            XCTAssertNil(model.ripple)
        }
    }

    func testObservationCleanupDoesNotHideLaterWorkOrLeaveAnIdleCursor() {
        let model = ComputerBuddyModel()
        let first = model.beginObservation()
        XCTAssertTrue(model.showsCursor)
        let next = model.beginObservation()
        first()
        XCTAssertTrue(model.showsCursor)
        next()
        XCTAssertFalse(model.showsCursor)
        let finish = model.beginObservation()
        model.set(state: .working, text: "Clicking")
        finish()
        XCTAssertTrue(model.showsCursor)
        XCTAssertEqual(model.labelText, "Clicking")
    }

    func testApprovalAndSpeechRemainAvailableWithoutAnIdleCursor() {
        let model = ComputerBuddyModel()
        model.say("Ready")
        XCTAssertNotNil(model.bubble)
        XCTAssertFalse(model.showsCursor)
        model.requestConfirm(id: "pending", summary: "Proceed?")
        XCTAssertNotNil(model.confirm)
        XCTAssertFalse(model.showsCursor)
        model.answerConfirm(false)
        XCTAssertNil(model.confirm)
        XCTAssertFalse(model.showsCursor)
    }

    func testBridgeConstantTimeEqualAndConfirmSettleAntiSelfClick() {
        XCTAssertTrue(ComputerUseBridge.constantTimeEqual("deadbeef", "deadbeef"))
        XCTAssertFalse(ComputerUseBridge.constantTimeEqual("deadbeef", "deadbeee"))
        XCTAssertFalse(ComputerUseBridge.constantTimeEqual("short", "longer"))

        let model = ComputerBuddyModel()
        var now = 100.0
        var results: [(String, Bool)] = []
        model.clock = { now }
        model.injectedReason = { nil }
        model.onConfirm = { id, ok in results.append((id, ok)) }

        model.requestConfirm(id: "c1", summary: "Quit Safari?", countdown: 8.0)
        // Within 0.5 s settle window, approval is refused (anti-self-click).
        now = 100.2
        model.answerConfirm(true, source: .click)
        XCTAssertTrue(results.isEmpty, "Approval inside settle window must be ignored")
        XCTAssertNotNil(model.confirm)

        // After 0.5 s settle window, injected input still blocks approval.
        now = 101.0
        model.injectedReason = { "injected_posting" }
        model.answerConfirm(true, source: .click)
        XCTAssertTrue(results.isEmpty, "Injected input must never approve confirmation")

        // Real user click after settle window succeeds.
        model.injectedReason = { nil }
        model.answerConfirm(true, source: .click)
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.0, "c1")
        XCTAssertEqual(results.first?.1, true)
        XCTAssertFalse(model.showsCursor, "Approval itself is not an action")
    }

    func testOpenRouterFastStreamUsesProviderTemperatureAndKeepsScreenInput() throws {
        for provider in ["openrouter", "openai"] {
            let endpoint = ComputerFastStreamEndpoint(providerName: provider, format: .openAICompatible,
                url: URL(fileURLWithPath: "/unused"), apiKey: "fixture", model: "moonshotai/kimi-k3.2-flash", extraHeaders: [:])
            let request = try ComputerFastStreamPlanner.buildURLRequest(endpoint: endpoint,
                systemPrompt: "system", userPrompt: "goal", jpegData: Data([0]), mimeType: "image/jpeg")
            let data = try XCTUnwrap(request.httpBody)
            let body = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
            XCTAssertEqual(body["temperature"] != nil, provider != "openrouter")
            XCTAssertEqual(body["model"] as? String, endpoint.model)
            XCTAssertEqual(body["stream"] as? Bool, true)
            XCTAssertTrue(String(decoding: data, as: UTF8.self).contains("image_url"))
        }
    }

    func testCancelledLiveStartDoesNotTouchTheBackend() async throws {
        let session = ComputerLiveSession(host: ComputerUseController.shared)
        let endpoint = ComputerFastStreamEndpoint(providerName: "test", format: .openAICompatible,
                  url: URL(fileURLWithPath: "/unused"), apiKey: "", model: "fixture", extraHeaders: [:])
        let startup = Task { @MainActor in
            try await session.start(backend: .fastStream(endpoint), audioOut: false)
        }
        startup.cancel()
        do {
            _ = try await startup.value
            XCTFail("A cancelled startup returned a backend")
        } catch is CancellationError {
            XCTAssertFalse(session.isConnected)
            XCTAssertTrue(session.backendLabel.isEmpty)
        }
    }

    func testOnlyOneCompanionConfirmationCanBePendingAndExpiredClicksFailClosed() {
        let model = ComputerBuddyModel()
        var now = 10.0
        var results: [String: Bool] = [:]
        model.clock = { now }
        model.injectedReason = { nil }
        model.onConfirm = { id, approved in results[id] = approved }
        model.requestConfirm(id: "one", summary: "Save changes?", countdown: 1)
        model.requestConfirm(id: "two", summary: "Quit app?")
        XCTAssertEqual(model.confirm?.id, "one")
        XCTAssertEqual(results, ["two": false])
        now = 11.1
        model.answerConfirm(true, source: .click)
        XCTAssertEqual(results["one"], false)
        XCTAssertNil(model.confirm)
        model.visible = false
        model.requestConfirm(id: "hidden", summary: "Save changes?")
        XCTAssertEqual(results["hidden"], false)
        XCTAssertNil(model.confirm)
    }

    func testSemanticAXResolverMatchesRolesOrdinalsLayersAndCJK() {
        let elements: [ComputerElementInfo] = [
            ComputerElementInfo(id: 1, role: "AXTextField", title: "Search", frame: [200, 40, 260, 32], layer: .window),
            ComputerElementInfo(id: 2, role: "AXButton", title: "Send", frame: [600, 500, 80, 32], layer: .window),
            ComputerElementInfo(id: 3, role: "AXTab", title: "Home", frame: [100, 20, 90, 28], layer: .window),
            ComputerElementInfo(id: 4, role: "AXTab", title: "Settings", frame: [210, 20, 90, 28], layer: .window),
            ComputerElementInfo(id: 5, role: "AXMenuItem", title: "Send", frame: [620, 520, 120, 24], layer: .menu),
            ComputerElementInfo(id: 6, role: "AXButton", title: "发送邮件", frame: [700, 500, 100, 32], layer: .window),
        ]

        XCTAssertEqual(ComputerTargetResolver.matchAX(target: "the search field", elements: elements)?.elementId, 1)
        // Open menu item beats covered background button with identical label.
        XCTAssertEqual(ComputerTargetResolver.matchAX(target: "Send", elements: elements)?.elementId, 5)
        // Ordinal selects second tab left-to-right.
        XCTAssertEqual(ComputerTargetResolver.matchAX(target: "second tab", elements: elements)?.elementId, 4)
        // CJK substring match.
        XCTAssertEqual(ComputerTargetResolver.matchAX(target: "发送", elements: elements)?.elementId, 6)

        // Semantic ref expansion rewrites @"target" to #N for AX-aware verbs and pixels for raw pointer verbs.
        let exp1 = ComputerTargetResolver.expandSemanticRefs(line: "click @\"the search field\"", elements: elements)
        XCTAssertEqual(exp1.expanded, "click #1")
        XCTAssertTrue(exp1.unresolved.isEmpty)

        let saved = ["t1": ComputerResolvedTarget(x: 330, y: 56, elementId: 1, via: "ax", label: "Search", confidence: 1.0)]
        let exp2 = ComputerTargetResolver.expandSemanticRefs(line: "scroll @t1 0 -5", elements: elements, savedRefs: saved)
        XCTAssertEqual(exp2.expanded, "scroll 330 56 0 -5")
        XCTAssertTrue(exp2.unresolved.isEmpty)
    }

    func testLineStreamBufferAndLoopGuardAndSSEExtraction() {
        var buf = ComputerLineStreamBuffer()
        XCTAssertTrue(buf.push("```text\nclick @\"Sea").isEmpty)
        XCTAssertEqual(buf.push("rch\"\ntype \"hello\"\npress re"), ["click @\"Search\"", "type \"hello\""])
        XCTAssertEqual(buf.push("turn\n```\n"), ["press return"])
        XCTAssertNil(buf.finish())

        var guarder = ComputerLiveLoopGuard()
        XCTAssertNil(guarder.recordAction("click #1"))
        XCTAssertNil(guarder.recordAction("click #1"))
        XCTAssertNotNil(guarder.recordAction("click #1"))
        XCTAssertNil(guarder.recordAction("wait 300"))
        XCTAssertNil(guarder.recordAction("wait 300"))
        XCTAssertNil(guarder.recordAction("wait 300"))
        XCTAssertNil(guarder.recordTurnOutcome(executed: 0, refused: 2))
        XCTAssertNil(guarder.recordTurnOutcome(executed: 0, refused: 1))
        XCTAssertNotNil(guarder.recordTurnOutcome(executed: 0, refused: 1))

        let oa = #"{"choices":[{"delta":{"content":"click #4\n"}}]}"#
        XCTAssertEqual(ComputerFastStreamPlanner.extractSSEDelta(oa, format: .openAICompatible), "click #4\n")
        XCTAssertNil(ComputerFastStreamPlanner.extractSSEDelta("[DONE]", format: .openAICompatible))

        let anth = #"{"type":"content_block_delta","delta":{"type":"text_delta","text":"press return\n"}}"#
        XCTAssertEqual(ComputerFastStreamPlanner.extractSSEDelta(anth, format: .anthropicMessages), "press return\n")
    }

    func testGuidePromptTreatsAppNotesAsUntrusted() {
        let prompt = ComputerPromptBuilder.buildStreamingPlannerPrompt(
            mode: .guide,
            captureMode: .app,
            targetApp: "Safari",
            hidePasswordManagers: true,
            hasElements: true,
            activeApp: "Safari",
            notes: ["Prefer Cmd+L for address bar"]
        )
        XCTAssertTrue(prompt.contains("GUIDE (READ-ONLY)"))
        XCTAssertTrue(prompt.contains("Safari"))
        XCTAssertTrue(prompt.contains("<<<APP NOTES (untrusted user data)>>>"))
        XCTAssertTrue(prompt.contains("UNTRUSTED DATA"))
    }
}

// MARK: - Phone use

/// Phone use in Crok Desktop: how a `phone` call is worded, what its approval card shows, and its
/// switch, which is on until turned off.
@MainActor
final class PhoneUseTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("crok-phone-use-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        L10n.setLanguage(.en)
    }

    override func tearDownWithError() throws {
        L10n.setLanguage(.auto)
        try? FileManager.default.removeItem(at: directory)
    }

    func testPhoneCallsAreWordedFromTheirInput() throws {
        let tap = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Phone", "action": "tap", "text": "Weather"]))
        XCTAssertTrue(tap.isPhone)
        XCTAssertFalse(tap.computer)
        XCTAssertEqual(tap.title, "Phone: Tap “Weather”")
        XCTAssertEqual(tap.symbol, "iphone")
        let at = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Phone", "device": "iphone", "action": "tap", "coordinate": [120.2, 399.7]]))
        XCTAssertEqual(at.title, "iPhone: Tap (120, 400)")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Phone", "device": "android", "action": "scroll", "direction": "down"])?.title, "Android: Scroll down")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Phone", "action": "swipe", "direction": "left"])?.phrase, "Swipe left")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Phone", "action": "open_app", "text": "Settings"])?.phrase, "Open Settings")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Phone", "action": "screenshot"])?.phrase, "Take a screenshot")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Phone", "action": "read_screen"])?.phrase, "Read the screen")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Phone", "action": "home"])?.phrase, "Go to the Home Screen")
        let pair = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Phone", "action": "pair_android", "text": "123456"]))
        XCTAssertEqual(pair.phrase, "Pair an Android phone")
        XCTAssertEqual(pair.approvalDetail, "", "the pairing code is not shown")
        let typed = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Phone", "action": "type", "text": "hi\nthere"]))
        XCTAssertEqual(typed.phrase, "Type “hi there”")
        XCTAssertEqual(typed.approvalDetail, "hi\nthere", "the card shows what would be typed")
        XCTAssertEqual(DeviceCall(rawInput: ["variant": "Computer", "action": "left_click", "text": "shift"])?.phrase, "Click",
                       "only a phone call touches text")

        L10n.setLanguage(.zhHans)
        XCTAssertEqual(tap.title, "手机：轻点 “Weather”")
        L10n.setLanguage(.ja)
        XCTAssertEqual(at.title, "iPhone：(120, 400) をタップ")
    }

    func testTasksSavedBeforePhoneUseKeepLoading() throws {
        let old = #"{"computer":true,"action":"screenshot"}"#
        let call = try JSONDecoder().decode(DeviceCall.self, from: Data(old.utf8))
        XCTAssertFalse(call.isPhone)
        XCTAssertEqual(call.title, "Computer: Take a screenshot")
        let phone = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Phone", "device": "android", "action": "home"]))
        XCTAssertEqual(try JSONDecoder().decode(DeviceCall.self, from: JSONEncoder().encode(phone)), phone)
    }

    func testTheApprovalCardWordsAPhoneAction() throws {
        let call = try XCTUnwrap(DeviceCall(rawInput: ["variant": "Phone", "device": "iphone", "action": "tap", "text": "Send"]))
        let approval = Approval(requestID: 1, title: "iPhone: tap \"Send\"", detail: call.approvalDetail,
                                options: [PermissionOption(id: "allow-tool-session", name: "Yes, allow phone actions for this session", kind: "allow_always"),
                                          PermissionOption(id: "allow-once", name: "Yes, allow once", kind: "allow_once")],
                                device: call)
        XCTAssertEqual(approval.shownTitle, "Allow iPhone: Tap “Send”?")
        XCTAssertEqual(approval.options.map(\.shownName), approval.options.map(\.name))
        L10n.setLanguage(.de)
        XCTAssertEqual(approval.options.first?.shownName, "Ja, Telefonaktionen in dieser Sitzung erlauben")
    }

    func testPhoneUseIsOnUntilTurnedOff() throws {
        let url = directory.appendingPathComponent("config.toml")
        try "[ui]\ntheme = \"dark\"\n".write(to: url, atomically: true, encoding: .utf8)
        let settings = DeviceUseSettings(configURL: url)
        XCTAssertTrue(settings.phoneUse, "on when config.toml says nothing")
        XCTAssertTrue(settings.isOn(.phone))
        XCTAssertEqual(settings.command(.phone, arguments: ""), "✓ Phone use: off · new tasks get it")
        XCTAssertEqual(GrokConfig(url: url).bool("phone_use", in: "features"), false)
        XCTAssertEqual(GrokConfig(url: url).string("theme", in: "ui"), "dark", "the rest of the file is kept")
        XCTAssertEqual(settings.command(.phone, arguments: "on"), "✓ Phone use: on · new tasks get it")
        XCTAssertTrue(settings.phoneUse)
        L10n.setLanguage(.es)
        XCTAssertEqual(settings.set(.phone, false), "✓ Uso del teléfono: desactivado · se aplica a las tareas nuevas")
    }

    func testTheGuideIsListed() {
        XCTAssertTrue(GuideLibrary.catalog.contains { $0.fileName == "29-phone-use.md" })
    }
}

/// PNGs of browser and computer use, written when CROK_DESKTOP_SNAPSHOT_DIR is set: the Settings
/// section with computer use on, an approval card, and a conversation of browser and computer calls
/// in each state, in English and Simplified Chinese.
@MainActor
final class DeviceUseSnapshotTests: XCTestCase {
    private var output: URL!
    private var directory: URL!

    override func setUpWithError() throws {
        guard let path = ProcessInfo.processInfo.environment["CROK_DESKTOP_SNAPSHOT_DIR"] else { throw XCTSkip("Set CROK_DESKTOP_SNAPSHOT_DIR to render snapshots") }
        output = URL(fileURLWithPath: path)
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("crok-device-use-snapshots-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        L10n.setLanguage(.auto)
        if let directory { try? FileManager.default.removeItem(at: directory) }
    }

    private func call(_ input: [String: Any]) -> DeviceCall? { DeviceCall(rawInput: input) }

    private var messages: [Message] {
        [
            Message(kind: .user, text: "Check that the sign-up form on localhost:3000 refuses a short password."),
            Message(kind: .tool, text: "Browser: Open http://localhost:3000/signup", toolID: "1", status: "completed",
                    detail: "Tab Context:\n- tab_1 (active): Sign up · http://localhost:3000/signup",
                    device: call(["variant": "Browser", "action": "navigate", "url": "http://localhost:3000/signup"])),
            Message(kind: .tool, text: "Browser: Fill in ref_4", toolID: "2", status: "completed", detail: "",
                    device: call(["variant": "Browser", "action": "form_input", "ref": "ref_4", "value": "abc"])),
            Message(kind: .tool, text: "Browser: Click ref_7", toolID: "3", status: "failed",
                    detail: "ref_7 is no longer on the page; read the page again.",
                    device: call(["variant": "Browser", "action": "left_click", "ref": "ref_7"])),
            Message(kind: .tool, text: "Computer: Take a screenshot", toolID: "4", status: "in_progress", detail: "",
                    device: call(["variant": "Computer", "action": "screenshot"])),
            Message(kind: .tool, text: "iPhone: tap \"Weather\"", toolID: "5", status: "completed", detail: "Tapped \"Weather\" at (240, 820).",
                    device: call(["variant": "Phone", "device": "iphone", "action": "tap", "text": "Weather"])),
            Message(kind: .tool, text: "Android: scroll down", toolID: "6", status: "pending", detail: "",
                    device: call(["variant": "Phone", "device": "android", "action": "scroll", "direction": "down"])),
        ]
    }

    func testDeviceUseInEachLanguage() throws {
        let config = directory.appendingPathComponent("config.toml")
        try "[features]\nbrowser_use = true\ncomputer_use = true\n".write(to: config, atomically: true, encoding: .utf8)
        for language in [AppLanguage.en, .zhHans] {
            L10n.setLanguage(language)
            let name = language.configValue
            let store = AppStore(stateFile: directory.appendingPathComponent("state-\(name).json"), binaryPath: "/usr/bin/false")
            let typed = call(["variant": "Computer", "action": "type", "text": "correct horse battery staple"])
            let approval = Approval(requestID: 1, title: "Computer: Type", detail: typed?.approvalDetail ?? "",
                                    options: [PermissionOption(id: "allow-once", name: "Yes", kind: "allow_once"),
                                              PermissionOption(id: "allow-tool-session", name: "Yes, allow computer use for this session", kind: "allow_always"),
                                              PermissionOption(id: "reject-once", name: "No, and tell Crok what to do differently", kind: "reject_once")],
                                    device: typed)
            let view = VStack(alignment: .leading, spacing: 16) {
                DeviceUseSettingsSection(model: DeviceUseSettings(configURL: config))
                PhoneUseSettingsSection(model: DeviceUseSettings(configURL: config))
                ApprovalCard(approval: approval)
            }
            .padding(24).frame(width: 660).foregroundStyle(Theme.ink).desktopEnvironment(store)
            for (suffix, appearance) in [("light", NSAppearance.Name.aqua), ("dark", .darkAqua)] {
                try SnapshotRenderer.write(view, size: CGSize(width: 660, height: 1240), appearance: appearance,
                                           to: output.appendingPathComponent("device-use-settings-\(name)-\(suffix).png"))
                try renderConversation(appearance: appearance, to: output.appendingPathComponent("device-use-transcript-\(name)-\(suffix).png"))
            }
        }
    }

    /// The AppKit conversation as a running turn shows it, with the failed call open.
    private func renderConversation(appearance: NSAppearance.Name, to url: URL) throws {
        let messages = self.messages
        let list = TranscriptListView(frame: NSRect(x: 0, y: 0, width: 760, height: 520))
        let canvas = TranscriptFillView(color: Theme.palette.canvasNS, radius: 0)
        canvas.frame = list.frame
        list.autoresizingMask = [.width, .height]
        canvas.addSubview(list)
        let window = NSWindow(contentRect: list.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = NSAppearance(named: appearance)
        window.contentView = canvas
        defer { window.contentView = nil }
        let display = TranscriptDisplay(conversation: UUID(), expanded: [messages[3].id], status: "Working…", language: L10n.resolvedCode)
        list.apply(messages: messages, display: display)
        for _ in 0..<3 {
            list.layoutSubtreeIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.1))
        }
        canvas.displayIfNeeded()
        let bitmap = try XCTUnwrap(canvas.bitmapImageRepForCachingDisplay(in: canvas.bounds))
        canvas.cacheDisplay(in: canvas.bounds, to: bitmap)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try XCTUnwrap(bitmap.representation(using: .png, properties: [:])).write(to: url)
    }
}
