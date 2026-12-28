// Adapted from Freefall (https://github.com/walidboulanouar/freefall)
// Copyright (c) 2026 Freefall contributors
// Licensed under the MIT License.

import AVFoundation
import Foundation

// MARK: - Live Host Protocol & Shared Snapshots

/// Snapshot of the current screen + `#N` Accessibility table used by Live Session & Fast Stream.
struct ComputerLiveObservation: Sendable {
    var jpegData: Data?
    var mimeType: String
    var width: Int
    var height: Int
    var seq: UInt32
    var frontmostApp: String?
    var elementsSummary: String
    var elementsCount: Int
}

/// Host surface implemented by `ComputerUseCompanion` so Live & Fast Stream share one execution,
/// safety, overlay, and reactive capture pipeline.
@MainActor
protocol ComputerLiveHost: AnyObject {
    var liveMode: ComputerInputMode { get }
    var liveCaptureMode: ComputerCaptureMode { get }
    var liveTargetApp: String? { get }
    var liveHidePasswordManagers: Bool { get }
    var liveIsStopped: Bool { get }
    var liveAppNotes: ComputerAppNotesStore { get }

    func liveObserve(includeElements: Bool) async -> ComputerLiveObservation?
    func liveWaitScreenChange(sinceSeq: UInt32, timeoutMs: Int, settleMs: Int) async -> Bool
    func liveExecuteLine(_ line: String, confirmed: Bool) async -> ComputerExecResult
    func liveFindTarget(_ query: String) async -> (ref: String, target: ComputerResolvedTarget)?
    func liveShowAnswer(_ text: String, isProblem: Bool)
    func liveEmergencyStop(_ reason: String)
    func liveUpdateHUD(state: ComputerBuddyState, text: String, latencyMs: Double?)
    func liveUpdateMicLevel(_ level: Double)
}

// MARK: - Credential & Endpoint Resolution

enum ComputerFastStreamFormat: Sendable {
    case openAICompatible
    case anthropicMessages
}

struct ComputerFastStreamEndpoint: Sendable {
    var providerName: String
    var format: ComputerFastStreamFormat
    var url: URL
    var apiKey: String
    var model: String
    var extraHeaders: [String: String]

    var label: String { "fast-stream:\(providerName):\(model)" }

