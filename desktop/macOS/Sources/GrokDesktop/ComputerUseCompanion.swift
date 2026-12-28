// Adapted from Freefall (https://github.com/walidboulanouar/freefall)
// Copyright (c) 2026 Freefall contributors
// Licensed under the MIT License.

import AppKit
import AVFoundation
import Carbon
import Combine
import SwiftUI

// MARK: - Task & Step Records for the Command Popover

struct ComputerCompanionStep: Identifiable, Equatable {
    enum Status: String, Equatable { case active, waiting, done, failed }
    let id = UUID()
    var text: String
    var status: Status
    var elapsedMs: Double = 0
}

struct ComputerCompanionRun: Identifiable, Equatable {
    let id = UUID()
    var title: String
    var started = Date()
    var finished: Date?
    var landed = false
    var steps: [ComputerCompanionStep] = []

    var duration: Double { (finished ?? Date()).timeIntervalSince(started) }
}

// MARK: - Skydive / Freefall Companion Controller

@MainActor
final class ComputerUseController: ObservableObject, ComputerLiveHost {
    static let shared = ComputerUseController()

    @Published var draft = ""
    @Published var isListening = false
    @Published var isActive = false
    @Published var captureRunning = false
    @Published var liveActive = false
    @Published var liveWebSocketConnected = false
    @Published var liveBackendLabel = ""
    @Published var liveMuted = false
    @Published var lastLatencyMs: Double?
    @Published var useFastCompanion = true
    @Published var holdNotice: String?
    @Published var talkShortcut: ComputerShortcut
    @Published var openShortcut: ComputerShortcut = .defaultOpen
    @Published var talkMovedNote: String?
    @Published var answerText: String?
    @Published var answerIsProblem = false
    @Published var answerCopiedNote: String?
    @Published var currentRun: ComputerCompanionRun?
    @Published var recentRuns: [ComputerCompanionRun] = []
    @Published var runningApps: [String] = []

    weak var store: AppStore?

    let overlay = ComputerOverlayController()
    let clock = ComputerSessionClock()
    let executor = ComputerExecutor()
    let speech = ComputerSpeechEngine()
    private let inputTap: ComputerUserInputTap
    private var capturer: ComputerScreenCapturer?
    private var bridge: ComputerUseBridge?
    private var talkHotkey: ComputerGlobalHotkey?
    private var openHotkey: ComputerGlobalHotkey?
    private var voiceController: VoiceDictationController?
    private var liveSession: ComputerLiveSession?
    private var liveStartup: Task<Void, Never>?
    private var fastPlanner: ComputerFastStreamPlanner?
    private var statusItem: NSStatusItem?
    private var popover: NSPopover?
    private var floatingPanel: NSPanel?
    private var cancellables = Set<AnyCancellable>()

    private var lastMapping: ComputerMapping?
    private var lastTableID: String?
    private var lastElements: [Int: ComputerElementEntry<ComputerAXNode>] = [:]
    private var savedRefs: [String: ComputerResolvedTarget] = [:]
    private var nextRefID = 1
    private var emergencyStopped = false
    private var lastInstantScroll: (dx: Int, dy: Int)?
    private var confirmContinuations: [String: CheckedContinuation<(Bool, String), Never>] = [:]

    var bridgeEnvironment: [String: String] { bridge?.environment ?? [:] }

    private init() {
        let resolved = ComputerSystemShortcuts.resolvedDefaultTalk()
        self.talkShortcut = resolved.shortcut
        self.talkMovedNote = resolved.movedNote
        self.inputTap = ComputerUserInputTap(clock: clock)
        setupCallbacks()
    }

