import Foundation

extension DemoWorld {
    /// Fills the world with sample data relative to `now`, so times read "now", "4m", "2h", "3d".
    func build(now: Date) {
        let t = now.milliseconds
        let minute = 60_000.0
        let hour = 60 * minute
        let day = 24 * hour

        devices = [
            DeviceRow(
                id: "demo-phone", kind: .phone, name: "Charlie's iPhone", platform: "iOS 26.0", client: AppInfo.clientName,
                createdAt: t - 20 * day, lastSeenAt: t, online: true, isCurrent: true, liveSessionCount: 0),
            DeviceRow(
                id: "mbp", kind: .computer, name: "MacBook Pro", platform: "macOS 26.1 arm64", client: "Crok Desktop 1.5.0",
                createdAt: t - 30 * day, lastSeenAt: t - 2 * minute, online: true, isCurrent: false, liveSessionCount: 3),
            DeviceRow(
                id: "studio", kind: .computer, name: "Studio", platform: "macOS 15.6 arm64", client: "crok 1.0.45",
                createdAt: t - 60 * day, lastSeenAt: t - 3 * hour, online: false, isCurrent: false, liveSessionCount: 0),
            DeviceRow(
                id: "ipad", kind: .phone, name: "iPad Air", platform: "iPadOS 26.0", client: "Crok iOS 1.0 (1)",
                createdAt: t - 12 * day, lastSeenAt: t - 2 * day, online: false, isCurrent: false, liveSessionCount: 0),
        ]
        // `-CrokDemoStudioOnline YES`: Studio is online with an older crok that publishes no model list.
        if UserDefaults.standard.bool(forKey: "CrokDemoStudioOnline"), let studio = devices.firstIndex(where: { $0.id == "studio" }) {
            devices[studio].online = true
            devices[studio].lastSeenAt = t
        }
        modelsByDevice = ["mbp": DemoWorld.macModels + DemoWorld.providerModels]
        configFailure = UserDefaults.standard.string(forKey: "CrokDemoConfigFails")?.nilIfEmpty

        func detail(
            _ id: String, title: String, cwd: String, device: String, app: HostApp, status: SessionStatus, online: Bool,
            last: Double, created: Double, pinned: Bool = false, archived: Bool = false, unread: Double = 0,
            model: String = "grok-code-fast-1", effort: String? = "high", branch: String? = "main",
            plan: [PlanEntry] = [], usage: SessionUsage? = nil, history: HistoryState? = nil
        ) -> SessionDetail {
            let deviceRow = devices.first(where: { $0.id == device })
            return SessionDetail(
                id: id, sessionId: "0199e2\(id.hashValue.magnitude % 100_000)-7c1d-7e2f-9a10-5d3c2b1a0f9e", title: title,
                cwd: cwd, model: model, effort: effort, gitBranch: branch, status: status, online: online, app: app,
                deviceId: device, deviceName: deviceRow?.name ?? "", devicePlatform: deviceRow?.platform ?? "",
                deviceOnline: deviceRow?.online ?? false, createdAt: created, lastActivityAt: last, plan: plan, usage: usage,
                pinned: pinned, archived: archived, unread: unread, eventSeq: 0, historyState: history)
        }
        let crokBuild = "/Users/charlie/src/crok-build"

        // 1. Running, pinned, with a plan and every kind of event.
        let flakyPlan = [
            PlanEntry(content: "Reproduce the flaky upload test", status: "completed"),
            PlanEntry(content: "Find what depends on wall-clock time", status: "completed"),
            PlanEntry(content: "Inject a clock into UploadQueue", status: "completed"),
            PlanEntry(content: "Run the test 50 times", status: "in_progress"),
            PlanEntry(content: "Update the retry docs", status: "pending"),
            PlanEntry(content: "Open a pull request", status: "pending"),
            PlanEntry(content: "Ask for review", status: "pending"),
        ]
        var flaky = Session(
            detail: detail(
                "s-flaky", title: "Fix the flaky upload test", cwd: "/Users/charlie/src/crok-build", device: "mbp", app: .tui,
                status: .running, online: true, last: t - 0.4 * minute, created: t - 3 * hour, pinned: true, unread: 2,
                branch: "fix/upload-flake", plan: flakyPlan,
                usage: SessionUsage(
                    inputTokens: 184_220, outputTokens: 12_940, cachedTokens: 151_000, reasoningTokens: 4_310,
                    costUsd: 0.4187, contextTokens: 61_400, contextWindow: 256_000)),
            events: [], commands: [], preview: "Running cargo test -p crok-remote", previewKind: .tool)
        let base = t - 2.5 * hour
        func ev(_ seq: Double, _ kind: EventKind, _ text: String, at: Double, title: String? = nil, toolKind: String? = nil,
                status: String? = nil, origin: String? = nil, commandId: String? = nil, fromLabel: String? = nil) -> TranscriptEvent
        {
            TranscriptEvent(
                id: "e-flaky-\(Int(seq))", seq: seq, key: "k\(Int(seq))", kind: kind, text: text, title: title, toolKind: toolKind,
                status: status, origin: origin, commandId: commandId, fromLabel: fromLabel, at: at)
        }
        flaky.events = [
            ev(1, .user, "The upload test fails about one run in ten on CI. Can you find out why?", at: base - day, origin: "local"),
            ev(2, .thought, "The test waits on a retry. Retries use `Task.sleep` with real time, so a slow runner could miss the deadline. Check the queue first.", at: base - day + 20_000),
            ev(3, .tool, "Sources/Relay/UploadQueue.swift", at: base - day + 30_000, title: "Read UploadQueue.swift", toolKind: "read", status: "completed"),
            ev(4, .tool, "rg -n \"Task.sleep\" Sources/Relay\nSources/Relay/UploadQueue.swift:88:        try await Task.sleep(for: backoff)", at: base - day + 40_000, title: "Search for sleeps", toolKind: "search", status: "completed"),
            ev(5, .assistant, "Found it: `UploadQueue` sleeps on the **real** clock between retries, and the test only waits 2 s. On a slow runner the second retry is late.\n\nI can make the queue take a clock so the test controls time. Want me to?", at: base - day + 60_000),
            ev(6, .system, "", at: base - day + 61_000, status: "end_turn"),
            ev(7, .user, "Yes, do that. Keep the public API the same.", at: base, origin: "remote", commandId: "c-flaky-1", fromLabel: "Charlie's iPhone"),
            ev(8, .tool, "Sources/Relay/UploadQueue.swift\n+    init(clock: some Clock<Duration> = ContinuousClock())", at: base + 40_000, title: "Edit UploadQueue.swift", toolKind: "edit", status: "completed"),
            ev(9, .tool, "swift test --filter UploadQueueTests\nerror: no such module 'RelayTestSupport'", at: base + 90_000, title: "Run swift test", toolKind: "execute", status: "failed"),
            ev(10, .error, "The test helper module is missing from Package.swift.", at: base + 95_000),
            ev(11, .assistant, "The tests need `RelayTestSupport`, which `Package.swift` never declared. Adding it as a test-only target.", at: base + 100_000),
            ev(12, .system, "", at: base + 101_000, status: "cancelled"),
            ev(13, .user, "Go on, and run it 50 times when it builds.", at: t - 6 * minute, origin: "remote", commandId: "c-flaky-2", fromLabel: "Charlie's iPhone"),
            ev(14, .thought, "Add the target, rebuild, then loop the test.", at: t - 5.8 * minute),
            ev(15, .tool, "Package.swift\n+        .target(name: \"RelayTestSupport\", path: \"Tests/Support\"),", at: t - 5.5 * minute, title: "Edit Package.swift", toolKind: "edit", status: "completed"),
            ev(16, .assistant, "Added the target. The build is clean:\n\n- `UploadQueue` takes a `Clock`\n- tests use `TestClock`\n- no public API change\n\nNow looping the test.", at: t - 4 * minute),
            ev(17, .tool, "for i in $(seq 50); do swift test --filter UploadQueueTests || break; done\nTest Suite 'UploadQueueTests' passed (31/50)", at: t - 0.4 * minute, title: "Run the test 50 times", toolKind: "execute", status: "in_progress"),
        ]
        flaky.commands = [
            PromptCommand(id: "c-flaky-1", clientId: "demo-client-1", text: "Yes, do that. Keep the public API the same.", status: .done, error: nil, fromLabel: "Charlie's iPhone", createdAt: base - 2_000, updatedAt: base + 101_000),
            PromptCommand(id: "c-flaky-2", clientId: "demo-client-2", text: "Go on, and run it 50 times when it builds.", status: .delivered, error: nil, fromLabel: "Charlie's iPhone", createdAt: t - 6.1 * minute, updatedAt: t - 6 * minute),
            PromptCommand(id: "c-flaky-3", clientId: "demo-client-3", text: "Also check the download test", status: .failed, error: "The computer was busy and dropped the prompt. Try again.", fromLabel: "Charlie's iPhone", createdAt: t - 1.5 * minute, updatedAt: t - 1 * minute),
        ]
        flaky.detail.eventSeq = 17

        // 2. Waiting for approval on the computer.
        var darkMode = Session(
            detail: detail(
                "s-dark", title: "Add dark mode to Settings", cwd: "/Users/charlie/src/crok-build/desktop/macOS", device: "mbp",
                app: .desktop, status: .waiting, online: true, last: t - 4 * minute, created: t - 50 * minute,
                model: "claude-sonnet-4-5", effort: "medium", branch: "feat/settings-dark",
                plan: [PlanEntry(content: "Theme tokens", status: "completed"), PlanEntry(content: "Settings pane", status: "in_progress")],
                usage: SessionUsage(inputTokens: 40_100, outputTokens: 3_200, cachedTokens: 31_000, reasoningTokens: 0, costUsd: 0.093, contextTokens: 22_000, contextWindow: 200_000)),
            events: [], commands: [], preview: "Allow `xcodebuild -scheme Crok build`?", previewKind: .tool,
            projectPath: crokBuild)
        darkMode.events = [
            TranscriptEvent(id: "e-dark-1", seq: 1, key: "k1", kind: .user, text: "Add a dark variant to the Settings pane.", origin: "local", at: t - 50 * minute),
            TranscriptEvent(id: "e-dark-2", seq: 2, key: "k2", kind: .tool, text: "xcodebuild -scheme Crok build", title: "Run xcodebuild", toolKind: "execute", status: "pending", at: t - 4 * minute),
        ]

        // 2b. Waiting on a permission request any device can answer (`pending`): allowing it runs the command and
        // finishes the turn; denying it ends the turn.
        var deps = Session(
            detail: detail(
                "s-deps", title: "Bump the relay's dependencies", cwd: "\(crokBuild)/relay", device: "mbp", app: .tui,
                status: .waiting, online: true, last: t - 1 * minute, created: t - 20 * minute, branch: "chore/deps",
                usage: SessionUsage(inputTokens: 21_300, outputTokens: 1_450, cachedTokens: 17_800, reasoningTokens: 600, costUsd: 0.034, contextTokens: 14_200, contextWindow: 256_000)),
            events: [], commands: [], preview: "Run npm install", previewKind: .tool, projectPath: crokBuild)
        deps.events = [
            TranscriptEvent(id: "e-deps-1", seq: 1, key: "k1", kind: .user, text: "Update convex and next in the relay to their latest versions.", origin: "local", at: t - 20 * minute),
            TranscriptEvent(id: "e-deps-2", seq: 2, key: "k2", kind: .tool, text: "relay/package.json", title: "Read package.json", toolKind: "read", status: "completed", at: t - 19.5 * minute),
            TranscriptEvent(id: "e-deps-3", seq: 3, key: "k3", kind: .assistant, text: "`convex` is on 1.25.4 and `next` on 15.3.2; both have newer releases with fixes the relay wants. Installing them, then I'll run the tests.", at: t - 1.2 * minute),
            TranscriptEvent(id: "e-deps-4", seq: 4, key: "k4", kind: .tool, text: DemoWorld.installCommand, title: "Run npm install", toolKind: "execute", status: "pending", at: t - 1 * minute),
        ]
        deps.detail.pending = PendingInteraction(
            id: "call_deps#1", title: "Run \(DemoWorld.installCommand)", detail: "cd relay && \(DemoWorld.installCommand)",
            toolKind: "execute",
            options: [
                PendingOption(optionId: "allow-once", name: "Allow once", kind: "allow_once"),
                PendingOption(optionId: "allow-always", name: "Always allow npm install", kind: "allow_always"),
                PendingOption(optionId: "reject-once", name: "Deny", kind: "reject_once"),
            ],
            at: t - 1 * minute)
        // `-CrokDemoQuestion YES`: the agent asks two questions there instead (one pick, several picks), for the
        // question card's screenshots and UI tests.
        if UserDefaults.standard.bool(forKey: "CrokDemoQuestion") {
            DemoWorld.askQuestions(&deps, at: t - 1 * minute)
        }

        // 3. Idle, last word from the phone.
        var relay = Session(
            detail: detail(
                "s-relay", title: "Relay: device sign-in", cwd: "/Users/charlie/src/crok-build/relay", device: "mbp", app: .tui,
                status: .idle, online: true, last: t - 2 * hour, created: t - 5 * hour,
                usage: SessionUsage(inputTokens: 98_000, outputTokens: 7_400, cachedTokens: 80_000, reasoningTokens: 1_200, costUsd: 0.21, contextTokens: 48_000, contextWindow: 256_000)),
            events: [], commands: [], preview: "Ship it", previewKind: .user, projectPath: crokBuild)
        relay.events = [
            TranscriptEvent(id: "e-relay-0", seq: 1, key: "k0", kind: .user, text: "Do device codes work more than once?", origin: "remote", commandId: "c-relay-0", fromLabel: "Web", at: t - 2.3 * hour),
            TranscriptEvent(id: "e-relay-1", seq: 2, key: "k1", kind: .assistant, text: "Not any more: device codes now expire after ten minutes and work once.", at: t - 2.1 * hour),
            TranscriptEvent(id: "e-relay-2", seq: 3, key: "k2", kind: .user, text: "Ship it", origin: "remote", commandId: "c-relay-1", fromLabel: "Charlie's iPhone", at: t - 2 * hour),
        ]
        relay.commands = [
            PromptCommand(id: "c-relay-1", clientId: "demo-client-4", text: "Ship it", status: .done, error: nil, fromLabel: "Charlie's iPhone", fromDeviceId: "demo-phone", mine: true, createdAt: t - 2 * hour, updatedAt: t - 2 * hour),
            PromptCommand(id: "c-relay-0", clientId: "web-client-1", text: "Do device codes work more than once?", status: .done, error: nil, fromLabel: "Web", fromDeviceId: nil, mine: false, createdAt: t - 2.3 * hour, updatedAt: t - 2.2 * hour),
        ]

        // 4. On the second computer (offline since), with an unread reply.
        var bench = Session(
            detail: detail(
                "s-bench", title: "Benchmark the tokenizer", cwd: "/Users/charlie/src/tokenizer", device: "studio", app: .tui,
                status: .idle, online: false, last: t - 5 * hour, created: t - 9 * hour, unread: 1, model: "grok-4",
                usage: SessionUsage(inputTokens: 220_000, outputTokens: 18_000, cachedTokens: 190_000, reasoningTokens: 9_000, costUsd: 1.12, contextTokens: 130_000, contextWindow: 256_000)),
            events: [], commands: [], preview: "The SIMD path is 3.1× faster on long inputs; short inputs are unchanged.", previewKind: .assistant)
        // A tool call still running when the computer went away: "stopped".
        bench.events = [
            TranscriptEvent(id: "e-bench-0", seq: 1, key: "k0", kind: .user, text: "Is the SIMD path faster?", at: t - 5.2 * hour),
            TranscriptEvent(id: "e-bench-1", seq: 2, key: "k1", kind: .thought, text: "Run the benchmarks on both paths.", at: t - 5.2 * hour + 5_000),
            TranscriptEvent(id: "e-bench-2", seq: 3, key: "k2", kind: .tool, text: "cargo bench --bench tokenize", title: "Execute `cargo bench --bench tokenize`", toolKind: "execute", status: "completed", at: t - 5.2 * hour + 9_000),
            TranscriptEvent(id: "e-bench-3", seq: 4, key: "k3", kind: .assistant, text: "The SIMD path is 3.1× faster on long inputs; short inputs are unchanged.", at: t - 5 * hour),
            TranscriptEvent(id: "e-bench-4", seq: 5, key: "k4", kind: .tool, text: "cargo bench --bench tokenize -- --save-baseline simd", title: "Execute `cargo bench --bench tokenize -- --save-baseline simd`", toolKind: "execute", status: "in_progress", at: t - 5 * hour + 4_000),
        ]

        // 5. Offline (the process exited).
        var pager = Session(
            detail: detail(
                "s-pager", title: "Refactor the pager's scroll model", cwd: "/home/charlie/xai-grok-pager", device: "studio",
                app: .tui, status: .idle, online: false, last: t - 26 * hour + 90_000, created: t - 30 * hour),
            events: [], commands: [], preview: "Markdown showcase", previewKind: .assistant)
        pager.events = [
            TranscriptEvent(id: "e-pager-1", seq: 1, key: "k1", kind: .assistant, text: "Moved the anchor logic into `ScrollModel`.", at: t - 26 * hour),
            // Every Markdown feature the reply renderer draws (relay/scripts/markdown-showcase.md).
            TranscriptEvent(id: "e-pager-2", seq: 2, key: "k2", kind: .user, text: "Show me every kind of Markdown you can write.", origin: "local", at: t - 26 * hour + 60_000),
            TranscriptEvent(id: "e-pager-3", seq: 3, key: "k3", kind: .assistant, text: DemoWorld.markdownShowcase, at: t - 26 * hour + 90_000),
        ]
        // `-CrokDemoHistory <n>`: n earlier events above the showcase, as in a long session (several transcript pages).
        let history = UserDefaults.standard.integer(forKey: "CrokDemoHistory")
        if history > 0 {
            let earlier = (0..<history).map { i -> TranscriptEvent in
                let at = t - 30 * hour + Double(i) * minute
                let id = "e-pager-h\(i)", seq = Double(i + 1), key = "h\(i)", step = i / 4 + 1
                switch i % 4 {
                case 0:
                    return TranscriptEvent(id: id, seq: seq, key: key, kind: .user, text: "Step \(step): go on with the next part of the scroll model.", origin: "local", at: at)
                case 1:
                    return TranscriptEvent(id: id, seq: seq, key: key, kind: .tool, text: "src/scroll/model\(step).rs", title: "Edit model\(step).rs", toolKind: "edit", status: "completed", at: at)
                case 2:
                    return TranscriptEvent(id: id, seq: seq, key: key, kind: .assistant, text: "Step \(step) moves the anchor:\n\n```rust\nfn anchor(&self) -> Anchor {\n    self.rows.last().map(Anchor::End).unwrap_or_default()\n}\n```\n\nThe tests pass.", at: at)
                default:
                    return TranscriptEvent(id: id, seq: seq, key: key, kind: .assistant, text: "Done with step \(step).", at: at)
                }
            }
            pager.events = earlier + pager.events.map { event in
                var event = event
                event.seq += Double(history)
                return event
            }
        }

        // 6. Offline, a few days old.
        var notes = Session(
            detail: detail(
                "s-notes", title: "Release notes for 1.5", cwd: "/Users/charlie/src/crok-build", device: "mbp", app: .desktop,
                status: .idle, online: false, last: t - 3 * day, created: t - 3 * day - hour),
            events: [], commands: [], preview: "Wrote the notes in six languages.", previewKind: .assistant)
        notes.events = [
            TranscriptEvent(id: "e-notes-1", seq: 1, key: "k1", kind: .assistant, text: "Wrote the notes in six languages.", at: t - 3 * day),
        ]

        // 7. Archived.
        var old = Session(
            detail: detail(
                "s-old", title: "Try a different diff renderer", cwd: "/Users/charlie/scratch", device: "mbp", app: .tui,
                status: .idle, online: false, last: t - 12 * day, created: t - 12 * day, archived: true),
            events: [], commands: [], preview: "Kept the current renderer.", previewKind: .assistant)
        old.events = [
            TranscriptEvent(id: "e-old-1", seq: 1, key: "k1", kind: .assistant, text: "Kept the current renderer.", at: t - 12 * day),
        ]

        // 8. Listed from the computers' disks (no crok runs them): their transcripts come over when they are opened,
        // while the computer is online.
        func listed(_ prefix: String, _ seq: Double, _ kind: EventKind, _ text: String, at: Double, title: String? = nil,
                toolKind: String? = nil, status: String? = nil) -> TranscriptEvent
        {
            TranscriptEvent(
                id: "e-\(prefix)-\(Int(seq))", seq: seq, key: "k\(Int(seq))", kind: kind, text: text, title: title,
                toolKind: toolKind, status: status, origin: "local", at: at)
        }
        let website = "/Users/charlie/src/website"
        var pricing = Session(
            detail: detail(
                "s-pricing", title: "Fix the pricing page layout", cwd: website, device: "mbp", app: .tui, status: .idle,
                online: false, last: t - 7 * hour, created: t - 8 * hour, history: .notFetched),
            events: [], commands: [], preview: "Moved the plan cards into a grid; phones now stack them.",
            previewKind: .assistant)
        pricing.historyOnComputer = [
            listed("pricing", 1, .user, "The pricing cards overflow on small screens. Can you fix the layout?", at: t - 8 * hour),
            listed("pricing", 2, .tool, "src/pages/pricing.tsx", at: t - 8 * hour + 20_000, title: "Read pricing.tsx", toolKind: "read", status: "completed"),
            listed("pricing", 3, .assistant, "Moved the plan cards into a CSS grid with `minmax(240px, 1fr)` columns. On phones they now stack, and the comparison table scrolls sideways.", at: t - 7 * hour),
            listed("pricing", 4, .system, "", at: t - 7 * hour + 1_000, status: "end_turn"),
        ]
        var changelog = Session(
            detail: detail(
                "s-changelog", title: "Add a changelog page", cwd: website, device: "mbp", app: .tui, status: .idle,
                online: false, last: t - 2 * day, created: t - 2 * day - hour, history: .notFetched),
            events: [], commands: [], preview: nil, previewKind: nil)
        changelog.historyOnComputer = [
            listed("changelog", 1, .user, "Add a changelog page that reads CHANGELOG.md at build time.", at: t - 2 * day),
        ]
        var releaseScript = Session(
            detail: detail(
                "s-release-script", title: "Tidy the release script", cwd: "\(crokBuild)/release", device: "mbp", app: .tui,
                status: .idle, online: false, last: t - 5 * day, created: t - 5 * day - hour, history: .notFetched),
            events: [], commands: [], preview: "publish.sh now checks the signature before uploading.", previewKind: .assistant,
            projectPath: crokBuild)
        releaseScript.historyOnComputer = [
            listed("release", 1, .user, "Make publish.sh refuse to upload an unsigned build.", at: t - 5 * day - hour),
            listed("release", 2, .assistant, "`publish.sh` now checks the signature before uploading and stops with a clear message when it is missing.", at: t - 5 * day),
        ]
        var settingsI18n = Session(
            detail: detail(
                "s-i18n", title: "Translate the settings pane", cwd: crokBuild, device: "mbp", app: .desktop, status: .idle,
                online: false, last: t - 6 * day, created: t - 6 * day - hour, history: .notFetched),
            events: [], commands: [], preview: "All six languages are in.", previewKind: .assistant)
        settingsI18n.historyOnComputer = [
            listed("i18n", 1, .user, "Translate the new settings pane into the other five languages.", at: t - 6 * day - hour),
            listed("i18n", 2, .assistant, "All six languages are in.", at: t - 6 * day),
        ]
        var lexer = Session(
            detail: detail(
                "s-lexer", title: "Port the lexer to Rust", cwd: "/Users/charlie/src/tokenizer", device: "studio", app: .tui,
                status: .idle, online: false, last: t - 4 * day, created: t - 4 * day - 2 * hour, model: "grok-4",
                history: .notFetched),
            events: [], commands: [], preview: "Started with the number literals.", previewKind: .assistant)
        lexer.historyOnComputer = [
            listed("lexer", 1, .user, "Port the lexer to Rust, starting with literals.", at: t - 4 * day - 2 * hour),
            listed("lexer", 2, .assistant, "Started with the number literals.", at: t - 4 * day),
        ]

        // 9. Photos and files: a prompt with two mockups and a PDF,
        // then a photo alone.
        var mockups = Session(
            detail: detail(
                "s-mockups", title: "Match the settings mockups", cwd: website, device: "mbp", app: .desktop,
                status: .idle, online: true, last: t - 7.5 * hour, created: t - 8.4 * hour, branch: "feat/dark-settings"),
            events: [], commands: [], preview: "The switch now follows the system unless you pick Light or Dark.",
            previewKind: .assistant)
        let mockupsAt = t - 8.4 * hour
        mockups.events = [
            TranscriptEvent(
                id: "e-mockups-1", seq: 1, key: "k1", kind: .user,
                text: "Make the Settings screen match these two mockups. The spec is in the PDF.", origin: "remote",
                commandId: "c-mockups-1", fromLabel: "Charlie's iPhone",
                attachments: [DemoMedia.mockupLight, DemoMedia.mockupDark, DemoMedia.spec].map(DemoMedia.attachment),
                at: mockupsAt),
            TranscriptEvent(id: "e-mockups-2", seq: 2, key: "k2", kind: .tool, text: "settings-spec.pdf", title: "Read settings-spec.pdf", toolKind: "read", status: "completed", at: mockupsAt + 15_000),
            TranscriptEvent(id: "e-mockups-3", seq: 3, key: "k3", kind: .assistant, text: "Done: the Settings rows are 44 pt with rounded icons, and **Dark Mode** sits under Appearance as in the mockups. Cards use `#1F1F1F` on `#141414` in dark mode.", at: mockupsAt + 120_000),
            TranscriptEvent(
                id: "e-mockups-4", seq: 4, key: "k4", kind: .user, text: "", origin: "remote", commandId: "c-mockups-2",
                fromLabel: "Charlie's iPhone", attachments: [DemoMedia.attachment(DemoMedia.sketch)], at: t - 7.6 * hour),
            TranscriptEvent(id: "e-mockups-5", seq: 5, key: "k5", kind: .assistant, text: "The switch now follows the system unless you pick Light or Dark.", at: t - 7.5 * hour),
        ]
        mockups.commands = [
            PromptCommand(id: "c-mockups-2", clientId: "demo-client-m2", text: "", status: .done, error: nil, fromLabel: "Charlie's iPhone", fromDeviceId: "demo-phone", mine: true, createdAt: t - 7.6 * hour, updatedAt: t - 7.5 * hour),
            PromptCommand(id: "c-mockups-1", clientId: "demo-client-m1", text: "Make the Settings screen match these two mockups. The spec is in the PDF.", status: .done, error: nil, fromLabel: "Charlie's iPhone", fromDeviceId: "demo-phone", mine: true, createdAt: mockupsAt, updatedAt: mockupsAt + 121_000),
        ]

        var allSessions = [
            flaky, darkMode, deps, relay, bench, pager, notes, old, pricing, changelog, releaseScript, settingsI18n, lexer,
            mockups,
        ]
        if UserDefaults.standard.bool(forKey: "CrokDemoA2UI") {
            let deployPayload = """
            {"version":"1.0","surfaceId":"fixture_deploy_card","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","sendDataModel":true,"root":"root","title":"Deploy Release","components":[{"id":"root","component":"Column","children":["hdr","env","go"]},{"id":"hdr","component":"Text","text":"Select deployment target","variant":"h2"},{"id":"env","component":"ChoicePicker","label":"Environment","variant":"mutuallyExclusive","options":[{"label":"Staging","value":"staging"},{"label":"Production","value":"prod"}],"value":{"@path":"/env"}},{"id":"go","component":"Button","label":"Deploy","variant":"primary","action":{"event":{"name":"deploy","context":{"env":{"@path":"/env"}}}}}],"dataModel":{"env":"staging"},"deleted":false}
            """
            var a2uiDeploy = Session(
                detail: detail(
                    "s-a2ui-deploy", title: "Deploy Release (A2UI)", cwd: crokBuild, device: "mbp", app: .desktop,
                    status: .idle, online: true, last: t - 10_000, created: t - 60_000, branch: "charlie/dev"),
                events: [], commands: [], preview: "Rendered interactive Deploy Release card.", previewKind: .assistant,
                projectPath: crokBuild)
            a2uiDeploy.events = [
                TranscriptEvent(id: "e-a2ui-d1", seq: 1, key: "a2ui-d1", kind: .user, text: "Show me an interactive deployment card to choose the release environment.", origin: "remote", fromLabel: "Charlie's iPhone", at: t - 50_000),
                TranscriptEvent(id: "e-a2ui-d2", seq: 2, key: "a2ui-d2", kind: .tool, text: "Rendered A2UI surface(s): fixture_deploy_card.", title: "Render UI · Deploy Release", toolKind: "other", status: "completed", at: t - 40_000),
                TranscriptEvent(id: "e-a2ui-d3", seq: 3, key: "a2ui:fixture_deploy_card", kind: .a2ui, text: deployPayload, title: "Deploy Release", at: t - 30_000),
                TranscriptEvent(id: "e-a2ui-d4", seq: 4, key: "a2ui-d4", kind: .assistant, text: "Rendered interactive Deploy Release card.", at: t - 20_000),
            ]

            let richPayload = """
            {"version":"1.0","surfaceId":"release_readiness_card","root":"root_col","title":"Release Readiness & Rollout","sendDataModel":true,"components":[{"id":"root_col","component":{"Column":{"children":{"explicitList":["hero","subtitle","tabs_panel","actions_row"]}}}},{"id":"hero","component":{"Text":{"text":{"literalString":"Crok iOS **v2.2.2** — Zero-Config A2UI"},"usageHint":"h2"}}},{"id":"subtitle","component":{"Text":{"text":{"literalString":"Native SwiftUI card (`v1.0` + `v0.8`/`v0.9` compat)."},"usageHint":"caption"}}},{"id":"tabs_panel","component":"Tabs","tabs":[{"title":"Rollout Settings","child":"form_card"},{"title":"Verification","child":"summary_card"}]},{"id":"form_card","component":"Card","child":"form_col"},{"id":"form_col","component":"Column","children":["channel_picker","rollout_slider","email_field","notify_check"]},{"id":"channel_picker","component":"ChoicePicker","label":"Release Channel","variant":"mutuallyExclusive","options":[{"label":"Canary","value":"canary"},{"label":"Staging","value":"staging"},{"label":"Production","value":"prod"}],"value":{"@path":"/channel"}},{"id":"rollout_slider","component":"Slider","label":"Traffic Percentage (%)","min":5,"max":100,"value":{"@path":"/percent"}},{"id":"email_field","component":"TextField","label":"On-Call Approver Email","placeholder":"oncall@x.ai","value":{"@path":"/approver"},"@checks":[{"condition":{"@call":"required","args":{"value":{"@path":"/approver"}}},"message":"Approver email is required."},{"condition":{"@call":"email","args":{"value":{"@path":"/approver"}}},"message":"Enter a valid email address before shipping."}]},{"id":"notify_check","component":"CheckBox","label":"Post release summary to #releases","value":{"@path":"/announce"}},{"id":"summary_card","component":"Card","child":"summary_text"},{"id":"summary_text","component":"Text","text":"All Rust, macOS, iOS, Android, and WebUI checks passed."},{"id":"actions_row","component":"Row","children":["docs_btn","ship_btn"]},{"id":"docs_btn","component":"Button","label":"Changelog","variant":"secondary","action":{"functionCall":{"call":"openUrl","args":{"url":"https://a2ui.org/specification/v1_0/"}}}},{"id":"ship_btn","component":"Button","label":"Approve & Ship","variant":"primary","action":{"event":{"name":"ship_release","context":{"channel":{"@path":"/channel"},"approver":{"@path":"/approver"}}}}}],"dataModel":{"channel":"prod","percent":25,"approver":"not-a-valid-email","announce":true},"deleted":false}
            """
            let closedPayload = """
            {"version":"1.0","surfaceId":"old_wizard","title":"Setup Wizard","components":[],"dataModel":{},"deleted":true}
            """
            var a2uiRich = Session(
                detail: detail(
                    "s-a2ui-rich", title: "Release Readiness (A2UI)", cwd: crokBuild, device: "mbp", app: .desktop,
                    status: .idle, online: true, last: t - 5_000, created: t - 45_000, branch: "charlie/dev"),
                events: [], commands: [], preview: "Release Readiness & Rollout", previewKind: .a2ui,
                projectPath: crokBuild)
            a2uiRich.events = [
                TranscriptEvent(id: "e-a2ui-r1", seq: 1, key: "a2ui-r1", kind: .user, text: "Build an interactive release readiness card with rollout controls and validation.", origin: "remote", fromLabel: "Charlie's iPhone", at: t - 40_000),
                TranscriptEvent(id: "e-a2ui-r2", seq: 2, key: "a2ui:old_wizard", kind: .a2ui, text: closedPayload, title: "Setup Wizard", at: t - 30_000),
                TranscriptEvent(id: "e-a2ui-r3", seq: 3, key: "a2ui:release_readiness_card", kind: .a2ui, text: richPayload, title: "Release Readiness & Rollout", at: t - 20_000),
            ]
            allSessions.insert(contentsOf: [a2uiDeploy, a2uiRich], at: 0)
        }
        sessions = allSessions
            .map { session in
                var session = session
                session.detail.eventSeq = session.events.map(\.seq).max() ?? 0
                return session
            }
    }
}