    func openRouterNotFoundMessage(body: Data?) -> String {
        var message = "OpenRouter returned HTTP 404 for \(model)."
        // Show the routing explanation, never raw response bodies or provider metadata.
        if let body, let object = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
           let error = object["error"] as? [String: Any],
           let detail = (error["message"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
           !detail.isEmpty, !detail.contains(apiKey) {
            message += " " + detail.prefix(240)
        }
        return message + " Check fast_stream_model under [toolset.computer] in config.toml and your OpenRouter provider settings."
    }
}

enum ComputerResolvedLiveBackend: Sendable {
    case geminiLive(apiKey: String, model: String, baseURL: String)
    case openAIRealtime(apiKey: String, model: String, baseURL: String)
    case fastStream(ComputerFastStreamEndpoint)

    var label: String {
        switch self {
        case .geminiLive(_, let model, _): return "gemini-live:\(model)"
        case .openAIRealtime(_, let model, _): return "openai-realtime:\(model)"
        case .fastStream(let ep): return ep.label
        }
    }
}

enum ComputerLiveCredentialResolver {
    static let defaultGeminiLiveModel = "gemini-2.5-flash-native-audio-preview-12-2025"
    static let defaultGeminiBaseURL = "https://generativelanguage.googleapis.com/v1beta"
    static let defaultOpenAIRealtimeModel = "gpt-realtime"
    static let defaultOpenAIBaseURL = "https://api.openai.com/v1"
    static let defaultOpenRouterFastModel = "google/gemini-3.5-flash-lite"
    static let defaultAnthropicFastModel = "claude-sonnet-4-5"
    static let defaultOpenAIFastModel = "gpt-4.1-mini"
    static let defaultGeminiFastModel = "gemini-2.5-flash"

    private static func env(_ key: String, environment: [String: String]) -> String? {
        guard let v = environment[key]?.trimmingCharacters(in: .whitespacesAndNewlines), !v.isEmpty else { return nil }
        return v
    }

    private static func providerAuthToken(_ providerID: String, home: URL) -> String? {
        let url = home.appendingPathComponent("provider-auth/\(providerID).json")
        guard let data = try? Data(contentsOf: url),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
        for field in ["access_token", "api_key", "token"] {
            if let raw = obj[field] as? String {
                let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty { return trimmed }
            }
        }
        return nil
    }

    static func geminiKey(home: URL = GrokPaths.home, env map: [String: String] = ProcessInfo.processInfo.environment) -> String? {
        env("GEMINI_API_KEY", environment: map)
            ?? env("GOOGLE_API_KEY", environment: map)
            ?? providerAuthToken("gemini", home: home)
    }

    static func openAIKey(home: URL = GrokPaths.home, env map: [String: String] = ProcessInfo.processInfo.environment) -> String? {
        env("OPENAI_API_KEY", environment: map)
            ?? providerAuthToken("openai", home: home)
    }

    static func openRouterKey(home: URL = GrokPaths.home, env map: [String: String] = ProcessInfo.processInfo.environment) -> String? {
        env("OPENROUTER_API_KEY", environment: map)
            ?? providerAuthToken("openrouter", home: home)
    }

    static func anthropicKey(home: URL = GrokPaths.home, env map: [String: String] = ProcessInfo.processInfo.environment) -> String? {
        env("ANTHROPIC_API_KEY", environment: map)
            ?? providerAuthToken("anthropic", home: home)
    }

    private static func openRouterFastModel(_ override: String?) -> String {
        guard let model = override else { return defaultOpenRouterFastModel }
        // Crok's picker adds a namespace to the API slug. Keep real slugs like openrouter/auto.
        let prefix = "openrouter/"
        if model.hasPrefix(prefix), model.dropFirst(prefix.count).contains("/") {
            return String(model.dropFirst(prefix.count))
        }
        return model
    }

    static func resolveFastStreamEndpoint(
        customModel: String? = nil,
        home: URL = GrokPaths.home,
        environment: [String: String] = ProcessInfo.processInfo.environment
    ) -> ComputerFastStreamEndpoint? {
        let modelOverride = customModel?.trimmingCharacters(in: .whitespacesAndNewlines)
        let overrideVal = (modelOverride?.isEmpty == false) ? modelOverride : nil

        if let key = openRouterKey(home: home, env: environment) {
            let base = (env("OPENROUTER_BASE_URL", environment: environment) ?? "https://openrouter.ai/api/v1")
                .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            if let url = URL(string: "\(base)/chat/completions") {
                return ComputerFastStreamEndpoint(
                    providerName: "openrouter",
                    format: .openAICompatible,
                    url: url,
                    apiKey: key,
                    model: openRouterFastModel(overrideVal),
                    extraHeaders: [
                        "HTTP-Referer": "https://crok.build",
                        "X-Title": "Crok Computer Use",
                    ]
                )
            }
        }

        if let key = anthropicKey(home: home, env: environment) {
            let base = (env("ANTHROPIC_BASE_URL", environment: environment) ?? "https://api.anthropic.com")
                .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            if let url = URL(string: "\(base)/v1/messages") {
                return ComputerFastStreamEndpoint(
                    providerName: "anthropic",
                    format: .anthropicMessages,
                    url: url,
                    apiKey: key,
                    model: overrideVal ?? defaultAnthropicFastModel,
                    extraHeaders: ["anthropic-version": "2023-06-01"]
                )
            }
        }

        if let key = openAIKey(home: home, env: environment) {
            let base = (env("OPENAI_BASE_URL", environment: environment) ?? defaultOpenAIBaseURL)
                .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            if let url = URL(string: "\(base)/chat/completions") {
                return ComputerFastStreamEndpoint(
                    providerName: "openai",
                    format: .openAICompatible,
                    url: url,
                    apiKey: key,
                    model: overrideVal ?? defaultOpenAIFastModel,
                    extraHeaders: [:]
                )
            }
        }

        if let key = geminiKey(home: home, env: environment) {
            let base = (env("GEMINI_BASE_URL", environment: environment) ?? defaultGeminiBaseURL)
                .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            if let url = URL(string: "\(base)/openai/chat/completions") {
                return ComputerFastStreamEndpoint(
                    providerName: "gemini",
                    format: .openAICompatible,
                    url: url,
                    apiKey: key,
                    model: overrideVal ?? defaultGeminiFastModel,
                    extraHeaders: [:]
                )
            }
        }

        return nil
    }

    static func resolveLiveBackend(
        preference: ComputerLiveBackendKind,
        customLiveModel: String? = nil,
        customFastModel: String? = nil,
        home: URL = GrokPaths.home,
        environment: [String: String] = ProcessInfo.processInfo.environment
    ) -> ComputerResolvedLiveBackend? {
        let liveModelTrim = customLiveModel?.trimmingCharacters(in: .whitespacesAndNewlines)
        let liveOverride = (liveModelTrim?.isEmpty == false) ? liveModelTrim : nil

        let makeGemini: (String) -> ComputerResolvedLiveBackend = { key in
            .geminiLive(
                apiKey: key,
                model: liveOverride ?? defaultGeminiLiveModel,
                baseURL: env("GEMINI_BASE_URL", environment: environment) ?? defaultGeminiBaseURL
            )
        }
        let makeOpenAI: (String) -> ComputerResolvedLiveBackend = { key in
            .openAIRealtime(
                apiKey: key,
                model: liveOverride ?? defaultOpenAIRealtimeModel,
                baseURL: env("OPENAI_BASE_URL", environment: environment) ?? defaultOpenAIBaseURL
            )
        }

        switch preference {
        case .gemini:
            return geminiKey(home: home, env: environment).map(makeGemini)
        case .openai:
            return openAIKey(home: home, env: environment).map(makeOpenAI)
        case .fast:
            return resolveFastStreamEndpoint(customModel: customFastModel, home: home, environment: environment)
                .map { .fastStream($0) }
        case .auto:
            if let key = geminiKey(home: home, env: environment) { return makeGemini(key) }
            if let key = openAIKey(home: home, env: environment) { return makeOpenAI(key) }
            return resolveFastStreamEndpoint(customModel: customFastModel, home: home, environment: environment)
                .map { .fastStream($0) }
        }
    }
}

// MARK: - Full-Duplex Audio Engine (Mic PCM16LE + 24 kHz Voice Playback with Instant Barge-In)

final class ComputerLiveAudioEngine: @unchecked Sendable {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let playbackFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24_000, channels: 1, interleaved: false)!
    private let lock = NSLock()
    private var running = false
    private var _muted = false
    private var converter: AVAudioConverter?
    private var targetInputFormat: AVAudioFormat?

    var onAudioChunk: ((Data) -> Void)?
    var onMicLevel: ((Double) -> Void)?

    var muted: Bool {
        get { lock.lock(); defer { lock.unlock() }; return _muted }
        set { lock.lock(); _muted = newValue; lock.unlock() }
    }

    func start(inputSampleRate: Double, enablePlayback: Bool) throws {
        stop()
        let inputNode = engine.inputNode
        let hwFormat = inputNode.outputFormat(forBus: 0)
        guard hwFormat.sampleRate > 0, hwFormat.channelCount > 0 else {
            throw NSError(domain: "CrokComputerLive", code: 10, userInfo: [NSLocalizedDescriptionKey: "No microphone input device available."])
        }
        guard let targetFmt = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: inputSampleRate, channels: 1, interleaved: true),
              let conv = AVAudioConverter(from: hwFormat, to: targetFmt) else {
            throw NSError(domain: "CrokComputerLive", code: 11, userInfo: [NSLocalizedDescriptionKey: "Could not configure microphone resampler."])
        }
        targetInputFormat = targetFmt
        converter = conv

        if enablePlayback {
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: playbackFormat)
        }