    private func setupCallbacks() {
        overlay.model.onStop = { [weak self] in
            Task { @MainActor [weak self] in
                self?.emergencyStop(reason: "Stopped from companion pill")
            }
        }
        overlay.model.onConfirm = { [weak self] id, approved in
            Task { @MainActor [weak self] in
                guard let self, let cont = self.confirmContinuations.removeValue(forKey: id) else { return }
                cont.resume(returning: (approved, approved ? "pill" : "cancelled"))
            }
        }
        inputTap.agentBusy = { [weak self] in
            guard let self, self.overlay.model.confirm == nil else { return false }
            let busy = self.fastPlanner != nil || self.liveSession?.isActing == true || self.store?.runs.values.contains {
                $0.isRunning && $0.usesComputer && $0.approvals.isEmpty && $0.questions.isEmpty
            } == true
            return busy && self.executor.mode.interruptsOnUserInput
        }
        inputTap.onEscape = { [weak self] in
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.speech.stop()
                self.overlay.drawing.store.clear()
                self.overlay.model.clearHold()
                if self.overlay.model.confirm != nil {
                    self.overlay.model.answerConfirm(false, source: .key)
                }
            }
        }
        inputTap.onDecision = { [weak self] decision, _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                switch decision {
                case .killAll:
                    self.emergencyStop(reason: "Esc pressed twice")
                case .interrupt:
                    if self.fastPlanner != nil || self.liveSession?.isActing == true { self.stopLiveSession() }
                    self.executor.releaseHeld()
                    self.overlay.model.set(state: .paused, text: L10n.t("device_paused_user_took_over", "You took control"))
                    self.store?.cancelComputerTurns(includingWaiting: false)
                    self.finishCurrentRun(landed: false)
                case .ignore:
                    break
                }
            }
        }
    }

    // MARK: - Lifecycle & Settings Sync

    func attach(store: AppStore) {
        self.store = store
        syncFromSettings(DeviceUseSettings.shared)
        DeviceUseSettings.shared.objectWillChange
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in
                Task { @MainActor [weak self] in
                    self?.syncFromSettings(DeviceUseSettings.shared)
                }
            }
            .store(in: &cancellables)
    }

    func syncFromSettings(_ settings: DeviceUseSettings) {
        executor.mode = settings.computerMode
        executor.driveConsent = settings.driveConsent
        executor.targetApp = settings.targetApp.isEmpty ? nil : settings.targetApp
        executor.restrictClicksToTarget = (settings.captureMode == .app && !settings.targetApp.isEmpty)
        executor.boundTarget = { [weak self] in self?.capturer?.boundIdentity }
        speech.enabled = settings.speakReplies
        overlay.model.visible = settings.showCompanion
        overlay.model.followPointer = settings.followCursor
        overlay.drawing.setVisibleToModel(settings.drawingsVisible)
        ComputerTheme.Buddy.speed = settings.companionSpeed
        inputTap.tolerance = settings.pointerTolerance.effective(for: settings.computerMode)

        if settings.computerUse {
            startCompanionServices(settings: settings)
        } else {
            stopCompanionServices()
        }
    }

    private func startCompanionServices(settings: DeviceUseSettings) {
        if !isActive {
            isActive = true
            let srv = ComputerUseBridge { [weak self] method, params in
                guard let self else { throw NSError(domain: "CrokComputerUse", code: 1, userInfo: [NSLocalizedDescriptionKey: "Companion stopped"]) }
                return try await self.handleBridgeRPC(method: method, params: params)
            }
            srv.start()
            bridge = srv
            if settings.showCompanion { overlay.show() }
            _ = inputTap.start()
            registerHotkeys()
        } else {
            if settings.showCompanion { overlay.show() } else { overlay.hide() }
        }
        if settings.menuBarCompanion {
            installMenuBarItem()
        } else {
            removeMenuBarItem()
        }
    }

    func stopCompanionServices() {
        guard isActive || bridge != nil || statusItem != nil || liveActive || liveStartup != nil else { return }
        isActive = false
        stopLiveSession()
        stopCapture()
        bridge?.stop()
        bridge = nil
        overlay.hide()
        inputTap.stop()
        talkHotkey = nil
        openHotkey = nil
        voiceController?.cancel()
        voiceController = nil
        speech.stop()
        removeMenuBarItem()
        floatingPanel?.orderOut(nil)
        floatingPanel = nil
    }

    func shutdown() {
        emergencyStop(reason: "App shutting down")
        stopCompanionServices()
    }

    private func registerHotkeys() {
        guard NSClassFromString("XCTestCase") == nil else { return }
        talkHotkey = ComputerGlobalHotkey(id: 1, shortcut: talkShortcut, down: { [weak self] in
            Task { @MainActor [weak self] in self?.startPushToTalk() }
        }, up: { [weak self] in
            Task { @MainActor [weak self] in self?.finishPushToTalk() }
        })
        openHotkey = ComputerGlobalHotkey(id: 2, shortcut: openShortcut, down: { [weak self] in
            Task { @MainActor [weak self] in self?.toggleCommandBox(preferFloating: true) }
        })
    }

    // MARK: - Menu Bar & Notch-Aware Popover / Floating Panel

    private func installMenuBarItem() {
        guard statusItem == nil, NSClassFromString("XCTestCase") == nil else { return }
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let btn = item.button {
            let img = NSImage(systemSymbolName: "cursorarrow.rays", accessibilityDescription: "Crok Computer Use")
            img?.isTemplate = true
            btn.image = img
            btn.action = #selector(statusItemClicked(_:))
            btn.target = self
        }
        statusItem = item
    }

    private func removeMenuBarItem() {
        popover?.performClose(nil)
        popover = nil
        if let item = statusItem {
            NSStatusBar.system.removeStatusItem(item)
            statusItem = nil
        }
    }

    @objc private func statusItemClicked(_ sender: Any?) {
        toggleCommandBox(preferFloating: false)
    }

    func toggleCommandBox(preferFloating: Bool = false) {
        runningApps = ComputerApps.runningRegularAppNames()
        if let pop = popover, pop.isShown {
            pop.performClose(nil)
            return
        }
        if let panel = floatingPanel, panel.isVisible {
            panel.orderOut(nil)
            return
        }

        // Speculative pre-warm: start ScreenCaptureKit + warm AX table while the user types/speaks
        // so turn 1 executes with 0 ms capture cold-start delay.
        prewarmCaptureAndAX()

        // Notch-aware check: if opened via global shortcut or if the status item button
        // is obscured/zero-width (e.g. behind a MacBook notch), present a floating NSPanel instead.
        let canAttachToStatusItem: Bool = {
            guard !preferFloating, let btn = statusItem?.button, let win = btn.window else { return false }
            return win.frame.width > 0 && win.frame.height > 0 && win.isVisible
        }()

        let rootView = ComputerCommandPopoverView(
            controller: self,
            settings: DeviceUseSettings.shared,
            openSettings: { [weak self] in
                self?.closeCommandBox()
                _ = self?.store?.showMainWindow()
                self?.store?.showSettings = true
            },
            openMainWindow: { [weak self] in
                self?.closeCommandBox()
                _ = self?.store?.showMainWindow()
            }
        )

        if canAttachToStatusItem, let btn = statusItem?.button {
            let pop = NSPopover()
            pop.behavior = .transient
            let host = NSHostingController(rootView: rootView)
            host.sizingOptions = [.preferredContentSize]
            pop.contentViewController = host
            pop.show(relativeTo: btn.bounds, of: btn, preferredEdge: .minY)
            popover = pop
        } else {
            let panel = floatingPanel ?? makeFloatingPanel()
            let host = NSHostingController(rootView: rootView)
            host.sizingOptions = [.preferredContentSize]
            panel.contentViewController = host
            let size = host.preferredContentSize
            let screen = NSScreen.main ?? NSScreen.screens.first
            let vis = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
            let w = max(360, size.width)
            let h = min(vis.height - 48, max(320, size.height))
            let frame = NSRect(x: vis.maxX - w - 20, y: vis.maxY - h - 20, width: w, height: h)
            panel.setFrame(frame, display: true)
            panel.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            floatingPanel = panel
        }
    }

    func closeCommandBox() {
        popover?.performClose(nil)
        floatingPanel?.orderOut(nil)
    }

    /// Speculatively warm ScreenCaptureKit and the `#N` Accessibility table in the background.
    func prewarmCaptureAndAX() {
        guard NSClassFromString("XCTestCase") == nil else { return }
        guard CGPreflightScreenCaptureAccess() else { return }
        Task { @MainActor [weak self] in
            guard let self else { return }
            if let cap = try? await self.ensureCapturer() {
                if let frame = cap.latestFrame {
                    self.lastMapping = frame.mapping
                }
            }
            if AXIsProcessTrusted() {
                let targetAppObj = self.executor.targetApp.flatMap(ComputerApps.find) ?? ComputerApps.frontmost
                let (entries, _) = ComputerElementReader.table(of: targetAppObj, mapping: self.lastMapping)
                self.lastElements = Dictionary(uniqueKeysWithValues: entries.map { ($0.info.id, $0) })
            }
        }
    }

    private func makeFloatingPanel() -> NSPanel {
        let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 360, height: 460),
                        styleMask: [.titled, .closable, .fullSizeContentView, .nonactivatingPanel],
                        backing: .buffered, defer: false)
        p.titleVisibility = .hidden
        p.titlebarAppearsTransparent = true
        p.level = .floating
        p.isFloatingPanel = true
        p.hidesOnDeactivate = false
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        p.isReleasedWhenClosed = false
        return p
    }

    // MARK: - Live Always-On Realtime Session & Mute Controls

    func toggleLiveSession() {
        if liveActive || liveStartup != nil {
            stopLiveSession()
        } else {
            startLiveSession()
        }
    }

    func startLiveSession() {
        guard NSClassFromString("XCTestCase") == nil else { return }
        let settings = DeviceUseSettings.shared
        guard let backend = ComputerLiveCredentialResolver.resolveLiveBackend(
            preference: settings.liveBackend,
            customLiveModel: settings.liveModel,
            customFastModel: settings.fastStreamModel
        ) else {
            answerText = L10n.t("device_live_no_key", "Sign in to OpenRouter or Anthropic in Settings, or set GEMINI_API_KEY / OPENAI_API_KEY to use Live & Fast Stream.")
            answerIsProblem = true
            overlay.model.showError("No Live/Fast API key")
            return
        }

        stopLiveSession()
        emergencyStopped = false
        answerText = nil
        answerIsProblem = false

        switch backend {
        case .fastStream(let ep):
            liveActive = true
            liveWebSocketConnected = false
            liveBackendLabel = ep.label
            liveMuted = false
            useFastCompanion = true
            prewarmCaptureAndAX()
            overlay.model.set(state: .idle, text: L10n.t("device_live_armed_fast", "Live Fast Stream armed — speak or type anytime"))

        case .geminiLive, .openAIRealtime:
            // Each connection owns its startup task. A previous one may still be awaiting
            // screen access or a socket send when the user stops or chooses a new backend.
            let session = ComputerLiveSession(host: self)
            session.onDisconnect = { [weak self, weak session] in
                guard let self, let session, self.liveSession === session else { return }
                self.stopLiveSession()
            }
            liveSession = session
            overlay.model.set(state: .thinking, text: ComputerBuddyState.thinking.word)
            liveStartup = Task { @MainActor [weak self] in
                guard let self, self.liveSession === session else { return }
                defer { if self.liveSession === session { self.liveStartup = nil } }
                do {
                    _ = try await self.ensureCapturer()
                    try Task.checkCancellation()
                    let label = try await session.start(backend: backend, audioOut: settings.liveAudioOut)
                    try Task.checkCancellation()
                    self.liveActive = true
                    self.liveWebSocketConnected = true
                    self.liveBackendLabel = label
                    self.liveMuted = session.isMuted
                } catch {
                    guard self.liveSession === session else { return }
                    self.stopLiveSession()
                    self.answerText = error.localizedDescription
                    self.answerIsProblem = true
                    self.overlay.model.showError(error.localizedDescription)
                }
            }
        }
    }

    func stopLiveSession() {
        let wasRunning = liveSession != nil || fastPlanner != nil || liveStartup != nil
        liveStartup?.cancel()
        liveStartup = nil
        if let planner = fastPlanner {
            planner.cancel()
            fastPlanner = nil
            finishCurrentRun(landed: false)
        }
        liveSession?.stop()
        liveSession = nil
        liveActive = false
        liveWebSocketConnected = false
        liveBackendLabel = ""
        liveMuted = false
        overlay.model.setMicLevel(0)
        let state = overlay.model.state
        if state == .listening || (wasRunning && (state == .thinking || state == .working)) {
            overlay.model.cancelMotion()
            overlay.model.set(state: .idle, text: "")
        }
    }

    func toggleLiveMute() {
        liveMuted.toggle()
        liveSession?.setMuted(liveMuted)
    }

    // MARK: - Push-to-Talk Voice Pipeline

    func startPushToTalk() {
        guard !isListening else { return }
        speech.stop()
        isListening = true
        prewarmCaptureAndAX()
        overlay.model.set(state: .listening, text: ComputerBuddyState.listening.word)
        overlay.model.transcript("")

        let vc = VoiceDictationController()
        vc.insertFinal = { [weak self] text in
            Task { @MainActor [weak self] in
                guard let self else { return }
                let spoken = text.trimmingCharacters(in: .whitespacesAndNewlines)
                self.isListening = false
                self.overlay.model.clearBubble()
                if !spoken.isEmpty {
                    self.submitUtterance(spoken)
                } else {
                    self.overlay.model.set(state: .idle, text: "")
                }
            }
        }
        vc.report = { [weak self] msg in
            Task { @MainActor [weak self] in
                self?.overlay.model.showError(msg)
                self?.isListening = false
            }
        }
        vc.$interim
            .receive(on: RunLoop.main)
            .sink { [weak self] text in
                guard let self, self.isListening else { return }
                if !text.isEmpty { self.overlay.model.transcript(text) }
            }
            .store(in: &cancellables)
        voiceController = vc

        Task { @MainActor [weak self] in
            guard let self else { return }
            guard VoiceDictationController.canRequestMicrophone,
                  await VoiceDictationController.requestMicrophoneAccess() else {
                self.isListening = false
                self.overlay.model.showError(L10n.t("device_mic_denied", "Allow Microphone access in System Settings"))
                return
            }
            let stt = VoiceSTTSettings(config: GrokConfig())
            if let key = VoiceOpenRouterCredential.read(), !key.isEmpty {
                vc.startOpenRouter(key: key, settings: stt)
            } else if await VoiceDictationController.prepareOnDeviceRecognition(language: stt.language) {
                vc.startOnDevice(language: stt.language)
            } else {
                self.isListening = false
                self.overlay.model.showError(L10n.t("device_speech_unavailable", "Speech recognition unavailable"))
            }
        }
    }

    func finishPushToTalk() {
        guard isListening else { return }
        if let vc = voiceController {
            if let pending = vc.stopForSubmit(), !pending.isEmpty {
                isListening = false
                overlay.model.clearBubble()
                submitUtterance(pending)
            } else {
                vc.stop()
                isListening = false
            }
        } else {
            isListening = false
        }
    }

    // MARK: - 4-Tier Utterance Dispatch (Instant <10ms -> Live WS -> Fast SSE Stream -> Project Agent)

    func submitUtterance(_ raw: String) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        draft = ""
        answerText = nil
        answerIsProblem = false
        emergencyStopped = false

        // 1. Zero-LLM Instant Commands (<10 ms)
        let frontApp = ComputerApps.frontmost?.localizedName
        if let intent = ComputerInstantMatcher.match(trimmed, frontmostApp: frontApp) {
            let t0 = clock.now()
            _ = runInstant(intent, label: trimmed)
            lastLatencyMs = clock.ms(since: t0)
            return
        }

        // 2. Active Persistent Live WebSocket Session (Gemini Live / OpenAI Realtime)
        if let live = liveSession, live.isConnected {
            beginRun(title: trimmed)
            overlay.model.set(state: .thinking, text: ComputerBuddyState.thinking.word)
            Task { @MainActor [weak self] in
                await live.sendText(trimmed)
                self?.finishCurrentRun(landed: true)
            }
            return
        }

        // 3. Fast Line-by-Line SSE Streaming Planner (works anywhere on macOS, even without a project open!)
        let settings = DeviceUseSettings.shared
        let preferFast = useFastCompanion || (store?.project == nil)
        if preferFast,
           let endpoint = ComputerLiveCredentialResolver.resolveFastStreamEndpoint(customModel: settings.fastStreamModel) {
            beginRun(title: trimmed)
            overlay.model.set(state: .thinking, text: ComputerBuddyState.thinking.word)
            fastPlanner?.cancel()
            let planner = ComputerFastStreamPlanner(host: self)
            fastPlanner = planner
            Task { @MainActor [weak self] in
                guard let self, self.fastPlanner === planner else { return }
                defer { if self.fastPlanner === planner { self.fastPlanner = nil } }
                do {
                    let outcome = try await planner.run(goal: trimmed, endpoint: endpoint, maxTurns: 6)
                    guard self.fastPlanner === planner else { return }
                    self.lastLatencyMs = outcome.firstActionMs ?? outcome.totalMs
                    self.finishCurrentRun(landed: outcome.done)
                } catch {
                    guard self.fastPlanner === planner else { return }
                    if !(error is CancellationError) {
                        self.answerText = error.localizedDescription
                        self.answerIsProblem = true
                        self.overlay.model.showError(error.localizedDescription)
                    }
                    self.finishCurrentRun(landed: false)
                }
            }
            return
        }

        // 4. Full Crok Coding Agent Conversation (`AppStore`)
        beginRun(title: trimmed)
        overlay.model.set(state: .thinking, text: ComputerBuddyState.thinking.word)
        if let store {
            if store.project == nil {
                _ = store.showMainWindow()
                answerText = L10n.t("device_open_project_first", "Open a project in Crok Desktop first to run full AI computer-use tasks. Instant commands (like “scroll down” or “open Safari”) work anytime.")
                answerIsProblem = true
                overlay.model.showError("Open a project first")
                finishCurrentRun(landed: false)
                return
            }
            store.send(displayText: trimmed, promptText: trimmed, requiredTool: "computer")
        }
    }

    @discardableResult
    func runInstant(_ intent: ComputerInstantIntent, label: String) -> ComputerExecResult {
        beginRun(title: label)
        let pointer = ComputerDisplays.pointer
        let result: ComputerExecResult
        switch intent {
        case .stop:
            emergencyStop(reason: "Voice/text stop")
            return ComputerExecResult(ok: true, via: "instant", message: "Stopped")
        case .scroll(let dx, let dy):
            lastInstantScroll = (dx, dy)
            result = executor.scroll(at: pointer, dx: dx, dy: dy)
        case .again(let scale):
            if let prev = lastInstantScroll {
                let dx = Int((Double(prev.dx) * scale).rounded())
                let dy = Int((Double(prev.dy) * scale).rounded())
                result = executor.scroll(at: pointer, dx: dx, dy: dy)
            } else {
                result = ComputerExecResult(ok: false, via: "instant", message: "", error: "Nothing to repeat yet")
            }
        case .press(let keys):
            result = executor.pressKeys(keys)
        case .click(let button, let count):
            result = executor.click(at: pointer, button: button, count: count)
        case .typeText(let text):
            result = executor.typeText(text)
        case .openTarget(let target):
            result = executor.openTarget(target)
        }
        appendStep(result.ok ? result.message : (result.error ?? "Failed"), status: result.ok ? .done : .failed)
        if result.ok {
            if let p = result.cursor { overlay.model.fly(to: p) }
            overlay.model.set(state: .done, text: ComputerBuddyState.done.word)
        } else {
            overlay.model.showError(result.error ?? "Refused")
            answerText = result.error
            answerIsProblem = true
        }
        finishCurrentRun(landed: result.ok)
        return result
    }

    func emergencyStop(reason: String) {
        emergencyStopped = true
        stopLiveSession()
        executor.releaseHeld()
        speech.stop()
        overlay.drawing.store.clear()
        overlay.model.clearHold()
        if overlay.model.confirm != nil {
            overlay.model.answerConfirm(false, source: .program)
        }
        for (_, cont) in confirmContinuations {
            cont.resume(returning: (false, "stopped"))
        }
        confirmContinuations.removeAll()
        overlay.model.set(state: .paused, text: reason)
        store?.cancelComputerTurns()
        finishCurrentRun(landed: false)
    }

    // MARK: - Capture Control

    private func ensureCapturer() async throws -> ComputerScreenCapturer {
        let settings = DeviceUseSettings.shared
        let desired = ComputerCaptureOptions(
            hidePasswordManagers: settings.hidePasswordManagers,
            mode: settings.captureMode,
            targetApp: settings.targetApp.isEmpty ? nil : settings.targetApp
        )
        if let existing = capturer, !existing.stopped,
           existing.options.mode == desired.mode,
           existing.options.targetApp == desired.targetApp,
           existing.options.hidePasswordManagers == desired.hidePasswordManagers {
            return existing
        }
        stopCapture()
        let cap = ComputerScreenCapturer(options: desired, clock: clock)
        cap.onFrame = { [weak self] frame in
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.lastMapping = frame.mapping
                self.liveSession?.pushLiveFrame(frame)
            }
        }
        cap.onHold = { [weak self] hold in
            Task { @MainActor [weak self] in
                self?.holdNotice = hold?.overlayText
                if let text = hold?.overlayText {
                    self?.overlay.model.set(state: .paused, text: text)
                }
            }
        }
        cap.onError = { [weak self] err in
            Task { @MainActor [weak self] in
                self?.captureRunning = false
                self?.overlay.model.showError(err)
            }
        }
        try await cap.start()
        if Task.isCancelled {
            cap.stop()
            throw CancellationError()
        }
        capturer = cap
        captureRunning = true
        return cap
    }

    private func stopCapture() {
        capturer?.stop()
        capturer = nil
        captureRunning = false
        holdNotice = nil
    }

    // MARK: - Bridge JSON-RPC Dispatch (from Rust `computer_use/bridge.rs`)

    func handleBridgeRPC(method: String, params: [String: Any]) async throws -> [String: Any] {
        switch method {
        case "observe":
            return try await handleObserve(params: params)
        case "wait_change":
            return await handleWaitChange(params: params)
        case "find":
            let query = params["target"] as? String ?? ""
            if let hit = await liveFindTarget(query) {
                var dict: [String: Any] = [
                    "found": true,
                    "ref": hit.ref,
                    "x": hit.target.x,
                    "y": hit.target.y,
                    "via": hit.target.via,
                    "label": hit.target.label,
                ]
                if let eid = hit.target.elementId { dict["element_id"] = eid }
                return dict
            }
            return ["found": false]
        case "execute":
            return try await handleExecute(params: params)
        case "confirm":
            return await handleConfirm(params: params)
        case "set_status":
            let st = ComputerBuddyState(label: params["state"] as? String ?? "idle")
            let detail = params["detail"] as? String
            overlay.model.set(state: st, text: detail ?? st.word)
            return ["ok": true]
        case "stop":
            let reason = params["reason"] as? String ?? "Stopped"
            emergencyStop(reason: reason)
            return ["ok": true]
        case "configure":
            applyBridgeConfig(params)
            return ["ok": true]
        case "doctor":
            return buildDoctorPayload()
        default:
            throw NSError(domain: "CrokComputerUse", code: -32601, userInfo: [NSLocalizedDescriptionKey: "Unknown bridge method: \(method)"])
        }
    }

    private func handleWaitChange(params: [String: Any]) async -> [String: Any] {
        let sinceSeq = UInt32(max(0, (params["since_seq"] as? NSNumber)?.intValue ?? 0))
        let timeoutMs = (params["timeout_ms"] as? NSNumber)?.intValue ?? 350
        let settleMs = (params["settle_ms"] as? NSNumber)?.intValue ?? 60
        guard let cap = capturer, !cap.stopped else {
            let sleepMs = min(max(20, timeoutMs), 180)
            try? await Task.sleep(nanoseconds: UInt64(sleepMs) * 1_000_000)
            return ["changed": false, "seq": Int(sinceSeq), "waited_ms": Double(sleepMs)]
        }
        let res = await cap.waitForChange(sinceSeq: sinceSeq, timeoutMs: timeoutMs, settleMs: settleMs)
        return ["changed": res.changed, "seq": Int(res.seq), "waited_ms": res.waitedMs]
    }

    private func handleObserve(params: [String: Any]) async throws -> [String: Any] {
        let includeElements = (params["include_elements"] as? Bool) ?? true
        // A standalone observation has no matching "done" RPC. Release its
        // indicator on every exit, including capture failure and cancellation.
        let finishObservation = overlay.model.beginObservation()
        defer { finishObservation() }

        let cap = try await ensureCapturer()
        let frame = await cap.captureFreshFrame()
        let front = ComputerApps.frontmost
        let targetAppObj: NSRunningApplication? = {
            if let name = executor.targetApp, let found = ComputerApps.find(name) { return found }
            return front
        }()

        var payload: [String: Any] = [
            "mime_type": "image/jpeg",
            "width": frame?.width ?? 0,
            "height": frame?.height ?? 0,
            "seq": Int(frame?.seq ?? 0),
            "ts": frame?.ts ?? clock.now(),
            "frontmost_app": front?.localizedName ?? "",
            "focused_secure": IsSecureEventInputEnabled(),
            "mode": executor.mode.rawValue,
            "capture_mode": DeviceUseSettings.shared.captureMode.rawValue,
        ]
        if let target = executor.targetApp { payload["target_app"] = target }
        if let hold = holdNotice { payload["hold_reason"] = hold }
        if let frame {
            lastMapping = frame.mapping
            payload["image_base64"] = frame.jpeg.base64EncodedString()
            if let rect = frame.changedRect, rect.count == 4 { payload["changed_rect"] = rect }
            let ptr = ComputerDisplays.pointer
            let shotPt = frame.mapping.fromGlobal(Double(ptr.x), Double(ptr.y))
            payload["cursor"] = [Int(shotPt.x.rounded()), Int(shotPt.y.rounded())]
        }
        if includeElements {
            let (entries, truncated) = ComputerElementReader.table(of: targetAppObj, mapping: lastMapping)
            let tableID = "t\(Int(clock.now() * 1000))"
            lastTableID = tableID
            lastElements = Dictionary(uniqueKeysWithValues: entries.map { ($0.info.id, $0) })
            payload["table_id"] = tableID
            payload["elements_truncated"] = truncated
            payload["elements"] = entries.map { entry -> [String: Any] in
                var dict: [String: Any] = [
                    "n": entry.info.id,
                    "role": entry.info.role,
                    "x": entry.info.frame.count > 0 ? entry.info.frame[0] : 0,
                    "y": entry.info.frame.count > 1 ? entry.info.frame[1] : 0,
                    "w": entry.info.frame.count > 2 ? entry.info.frame[2] : 0,
                    "h": entry.info.frame.count > 3 ? entry.info.frame[3] : 0,
                    "enabled": entry.info.enabled,
                ]
                if !entry.info.subrole.isEmpty { dict["subrole"] = entry.info.subrole }
                if !entry.info.title.isEmpty { dict["title"] = entry.info.title }
                if !entry.info.label.isEmpty { dict["label"] = entry.info.label }
                if !entry.info.secure, !entry.info.value.isEmpty { dict["value"] = entry.info.value }
                switch entry.info.layer {
                case .menu: dict["layer"] = "menu"
                case .dialog: dict["layer"] = "dialog"
                case .window: break
                }
                return dict
            }
        }
        return payload
    }

    private func handleExecute(params: [String: Any]) async throws -> [String: Any] {
        if let modeStr = params["mode"] as? String, let m = ComputerInputMode.parse(modeStr) {
            executor.mode = m
        }
        if let consent = params["drive_consent"] as? Bool {
            executor.driveConsent = consent
        }
        if let target = params["target_app"] as? String, !target.isEmpty {
            executor.targetApp = target
        }
        let confirmed = (params["confirmed"] as? Bool) ?? false
        let rawLine = (params["line"] as? String) ?? ""
        let cmd = params["command"] as? [String: Any] ?? [:]
        let kind = (cmd["type"] as? String) ?? (cmd["kind"] as? String) ?? ""

        // Expand semantic @"target" / @tN references against cached AX elements (< 2 ms).
        let elementInfos = lastElements.values.map(\.info)
        let expandedRes = ComputerTargetResolver.expandSemanticRefs(
            line: rawLine,
            elements: elementInfos,
            savedRefs: savedRefs
        )
        if !expandedRes.unresolved.isEmpty {
            let missing = expandedRes.unresolved.joined(separator: ", ")
            return ["ok": false, "via": "resolve", "message": "", "error": "Could not locate element: \(missing)"]
        }
        let line = expandedRes.expanded

        let t0 = clock.now()
        func toGlobalPoint(_ x: Double, _ y: Double) -> CGPoint {
            if let m = lastMapping {
                let g = m.toGlobal(x, y)
                return CGPoint(x: g.x, y: g.y)
            }
            return CGPoint(x: x, y: y)
        }

        // First check if this is a Draw DSL line (`box`, `circle`, `arrow`, `step`, `label`, `card`, `answer`, `pen`, `marker`, `erase`, `clear`).
        if let drawOutcome = ComputerDrawParser.parseLine(line, width: lastMapping?.shotW, height: lastMapping?.shotH) {
            switch drawOutcome {
            case .clear:
                overlay.drawing.store.clear()
                overlay.model.clearHold()
                return ["ok": true, "via": "draw", "message": "Cleared all drawings."]
            case .rejected(let why):
                return ["ok": false, "via": "draw", "message": "", "error": why]
            case .draw(let spec):
                return applyDraw(spec)
            }
        }

        var exec: ComputerExecResult
        let trimmedLine = line.trimmingCharacters(in: .whitespacesAndNewlines)
        let tokens = trimmedLine.split(separator: " ").map(String.init)
        let verb = (tokens.first ?? kind).lowercased()

        switch verb {
        case "say":
            let spoken = ComputerDrawParser.unquote(String(trimmedLine.dropFirst(min(trimmedLine.count, 3))).trimmingCharacters(in: .whitespaces))
            overlay.model.say(spoken)
            speech.speak(spoken)
            answerText = spoken
            answerIsProblem = false
            exec = ComputerExecResult(ok: true, via: "say", message: "Spoke: \(spoken)")

        case "point":
            if let tok = tokens.dropFirst().first, tok.hasPrefix("#"), let n = Int(tok.dropFirst()), let entry = lastElements[n], let f = entry.ref.frame {
                let pt = CGPoint(x: f.midX, y: f.midY)
                overlay.model.point(to: pt)
                exec = ComputerExecResult(ok: true, via: "guide", message: "Pointed at #\(n)", cursor: pt)
            } else if tokens.count >= 3, let x = Double(tokens[1]), let y = Double(tokens[2]) {
                let pt = toGlobalPoint(x, y)
                overlay.model.point(to: pt)
                exec = ComputerExecResult(ok: true, via: "guide", message: "Pointed at (\(Int(x)), \(Int(y)))", cursor: pt)
            } else {
                exec = ComputerExecResult(ok: false, via: "guide", message: "", error: "point needs X Y or #N")
            }

        case "move", "hover":
            guard tokens.count >= 3, let x = Double(tokens[1]), let y = Double(tokens[2]) else {
                exec = ComputerExecResult(ok: false, via: "refused", message: "", error: "move needs X Y")
                break
            }
            let pt = toGlobalPoint(x, y)
            overlay.model.fly(to: pt, ripple: false)
            if executor.mode == .drive && executor.driveConsent {
                ComputerInjectedInput.shared.begin()
                executor.poster.moveMouse(to: pt, to: .system)
                ComputerInjectedInput.shared.end()
            }
            exec = ComputerExecResult(ok: true, via: executor.mode.rawValue, message: "Moved pointer to (\(Int(x)), \(Int(y)))", cursor: pt)

        case "click", "double", "right":
            let isDouble = verb == "double"
            let isRight = verb == "right"
            if !isRight && !isDouble, tokens.count >= 2, tokens[1].hasPrefix("#"), let n = Int(tokens[1].dropFirst()), let entry = lastElements[n] {
                if let f = entry.ref.frame { overlay.model.fly(to: CGPoint(x: f.midX, y: f.midY)) }
                exec = executor.actOnElement(entry, action: "press", confirmed: confirmed)
            } else if (isRight || isDouble), tokens.count >= 2, tokens[1].hasPrefix("#"), let n = Int(tokens[1].dropFirst()), let entry = lastElements[n], let f = entry.ref.frame {
                let pt = CGPoint(x: f.midX, y: f.midY)
                overlay.model.fly(to: pt)
                exec = executor.click(at: pt, button: isRight ? "right" : "left", count: isDouble ? 2 : 1)
            } else if tokens.count >= 3, let x = Double(tokens[1]), let y = Double(tokens[2]) {
                let pt = toGlobalPoint(x, y)
                let button = isRight ? "right" : (tokens.contains("right") ? "right" : (tokens.contains("middle") ? "middle" : "left"))
                let count = isDouble ? 2 : (tokens.contains("x3") ? 3 : (tokens.contains("x2") ? 2 : 1))
                overlay.model.fly(to: pt)
                exec = executor.click(at: pt, button: button, count: count)
            } else {
                exec = ComputerExecResult(ok: false, via: "refused", message: "", error: "\(verb) needs X Y or #N")
            }

        case "drag":
            guard tokens.count >= 5, let x1 = Double(tokens[1]), let y1 = Double(tokens[2]),
                  let x2 = Double(tokens[3]), let y2 = Double(tokens[4]) else {
                exec = ComputerExecResult(ok: false, via: "refused", message: "", error: "drag needs X1 Y1 X2 Y2")
                break
            }
            let p1 = toGlobalPoint(x1, y1), p2 = toGlobalPoint(x2, y2)
            overlay.model.fly(to: p2)
            exec = executor.drag(from: p1, to: p2)

        case "scroll":
            guard tokens.count >= 5, let x = Double(tokens[1]), let y = Double(tokens[2]),
                  let dx = Int(tokens[3]), let dy = Int(tokens[4]) else {
                exec = ComputerExecResult(ok: false, via: "refused", message: "", error: "scroll needs X Y DX DY")
                break
            }
            let pt = toGlobalPoint(x, y)
            overlay.model.fly(to: pt, ripple: false)
            exec = executor.scroll(at: pt, dx: dx, dy: dy)

        case "press":
            if tokens.count >= 2, tokens[1].hasPrefix("#"), let n = Int(tokens[1].dropFirst()), let entry = lastElements[n] {
                if let f = entry.ref.frame { overlay.model.fly(to: CGPoint(x: f.midX, y: f.midY)) }
                exec = executor.actOnElement(entry, action: "press", confirmed: confirmed)
            } else if tokens.count >= 2 {
                exec = executor.pressKeys(ComputerShortcut.parseCombo(tokens[1]))
            } else {
                exec = ComputerExecResult(ok: false, via: "refused", message: "", error: "press needs key chord or #N")
            }

        case "focus":
            if tokens.count >= 2, tokens[1].hasPrefix("#"), let n = Int(tokens[1].dropFirst()), let entry = lastElements[n] {
                if let f = entry.ref.frame { overlay.model.fly(to: CGPoint(x: f.midX, y: f.midY), ripple: false) }
                exec = executor.actOnElement(entry, action: "focus", confirmed: confirmed)
            } else {
                exec = ComputerExecResult(ok: false, via: "refused", message: "", error: "focus needs #N")
            }

        case "type":
            let rest = String(trimmedLine.dropFirst(4)).trimmingCharacters(in: .whitespaces)
            if rest.hasPrefix("#") {
                let split = rest.split(maxSplits: 1, whereSeparator: { $0.isWhitespace })
                if let n = Int(split[0].dropFirst()), let entry = lastElements[n] {
                    let body = split.count > 1 ? ComputerDrawParser.unquote(String(split[1]).trimmingCharacters(in: .whitespaces)) : ""
                    if let f = entry.ref.frame { overlay.model.fly(to: CGPoint(x: f.midX, y: f.midY)) }
                    exec = executor.actOnElement(entry, action: "type", text: body, confirmed: confirmed)
                } else {
                    exec = ComputerExecResult(ok: false, via: "refused", message: "", error: "Unknown element in type #N")
                }
            } else {
                exec = executor.typeText(ComputerDrawParser.unquote(rest), confirmed: confirmed)
            }

        case "open":
            let rest = ComputerDrawParser.unquote(String(trimmedLine.dropFirst(4)).trimmingCharacters(in: .whitespaces))
            exec = executor.openTarget(rest)

        case "release":
            executor.releaseHeld()
            exec = ComputerExecResult(ok: true, via: "release", message: "Released held inputs")

        case "wait":
            let secs = min(30.0, max(0.0, Double(tokens.dropFirst().first ?? "1") ?? 1.0))
            try? await Task.sleep(nanoseconds: UInt64(secs * 1_000_000_000))
            exec = ComputerExecResult(ok: true, via: "wait", message: "Waited \(secs) s")

        case "done":
            let summary = ComputerDrawParser.unquote(String(trimmedLine.dropFirst(4)).trimmingCharacters(in: .whitespaces))
            overlay.model.set(state: .done, text: ComputerBuddyState.done.word)
            if !summary.isEmpty { answerText = summary; answerIsProblem = false }
            finishCurrentRun(landed: true)
            exec = ComputerExecResult(ok: true, via: "done", message: summary.isEmpty ? "Done." : summary)

        default:
            exec = ComputerExecResult(ok: false, via: "refused", message: "", error: "Unsupported bridge command: \(line)")
        }

        let dispatchMs = clock.ms(since: t0)
        appendStep(exec.ok ? exec.message : (exec.error ?? line), status: exec.ok ? .done : .failed, elapsedMs: dispatchMs)
        var res: [String: Any] = [
            "ok": exec.ok,
            "via": exec.via,
            "message": exec.message,
            "dispatch_ms": dispatchMs,
        ]
        if let err = exec.error { res["error"] = err }
        return res
    }

    private func applyDraw(_ spec: ComputerDrawSpec) -> [String: Any] {
        if spec.shape == .erase {
            if let id = spec.id {
                let removed = overlay.drawing.store.erase(name: id)
                return ["ok": true, "via": "draw", "message": removed ? "Erased @\(id)." : "No drawing @\(id) found."]
            }
            if let place = ComputerDrawGeometry.place(spec, mapping: lastMapping) {
                let count = overlay.drawing.store.erase(touching: place.rect)
                return ["ok": true, "via": "draw", "message": "Erased \(count) drawing(s)."]
            }
            return ["ok": false, "via": "draw", "message": "", "error": "erase needs @id or X Y W H"]
        }

        var elementNode: ComputerAXNode?
        var elementFrame: CGRect?
        if let n = spec.element {
            guard let entry = lastElements[n], let f = entry.ref.frame else {
                return ["ok": false, "via": "draw", "message": "", "error": "Element #\(n) is not available for drawing"]
            }
            elementNode = entry.ref
            elementFrame = f
        }

        let anchorPt: CGPoint = elementFrame.map { CGPoint(x: $0.midX, y: $0.midY) } ?? ComputerDisplays.pointer
        let displayBounds = overlay.drawing.bounds(for: anchorPt)
        let place: ComputerDrawPlacement
        if spec.shape == .answer && spec.nums.isEmpty && elementFrame == nil {
            place = ComputerDrawPlacement(rect: CGRect(origin: anchorPt, size: .zero), anchor: anchorPt)
        } else if let computed = ComputerDrawGeometry.place(spec, mapping: lastMapping, element: elementFrame, bounds: displayBounds) {
            place = computed
        } else {
            return ["ok": false, "via": "draw", "message": "", "error": "Could not place \(spec.shape.rawValue) without an active screen observation"]
        }

        // Refuse to draw over any password field.
        if let pid = ComputerApps.frontmost?.processIdentifier {
            let secureRects = ComputerSecureFieldMask.scanSecureRects(pid: pid, maxNodes: 800, deadline: 0.1)
            if ComputerSecureFieldMask.covers(place, shape: spec.shape, fields: secureRects) {
                return ["ok": false, "via": "draw", "message": "", "error": "secure_field: refused drawing over a password field"]
            }
        }

        let winInfo = ComputerDrawOverlayController.window(at: place.anchor)
        if let w = winInfo { overlay.drawing.anchor(window: w.id, origin: w.origin) }

        var drawTime = 0.45
        if spec.shape.isInk, !place.points.isEmpty {
            let speed = Double(spec.speed ?? 700)
            drawTime = ComputerPolyline.duration(place.points, speed: speed)
            _ = overlay.model.trace(place.points, duration: drawTime)
        } else if let targetPt = place.points.last ?? (place.rect.isEmpty ? place.anchor : CGPoint(x: place.rect.midX, y: place.rect.midY)) as CGPoint? {
            overlay.model.point(to: targetPt)
        }

        let item = ComputerDrawItem(spec: spec, place: place, start: ComputerBuddyModel.now,
                                    drawTime: drawTime, window: winInfo?.id, onElement: elementNode != nil)
        do {
            try overlay.drawing.store.add(item, element: elementNode)
            return ["ok": true, "via": "draw", "message": "Drew \(spec.shape.rawValue)."]
        } catch ComputerDrawError.limit(let why) {
            return ["ok": false, "via": "draw", "message": "", "error": why]
        } catch {
            return ["ok": false, "via": "draw", "message": "", "error": error.localizedDescription]
        }
    }

    private func handleConfirm(params: [String: Any]) async -> [String: Any] {
        guard isActive, overlay.model.visible, overlay.model.confirm == nil else {
            return ["approved": false, "source": "unavailable"]
        }
        let summary = (params["summary"] as? String) ?? "Confirm computer action"
        let countdown = Double((params["countdown_secs"] as? NSNumber)?.doubleValue ?? 8.0)
        if let pt = params["point"] as? [NSNumber], pt.count == 2, let m = lastMapping {
            let g = m.toGlobal(pt[0].doubleValue, pt[1].doubleValue)
            overlay.model.fly(to: CGPoint(x: g.x, y: g.y), ripple: false)
        }
        let id = UUID().uuidString
        let (approved, source) = await withCheckedContinuation { (cont: CheckedContinuation<(Bool, String), Never>) in
            confirmContinuations[id] = cont
            overlay.model.requestConfirm(id: id, summary: summary, countdown: countdown)
        }
        return ["approved": approved, "source": source]
    }

    private func applyBridgeConfig(_ params: [String: Any]) {
        let settings = DeviceUseSettings.shared
        if let m = (params["mode"] as? String).flatMap(ComputerInputMode.parse) { _ = settings.setComputerMode(m) }
        if let c = (params["capture_mode"] as? String).flatMap(ComputerCaptureMode.parse) { _ = settings.setCaptureMode(c) }
        if let app = params["target_app"] as? String { _ = settings.setTargetApp(app) }
        if let dc = params["drive_consent"] as? Bool { _ = settings.setDriveConsent(dc) }
        if let tol = (params["pointer_tolerance"] as? String).flatMap(ComputerPointerTolerance.parse) { _ = settings.setPointerTolerance(tol) }
        if let priv = params["hide_password_managers"] as? Bool { _ = settings.setHidePasswordManagers(priv) }
        if let spd = (params["companion_speed"] as? String).flatMap(ComputerCompanionSpeed.parse) { _ = settings.setCompanionSpeed(spd) }
        if let autoObs = params["auto_observe_after_act"] as? Bool { _ = settings.setAutoObserveAfterAct(autoObs) }
        if let lb = (params["live_backend"] as? String).flatMap(ComputerLiveBackendKind.parse) { _ = settings.setLiveBackend(lb) }
        if let la = params["live_audio_out"] as? Bool { _ = settings.setLiveAudioOut(la) }
    }

    private func buildDoctorPayload() -> [String: Any] {
        let settings = DeviceUseSettings.shared
        settings.refresh()
        return [
            "screen_recording": settings.screenRecording,
            "accessibility": settings.accessibility,
            "input_monitoring": settings.inputMonitoring,
            "microphone": settings.microphone,
            "capture_active": captureRunning,
            "mode": settings.computerMode.rawValue,
            "capture_mode": settings.captureMode.rawValue,
            "target_app": settings.targetApp.isEmpty ? NSNull() : settings.targetApp,
            "displays": ComputerDisplays.all().map { "\($0.id): \(Int($0.widthPt))x\(Int($0.heightPt)) @\($0.scale)x" },
        ]
    }

    // MARK: - ComputerLiveHost Implementation

    var liveMode: ComputerInputMode { DeviceUseSettings.shared.computerMode }
    var liveCaptureMode: ComputerCaptureMode { DeviceUseSettings.shared.captureMode }
    var liveTargetApp: String? {
        let app = DeviceUseSettings.shared.targetApp.trimmingCharacters(in: .whitespacesAndNewlines)
        return app.isEmpty ? nil : app
    }
    var liveHidePasswordManagers: Bool { DeviceUseSettings.shared.hidePasswordManagers }
    var liveIsStopped: Bool { emergencyStopped }
    var liveAppNotes: ComputerAppNotesStore { DeviceUseSettings.shared.appNotes }

    func liveObserve(includeElements: Bool) async -> ComputerLiveObservation? {
        guard let cap = try? await ensureCapturer() else { return nil }
        // Fast path: reuse a very fresh cached ScreenCaptureKit frame (< 220 ms old) for 0 ms wait.
        let frame: ComputerCapturedFrame?
        if let latest = cap.latestFrame, (clock.now() - latest.ts) < 0.22 {
            frame = latest
        } else {
            frame = await cap.captureFreshFrame()
        }
        if let frame { lastMapping = frame.mapping }
        let front = ComputerApps.frontmost
        let targetAppObj = executor.targetApp.flatMap(ComputerApps.find) ?? front
        var summary = ""
        var count = 0
        if includeElements {
            let (entries, _) = ComputerElementReader.table(of: targetAppObj, mapping: lastMapping)
            lastElements = Dictionary(uniqueKeysWithValues: entries.map { ($0.info.id, $0) })
            count = entries.count
            summary = entries.prefix(120).map { entry in
                let i = entry.info
                let name = [i.title, i.label].filter { !$0.isEmpty }.joined(separator: " / ")
                let val = (!i.secure && !i.value.isEmpty) ? " = \"\(String(i.value.prefix(40)))\"" : ""
                let layerTag = i.layer == .menu ? " (in open menu)" : (i.layer == .dialog ? " (in open dialog)" : "")
                let f = i.frame.count == 4 ? " [\(i.frame[0]),\(i.frame[1]),\(i.frame[2]),\(i.frame[3])]" : ""
                return "#\(i.id) \(i.role) \"\(name)\"\(val)\(layerTag)\(f)"
            }.joined(separator: "\n")
        }
        return ComputerLiveObservation(
            jpegData: frame?.jpeg,
            mimeType: "image/jpeg",
            width: frame?.width ?? lastMapping?.shotW ?? 0,
            height: frame?.height ?? lastMapping?.shotH ?? 0,
            seq: frame?.seq ?? 0,
            frontmostApp: front?.localizedName,
            elementsSummary: summary,
            elementsCount: count
        )
    }

    func liveWaitScreenChange(sinceSeq: UInt32, timeoutMs: Int, settleMs: Int) async -> Bool {
        guard let cap = capturer, !cap.stopped else {
            try? await Task.sleep(nanoseconds: UInt64(min(timeoutMs, 160)) * 1_000_000)
            return false
        }
        let res = await cap.waitForChange(sinceSeq: sinceSeq, timeoutMs: timeoutMs, settleMs: settleMs)
        return res.changed
    }

    func liveExecuteLine(_ line: String, confirmed: Bool) async -> ComputerExecResult {
        let settings = DeviceUseSettings.shared
        let params: [String: Any] = [
            "line": line,
            "confirmed": confirmed,
            "mode": settings.computerMode.rawValue,
            "drive_consent": settings.driveConsent,
            "target_app": settings.targetApp,
        ]
        do {
            let res = try await handleExecute(params: params)
            let ok = (res["ok"] as? Bool) ?? false
            let via = (res["via"] as? String) ?? "live"
            let msg = (res["message"] as? String) ?? ""
            let err = res["error"] as? String
            return ComputerExecResult(ok: ok, via: via, message: msg, error: err)
        } catch {
            return ComputerExecResult(ok: false, via: "live", message: "", error: error.localizedDescription)
        }
    }

    func liveFindTarget(_ query: String) async -> (ref: String, target: ComputerResolvedTarget)? {
        if lastElements.isEmpty {
            _ = await liveObserve(includeElements: true)
        }
        let infos = lastElements.values.map(\.info)
        guard let hit = ComputerTargetResolver.matchAX(target: query, elements: infos) else { return nil }
        let ref = "t\(nextRefID)"
        nextRefID += 1
        savedRefs[ref] = hit
        if savedRefs.count > 64 { savedRefs.removeAll() }
        return (ref, hit)
    }

    func liveShowAnswer(_ text: String, isProblem: Bool) {
        answerText = text
        answerIsProblem = isProblem
        if !isProblem && !text.isEmpty {
            overlay.model.say(text)
            if DeviceUseSettings.shared.speakReplies && !liveWebSocketConnected {
                speech.speak(text)
            }
        }
    }

    func liveEmergencyStop(_ reason: String) {
        emergencyStop(reason: reason)
    }

    func liveUpdateHUD(state: ComputerBuddyState, text: String, latencyMs: Double?) {
        overlay.model.set(state: state, text: text)
        if let ms = latencyMs {
            lastLatencyMs = ms
        }
    }

    func liveUpdateMicLevel(_ level: Double) {
        overlay.model.setMicLevel(level)
    }

    // MARK: - Activity History Helpers

    private func beginRun(title: String) {
        currentRun = ComputerCompanionRun(title: title)
    }

    private func appendStep(_ text: String, status: ComputerCompanionStep.Status, elapsedMs: Double = 0) {
        guard var run = currentRun else { return }
        run.steps.append(ComputerCompanionStep(text: text, status: status, elapsedMs: elapsedMs))
        if run.steps.count > 12 { run.steps.removeFirst(run.steps.count - 12) }
        currentRun = run
    }

    private func finishCurrentRun(landed: Bool) {
        guard var run = currentRun else { return }
        run.finished = Date()
        run.landed = landed
        currentRun = nil
        recentRuns.insert(run, at: 0)
        if recentRuns.count > 6 { recentRuns.removeLast(recentRuns.count - 6) }
    }
}

