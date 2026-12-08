import XCTest
@testable import GrokDesktop

final class GrokConfigTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("grok-config-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: directory) }

    private func edited(_ text: String, _ change: (inout GrokConfig) throws -> Void) throws -> String {
        var config = GrokConfig(text: text)
        try change(&config)
        return config.text
    }

    func testReplacesOnlyTheValueAndKeepsCommentsAndOtherTables() throws {
        let original = "# Crok settings\n[ui]\ntheme = \"groknight\" # mine\nvim_mode = true\n\n[models]\ndefault = \"grok-4\"\n"
        let result = try edited(original) { try $0.set("theme", to: .string("grokday"), in: "ui") }
        XCTAssertEqual(result, "# Crok settings\n[ui]\ntheme = \"grokday\" # mine\nvim_mode = true\n\n[models]\ndefault = \"grok-4\"\n")
    }

    func testAddsKeysAfterTheTablesLastStatementAndNewTablesAtTheEnd() throws {
        let original = "[ui]\n  theme = \"auto\"\n\n# models follow\n[models]\ndefault = \"x\""
        var result = try edited(original) { try $0.set("show_timestamps", to: .bool(false), in: "ui") }
        XCTAssertEqual(result, "[ui]\n  theme = \"auto\"\n  show_timestamps = false\n\n# models follow\n[models]\ndefault = \"x\"")
        result = try edited(result) { try $0.set("default_reasoning_effort", to: .string("high"), in: "models") }
        XCTAssertTrue(result.hasSuffix("[models]\ndefault = \"x\"\ndefault_reasoning_effort = \"high\"\n"), result)
        result = try edited(result) { try $0.set("explore", to: .bool(false), in: "subagents.toggle") }
        XCTAssertTrue(result.hasSuffix("\n\n[subagents.toggle]\nexplore = false\n"), result)
        XCTAssertEqual(GrokConfig(text: result).bool("explore", in: "subagents.toggle"), false)
    }

    func testMultilineStringsAreNotMistakenForTablesOrKeys() throws {
        let original = "[agent]\nprompt = \"\"\"\n[rules]\nname = \"not a key\"\n\"\"\"\n\n[ui]\nnote = '''\ntheme = \"keep me\"\n'''\ntheme = \"auto\"\n"
        let result = try edited(original) {
            try $0.set("name", to: .string("reviewer"), in: "agent")
            try $0.set("theme", to: .string("grokday"), in: "ui")
        }
        XCTAssertTrue(result.contains("[rules]\nname = \"not a key\"\n\"\"\"\nname = \"reviewer\"\n"), result)
        XCTAssertTrue(result.contains("theme = \"keep me\"\n'''\ntheme = \"grokday\"\n"), result)
        let config = GrokConfig(text: result)
        XCTAssertEqual(config.string("name", in: "agent"), "reviewer")
        XCTAssertEqual(config.string("theme", in: "ui"), "grokday")
        XCTAssertNil(config.string("name", in: "rules"))
    }

    func testCRLFFilesStayCRLFAndAreReadCorrectly() throws {
        let original = "[ui]\r\ntheme = \"auto\"\r\n"
        XCTAssertEqual(GrokConfig(text: original).string("theme", in: "ui"), "auto")
        let result = try edited(original) {
            try $0.set("theme", to: .string("tokyonight"), in: "ui")
            try $0.set("vim_mode", to: .bool(true), in: "ui")
        }
        XCTAssertEqual(result, "[ui]\r\ntheme = \"tokyonight\"\r\nvim_mode = true\r\n")
    }

    func testByteOrderMarkIsKept() throws {
        let result = try edited("\u{FEFF}[ui]\ntheme = \"auto\"\n") { try $0.set("theme", to: .string("grokday"), in: "ui") }
        XCTAssertEqual(result, "\u{FEFF}[ui]\ntheme = \"grokday\"\n")
    }

    func testDottedInlineAndInvalidLayoutsAreRefusedUnchanged() {
        for text in ["ui.theme = \"auto\"\n", "ui = { theme = \"auto\" }\n", "[[ui]]\ntheme = \"auto\"\n", "[ui\ntheme = \"auto\"\n"] {
            var config = GrokConfig(text: text)
            XCTAssertThrowsError(try config.set("theme", to: .string("grokday"), in: "ui"), text)
            XCTAssertEqual(config.text, text)
        }
    }

    func testRemoveDeletesOnlyThatStatement() throws {
        let result = try edited("[agent]\nname = \"a\" # default\nkeep = 1\n") { try $0.remove("name", in: "agent") }
        XCTAssertEqual(result, "[agent]\nkeep = 1\n")
    }

    func testUnreadableFileIsNeverReplaced() throws {
        let url = directory.appendingPathComponent("config.toml")
        var bytes = Data("api_key = \"secret\"\n# caf".utf8); bytes.append(0xE9); bytes.append(contentsOf: Array("\n".utf8))
        try bytes.write(to: url)
        XCTAssertThrowsError(try GrokConfig.update(url: url) { try $0.set("theme", to: .string("light"), in: "ui") })
        XCTAssertEqual(try Data(contentsOf: url), bytes)
        var lenient = GrokConfig(url: url)
        XCTAssertThrowsError(try lenient.set("theme", to: .string("light"), in: "ui"), "A lenient read of an unreadable file cannot be edited")
        XCTAssertThrowsError(try lenient.save(), "…or saved")
        XCTAssertEqual(try Data(contentsOf: url), bytes)
    }

    func testSymlinkedConfigIsWrittenThroughAndKeepsItsPermissions() throws {
        let target = directory.appendingPathComponent("dotfiles-config.toml")
        try Data("[ui]\ntheme = \"auto\"\n".utf8).write(to: target)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: target.path)
        let link = directory.appendingPathComponent("config.toml")
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: target)
        try GrokConfig.update(url: link) { try $0.set("theme", to: .string("grokday"), in: "ui") }
        XCTAssertEqual(try FileManager.default.destinationOfSymbolicLink(atPath: link.path), target.path)
        XCTAssertEqual(GrokConfig(url: target).string("theme", in: "ui"), "grokday")
        XCTAssertEqual((try FileManager.default.attributesOfItem(atPath: target.path)[.posixPermissions] as? NSNumber)?.intValue, 0o600)
    }

    func testNewFilesArePrivateAndConcurrentUpdatesAreAllKept() throws {
        let url = directory.appendingPathComponent("grok-home/config.toml")
        DispatchQueue.concurrentPerform(iterations: 24) { index in
            try? GrokConfig.update(url: url) { try $0.set("key\(index)", to: .int(index), in: "stress") }
        }
        let config = GrokConfig(url: url)
        for index in 0..<24 { XCTAssertEqual(config.int("key\(index)", in: "stress"), index) }
        XCTAssertEqual((try FileManager.default.attributesOfItem(atPath: url.path)[.posixPermissions] as? NSNumber)?.intValue, 0o600)
    }
}