        inputNode.installTap(onBus: 0, bufferSize: 2048, format: hwFormat) { [weak self] buffer, _ in
            self?.handleMicBuffer(buffer)
        }

        engine.prepare()
        try engine.start()
        if enablePlayback {
            player.play()
        }
        lock.lock()
        running = true
        lock.unlock()
    }

    func stop() {
        lock.lock()
        let wasRunning = running
        running = false
        lock.unlock()
        guard wasRunning else { return }
        engine.inputNode.removeTap(onBus: 0)
        player.stop()
        engine.stop()
        if engine.attachedNodes.contains(player) {
            engine.detach(player)
        }
        converter = nil
        targetInputFormat = nil
    }

    /// Schedule incoming 24 kHz mono PCM16LE audio bytes for native low-latency playback.
    func playPCM16LE24k(_ pcm: Data) {
        let sampleCount = pcm.count / 2
        guard sampleCount > 0 else { return }
        lock.lock()
        let isRunning = running
        lock.unlock()
        guard isRunning, engine.attachedNodes.contains(player) else { return }

        guard let buf = AVAudioPCMBuffer(pcmFormat: playbackFormat, frameCapacity: AVAudioFrameCount(sampleCount)),
              let ch = buf.floatChannelData?[0] else { return }
        buf.frameLength = AVAudioFrameCount(sampleCount)
        pcm.withUnsafeBytes { raw in
            let samples = raw.bindMemory(to: Int16.self)
            for i in 0..<sampleCount {
                ch[i] = Float(samples[i]) / 32768.0
            }
        }
        if !player.isPlaying { player.play() }
        player.scheduleBuffer(buf, completionHandler: nil)
    }

    /// Immediately cut off any queued voice output (barge-in or emergency stop).
    func stopPlayback() {
        lock.lock()
        let isRunning = running
        lock.unlock()
        guard isRunning, engine.attachedNodes.contains(player) else { return }
        player.stop()
        player.play()
    }

    private func handleMicBuffer(_ buffer: AVAudioPCMBuffer) {
        if muted {
            onMicLevel?(0.0)
            return
        }
        guard let conv = converter, let targetFmt = targetInputFormat else { return }
        let ratio = targetFmt.sampleRate / max(1.0, buffer.format.sampleRate)
        let outFrames = AVAudioFrameCount(max(64, Int(Double(buffer.frameLength) * ratio) + 32))
        guard let outBuf = AVAudioPCMBuffer(pcmFormat: targetFmt, frameCapacity: outFrames) else { return }

        var provided = false
        var convError: NSError?
        conv.convert(to: outBuf, error: &convError) { _, outStatus in
            if provided {
                outStatus.pointee = .noDataNow
                return nil
            }
            provided = true
            outStatus.pointee = .haveData
            return buffer
        }
        guard convError == nil, outBuf.frameLength > 0, let int16Ptr = outBuf.int16ChannelData?[0] else { return }
        let count = Int(outBuf.frameLength)
        var sumSq: Double = 0
        for i in stride(from: 0, to: count, by: 4) {
            let v = Double(int16Ptr[i]) / 32768.0
            sumSq += v * v
        }
        let rms = sqrt(sumSq / Double(max(1, count / 4)))
        let normalizedLevel = min(1.0, rms * 5.0)
        onMicLevel?(normalizedLevel)

        let bytes = Data(bytes: int16Ptr, count: count * 2)
        onAudioChunk?(bytes)
    }
}

// MARK: - Persistent Live WebSocket Session (Gemini Live & OpenAI Realtime)

@MainActor
final class ComputerLiveSession {
    enum Mode {
        case geminiLive(apiKey: String, model: String, baseURL: String)
        case openAIRealtime(apiKey: String, model: String, baseURL: String)
    }

    private weak var host: (any ComputerLiveHost)?
    private let audioEngine = ComputerLiveAudioEngine()
    private var mode: Mode?
    private var wsTask: URLSessionWebSocketTask?
    private var recvTask: Task<Void, Never>?
    var onDisconnect: (() -> Void)?
    private var audioOutEnabled = true
    private var lastFrameSentAt: Double = 0
    private var burstUntil: Double = 0
    private var openAIImageIDs: [String] = []
    private var openAIImageSeq = 0
    private var activeLabel = ""

    var isConnected: Bool { wsTask != nil }
    private(set) var isActing = false
    var backendLabel: String { activeLabel }
    var isMuted: Bool { audioEngine.muted }

    init(host: any ComputerLiveHost) {
        self.host = host
    }

