// Adapted from Freefall (https://github.com/walidboulanouar/freefall)
// Copyright (c) 2026 Freefall contributors
// Licensed under the MIT License.

import Darwin
import Foundation
import Network
import Security

/// Authenticated loopback TCP JSON-RPC server allowing `crok agent stdio` and local TUI sessions
/// to drive Crok Desktop's native ScreenCaptureKit, Accessibility, Overlay, and ConfirmPill engine.
///
/// Security invariants:
/// - Listens strictly on `127.0.0.1` (ephemeral port).
/// - Requires a per-launch 32-byte cryptographically random hex token on every request.
/// - Writes `$CROK_HOME/computer-bridge.json` with POSIX mode `0600` and removes it on stop.
final class ComputerUseBridge: @unchecked Sendable {
    typealias Handler = @MainActor (_ method: String, _ params: [String: Any]) async throws -> [String: Any]

    private let queue = DispatchQueue(label: "dev.chenli.crok.computer.bridge")
    private let stateLock = NSLock()
    private var listener: NWListener?
    private var _port: UInt16 = 0
    private var _token: String = ""
    private var discoveryURL: URL?
    private let handler: Handler

    init(handler: @escaping Handler) {
        self.handler = handler
    }

    var isRunning: Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return _port != 0 && !_token.isEmpty
    }

    var environment: [String: String] {
        stateLock.lock()
        let port = _port
        let token = _token
        stateLock.unlock()
        guard port != 0, !token.isEmpty else { return [:] }
        return [
            "CROK_COMPUTER_BRIDGE_URL": "127.0.0.1:\(port)",
            "CROK_COMPUTER_BRIDGE_TOKEN": token,
        ]
    }

    func start(discoveryPath: URL = GrokPaths.home.appendingPathComponent("computer-bridge.json")) {
        stop()
        let token = Self.randomHexToken(byteCount: 32)
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcp)
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: .any)

        guard let nwListener = try? NWListener(using: params) else {
            DesktopLog.error("computer.bridge.start_failed", ["reason": "NWListener init failed"])
            return
        }

        stateLock.lock()
        listener = nwListener
        _token = token
        discoveryURL = discoveryPath
        stateLock.unlock()

        nwListener.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            switch state {
            case .ready:
                if let p = nwListener.port?.rawValue, p != 0 {
                    self.stateLock.lock()
                    self._port = p
                    self.stateLock.unlock()
                    self.writeDiscoveryFile(path: discoveryPath, port: p, token: token)
                    DesktopLog.info("computer.bridge.ready", ["port": Int(p)])
                }
            case .failed(let error):
                DesktopLog.error("computer.bridge.failed", ["error": String(describing: error)])
                self.stop()
            default:
                break
            }
        }

        nwListener.newConnectionHandler = { [weak self] conn in
            self?.accept(conn)
        }
        nwListener.start(queue: queue)
    }

    func stop() {
        stateLock.lock()
        let oldListener = listener
        let oldDiscovery = discoveryURL
        listener = nil
        _port = 0
        _token = ""
        discoveryURL = nil
        stateLock.unlock()

        oldListener?.cancel()
        if let oldDiscovery {
            try? FileManager.default.removeItem(at: oldDiscovery)
        }
    }

    private func writeDiscoveryFile(path: URL, port: UInt16, token: String) {
        let dir = path.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let payload: [String: Any] = [
            "url": "127.0.0.1:\(port)",
            "token": token,
            "pid": Int(ProcessInfo.processInfo.processIdentifier),
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]) else { return }
        let fd = open(path.path, O_WRONLY | O_CREAT | O_TRUNC, 0o600)
        guard fd >= 0 else { return }
        defer { close(fd) }
        _ = fchmod(fd, 0o600)
        data.withUnsafeBytes { raw in
            if let base = raw.baseAddress {
                _ = Darwin.write(fd, base, raw.count)
            }
        }
    }

    private func accept(_ conn: NWConnection) {
        conn.start(queue: queue)
        receiveLine(from: conn, buffer: Data())
    }

    private func receiveLine(from conn: NWConnection, buffer: Data) {
        // Process already-buffered complete lines before issuing another socket read.
        if let nl = buffer.firstIndex(of: 0x0A) {
            let lineData = Data(buffer.prefix(upTo: nl))
            let remainder = Data(buffer.suffix(from: buffer.index(after: nl)))
            handleFrame(lineData, remainder: remainder, closeAfter: false, on: conn)
            return
        }
        conn.receive(minimumIncompleteLength: 1, maximumLength: 512 * 1024) { [weak self] data, _, isComplete, error in
            guard let self else { conn.cancel(); return }
            var acc = buffer
            if let data { acc.append(data) }
            if let nl = acc.firstIndex(of: 0x0A) {
                let lineData = Data(acc.prefix(upTo: nl))
                let remainder = Data(acc.suffix(from: acc.index(after: nl)))
                self.handleFrame(lineData, remainder: remainder, closeAfter: isComplete && remainder.isEmpty, on: conn)
                return
            }
            if isComplete || error != nil || acc.count > 4 * 1024 * 1024 {
                if !acc.isEmpty && acc.count <= 4 * 1024 * 1024 && error == nil {
                    self.handleFrame(acc, remainder: Data(), closeAfter: true, on: conn)
                } else {
                    conn.cancel()
                }
                return
            }
            self.receiveLine(from: conn, buffer: acc)
        }
    }

    private func handleFrame(_ data: Data, remainder: Data, closeAfter: Bool, on conn: NWConnection) {
        guard let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            sendError(id: NSNull(), message: "invalid JSON request", closeAfter: true, remainder: Data(), on: conn)
            return
        }
        let id = obj["id"] ?? NSNull()
        let provided = obj["token"] as? String ?? ""
        stateLock.lock()
        let expected = _token
        stateLock.unlock()

        guard !expected.isEmpty, Self.constantTimeEqual(provided, expected) else {
            sendError(id: id, message: "unauthorized computer bridge token", closeAfter: true, remainder: Data(), on: conn)
            return
        }
        guard let method = obj["method"] as? String, !method.isEmpty else {
            sendError(id: id, message: "missing method", closeAfter: closeAfter, remainder: remainder, on: conn)
            return
        }
        let params = obj["params"] as? [String: Any] ?? [:]

        Task { @MainActor [weak self] in
            guard let self else { conn.cancel(); return }
            do {
                let result = try await self.handler(method, params)
                self.sendResult(id: id, result: result, closeAfter: closeAfter, remainder: remainder, on: conn)
            } catch {
                self.sendError(id: id, message: error.localizedDescription, closeAfter: closeAfter, remainder: remainder, on: conn)
            }
        }
    }

    private func sendResult(id: Any, result: [String: Any], closeAfter: Bool, remainder: Data, on conn: NWConnection) {
        let envelope: [String: Any] = ["jsonrpc": "2.0", "id": id, "result": result]
        sendJSON(envelope, closeAfter: closeAfter, remainder: remainder, on: conn)
    }

    private func sendError(id: Any, message: String, closeAfter: Bool, remainder: Data, on conn: NWConnection) {
        let envelope: [String: Any] = [
            "jsonrpc": "2.0",
            "id": id,
            "error": ["code": -32000, "message": message],
        ]
        sendJSON(envelope, closeAfter: closeAfter, remainder: remainder, on: conn)
    }

    private func sendJSON(_ obj: [String: Any], closeAfter: Bool, remainder: Data, on conn: NWConnection) {
        guard var bytes = try? JSONSerialization.data(withJSONObject: obj) else {
            conn.cancel()
            return
        }
        bytes.append(0x0A)
        conn.send(content: bytes, completion: .contentProcessed { [weak self] error in
            if closeAfter || error != nil {
                conn.cancel()
            } else {
                self?.receiveLine(from: conn, buffer: remainder)
            }
        })
    }

    private static func randomHexToken(byteCount: Int) -> String {
        var bytes = [UInt8](repeating: 0, count: byteCount)
        _ = SecRandomCopyBytes(kSecRandomDefault, byteCount, &bytes)
        return bytes.map { String(format: "%02x", $0) }.joined()
    }

    static func constantTimeEqual(_ a: String, _ b: String) -> Bool {
        let ab = Array(a.utf8), bb = Array(b.utf8)
        guard ab.count == bb.count else { return false }
        var diff: UInt8 = 0
        for i in 0..<ab.count { diff |= ab[i] ^ bb[i] }
        return diff == 0
    }
}