/// Running a `crok` command to its end, to its time-out, or until its caller gives up.
final class GrokCLITests: XCTestCase {
    func testARunReturnsWhatTheCommandWroteAndItsStatus() async throws {
        let output = try await GrokCLI.run("/bin/sh", arguments: ["-c", "echo out; echo err >&2; exit 3"])
        XCTAssertEqual(output.status, 3)
        XCTAssertEqual(output.text, "out\n")
        XCTAssertEqual(output.stderr, "err\n")
        XCTAssertFalse(output.timedOut)

        // More than a pipe holds, on both pipes at once.
        let large = try await GrokCLI.run("/bin/sh", arguments: ["-c", "head -c 1000000 /dev/zero; head -c 1000000 /dev/zero >&2"])
        XCTAssertEqual(large.status, 0)
        XCTAssertEqual(large.stdout.count, 1_000_000)
        XCTAssertEqual(large.stderr.utf8.count, 1_000_000)
    }

    /// A command that ignores SIGTERM is killed a moment after its time-out, and the run says that
    /// it timed out, with what the command had written. The `sleep` it started outlives it and
    /// holds its pipes open: the run does not wait for that either.
    func testATimedOutRunSaysSoAndIsKilledWhenItIgnoresTheRequestToStop() async throws {
        let start = Date()
        let output = try await GrokCLI.run("/bin/sh", arguments: ["-c", "trap \"\" TERM; echo started; sleep 30"], timeout: 0.5, killGrace: 0.5)
        XCTAssertLessThan(Date().timeIntervalSince(start), 8)
        XCTAssertTrue(output.timedOut)
        XCTAssertEqual(output.status, GrokCLI.Output.timedOutStatus)
        XCTAssertEqual(output.text, "started\n")
        let said = L10n.t("cli_timed_out", "crok {command} did not finish within {seconds} seconds and was stopped.", ["command": "-c", "seconds": "0.5"])
        XCTAssertEqual(output.stderr, said + "\n")
        XCTAssertFalse(said.contains("{"))

        // One that stops when asked reports the same, without waiting for the kill.
        let polite = Date()
        let stopped = try await GrokCLI.run("/bin/sh", arguments: ["-c", "echo late >&2; exec sleep 30"], timeout: 0.5, killGrace: 20)
        XCTAssertLessThan(Date().timeIntervalSince(polite), 8)
        XCTAssertTrue(stopped.timedOut)
        XCTAssertEqual(stopped.status, GrokCLI.Output.timedOutStatus)
        XCTAssertTrue(stopped.stderr.hasPrefix("late\n") && stopped.stderr.hasSuffix(said + "\n"), stopped.stderr)
    }

    func testCancellingTheCallerStopsTheCommand() async throws {
        let mark = FileManager.default.temporaryDirectory.appendingPathComponent("crok-cli-pid-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: mark) }
        let run = Task { try await GrokCLI.run("/bin/sh", arguments: ["-c", "echo $$ > \"$0\"; exec sleep 30", mark.path]) }
        var pid: pid_t?
        for _ in 0..<500 where pid == nil {
            try await Task.sleep(nanoseconds: 10_000_000)
            pid = (try? String(contentsOf: mark, encoding: .utf8)).flatMap { pid_t($0.trimmingCharacters(in: .whitespacesAndNewlines)) }
        }
        let child = try XCTUnwrap(pid)
        let start = Date()
        run.cancel()
        do {
            _ = try await run.value
            XCTFail("a cancelled run has no result")
        } catch {
            XCTAssertTrue(error is CancellationError, "\(error)")
        }
        XCTAssertLessThan(Date().timeIntervalSince(start), 3)
        XCTAssertEqual(kill(child, 0), -1, "the command is gone")

        // A run whose caller had already given up never starts its command.
        let never = Task { () -> GrokCLI.Output in
            withUnsafeCurrentTask { $0?.cancel() }
            return try await GrokCLI.run("/usr/bin/touch", arguments: [mark.path + ".never"])
        }
        do { _ = try await never.value; XCTFail("a cancelled run has no result") } catch { XCTAssertTrue(error is CancellationError, "\(error)") }
        XCTAssertFalse(FileManager.default.fileExists(atPath: mark.path + ".never"))
    }
}