    func start(backend: ComputerResolvedLiveBackend, audioOut: Bool) async throws -> String {
        stop()
        try Task.checkCancellation()
        audioOutEnabled = audioOut
        activeLabel = backend.label

        guard let host else {
            throw NSError(domain: "CrokComputerLive", code: 1, userInfo: [NSLocalizedDescriptionKey: "Companion host unavailable."])
        }
        let activeApp = host.liveTargetApp ?? ComputerApps.frontmost?.localizedName
        let notes = activeApp.map { host.liveAppNotes.notes(for: $0) } ?? []
        let systemPrompt = ComputerPromptBuilder.buildLiveSessionPrompt(
            mode: host.liveMode,
            captureMode: host.liveCaptureMode,
            targetApp: host.liveTargetApp,
            activeApp: activeApp,
            notes: notes
        )

        switch backend {
        case .geminiLive(let apiKey, let model, let baseURL):
            mode = .geminiLive(apiKey: apiKey, model: model, baseURL: baseURL)
            let url = try Self.geminiWSURL(baseURL: baseURL, apiKey: apiKey)
            let task = URLSession.shared.webSocketTask(with: url)
            task.maximumMessageSize = 16 * 1024 * 1024
            task.resume()
            wsTask = task

            let setup = Self.geminiSetupPayload(model: model, systemPrompt: systemPrompt, audioOut: audioOut)
            try await sendJSON(setup)
            try Task.checkCancellation()
            try? startAudio(sampleRate: 16_000)

        case .openAIRealtime(let apiKey, let model, let baseURL):
            mode = .openAIRealtime(apiKey: apiKey, model: model, baseURL: baseURL)
            let wsBase = baseURL
                .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                .replacingOccurrences(of: "https://", with: "wss://")
                .replacingOccurrences(of: "http://", with: "ws://")
            let encodedModel = model.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? model
            guard let url = URL(string: "\(wsBase)/realtime?model=\(encodedModel)") else {
                throw NSError(domain: "CrokComputerLive", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid OpenAI Realtime URL."])
            }
            var req = URLRequest(url: url)
            req.setValue("Bearer \(apiKey)", forHTTPHeaderField: "Authorization")
            let task = URLSession.shared.webSocketTask(with: req)
            task.maximumMessageSize = 16 * 1024 * 1024
            task.resume()
            wsTask = task
            openAIImageIDs.removeAll()
            openAIImageSeq = 0

            let update = Self.openAISessionUpdatePayload(systemPrompt: systemPrompt, audioOut: audioOut)
            try await sendJSON(update)
            try Task.checkCancellation()
            try? startAudio(sampleRate: 24_000)

        case .fastStream:
            throw NSError(domain: "CrokComputerLive", code: 3, userInfo: [NSLocalizedDescriptionKey: "Fast Stream runs on-demand rather than over a WebSocket."])
        }

        // Send initial screen frame immediately so the live model sees the desktop on millisecond 0.
        if let obs = await host.liveObserve(includeElements: true), let jpeg = obs.jpegData {
            try Task.checkCancellation()
            await pushRawJPEG(jpeg, mimeType: obs.mimeType)
        }

        try Task.checkCancellation()
        recvTask = Task { [weak self] in
            await self?.receiveLoop()
        }
        host.liveUpdateHUD(state: .listening, text: L10n.t("device_live_listening", "Live — listening"), latencyMs: nil)
        return activeLabel
    }

    func stop() {
        recvTask?.cancel()
        recvTask = nil
        wsTask?.cancel(with: .normalClosure, reason: nil)
        wsTask = nil
        audioEngine.stop()
        mode = nil
        openAIImageIDs.removeAll()
        host?.liveUpdateMicLevel(0)
    }

    func setMuted(_ muted: Bool) {
        audioEngine.muted = muted
        if muted { host?.liveUpdateMicLevel(0) }
    }

    func sendText(_ text: String) async {
        guard let mode, wsTask != nil else { return }
        audioEngine.stopPlayback()
        switch mode {
        case .geminiLive:
            let payload: [String: Any] = [
                "clientContent": [
                    "turns": [[
                        "role": "user",
                        "parts": [["text": text]],
                    ]],
                    "turnComplete": true,
                ],
            ]
            try? await sendJSON(payload)
        case .openAIRealtime:
            let create: [String: Any] = [
                "type": "conversation.item.create",
                "item": [
                    "type": "message",
                    "role": "user",
                    "content": [["type": "input_text", "text": text]],
                ],
            ]
            try? await sendJSON(create)
            try? await sendJSON(["type": "response.create"])
        }
    }

    /// Invoked directly by `ComputerScreenCapturer.onFrame` when ScreenCaptureKit emits a changed frame.
    func pushLiveFrame(_ frame: ComputerCapturedFrame) {
        guard wsTask != nil, let mode else { return }
        let now = ProcessInfo.processInfo.systemUptime
        let minInterval: Double
        switch mode {
        case .geminiLive:
            minInterval = 1.0 // Gemini Live hard 1 fps cap
        case .openAIRealtime:
            minInterval = now < burstUntil ? 0.4 : 2.0 // 2.5 fps post-act burst, 0.5 fps idle
        }
        guard now - lastFrameSentAt >= minInterval else { return }
        lastFrameSentAt = now
        let jpeg = frame.jpeg
        Task { [weak self] in
            await self?.pushRawJPEG(jpeg, mimeType: "image/jpeg")
        }
    }

    private func pushRawJPEG(_ jpeg: Data, mimeType: String) async {
        guard let mode, wsTask != nil else { return }
        let b64 = jpeg.base64EncodedString()
        switch mode {
        case .geminiLive:
            let payload: [String: Any] = [
                "realtimeInput": [
                    "mediaChunks": [[
                        "mimeType": mimeType,
                        "data": b64,
                    ]],
                ],
            ]
            try? await sendJSON(payload)
        case .openAIRealtime:
            openAIImageSeq += 1
            let itemID = String(format: "img_%06d", openAIImageSeq)
            let create: [String: Any] = [
                "type": "conversation.item.create",
                "item": [
                    "id": itemID,
                    "type": "message",
                    "role": "user",
                    "content": [[
                        "type": "input_image",
                        "image_url": "data:\(mimeType);base64,\(b64)",
                    ]],
                ],
            ]
            try? await sendJSON(create)
            while openAIImageIDs.count >= 2 {
                let oldID = openAIImageIDs.removeFirst()
                try? await sendJSON(["type": "conversation.item.delete", "item_id": oldID])
            }
            openAIImageIDs.append(itemID)
        }
    }

    private func startAudio(sampleRate: Double) throws {
        audioEngine.onMicLevel = { [weak self] level in
            Task { @MainActor [weak self] in
                self?.host?.liveUpdateMicLevel(level)
            }
        }
        audioEngine.onAudioChunk = { [weak self] pcm in
            Task { @MainActor [weak self] in
                await self?.sendMicPCM(pcm, sampleRate: Int(sampleRate))
            }
        }
        try audioEngine.start(inputSampleRate: sampleRate, enablePlayback: audioOutEnabled)
    }

    private func sendMicPCM(_ pcm: Data, sampleRate: Int) async {
        guard let mode, wsTask != nil else { return }
        let b64 = pcm.base64EncodedString()
        switch mode {
        case .geminiLive:
            let payload: [String: Any] = [
                "realtimeInput": [
                    "mediaChunks": [[
                        "mimeType": "audio/pcm;rate=\(sampleRate)",
                        "data": b64,
                    ]],
                ],
            ]
            try? await sendJSON(payload)
        case .openAIRealtime:
            try? await sendJSON([
                "type": "input_audio_buffer.append",
                "audio": b64,
            ])
        }
    }

    private func sendJSON(_ obj: [String: Any]) async throws {
        guard let ws = wsTask else { return }
        let data = try JSONSerialization.data(withJSONObject: obj)
        guard let str = String(data: data, encoding: .utf8) else { return }
        try await ws.send(.string(str))
    }

    private func receiveLoop() async {
        while let ws = wsTask, !Task.isCancelled {
            do {
                let msg = try await ws.receive()
                try Task.checkCancellation()
                let rawText: String
                switch msg {
                case .string(let s): rawText = s
                case .data(let d): rawText = String(data: d, encoding: .utf8) ?? ""
                @unknown default: continue
                }
                guard let data = rawText.data(using: .utf8),
                      let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
                await handleIncomingEvent(obj)
            } catch {
                if !Task.isCancelled {
                    host?.liveUpdateHUD(state: .error, text: error.localizedDescription, latencyMs: nil)
                    stop()
                    onDisconnect?()
                }
                break
            }
        }
    }

    private func handleIncomingEvent(_ ev: [String: Any]) async {
        guard let mode else { return }
        switch mode {
        case .geminiLive:
            await handleGeminiEvent(ev)
        case .openAIRealtime:
            await handleOpenAIEvent(ev)
        }
    }

    private func handleGeminiEvent(_ ev: [String: Any]) async {
        if let sc = ev["serverContent"] as? [String: Any] {
            if (sc["interrupted"] as? Bool) == true {
                audioEngine.stopPlayback()
            }
            if let tx = (sc["inputTranscription"] as? [String: Any])?["text"] as? String, !tx.isEmpty {
                let low = tx.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                if low == "stop" || low == "停" || low == "停止" {
                    audioEngine.stopPlayback()
                    host?.liveEmergencyStop("voice stop")
                }
            }
            if let turn = sc["modelTurn"] as? [String: Any], let parts = turn["parts"] as? [[String: Any]] {
                for p in parts {
                    if (p["thought"] as? Bool) == true { continue }
                    if let inline = p["inlineData"] as? [String: Any],
                       let b64 = inline["data"] as? String,
                       let pcm = Data(base64Encoded: b64) {
                        audioEngine.playPCM16LE24k(pcm)
                    }
                    if let text = p["text"] as? String, !text.isEmpty {
                        host?.liveShowAnswer(text, isProblem: false)
                    }
                }
            }
            if let out = (sc["outputTranscription"] as? [String: Any])?["text"] as? String, !out.isEmpty {
                host?.liveShowAnswer(out, isProblem: false)
            }
        }

        if let call = ev["toolCall"] as? [String: Any],
           let fcs = call["functionCalls"] as? [[String: Any]] {
            var responses: [[String: Any]] = []
            for fc in fcs {
                let id = fc["id"] as? String ?? ""
                let name = fc["name"] as? String ?? ""
                let args = fc["args"] as? [String: Any] ?? [:]
                let result = await runToolCall(name: name, args: args)
                responses.append(["id": id, "name": name, "response": result])
            }
            try? await sendJSON(["toolResponse": ["functionResponses": responses]])
        }
    }

    private func handleOpenAIEvent(_ ev: [String: Any]) async {
        let kind = ev["type"] as? String ?? ""
        switch kind {
        case "input_audio_buffer.speech_started":
            audioEngine.stopPlayback()
            host?.liveUpdateHUD(state: .listening, text: L10n.t("device_live_listening", "Live — listening"), latencyMs: nil)
        case "response.output_audio.delta":
            if let b64 = ev["delta"] as? String, let pcm = Data(base64Encoded: b64) {
                audioEngine.playPCM16LE24k(pcm)
            }
        case "response.output_text.delta", "response.output_audio_transcript.delta":
            if let delta = ev["delta"] as? String, !delta.isEmpty {
                host?.liveShowAnswer(delta, isProblem: false)
            }
        case "conversation.item.input_audio_transcription.completed":
            if let tx = (ev["transcript"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
               tx == "stop" || tx == "停" || tx == "停止" {
                audioEngine.stopPlayback()
                host?.liveEmergencyStop("voice stop")
            }
        case "response.output_item.done":
            guard let item = ev["item"] as? [String: Any],
                  item["type"] as? String == "function_call",
                  item["status"] as? String == "completed" else { return }
            let callID = item["call_id"] as? String ?? ""
            let name = item["name"] as? String ?? ""
            let argsRaw = item["arguments"] as? String ?? "{}"
            let args = (argsRaw.data(using: .utf8).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]) ?? [:]
            let result = await runToolCall(name: name, args: args)
            if name == "act" {
                burstUntil = ProcessInfo.processInfo.systemUptime + 2.0
            }
            let outStr = (try? JSONSerialization.data(withJSONObject: result)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
            try? await sendJSON([
                "type": "conversation.item.create",
                "item": [
                    "type": "function_call_output",
                    "call_id": callID,
                    "output": outStr,
                ],
            ])
            try? await sendJSON(["type": "response.create"])
        case "response.done":
            if let resp = ev["response"] as? [String: Any], resp["status"] as? String == "cancelled" {
                audioEngine.stopPlayback()
            }
        default:
            break
        }
    }

    private func runToolCall(name: String, args: [String: Any]) async -> [String: Any] {
        guard let host else { return ["ok": false, "error": "host gone"] }
        let t0 = ProcessInfo.processInfo.systemUptime
        switch name {
        case "act", "draw":
            guard !Task.isCancelled, !host.liveIsStopped else { return ["ok": false, "error": "stopped"] }
            isActing = true
            host.liveUpdateHUD(state: .working, text: ComputerBuddyState.working.word, latencyMs: nil)
            defer {
                isActing = false
                if !Task.isCancelled && !host.liveIsStopped {
                    let ms = (ProcessInfo.processInfo.systemUptime - t0) * 1000
                    host.liveUpdateHUD(state: .listening, text: L10n.t("device_live_listening", "Live — listening"), latencyMs: ms)
                }
            }
            let lines = (args["lines"] as? [String] ?? []).prefix(12)
            var summaries: [String] = []
            var allOk = true
            for line in lines {
                if Task.isCancelled || host.liveIsStopped {
                    allOk = false
                    summaries.append("stopped")
                    break
                }
                let res = await host.liveExecuteLine(line, confirmed: false)
                if Task.isCancelled { return ["ok": false, "error": "stopped"] }
                if !res.ok { allOk = false }
                summaries.append(res.ok ? res.message : (res.error ?? "failed"))
            }
            return ["ok": allOk, "result": summaries.joined(separator: "; ")]

        case "find":
            let query = args["target"] as? String ?? ""
            if let hit = await host.liveFindTarget(query) {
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

        case "say":
            let text = args["text"] as? String ?? ""
            host.liveShowAnswer(text, isProblem: false)
            return ["ok": true]

        case "stop":
            let reason = args["reason"] as? String ?? "live stop"
            audioEngine.stopPlayback()
            host.liveEmergencyStop(reason)
            return ["ok": true]

        default:
            return ["ok": false, "error": "unknown tool \(name)"]
        }
    }

    private static func geminiWSURL(baseURL: String, apiKey: String) throws -> URL {
        var trimmed = baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        while trimmed.hasSuffix("/") { trimmed.removeLast() }
        let scheme = (trimmed.hasPrefix("http://") || trimmed.hasPrefix("ws://")) ? "ws" : "wss"
        let hostAndPath = trimmed
            .replacingOccurrences(of: "https://", with: "")
            .replacingOccurrences(of: "http://", with: "")
            .replacingOccurrences(of: "wss://", with: "")
            .replacingOccurrences(of: "ws://", with: "")
        let parts = hostAndPath.split(separator: "/", maxSplits: 1)
        let host = parts.first.map(String.init) ?? "generativelanguage.googleapis.com"
        let version = parts.count > 1 ? String(parts[1].split(separator: "/").first ?? "v1beta") : "v1beta"
        let urlString = "\(scheme)://\(host)/ws/google.ai.generativelanguage.\(version).GenerativeService.BidiGenerateContent?key=\(apiKey)"
        guard let url = URL(string: urlString) else {
            throw NSError(domain: "CrokComputerLive", code: 4, userInfo: [NSLocalizedDescriptionKey: "Invalid Gemini Live WebSocket URL."])
        }
        return url
    }

    private static func liveToolDeclarations() -> [[String: Any]] {
        [
            [
                "name": "act",
                "description": "Run Freefall command lines in order (click @\"target\", type \"text\", press KEY, scroll, open \"App\", wait). Prefer @\"target\" or #N over raw pixels.",
                "parameters": [
                    "type": "object",
                    "properties": [
                        "lines": [
                            "type": "array",
                            "items": ["type": "string"],
                        ],
                    ],
                    "required": ["lines"],
                ],
            ],
            [
                "name": "find",
                "description": "Locate a visible UI element by description via Accessibility. Returns a ref (@t1, @t2...) or found=false.",
                "parameters": [
                    "type": "object",
                    "properties": ["target": ["type": "string"]],
                    "required": ["target"],
                ],
            ],
            [
                "name": "draw",
                "description": "Draw read-only marks on the screen (point, box, circle, arrow, step, label, answer, clear). Never acts.",
                "parameters": [
                    "type": "object",
                    "properties": [
                        "lines": [
                            "type": "array",
                            "items": ["type": "string"],
                        ],
                    ],
                    "required": ["lines"],
                ],
            ],
            [
                "name": "say",
                "description": "Show a short status bubble to the user.",
                "parameters": [
                    "type": "object",
                    "properties": ["text": ["type": "string"]],
                    "required": ["text"],
                ],
            ],
            [
                "name": "stop",
                "description": "Emergency stop: immediately halt pending actions and release held keys/buttons.",
                "parameters": [
                    "type": "object",
                    "properties": ["reason": ["type": "string"]],
                ],
            ],
        ]
    }

    private static func geminiSetupPayload(model: String, systemPrompt: String, audioOut: Bool) -> [String: Any] {
        let modelRes = model.hasPrefix("models/") ? model : "models/\(model)"
        var setup: [String: Any] = [
            "model": modelRes,
            "generationConfig": [
                "responseModalities": audioOut ? ["AUDIO"] : ["TEXT"],
                "mediaResolution": "MEDIA_RESOLUTION_LOW",
            ],
            "systemInstruction": [
                "parts": [["text": systemPrompt]],
            ],
            "tools": [[
                "functionDeclarations": liveToolDeclarations(),
            ]],
            "realtimeInputConfig": [
                "activityHandling": "START_OF_ACTIVITY_INTERRUPTS",
                "automaticActivityDetection": ["silenceDurationMs": 300],
            ],
            "contextWindowCompression": ["slidingWindow": [:]],
            "sessionResumption": [:],
        ]
        if audioOut {
            setup["outputAudioTranscription"] = [:]
            setup["inputAudioTranscription"] = [:]
        }
        return ["setup": setup]
    }

    private static func openAISessionUpdatePayload(systemPrompt: String, audioOut: Bool) -> [String: Any] {
        let tools: [[String: Any]] = liveToolDeclarations().map { decl in
            var copy = decl
            copy["type"] = "function"
            return copy
        }
        return [
            "type": "session.update",
            "session": [
                "type": "realtime",
                "instructions": systemPrompt,
                "output_modalities": audioOut ? ["audio"] : ["text"],
                "audio": [
                    "input": [
                        "format": ["type": "audio/pcm", "rate": 24000],
                        "turn_detection": [
                            "type": "server_vad",
                            "silence_duration_ms": 300,
                            "create_response": true,
                            "interrupt_response": true,
                        ],
                        "transcription": ["model": "gpt-4o-mini-transcribe"],
                    ],
                ],
                "tools": tools,
                "tool_choice": "auto",
            ],
        ]
    }
}

// MARK: - Fast Line-by-Line SSE Streaming Planner (Works with EVERY Crok Provider)

struct ComputerFastStreamOutcome: Sendable {
    var done: Bool
    var answer: String
    var turns: Int
    var actionsExecuted: Int
    var firstActionMs: Double?
    var totalMs: Double
    var backendLabel: String
}

@MainActor
final class ComputerFastStreamPlanner {
    private weak var host: (any ComputerLiveHost)?
    private var activeTask: Task<ComputerFastStreamOutcome, Error>?

    init(host: any ComputerLiveHost) {
        self.host = host
    }

    func cancel() {
        activeTask?.cancel()
        activeTask = nil
    }

    func run(goal: String, endpoint: ComputerFastStreamEndpoint, maxTurns: Int = 6) async throws -> ComputerFastStreamOutcome {
        cancel()
        let task = Task { @MainActor [weak self] () throws -> ComputerFastStreamOutcome in
            guard let self else {
                throw NSError(domain: "CrokComputerLive", code: 20, userInfo: [NSLocalizedDescriptionKey: "Planner released."])
            }
            return try await self.executeLoop(goal: goal, endpoint: endpoint, maxTurns: max(1, min(maxTurns, 10)))
        }
        activeTask = task
        defer { activeTask = nil }
        return try await task.value
    }

    private func executeLoop(goal: String, endpoint: ComputerFastStreamEndpoint, maxTurns: Int) async throws -> ComputerFastStreamOutcome {
        guard let host else {
            throw NSError(domain: "CrokComputerLive", code: 21, userInfo: [NSLocalizedDescriptionKey: "Companion host unavailable."])
        }
        let startedAt = ProcessInfo.processInfo.systemUptime
        var history: [(String, String)] = []
        var loopGuard = ComputerLiveLoopGuard()
        var firstActionMs: Double?
        var totalActions = 0
        var finalAnswer = ""
        var done = false
        var stoppedReason: String?
        var turnsRun = 0

        for turn in 1...maxTurns {
            try Task.checkCancellation()
            if host.liveIsStopped {
                stoppedReason = "Stopped"
                break
            }
            turnsRun = turn
            host.liveUpdateHUD(state: .working, text: L10n.t("device_state_working", "Working"), latencyMs: firstActionMs)

            guard let obs = await host.liveObserve(includeElements: true) else {
                throw NSError(domain: "CrokComputerLive", code: 22, userInfo: [NSLocalizedDescriptionKey: "Could not capture screen for fast stream."])
            }
            let prevSeq = obs.seq
            let activeApp = obs.frontmostApp ?? host.liveTargetApp
            let notes = activeApp.map { host.liveAppNotes.notes(for: $0) } ?? []
            let systemPrompt = ComputerPromptBuilder.buildStreamingPlannerPrompt(
                mode: host.liveMode,
                captureMode: host.liveCaptureMode,
                targetApp: host.liveTargetApp,
                hidePasswordManagers: host.liveHidePasswordManagers,
                hasElements: obs.elementsCount > 0,
                activeApp: activeApp,
                notes: notes
            )
            let userPrompt = Self.buildUserTurn(goal: goal, turn: turn, obs: obs, history: history)
            let req = try Self.buildURLRequest(
                endpoint: endpoint,
                systemPrompt: systemPrompt,
                userPrompt: userPrompt,
                jpegData: obs.jpegData,
                mimeType: obs.mimeType
            )

            let (bytes, response) = try await URLSession.shared.bytes(for: req)
            if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
                var message = "\(endpoint.providerName) returned HTTP \(http.statusCode)."
                if endpoint.providerName == "openrouter", http.statusCode == 404 {
                    let body = try? await bytes.prefix(8192).reduce(into: Data()) { $0.append($1) }
                    try Task.checkCancellation()
                    message = endpoint.openRouterNotFoundMessage(body: body)
                }
                throw NSError(domain: "CrokComputerLive", code: http.statusCode, userInfo: [
                    NSLocalizedDescriptionKey: message
                ])
            }

            var splitter = ComputerLineStreamBuffer()
            var turnOutputs: [String] = []
            var turnExecuted = 0
            var turnRefused = 0
            var anyMutating = false
            var keepStreaming = true

            func dispatch(_ line: String) async -> Bool {
                if Task.isCancelled || host.liveIsStopped {
                    stoppedReason = "Stopped"
                    return false
                }
                if let halt = loopGuard.recordAction(line) {
                    stoppedReason = halt
                    return false
                }
                let lower = line.lowercased()
                if lower == "done" || lower.hasPrefix("done ") {
                    let rawTail = String(line.dropFirst(min(line.count, 4))).trimmingCharacters(in: .whitespaces)
                    let msg = rawTail.isEmpty ? "Done." : ComputerDrawParser.unquote(rawTail)
                    finalAnswer = msg
                    done = true
                    host.liveShowAnswer(msg, isProblem: false)
                    return false
                }
                if firstActionMs == nil {
                    firstActionMs = (ProcessInfo.processInfo.systemUptime - startedAt) * 1000
                }
                let res = await host.liveExecuteLine(line, confirmed: false)
                guard !Task.isCancelled, !host.liveIsStopped else {
                    stoppedReason = "Stopped"
                    return false
                }
                if res.ok {
                    totalActions += 1
                    turnExecuted += 1
                    let verb = lower.split(maxSplits: 1, whereSeparator: { $0.isWhitespace }).first.map(String.init) ?? ""
                    if !["say", "point", "box", "circle", "arrow", "step", "label", "answer", "card", "clear", "wait"].contains(verb) {
                        anyMutating = true
                    }
                } else {
                    turnRefused += 1
                }
                host.liveUpdateHUD(state: .working, text: res.ok ? res.message : (res.error ?? line), latencyMs: firstActionMs)
                turnOutputs.append("\(line) -> \(res.ok ? "ok" : "err"): \(res.ok ? res.message : (res.error ?? "failed"))")
                if let err = res.error, err.hasPrefix("confirm:") || err.contains("stopped") {
                    stoppedReason = err
                    return false
                }
                return true
            }

            for try await sseLine in bytes.lines {
                if !keepStreaming || Task.isCancelled || host.liveIsStopped { break }
                guard sseLine.hasPrefix("data:") else { continue }
                let payload = String(sseLine.dropFirst(5)).trimmingCharacters(in: .whitespaces)
                guard let delta = Self.extractSSEDelta(payload, format: endpoint.format) else { continue }
                for cmdLine in splitter.push(delta) {
                    let cont = await dispatch(cmdLine)
                    if !cont {
                        keepStreaming = false
                        break
                    }
                }
            }

            if keepStreaming && !done && stoppedReason == nil, let tail = splitter.finish() {
                _ = await dispatch(tail)
            }

            if let stuck = loopGuard.recordTurnOutcome(executed: turnExecuted, refused: turnRefused) {
                stoppedReason = stuck
            }
            history.append(("turn \(turn)", turnOutputs.joined(separator: "\n")))
            if history.count > 6 { history.removeFirst() }

            if done || stoppedReason != nil { break }
            if turnExecuted == 0 && turnRefused == 0 {
                done = true
                if finalAnswer.isEmpty { finalAnswer = "Done." }
                break
            }
            if anyMutating {
                _ = await host.liveWaitScreenChange(sinceSeq: prevSeq, timeoutMs: 420, settleMs: 60)
            }
        }

        try Task.checkCancellation()
        let totalMs = (ProcessInfo.processInfo.systemUptime - startedAt) * 1000
        if finalAnswer.isEmpty {
            finalAnswer = stoppedReason ?? "Completed \(totalActions) action(s)."
        }
        let isProblem = stoppedReason != nil && !done
        host.liveUpdateHUD(state: isProblem ? .error : .done, text: finalAnswer, latencyMs: firstActionMs ?? totalMs)
        host.liveShowAnswer(finalAnswer, isProblem: isProblem)

        return ComputerFastStreamOutcome(
            done: done,
            answer: finalAnswer,
            turns: turnsRun,
            actionsExecuted: totalActions,
            firstActionMs: firstActionMs,
            totalMs: totalMs,
            backendLabel: endpoint.label
        )
    }

    static func extractSSEDelta(_ data: String, format: ComputerFastStreamFormat) -> String? {
        guard !data.isEmpty, data != "[DONE]",
              let bytes = data.data(using: .utf8),
              let obj = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any] else { return nil }
        switch format {
        case .openAICompatible:
            guard let choices = obj["choices"] as? [[String: Any]],
                  let delta = choices.first?["delta"] as? [String: Any],
                  let content = delta["content"] as? String, !content.isEmpty else { return nil }
            return content
        case .anthropicMessages:
            guard obj["type"] as? String == "content_block_delta",
                  let delta = obj["delta"] as? [String: Any],
                  let text = delta["text"] as? String, !text.isEmpty else { return nil }
            return text
        }
    }

    private static func buildUserTurn(goal: String, turn: Int, obs: ComputerLiveObservation, history: [(String, String)]) -> String {
        var out = "Goal: \(goal)\nTurn: \(turn)\nScreen: \(obs.width)x\(obs.height)"
        if let app = obs.frontmostApp, !app.isEmpty {
            out += " (frontmost app: \(app))"
        }
        out += "\n"
        if !history.isEmpty {
            out += "\nPrevious steps:\n"
            for (label, text) in history where !text.isEmpty {
                out += "[\(label)]\n\(text)\n"
            }
        }
        if !obs.elementsSummary.isEmpty {
            out += "\nAccessibility elements:\n\(obs.elementsSummary)\n"
        }
        out += "\nEmit the next Freefall command line(s) now (or `done \"...\"` when finished):"
        return out
    }

    static func buildURLRequest(
        endpoint: ComputerFastStreamEndpoint,
        systemPrompt: String,
        userPrompt: String,
        jpegData: Data?,
        mimeType: String
    ) throws -> URLRequest {
        var req = URLRequest(url: endpoint.url)
        req.httpMethod = "POST"
        req.timeoutInterval = 45
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        switch endpoint.format {
        case .openAICompatible:
            req.setValue("Bearer \(endpoint.apiKey)", forHTTPHeaderField: "Authorization")
        case .anthropicMessages:
            req.setValue(endpoint.apiKey, forHTTPHeaderField: "x-api-key")
        }
        for (k, v) in endpoint.extraHeaders {
            req.setValue(v, forHTTPHeaderField: k)
        }

        let body: [String: Any]
        switch endpoint.format {
        case .openAICompatible:
            var content: [[String: Any]] = [["type": "text", "text": userPrompt]]
            if let jpegData {
                content.append([
                    "type": "image_url",
                    "image_url": [
                        "url": "data:\(mimeType);base64,\(jpegData.base64EncodedString())",
                        "detail": "low",
                    ],
                ])
            }
            var chat: [String: Any] = [
                "model": endpoint.model,
                "stream": true,
                "max_tokens": 450,
                "messages": [
                    ["role": "system", "content": systemPrompt],
                    ["role": "user", "content": content],
                ],
            ]
            // Some OpenRouter routes require their own fixed temperature.
            if endpoint.providerName != "openrouter" { chat["temperature"] = 0.1 }
            body = chat
        case .anthropicMessages:
            var content: [[String: Any]] = []
            if let jpegData {
                content.append([
                    "type": "image",
                    "source": [
                        "type": "base64",
                        "media_type": mimeType,
                        "data": jpegData.base64EncodedString(),
                    ],
                ])
            }
            content.append(["type": "text", "text": userPrompt])
            body = [
                "model": endpoint.model,
                "stream": true,
                "max_tokens": 450,
                "temperature": 0.1,
                "system": systemPrompt,
                "messages": [
                    ["role": "user", "content": content],
                ],
            ]
        }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        return req
    }
}