// MARK: - Skydive / Freefall Menu-Bar Command Popover View

struct ComputerCommandPopoverView: View {
    @ObservedObject var controller: ComputerUseController
    @ObservedObject var settings: DeviceUseSettings
    @ObservedObject private var language = L10n.state
    var openSettings: () -> Void
    var openMainWindow: () -> Void
    @FocusState private var askFocused: Bool

    var body: some View {
        VStack(spacing: 0) {
            header.padding(.horizontal, 14).padding(.top, 12).padding(.bottom, 8)
            privacyRow.padding(.horizontal, 14).padding(.bottom, 10)
            askField.padding(.horizontal, 14)
            talkHint.padding(.horizontal, 14).padding(.top, 6)
            if let note = controller.talkMovedNote {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: "keyboard").font(.system(size: 10)).foregroundStyle(ComputerTheme.Palette.hold)
                    Text(note).font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.ink2)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Button("OK") { controller.talkMovedNote = nil }.buttonStyle(.plain)
                        .font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.canopy)
                }
                .padding(.horizontal, 14).padding(.top, 6)
            }
            modePicker.padding(.horizontal, 14).padding(.top, 10).padding(.bottom, 12)

            if let answer = controller.answerText {
                Divider()
                answerCard(answer).padding(14)
            }
            if let run = controller.currentRun {
                Divider()
                activeRunCard(run).padding(14)
            }
            if !controller.recentRuns.isEmpty {
                Divider()
                recentSection.padding(14)
            }
            Divider()
            footer.padding(.horizontal, 14).padding(.vertical, 9)
        }
        .frame(width: 360)
        .onAppear {
            settings.refresh()
            controller.runningApps = ComputerApps.runningRegularAppNames()
            askFocused = true
        }
    }

    private var header: some View {
        HStack(spacing: 8) {
            ComputerDropMark(size: 16)
            Text(L10n.t("device_computer_use", "Computer use")).font(ComputerTheme.Typography.headline)
            if let ms = controller.lastLatencyMs {
                Text("\(Int(ms.rounded())) ms")
                    .font(ComputerTheme.Typography.mono)
                    .foregroundStyle(ComputerTheme.Palette.ink3)
                    .padding(.horizontal, 5).padding(.vertical, 2)
                    .background(Capsule().fill(ComputerTheme.Palette.surfaceSunken))
            }
            Spacer()
            if controller.liveWebSocketConnected {
                Button {
                    controller.toggleLiveMute()
                } label: {
                    Image(systemName: controller.liveMuted ? "mic.slash.fill" : "waveform")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(controller.liveMuted ? ComputerTheme.Palette.cutaway : ComputerTheme.Palette.landed)
                        .frame(width: 22, height: 22)
                        .background(Circle().fill(ComputerTheme.Palette.surfaceSunken))
                }
                .buttonStyle(.plain)
            }
            Button {
                controller.toggleLiveSession()
            } label: {
                HStack(spacing: 4) {
                    Circle()
                        .fill(controller.liveActive ? ComputerTheme.Palette.landed : ComputerTheme.Palette.canopy)
                        .frame(width: 6, height: 6)
                    Text(controller.liveActive
                         ? L10n.t("device_live_stop_btn", "End Live")
                         : L10n.t("device_live_btn", "Live"))
                        .font(ComputerTheme.Typography.caption)
                        .foregroundStyle(controller.liveActive ? ComputerTheme.Palette.landed : ComputerTheme.Palette.ink)
                }
                .padding(.horizontal, 8).frame(height: 22)
                .background(Capsule().fill(controller.liveActive ? ComputerTheme.Palette.landed.opacity(0.14) : ComputerTheme.Palette.surfaceSunken))
                .overlay(Capsule().stroke(controller.liveActive ? ComputerTheme.Palette.landed.opacity(0.5) : ComputerTheme.Palette.hairlineStrong, lineWidth: 0.6))
            }
            .buttonStyle(.plain)
            .help(controller.liveBackendLabel.isEmpty ? settings.liveBackend.note : controller.liveBackendLabel)
            Button(action: openSettings) {
                Image(systemName: "gearshape").font(.system(size: 13)).foregroundStyle(ComputerTheme.Palette.ink2).frame(width: 24, height: 24)
            }
            .buttonStyle(.plain)
            .help(L10n.t("settings_ellipsis", "Settings…"))
        }
    }

    private var privacyRow: some View {
        HStack(spacing: 6) {
            Circle().fill(settings.captureMode == .app ? ComputerTheme.Palette.landed : ComputerTheme.Palette.canopy)
                .frame(width: 6, height: 6)
            Text(privacySummary)
                .font(ComputerTheme.Typography.caption)
                .foregroundStyle(ComputerTheme.Palette.ink2)
                .lineLimit(1)
            Spacer(minLength: 4)
            Menu {
                Button(L10n.t("device_capture_screen", "Whole screen")) {
                    _ = settings.setCaptureMode(.screen)
                }
                Divider()
                ForEach(controller.runningApps, id: \.self) { app in
                    Button(L10n.t("device_private_app_choice", "Private: {app}", ["app": app])) {
                        _ = settings.setTargetApp(app)
                        _ = settings.setCaptureMode(.app)
                    }
                }
            } label: {
                Text(L10n.t("device_scope_change", "Scope"))
                    .font(ComputerTheme.Typography.caption)
                    .foregroundStyle(ComputerTheme.Palette.canopy)
            }
            .menuStyle(.borderlessButton)
            .fixedSize()
        }
    }

    private var privacySummary: String {
        let scope = settings.captureMode == .app
            ? (settings.targetApp.isEmpty
               ? L10n.t("device_private_pick_app", "Private: pick an app")
               : L10n.t("device_private_app_choice", "Private: {app}", ["app": settings.targetApp]))
            : L10n.t("device_scope_whole_screen", "Whole screen → Model")
        let pm = settings.hidePasswordManagers ? " · " + L10n.t("device_passwords_hidden_short", "Passwords hidden") : ""
        return scope + pm
    }

    private var askField: some View {
        HStack(spacing: 8) {
            Button {
                if controller.isListening { controller.finishPushToTalk() } else { controller.startPushToTalk() }
            } label: {
                ZStack {
                    Circle().fill(controller.isListening ? ComputerTheme.Palette.canopy : Color.clear)
                    Circle().stroke(controller.isListening ? Color.clear : ComputerTheme.Palette.canopy, lineWidth: 1.2)
                    Image(systemName: "mic.fill").font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(controller.isListening ? .white : ComputerTheme.Palette.canopy)
                }
                .frame(width: 28, height: 28)
            }
            .buttonStyle(.plain)
            .help("Hold \(controller.talkShortcut.display) to talk")
            TextField(L10n.t("device_ask_placeholder", "Ask Crok to do something on screen…"), text: $controller.draft)
                .textFieldStyle(.plain)
                .font(ComputerTheme.Typography.body)
                .focused($askFocused)
                .onSubmit { controller.submitUtterance(controller.draft) }
        }
        .padding(.leading, 6)
        .padding(.trailing, 8)
        .frame(height: 38)
        .background(RoundedRectangle(cornerRadius: ComputerTheme.Radius.field).fill(ComputerTheme.Palette.surfaceSunken))
        .overlay(RoundedRectangle(cornerRadius: ComputerTheme.Radius.field)
            .stroke(askFocused ? ComputerTheme.Palette.canopy.opacity(0.6) : ComputerTheme.Palette.hairline,
                    lineWidth: askFocused ? 1.5 : 0.5))
    }

    private var talkHint: some View {
        HStack(spacing: 6) {
            Text(L10n.t("device_hold_to_talk", "Hold {key} to talk", ["key": controller.talkShortcut.display]))
                .font(ComputerTheme.Typography.caption)
                .foregroundStyle(ComputerTheme.Palette.ink2)
            Spacer(minLength: 4)
            Button {
                controller.useFastCompanion.toggle()
            } label: {
                Text(controller.useFastCompanion
                     ? L10n.t("device_lane_fast", "Fast Stream")
                     : L10n.t("device_lane_agent", "Project Agent"))
                    .font(ComputerTheme.Typography.caption)
                    .foregroundStyle(controller.useFastCompanion ? ComputerTheme.Palette.canopy : ComputerTheme.Palette.ink2)
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Capsule().fill(ComputerTheme.Palette.surfaceSunken))
            }
            .buttonStyle(.plain)
            .help(L10n.t("device_instant_hint", "Instant: “scroll down”"))
        }
    }

    private var modePicker: some View {
        VStack(alignment: .leading, spacing: 6) {
            Picker("", selection: Binding(
                get: { settings.computerMode },
                set: { mode in
                    if mode == .drive && !settings.driveConsent {
                        controller.answerText = L10n.t("device_drive_needs_consent",
                                                       "Turn on “Allow Drive mode” in Settings › Browser and computer use before Drive can move your mouse or keyboard.")
                        controller.answerIsProblem = true
                    }
                    _ = settings.setComputerMode(mode)
                }
            )) {
                ForEach(ComputerInputMode.allCases, id: \.self) { m in
                    Text(m.title).tag(m)
                }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            Text(settings.computerMode.note)
                .font(ComputerTheme.Typography.caption)
                .foregroundStyle(ComputerTheme.Palette.ink2)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func answerCard(_ text: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(controller.answerIsProblem ? L10n.t("device_what_happened", "Notice") : L10n.t("device_answer", "Answer"))
                    .font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.ink2)
                Spacer()
                Button(L10n.t("device_dismiss", "Dismiss")) { controller.answerText = nil }
                    .buttonStyle(.plain).font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.canopy)
            }
            Text(text).font(ComputerTheme.Typography.body).lineLimit(6).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 8) {
                Button(L10n.t("copy", "Copy")) {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(text, forType: .string)
                    controller.answerCopiedNote = L10n.t("copied", "Copied")
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                if let note = controller.answerCopiedNote {
                    Text(note).font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.ink2)
                }
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: ComputerTheme.Radius.card).fill(ComputerTheme.Palette.surfaceSunken))
    }

    private func activeRunCard(_ run: ComputerCompanionRun) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(run.title).font(ComputerTheme.Typography.headline).lineLimit(1)
                Spacer()
                Button {
                    controller.emergencyStop(reason: "Stopped from popover")
                } label: {
                    HStack(spacing: 4) {
                        RoundedRectangle(cornerRadius: 1.5).fill(ComputerTheme.Palette.cutaway).frame(width: 7, height: 7)
                        Text(L10n.t("stop", "Stop")).font(ComputerTheme.Typography.label)
                    }
                    .padding(.horizontal, 8).frame(height: 22)
                    .background(Capsule().fill(ComputerTheme.Palette.surface))
                    .overlay(Capsule().stroke(ComputerTheme.Palette.hairlineStrong, lineWidth: 0.5))
                }
                .buttonStyle(.plain)
            }
            ForEach(run.steps) { step in
                HStack(spacing: 6) {
                    Circle().fill(step.status == .done ? ComputerTheme.Palette.landed : step.status == .failed ? ComputerTheme.Palette.cutaway : ComputerTheme.Palette.canopy)
                        .frame(width: 6, height: 6)
                    Text(step.text).font(ComputerTheme.Typography.callout).lineLimit(1)
                    Spacer()
                }
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: ComputerTheme.Radius.card).fill(ComputerTheme.Palette.surfaceSunken))
    }

    private var recentSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(L10n.t("device_recent", "Recent")).font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.ink2)
            ForEach(controller.recentRuns.prefix(4)) { r in
                HStack(spacing: 8) {
                    Circle().fill(r.landed ? ComputerTheme.Palette.landed : ComputerTheme.Palette.cutaway).frame(width: 6, height: 6)
                    Text(r.title).font(ComputerTheme.Typography.callout).lineLimit(1).truncationMode(.middle)
                    Spacer()
                    Text(String(format: "%.1f s", r.duration)).font(ComputerTheme.Typography.mono).foregroundStyle(ComputerTheme.Palette.ink3)
                }
            }
        }
    }

    private var footer: some View {
        HStack(spacing: 12) {
            Button(L10n.t("device_open_crok", "Open Crok"), action: openMainWindow)
                .buttonStyle(.plain).font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.ink2)
            Button(L10n.t("device_clear_drawings_btn", "Clear Drawings")) {
                controller.overlay.drawing.store.clear()
            }
            .buttonStyle(.plain).font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.ink2)
            Spacer()
            Text("Esc × 2 = Stop").font(ComputerTheme.Typography.mono).foregroundStyle(ComputerTheme.Palette.ink3)
        }
    }
}
