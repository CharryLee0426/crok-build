import SwiftUI
import AppKit

// MARK: - Google A2UI v1.0 (+ v0.9 / v0.8 compatibility) & A2A Team Models (macOS Desktop)

/// Type-safe JSON value for A2UI v1.0 data models and component properties.
enum A2UIValue: Codable, Equatable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([A2UIValue])
    case object([String: A2UIValue])

    init(any value: Any?) {
        guard let value else { self = .null; return }
        if value is NSNull { self = .null; return }
        if let n = value as? NSNumber {
            if CFGetTypeID(n) == CFBooleanGetTypeID() {
                self = .bool(n.boolValue)
            } else {
                self = .number(n.doubleValue)
            }
            return
        }
        if let s = value as? String { self = .string(s); return }
        if let arr = value as? [Any] { self = .array(arr.map { A2UIValue(any: $0) }); return }
        if let dict = value as? [String: Any] {
            var mapped: [String: A2UIValue] = [:]
            for (k, v) in dict { mapped[k] = A2UIValue(any: v) }
            self = .object(mapped)
            return
        }
        self = .string(String(describing: value))
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let b = try? container.decode(Bool.self) {
            self = .bool(b)
        } else if let d = try? container.decode(Double.self) {
            self = .number(d)
        } else if let s = try? container.decode(String.self) {
            self = .string(s)
        } else if let a = try? container.decode([A2UIValue].self) {
            self = .array(a)
        } else if let o = try? container.decode([String: A2UIValue].self) {
            self = .object(o)
        } else {
            self = .null
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case .bool(let b): try container.encode(b)
        case .number(let n): try container.encode(n)
        case .string(let s): try container.encode(s)
        case .array(let a): try container.encode(a)
        case .object(let o): try container.encode(o)
        }
    }

    /// Normalize A2UI v0.8/v0.9 property value wrappers (`literalString`, `explicitList`,
    /// `template.dataBinding`, etc.) into canonical v1.0 shapes while preserving data bindings.
    static func normalizeProp(_ value: A2UIValue) -> A2UIValue {
        switch value {
        case .array(let items):
            return .array(items.map(normalizeProp))
        case .object(let map):
            if map.count == 1 {
                if let s = map["literalString"] { return s }
                if let n = map["literalNumber"] { return n }
                if let b = map["literalBoolean"] { return b }
                if let a = map["literalArray"] { return normalizeProp(a) }
                if let list = map["explicitList"], case .array = list { return normalizeProp(list) }
                if case .object(let tpl) = map["template"] {
                    var out: [String: A2UIValue] = [:]
                    if let cid = tpl["componentId"] { out["componentId"] = cid }
                    if let path = tpl["path"] ?? tpl["dataBinding"] { out["path"] = path }
                    return .object(out)
                }
            }
            if case .string(let p) = map["path"],
               map["literalString"] != nil || map["literalNumber"] != nil
                || map["literalBoolean"] != nil || map["literalArray"] != nil {
                return .object(["@path": .string(p)])
            }
            return .object(map.mapValues(normalizeProp))
        default:
            return value
        }
    }

    var toAny: Any {
        switch self {
        case .null: return NSNull()
        case .bool(let b): return b
        case .number(let n): return n
        case .string(let s): return s
        case .array(let a): return a.map(\.toAny)
        case .object(let o): return o.mapValues(\.toAny)
        }
    }

    var stringValue: String {
        switch self {
        case .null: return ""
        case .bool(let b): return b ? "true" : "false"
        case .number(let n):
            if n.isFinite && n.truncatingRemainder(dividingBy: 1) == 0 && abs(n) < Double(Int.max) {
                return String(Int(n))
            }
            return String(n)
        case .string(let s): return s
        case .array(let a): return a.map(\.stringValue).joined(separator: ", ")
        case .object: return ""
        }
    }

    var boolValue: Bool {
        switch self {
        case .null: return false
        case .bool(let b): return b
        case .number(let n): return n != 0
        case .string(let s): return !s.isEmpty && s.lowercased() != "false"
        case .array(let a): return !a.isEmpty
        case .object(let o): return !o.isEmpty
        }
    }

    var doubleValue: Double? {
        switch self {
        case .number(let n): return n
        case .string(let s): return Double(s)
        default: return nil
        }
    }

    var arrayValue: [A2UIValue]? {
        if case .array(let a) = self { return a }
        return nil
    }

    var objectValue: [String: A2UIValue]? {
        if case .object(let o) = self { return o }
        return nil
    }

    /// Extract JSON Pointer from `{"@path": "..."}` (v1.0) or `{"path": "..."}` (v0.9).
    var bindingPath: String? {
        guard case .object(let dict) = self else { return nil }
        if case .string(let p) = dict["@path"] { return p }
        if dict.count == 1, case .string(let p) = dict["path"] { return p }
        return nil
    }
}

struct A2UIComponent: Identifiable, Codable, Equatable, Sendable {
    var id: String
    var component: String
    var props: [String: A2UIValue]
    var checks: [A2UIValue]

    init(id: String, component: String, props: [String: A2UIValue] = [:], checks: [A2UIValue] = []) {
        self.id = id
        self.component = component
        self.props = props
        self.checks = checks
    }

    init?(dict: [String: Any]) {
        guard let id = dict["id"] as? String, !id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        let componentName: String
        var merged: [String: Any]
        if let name = dict["component"] as? String {
            componentName = name
            merged = dict
            merged.removeValue(forKey: "id")
            merged.removeValue(forKey: "component")
        } else if let wrapped = dict["component"] as? [String: Any], wrapped.count == 1, let first = wrapped.first {
            // A2UI v0.8 wrapped shape: {"id": "x", "component": {"Text": {"text": ...}}}
            componentName = first.key
            var inner = (first.value as? [String: Any]) ?? [:]
            for (k, v) in dict where k != "id" && k != "component" && inner[k] == nil {
                inner[k] = v
            }
            merged = inner
        } else {
            return nil
        }
        guard componentName != "Surface" else { return nil }
        self.id = id
        self.component = componentName
        let hasVariant = merged["variant"] != nil
        var props: [String: A2UIValue] = [:]
        var checks: [A2UIValue] = []
        for (k, v) in merged {
            if k == "@checks", let arr = v as? [Any] {
                checks = arr.map { A2UIValue(any: $0) }
                continue
            }
            let targetKey = (k == "usageHint" && !hasVariant) ? "variant" : k
            if ["@catalogId", "@accessibility", "@metadata"].contains(targetKey) {
                props[targetKey] = A2UIValue(any: v)
            } else {
                props[targetKey] = A2UIValue.normalizeProp(A2UIValue(any: v))
            }
        }
        self.props = props
        self.checks = checks
    }
}

struct A2UISurfaceSnapshot: Identifiable, Codable, Equatable, Sendable {
    static let defaultCatalogID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"

    var id: String { surfaceID }
    var surfaceID: String
    var catalogID: String
    var sendDataModel: Bool
    var root: String
    var title: String?
    var components: [A2UIComponent]
    var dataModel: A2UIValue
    var deleted: Bool
    var revision: Int = 1

    init(
        surfaceID: String,
        catalogID: String = A2UISurfaceSnapshot.defaultCatalogID,
        sendDataModel: Bool = true,
        root: String = "root",
        title: String? = nil,
        components: [A2UIComponent] = [],
        dataModel: A2UIValue = .object([:]),
        deleted: Bool = false,
        revision: Int = 1
    ) {
        self.surfaceID = surfaceID
        self.catalogID = catalogID
        self.sendDataModel = sendDataModel
        self.root = root
        self.title = title
        self.components = components
        self.dataModel = dataModel
        self.deleted = deleted
        self.revision = revision
    }

    init?(update: [String: Any]) {
        let snap = (update["snapshot"] as? [String: Any]) ?? update
        if let rawComps = snap["components"] as? [[String: Any]], !rawComps.isEmpty {
            guard let sid = (snap["surfaceId"] as? String)
                    ?? (update["surface_id"] as? String)
                    ?? (update["surfaceId"] as? String),
                  !sid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
            self.surfaceID = sid
            self.catalogID = (snap["catalogId"] as? String)
                ?? (update["catalog_id"] as? String)
                ?? Self.defaultCatalogID
            self.sendDataModel = (snap["sendDataModel"] as? Bool) ?? true
            self.root = (snap["root"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "root"
            self.title = (snap["title"] as? String) ?? (update["title"] as? String)
            self.deleted = (snap["deleted"] as? Bool) ?? (update["deleted"] as? Bool) ?? false
            self.components = rawComps.compactMap { A2UIComponent(dict: $0) }
            self.dataModel = A2UIValue(any: snap["dataModel"] ?? [:])
            return
        }
        // Handle deleted surface or raw wire-envelope fallback (`messages` without pre-materialized `snapshot`).
        if let messages = update["messages"] as? [[String: Any]], !messages.isEmpty,
           let materialized = A2UIMaterializer.materialize(messages, title: update["title"] as? String).last {
            self = materialized
            return
        }
        guard let sid = (snap["surfaceId"] as? String)
                ?? (update["surface_id"] as? String)
                ?? (update["surfaceId"] as? String),
              !sid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        self.surfaceID = sid
        self.catalogID = (snap["catalogId"] as? String)
            ?? (update["catalog_id"] as? String)
            ?? Self.defaultCatalogID
        self.sendDataModel = (snap["sendDataModel"] as? Bool) ?? true
        self.root = (snap["root"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "root"
        self.title = (snap["title"] as? String) ?? (update["title"] as? String)
        self.deleted = (snap["deleted"] as? Bool) ?? (update["deleted"] as? Bool) ?? false
        self.components = ((snap["components"] as? [[String: Any]]) ?? []).compactMap { A2UIComponent(dict: $0) }
        self.dataModel = A2UIValue(any: snap["dataModel"] ?? [:])
    }

    /// Extract materialized A2UI surface snapshots carried inside a `render_a2ui` ACP `tool_call_update` `rawOutput`.
    static func fromRawOutput(_ rawOutput: Any?) -> [A2UISurfaceSnapshot] {
        guard let output = rawOutput as? [String: Any],
              output["type"] as? String == "RenderA2ui",
              output["ok"] as? Bool == true,
              let rawSnapshots = output["snapshots"] as? [[String: Any]] else { return [] }
        return rawSnapshots.compactMap { A2UISurfaceSnapshot(update: $0) }
    }
}

/// Pure A2UI v1.0 / v0.9 / v0.8 envelope materializer for raw wire messages and inline fenced blocks.
enum A2UIMaterializer {
    private struct State {
        var surfaceID: String
        var catalogID: String = A2UISurfaceSnapshot.defaultCatalogID
        var sendDataModel: Bool = true
        var root: String = "root"
        var title: String?
        var componentOrder: [String] = []
        var components: [String: A2UIComponent] = [:]
        var dataModel: A2UIValue = .object([:])
        var deleted: Bool = false

        mutating func upsertComponent(_ comp: A2UIComponent) {
            if components[comp.id] == nil { componentOrder.append(comp.id) }
            components[comp.id] = comp
        }

        func snapshot() -> A2UISurfaceSnapshot {
            let ordered = componentOrder.compactMap { components[$0] }
            return A2UISurfaceSnapshot(
                surfaceID: surfaceID,
                catalogID: catalogID,
                sendDataModel: sendDataModel,
                root: root,
                title: title,
                components: ordered,
                dataModel: dataModel,
                deleted: deleted
            )
        }
    }

    static func materialize(_ messages: [[String: Any]], title: String? = nil) -> [A2UISurfaceSnapshot] {
        var states: [String: State] = [:]
        var order: [String] = []

        func touch(_ sid: String) {
            if !order.contains(sid) { order.append(sid) }
        }

        for msg in messages {
            if let payload = (msg["createSurface"] as? [String: Any]) ?? (msg["beginRendering"] as? [String: Any]),
               let sid = payload["surfaceId"] as? String, !sid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                let prev = states[sid]
                let rawComps = (payload["components"] as? [[String: Any]]) ?? []
                var state = (prev?.deleted == false ? prev : nil) ?? State(surfaceID: sid)
                state.deleted = false
                if let cat = payload["catalogId"] as? String, !cat.isEmpty { state.catalogID = cat }
                if let send = payload["sendDataModel"] as? Bool { state.sendDataModel = send }
                if let root = (payload["root"] as? String) ?? (payload["rootId"] as? String),
                   !root.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    state.root = root.trimmingCharacters(in: .whitespacesAndNewlines)
                }
                if let t = title ?? (payload["title"] as? String), !t.isEmpty { state.title = t }
                if !rawComps.isEmpty {
                    state.componentOrder = []
                    state.components = [:]
                    for raw in rawComps {
                        if let comp = A2UIComponent(dict: raw) { state.upsertComponent(comp) }
                    }
                }
                if let dm = payload["dataModel"] {
                    state.dataModel = A2UIValue(any: dm)
                }
                states[sid] = state
                touch(sid)
            } else if let payload = (msg["updateComponents"] as? [String: Any]) ?? (msg["surfaceUpdate"] as? [String: Any]),
                      let sid = payload["surfaceId"] as? String, !sid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                var state = states[sid] ?? State(surfaceID: sid, title: title)
                state.deleted = false
                if let title, !title.isEmpty { state.title = title }
                for raw in (payload["components"] as? [[String: Any]]) ?? [] {
                    if let comp = A2UIComponent(dict: raw) { state.upsertComponent(comp) }
                }
                states[sid] = state
                touch(sid)
            } else if let payload = (msg["updateDataModel"] as? [String: Any]) ?? (msg["dataModelUpdate"] as? [String: Any]),
                      let sid = payload["surfaceId"] as? String, !sid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                var state = states[sid] ?? State(surfaceID: sid, title: title)
                if let title, !title.isEmpty { state.title = title }
                let path = (payload["path"] as? String) ?? "/"
                let value: A2UIValue
                if let rawVal = payload["value"] {
                    value = A2UIValue(any: rawVal)
                } else if let contents = payload["contents"] as? [[String: Any]] {
                    value = normalizeV08Contents(contents)
                } else {
                    value = .null
                }
                state.dataModel = A2UIPointer.set(state.dataModel, pointer: path, value: value)
                states[sid] = state
                touch(sid)
            } else if let payload = msg["deleteSurface"] as? [String: Any],
                      let sid = payload["surfaceId"] as? String, !sid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                var state = states[sid] ?? State(surfaceID: sid, title: title)
                state.deleted = true
                state.componentOrder = []
                state.components = [:]
                states[sid] = state
                touch(sid)
            }
        }

        return order.compactMap { sid in
            guard let state = states[sid] else { return nil }
            if !state.deleted && !state.components.isEmpty && state.components[state.root] == nil {
                return nil
            }
            return state.snapshot()
        }
    }

    private static func normalizeV08Contents(_ contents: [[String: Any]]) -> A2UIValue {
        var dict: [String: A2UIValue] = [:]
        for entry in contents {
            guard let key = entry["key"] as? String else { continue }
            if let v = entry["valueString"] { dict[key] = A2UIValue(any: v) }
            else if let v = entry["valueNumber"] { dict[key] = A2UIValue(any: v) }
            else if let v = entry["valueBoolean"] { dict[key] = A2UIValue(any: v) }
            else if let nested = entry["valueMap"] as? [[String: Any]] { dict[key] = normalizeV08Contents(nested) }
            else if let v = entry["value"] { dict[key] = A2UIValue.normalizeProp(A2UIValue(any: v)) }
            else { dict[key] = .null }
        }
        return .object(dict)
    }
}

/// Extracts explicit closed ```a2ui (or ```application/a2ui+json) fenced blocks from assistant Markdown
/// so models emitting direct A2UI fences render native interactive cards without any user setup.
enum A2UIMarkdownExtractor {
    private static let fenceRegex: NSRegularExpression? = try? NSRegularExpression(
        pattern: #"```(?:a2ui|application/a2ui\+json)[ \t]*\r?\n([\s\S]*?)\r?\n```"#,
        options: [.caseInsensitive]
    )

    static func extractSurfaces(from markdown: String) -> [A2UISurfaceSnapshot] {
        guard markdown.contains("```"), let regex = fenceRegex else { return [] }
        let ns = markdown as NSString
        let matches = regex.matches(in: markdown, range: NSRange(location: 0, length: ns.length))
        guard !matches.isEmpty else { return [] }
        var envelopes: [[String: Any]] = []
        for match in matches where match.numberOfRanges > 1 {
            let body = ns.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !body.isEmpty else { continue }
            if let data = body.data(using: .utf8),
               let json = try? JSONSerialization.jsonObject(with: data) {
                if let obj = json as? [String: Any] {
                    envelopes.append(obj)
                } else if let arr = json as? [[String: Any]] {
                    envelopes.append(contentsOf: arr)
                }
                continue
            }
            // JSONL fallback (one A2UI envelope object per line, matching A2UI v0.8/v0.9 streaming format).
            for line in body.split(whereSeparator: \.isNewline) {
                let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
                guard trimmed.hasPrefix("{"), let data = trimmed.data(using: .utf8),
                      let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
                envelopes.append(obj)
            }
        }
        return envelopes.isEmpty ? [] : A2UIMaterializer.materialize(envelopes)
    }
}

enum A2UIPointer {
    static func resolve(_ root: A2UIValue, pointer: String, scope: A2UIValue? = nil) -> A2UIValue {
        if pointer.isEmpty || pointer == "/" { return root }
        let isAbsolute = pointer.hasPrefix("/")
        var current = isAbsolute ? root : (scope ?? root)
        let trimmed = isAbsolute ? String(pointer.dropFirst()) : pointer
        if trimmed.isEmpty { return current }
        for rawSeg in trimmed.split(separator: "/", omittingEmptySubsequences: false) {
            let seg = rawSeg.replacingOccurrences(of: "~1", with: "/").replacingOccurrences(of: "~0", with: "~")
            switch current {
            case .object(let dict):
                guard let next = dict[seg] else { return .null }
                current = next
            case .array(let arr):
                guard let idx = Int(seg), idx >= 0, idx < arr.count else { return .null }
                current = arr[idx]
            default:
                return .null
            }
        }
        return current
    }

    static func set(_ root: A2UIValue, pointer: String, value: A2UIValue) -> A2UIValue {
        if pointer.isEmpty || pointer == "/" { return value }
        let trimmed = pointer.hasPrefix("/") ? String(pointer.dropFirst()) : pointer
        let segments = trimmed.split(separator: "/", omittingEmptySubsequences: false).map {
            $0.replacingOccurrences(of: "~1", with: "/").replacingOccurrences(of: "~0", with: "~")
        }
        guard !segments.isEmpty else { return value }
        func update(_ node: A2UIValue, idx: Int) -> A2UIValue {
            if idx == segments.count { return value }
            let key = segments[idx]
            var dict = node.objectValue ?? [:]
            if idx == segments.count - 1, case .null = value {
                dict.removeValue(forKey: key)
            } else {
                dict[key] = update(dict[key] ?? .object([:]), idx: idx + 1)
            }
            return .object(dict)
        }
        return update(root, idx: 0)
    }

    static func resolveDynamic(_ val: A2UIValue?, dataModel: A2UIValue, scope: A2UIValue? = nil) -> A2UIValue {
        guard let val else { return .null }
        if let path = val.bindingPath {
            return resolve(dataModel, pointer: path, scope: scope)
        }
        if case .object(let dict) = val,
           let fn = dict["@call"]?.stringValue ?? dict["call"]?.stringValue,
           !fn.isEmpty {
            let args = dict["args"]?.objectValue ?? [:]
            return evalFunction(fn, args: args, dataModel: dataModel, scope: scope)
        }
        if case .array(let arr) = val {
            return .array(arr.map { resolveDynamic($0, dataModel: dataModel, scope: scope) })
        }
        if case .object(let dict) = val {
            return .object(dict.mapValues { resolveDynamic($0, dataModel: dataModel, scope: scope) })
        }
        return val
    }

    private static func evalFunction(
        _ name: String,
        args: [String: A2UIValue],
        dataModel: A2UIValue,
        scope: A2UIValue?
    ) -> A2UIValue {
        let arg: (String) -> A2UIValue = { resolveDynamic(args[$0], dataModel: dataModel, scope: scope) }
        switch name {
        case "required":
            let v = arg("value")
            switch v {
            case .null: return .bool(false)
            case .string(let s): return .bool(!s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            case .array(let a): return .bool(!a.isEmpty)
            default: return .bool(true)
            }
        case "email":
            let s = arg("value").stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            if s.isEmpty { return .bool(true) }
            let ok = s.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) != nil
            return .bool(ok)
        case "regex":
            let s = arg("value").stringValue
            let pat = arg("pattern").stringValue
            if pat.isEmpty { return .bool(true) }
            return .bool(s.range(of: pat, options: .regularExpression) != nil)
        case "length":
            let v = arg("value")
            let len: Int
            switch v {
            case .string(let s): len = s.count
            case .array(let a): len = a.count
            default: len = 0
            }
            if let minV = arg("min").doubleValue, Double(len) < minV { return .bool(false) }
            if let maxV = arg("max").doubleValue, Double(len) > maxV { return .bool(false) }
            return .bool(true)
        case "numeric":
            guard let num = arg("value").doubleValue else { return .bool(false) }
            if let minV = arg("min").doubleValue, num < minV { return .bool(false) }
            if let maxV = arg("max").doubleValue, num > maxV { return .bool(false) }
            return .bool(true)
        case "not":
            return .bool(!arg("value").boolValue)
        case "and":
            let vals = args["values"]?.arrayValue ?? []
            return .bool(vals.allSatisfy { resolveDynamic($0, dataModel: dataModel, scope: scope).boolValue })
        case "or":
            let vals = args["values"]?.arrayValue ?? []
            return .bool(vals.contains { resolveDynamic($0, dataModel: dataModel, scope: scope).boolValue })
        case "equal":
            return .bool(arg("a") == arg("b"))
        case "formatString":
            let tpl = arg("value").stringValue
            var result = ""
            var i = tpl.startIndex
            while i < tpl.endIndex {
                if tpl[i] == "$", tpl.index(after: i) < tpl.endIndex, tpl[tpl.index(after: i)] == "{" {
                    let start = tpl.index(i, offsetBy: 2)
                    if let end = tpl[start...].firstIndex(of: "}") {
                        let expr = String(tpl[start..<end]).trimmingCharacters(in: .whitespaces)
                        result += resolve(dataModel, pointer: expr, scope: scope).stringValue
                        i = tpl.index(after: end)
                        continue
                    }
                }
                result.append(tpl[i])
                i = tpl.index(after: i)
            }
            return .string(result)
        default:
            return .null
        }
    }

    static func evaluateChecks(_ comp: A2UIComponent, dataModel: A2UIValue, scope: A2UIValue? = nil) -> [String] {
        var errors: [String] = []
        for rule in comp.checks {
            guard case .object(let dict) = rule else { continue }
            let ok = resolveDynamic(dict["condition"], dataModel: dataModel, scope: scope).boolValue
            if !ok {
                errors.append(dict["message"]?.stringValue ?? "Invalid value")
            }
        }
        return errors
    }

    static func isSafeURL(_ raw: String) -> Bool {
        let lower = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !lower.isEmpty else { return false }
        return !lower.hasPrefix("javascript:") && !lower.hasPrefix("vbscript:") && !lower.hasPrefix("data:text/html")
    }
}

// MARK: - Google A2A Agent Team Models (macOS Desktop)

struct A2ATeamMemberState: Identifiable, Equatable, Sendable {
    var id: String
    var name: String
    var role: String
    var transport: String
    var url: String?
    var status: String
    var skills: [String]

    init(dict: [String: Any]) {
        id = (dict["memberId"] as? String) ?? UUID().uuidString
        name = (dict["name"] as? String) ?? "Agent"
        role = (dict["role"] as? String) ?? ""
        transport = (dict["transport"] as? String) ?? "a2a"
        url = dict["url"] as? String
        status = (dict["status"] as? String) ?? "idle"
        skills = (dict["skills"] as? [String]) ?? []
    }
}

struct A2ATeamTaskState: Identifiable, Equatable, Sendable {
    var id: String
    var memberID: String
    var memberName: String
    var state: String
    var summary: String?

    init(dict: [String: Any]) {
        id = (dict["taskId"] as? String) ?? UUID().uuidString
        memberID = (dict["memberId"] as? String) ?? ""
        memberName = (dict["memberName"] as? String) ?? "Agent"
        state = (dict["state"] as? String) ?? "working"
        summary = dict["summary"] as? String
    }
}

struct A2ATeamState: Identifiable, Equatable, Sendable {
    var id: String
    var name: String
    var goal: String
    var members: [A2ATeamMemberState]
    var tasks: [A2ATeamTaskState]
    var disbanded: Bool

    init?(update: [String: Any]) {
        let snap = (update["snapshot"] as? [String: Any]) ?? update
        guard let tid = (snap["teamId"] as? String) ?? (update["team_id"] as? String) else { return nil }
        id = tid
        name = (snap["name"] as? String) ?? (update["name"] as? String) ?? "A2A Team"
        goal = (snap["goal"] as? String) ?? (update["goal"] as? String) ?? ""
        disbanded = (snap["disbanded"] as? Bool) ?? (update["disbanded"] as? Bool) ?? false
        members = ((snap["members"] as? [[String: Any]]) ?? []).map { A2ATeamMemberState(dict: $0) }
        tasks = ((snap["tasks"] as? [[String: Any]]) ?? []).map { A2ATeamTaskState(dict: $0) }
    }
}

// MARK: - Wrapping Flow Layout for A2UI ChoicePicker Chips

private struct A2UIFlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var rowWidth: CGFloat = 0
        var rowHeight: CGFloat = 0
        var totalHeight: CGFloat = 0
        var widest: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if rowWidth > 0 && rowWidth + spacing + size.width > maxWidth {
                totalHeight += rowHeight + spacing
                widest = max(widest, rowWidth)
                rowWidth = size.width
                rowHeight = size.height
            } else {
                rowWidth = rowWidth > 0 ? rowWidth + spacing + size.width : size.width
                rowHeight = max(rowHeight, size.height)
            }
        }
        totalHeight += rowHeight
        widest = max(widest, rowWidth)
        return CGSize(width: min(widest, maxWidth), height: totalHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        var y = bounds.minY
        var rowHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > bounds.minX && x + size.width > bounds.maxX {
                x = bounds.minX
                y += rowHeight + spacing
                rowHeight = 0
            }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}

// MARK: - Native macOS SwiftUI A2UI Surface Renderer

struct A2UISurfaceCardView: View {
    let surface: A2UISurfaceSnapshot
    /// Inline transcript cards lay out at their natural full height (`scrollable == false`);
    /// standalone pinned cards can enable bounded scrolling (`scrollable == true`).
    var scrollable: Bool = false
    var onHeightChange: (() -> Void)? = nil
    let onAction: (_ surfaceID: String, _ name: String, _ sourceComponentID: String, _ context: [String: Any], _ dataModel: Any?) -> Void
    let onDismiss: (() -> Void)?

    @State private var dataModel: A2UIValue
    @State private var isExpanded = true
    @State private var showValidation = false
    @State private var lastAction: String?
    @State private var measuredHeight: CGFloat = 0
    @State private var contentHeight: CGFloat = 0

    static let maxScrollHeight: CGFloat = 380

    init(
        surface: A2UISurfaceSnapshot,
        scrollable: Bool = false,
        onHeightChange: (() -> Void)? = nil,
        onAction: @escaping (_ surfaceID: String, _ name: String, _ sourceComponentID: String, _ context: [String: Any], _ dataModel: Any?) -> Void,
        onDismiss: (() -> Void)? = nil
    ) {
        self.surface = surface
        self.scrollable = scrollable
        self.onHeightChange = onHeightChange
        self.onAction = onAction
        self.onDismiss = onDismiss
        _dataModel = State(initialValue: surface.dataModel)
    }

    private var componentMap: [String: A2UIComponent] {
        Dictionary(surface.components.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
    }

    var body: some View {
        Group {
            if surface.deleted {
                deletedBanner
            } else {
                activeCard
            }
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height in
            guard height > 0 else { return }
            if abs(height - measuredHeight) > 0.5 {
                let hadHeight = measuredHeight > 0
                measuredHeight = height
                if hadHeight { onHeightChange?() }
            }
        }
        .onChange(of: surface.revision) { _, _ in
            dataModel = surface.dataModel
        }
        .onChange(of: surface.dataModel) { _, next in
            dataModel = next
        }
    }

    private var deletedBanner: some View {
        HStack(spacing: 8) {
            Image(systemName: "rectangle.stack.badge.minus")
                .font(.system(size: 12))
                .foregroundStyle(Theme.muted)
            Text(surface.title ?? surface.surfaceID)
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(Theme.muted)
            Text("· Closed")
                .font(.system(size: 12))
                .foregroundStyle(Theme.muted.opacity(0.8))
            Spacer()
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .background(Theme.sidebar.opacity(0.75), in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.line.opacity(0.45), lineWidth: 0.75))
    }

    private var activeCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: "sparkles.rectangle.stack")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Theme.accent)
                Text(surface.title ?? surface.surfaceID)
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                Text("A2UI")
                    .font(.system(size: 10, weight: .semibold))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Theme.accent.opacity(0.14), in: Capsule())
                    .foregroundStyle(Theme.accent)
                Spacer(minLength: 8)
                if let lastAction {
                    HStack(spacing: 4) {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 10))
                            .foregroundStyle(Theme.green)
                        Text(lastAction)
                            .font(.system(size: 11))
                            .foregroundStyle(Theme.muted)
                    }
                }
                Button {
                    isExpanded.toggle()
                } label: {
                    Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(Theme.muted)
                        .frame(width: 22, height: 22)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help(isExpanded ? "Collapse card" : "Expand card")
                if let onDismiss {
                    Button(action: onDismiss) {
                        Image(systemName: "xmark")
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(Theme.muted)
                            .frame(width: 22, height: 22)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .help("Dismiss card")
                }
            }

            if isExpanded {
                Divider().overlay(Theme.line.opacity(0.55))
                if scrollable {
                    ScrollView {
                        surfaceContent
                            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { contentHeight = $0 }
                    }
                    .frame(height: contentHeight > 0 ? min(contentHeight, Self.maxScrollHeight) : Self.maxScrollHeight)
                } else {
                    surfaceContent
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Theme.line.opacity(0.65), lineWidth: 1))
        .layoutPriority(1)
    }

    private var surfaceContent: some View {
        A2UINodeView(
            id: surface.root,
            map: componentMap,
            dataModel: $dataModel,
            showValidation: showValidation,
            scope: nil,
            depth: 0,
            dispatchAction: handleAction
        )
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func handleAction(sourceID: String, actionVal: A2UIValue?, scope: A2UIValue?) {
        // Local functionCall actions (e.g. openUrl) execute immediately without a model turn.
        if case .object(let dict) = actionVal {
            let fnObj = dict["functionCall"]?.objectValue ?? (dict["call"] != nil || dict["@call"] != nil ? dict : nil)
            if let fnObj, let callName = fnObj["call"]?.stringValue ?? fnObj["@call"]?.stringValue, callName == "openUrl" {
                let args = fnObj["args"]?.objectValue ?? [:]
                let rawURL = A2UIPointer.resolveDynamic(args["url"], dataModel: dataModel, scope: scope).stringValue
                if A2UIPointer.isSafeURL(rawURL), let url = URL(string: rawURL) {
                    NSWorkspace.shared.open(url)
                    lastAction = "Opened link"
                }
                return
            }
        }
        showValidation = true
        for comp in surface.components {
            if !A2UIPointer.evaluateChecks(comp, dataModel: dataModel, scope: scope).isEmpty {
                return
            }
        }
        var name = "click"
        var rawContext: A2UIValue = .object([:])
        if case .object(let dict) = actionVal {
            let ev = dict["event"]?.objectValue ?? dict
            if let n = ev["name"]?.stringValue, !n.isEmpty { name = n }
            if let ctx = ev["context"] { rawContext = ctx }
        }
        let resolved = A2UIPointer.resolveDynamic(rawContext, dataModel: dataModel, scope: scope)
        let contextDict = (resolved.toAny as? [String: Any]) ?? [:]
        lastAction = name
        onAction(surface.surfaceID, name, sourceID, contextDict, surface.sendDataModel ? dataModel.toAny : nil)
    }
}

private struct A2UINodeView: View {
    let id: String
    let map: [String: A2UIComponent]
    @Binding var dataModel: A2UIValue
    let showValidation: Bool
    let scope: A2UIValue?
    let depth: Int
    let dispatchAction: (_ sourceID: String, _ action: A2UIValue?, _ scope: A2UIValue?) -> Void

    @State private var selectedTab = 0
    @State private var modalOpen = false

    var body: some View {
        if depth > 24 {
            EmptyView()
        } else if let comp = map[id] {
            renderComponent(comp)
        }
    }

    @ViewBuilder
    private func renderComponent(_ comp: A2UIComponent) -> some View {
        switch comp.component {
        case "Column":
            columnView(comp)
        case "Row":
            rowView(comp)
        case "List":
            listView(comp)
        case "Card":
            cardView(comp)
        case "Divider":
            dividerView(comp)
        case "Text":
            textView(comp)
        case "Icon":
            iconView(comp)
        case "Image":
            imageView(comp)
        case "Video":
            mediaLinkView(comp, symbol: "play.rectangle.fill", fallbackLabel: "Video")
        case "AudioPlayer":
            mediaLinkView(comp, symbol: "waveform", fallbackLabel: "Audio")
        case "Button":
            buttonView(comp)
        case "TextField":
            textFieldView(comp)
        case "CheckBox":
            checkBoxView(comp)
        case "ChoicePicker":
            choicePickerView(comp)
        case "Slider":
            sliderView(comp)
        case "DateTimeInput":
            dateTimeInputView(comp)
        case "Tabs":
            tabsView(comp)
        case "Modal":
            modalView(comp)
        default:
            EmptyView()
        }
    }

    // MARK: Component Views

    private func validationErrors(for comp: A2UIComponent) -> [String] {
        showValidation ? A2UIPointer.evaluateChecks(comp, dataModel: dataModel, scope: scope) : []
    }

    private func columnView(_ comp: A2UIComponent) -> some View {
        let alignStr = comp.props["align"]?.stringValue ?? "start"
        let align: HorizontalAlignment = alignStr == "center" ? .center : (alignStr == "end" ? .trailing : .leading)
        return VStack(alignment: align, spacing: 10) {
            renderChildren(comp.props["children"])
        }
        .frame(maxWidth: .infinity, alignment: align == .center ? .center : (align == .trailing ? .trailing : .leading))
    }

    private func rowView(_ comp: A2UIComponent) -> some View {
        let alignStr = comp.props["align"]?.stringValue ?? "center"
        let align: VerticalAlignment = alignStr == "start" ? .top : (alignStr == "end" ? .bottom : .center)
        let justify = comp.props["justify"]?.stringValue ?? "start"
        let items = resolvedChildDescriptors(comp.props["children"])
        return HStack(alignment: align, spacing: 10) {
            if justify == "center" || justify == "end" || justify == "spaceAround" { Spacer(minLength: 0) }
            ForEach(Array(items.enumerated()), id: \.offset) { idx, item in
                childView(item.componentID, childScope: item.scope)
                if idx < items.count - 1 && (justify == "spaceBetween" || justify == "spaceAround") {
                    Spacer(minLength: 6)
                }
            }
            if justify == "center" || justify == "spaceAround" { Spacer(minLength: 0) }
        }
        .frame(maxWidth: .infinity, alignment: justify == "end" ? .trailing : (justify == "center" ? .center : .leading))
    }

    private func listView(_ comp: A2UIComponent) -> some View {
        let isHorizontal = comp.props["direction"]?.stringValue == "horizontal"
        return Group {
            if isHorizontal {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .top, spacing: 10) {
                        renderChildren(comp.props["children"])
                    }
                    .padding(.vertical, 2)
                }
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    renderChildren(comp.props["children"])
                }
            }
        }
    }

    private func cardView(_ comp: A2UIComponent) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let cid = comp.props["child"]?.stringValue, !cid.isEmpty {
                childView(cid)
            } else {
                renderChildren(comp.props["children"])
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.sidebar.opacity(0.65), in: RoundedRectangle(cornerRadius: 11))
        .overlay(RoundedRectangle(cornerRadius: 11).stroke(Theme.line.opacity(0.5), lineWidth: 1))
    }

    private func dividerView(_ comp: A2UIComponent) -> some View {
        let vertical = comp.props["axis"]?.stringValue == "vertical"
        return Group {
            if vertical {
                Rectangle()
                    .fill(Theme.line.opacity(0.6))
                    .frame(width: 1)
                    .frame(minHeight: 16)
            } else {
                Divider().overlay(Theme.line.opacity(0.55))
            }
        }
    }

    private func textView(_ comp: A2UIComponent) -> some View {
        let raw = A2UIPointer.resolveDynamic(comp.props["text"], dataModel: dataModel, scope: scope).stringValue
        let variant = comp.props["variant"]?.stringValue ?? "body"
        let display: Text
        if let attr = try? AttributedString(markdown: raw, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)) {
            display = Text(attr)
        } else {
            display = Text(raw)
        }
        let font: Font
        let color: Color
        switch variant {
        case "h1":
            font = .system(size: 19, weight: .bold)
            color = Theme.ink
        case "h2":
            font = .system(size: 16, weight: .semibold)
            color = Theme.ink
        case "h3":
            font = .system(size: 14.5, weight: .semibold)
            color = Theme.ink
        case "h4", "h5":
            font = .system(size: 13.5, weight: .semibold)
            color = Theme.ink
        case "caption":
            font = .system(size: 12)
            color = Theme.muted
        default:
            font = .system(size: 13.5)
            color = Theme.ink
        }
        return display
            .font(font)
            .foregroundStyle(color)
            .fixedSize(horizontal: false, vertical: true)
            .textSelection(.enabled)
    }

    private func iconView(_ comp: A2UIComponent) -> some View {
        let name = A2UIPointer.resolveDynamic(comp.props["name"], dataModel: dataModel, scope: scope).stringValue
        return Image(systemName: sfSymbol(for: name))
            .font(.system(size: 14, weight: .medium))
            .foregroundStyle(Theme.muted)
    }

    private func imageView(_ comp: A2UIComponent) -> some View {
        let urlStr = A2UIPointer.resolveDynamic(comp.props["url"], dataModel: dataModel, scope: scope).stringValue
        let alt = A2UIPointer.resolveDynamic(comp.props["alt"], dataModel: dataModel, scope: scope).stringValue
        let fit = comp.props["fit"]?.stringValue ?? "contain"
        return Group {
            if A2UIPointer.isSafeURL(urlStr), let url = URL(string: urlStr) {
                // A new address is a new image: what the reader asked of the last one does not carry over.
                A2UIImageView(url: url, alt: alt, cover: fit == "cover").id(url)
            }
        }
    }

    private func mediaLinkView(_ comp: A2UIComponent, symbol: String, fallbackLabel: String) -> some View {
        let urlStr = A2UIPointer.resolveDynamic(comp.props["url"], dataModel: dataModel, scope: scope).stringValue
        let desc = A2UIPointer.resolveDynamic(comp.props["description"] ?? comp.props["title"], dataModel: dataModel, scope: scope).stringValue
        return Group {
            if A2UIPointer.isSafeURL(urlStr), let url = URL(string: urlStr) {
                HStack(spacing: 10) {
                    Image(systemName: symbol)
                        .font(.system(size: 16))
                        .foregroundStyle(Theme.accent)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(desc.isEmpty ? fallbackLabel : desc)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Theme.ink)
                        Text(url.host ?? urlStr)
                            .font(.system(size: 11))
                            .foregroundStyle(Theme.muted)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    Button("Open") { NSWorkspace.shared.open(url) }
                        .buttonStyle(SubtleButtonStyle())
                        .font(.system(size: 12, weight: .medium))
                }
                .padding(10)
                .background(Theme.sidebar.opacity(0.6), in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.line.opacity(0.5), lineWidth: 0.75))
            }
        }
    }

    private func buttonView(_ comp: A2UIComponent) -> some View {
        let variant = comp.props["variant"]?.stringValue ?? "secondary"
        let labelText = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
        let childID = comp.props["child"]?.stringValue
        return Group {
            if variant == "primary" {
                Button {
                    dispatchAction(comp.id, comp.props["action"], scope)
                } label: {
                    buttonLabel(childID: childID, fallback: labelText)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(Color.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Theme.accent, in: RoundedRectangle(cornerRadius: 9))
                }
                .buttonStyle(.plain)
            } else if variant == "borderless" {
                Button {
                    dispatchAction(comp.id, comp.props["action"], scope)
                } label: {
                    buttonLabel(childID: childID, fallback: labelText)
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(Theme.accent)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.plain)
            } else {
                Button {
                    dispatchAction(comp.id, comp.props["action"], scope)
                } label: {
                    buttonLabel(childID: childID, fallback: labelText)
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(Theme.ink)
                }
                .buttonStyle(SubtleButtonStyle())
            }
        }
    }

    @ViewBuilder
    private func buttonLabel(childID: String?, fallback: String) -> some View {
        if let cid = childID, !cid.isEmpty {
            childView(cid)
        } else {
            Text(fallback.isEmpty ? "Action" : fallback)
        }
    }

    private func textFieldView(_ comp: A2UIComponent) -> some View {
        let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
        let placeholder = A2UIPointer.resolveDynamic(comp.props["placeholder"], dataModel: dataModel, scope: scope).stringValue
        let variant = comp.props["variant"]?.stringValue ?? "shortText"
        let path = comp.props["value"]?.bindingPath ?? comp.props["text"]?.bindingPath
        let errors = validationErrors(for: comp)
        let binding = Binding<String>(
            get: { A2UIPointer.resolveDynamic(comp.props["value"] ?? comp.props["text"], dataModel: dataModel, scope: scope).stringValue },
            set: { next in
                guard let path else { return }
                let val: A2UIValue = (variant == "number" ? Double(next).map { .number($0) } : nil) ?? .string(next)
                dataModel = A2UIPointer.set(dataModel, pointer: path, value: val)
            }
        )
        return VStack(alignment: .leading, spacing: 5) {
            if !label.isEmpty {
                Text(label).font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.muted)
            }
            if variant == "obscured" {
                SecureField(placeholder.isEmpty ? label : placeholder, text: binding)
                    .textFieldStyle(.roundedBorder)
            } else if variant == "longText" {
                TextEditor(text: binding)
                    .font(.system(size: 13))
                    .frame(minHeight: 72, maxHeight: 130)
                    .padding(4)
                    .background(Theme.input, in: RoundedRectangle(cornerRadius: 7))
                    .overlay(RoundedRectangle(cornerRadius: 7).stroke(Theme.line.opacity(0.7), lineWidth: 1))
            } else {
                TextField(placeholder.isEmpty ? label : placeholder, text: binding)
                    .textFieldStyle(.roundedBorder)
            }
            ForEach(errors, id: \.self) { err in
                Text(err).font(.caption).foregroundStyle(Theme.red)
            }
        }
    }

    private func checkBoxView(_ comp: A2UIComponent) -> some View {
        let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
        let path = comp.props["value"]?.bindingPath
        let errors = validationErrors(for: comp)
        let binding = Binding<Bool>(
            get: { A2UIPointer.resolveDynamic(comp.props["value"], dataModel: dataModel, scope: scope).boolValue },
            set: { next in
                if let path { dataModel = A2UIPointer.set(dataModel, pointer: path, value: .bool(next)) }
            }
        )
        return VStack(alignment: .leading, spacing: 4) {
            Toggle(label, isOn: binding).toggleStyle(.checkbox)
            ForEach(errors, id: \.self) { err in
                Text(err).font(.caption).foregroundStyle(Theme.red)
            }
        }
    }

    private func choicePickerView(_ comp: A2UIComponent) -> some View {
        let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
        let multi = comp.props["variant"]?.stringValue == "multipleSelection"
        let displayStyle = comp.props["displayStyle"]?.stringValue ?? "chips"
        let path = comp.props["value"]?.bindingPath
        let currentRaw = A2UIPointer.resolveDynamic(comp.props["value"], dataModel: dataModel, scope: scope)
        let selected: [String] = currentRaw.arrayValue?.map(\.stringValue)
            ?? (currentRaw.stringValue.isEmpty ? [] : [currentRaw.stringValue])
        let options = comp.props["options"]?.arrayValue ?? []
        let errors = validationErrors(for: comp)

        func toggle(_ optVal: String) {
            guard let path else { return }
            let isSelected = selected.contains(optVal)
            if multi {
                let next = isSelected ? selected.filter { $0 != optVal } : (selected + [optVal])
                dataModel = A2UIPointer.set(dataModel, pointer: path, value: .array(next.map { .string($0) }))
            } else {
                let nextVal: A2UIValue = currentRaw.arrayValue != nil ? .array([.string(optVal)]) : .string(optVal)
                dataModel = A2UIPointer.set(dataModel, pointer: path, value: nextVal)
            }
        }

        return VStack(alignment: .leading, spacing: 6) {
            if !label.isEmpty {
                Text(label).font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.muted)
            }
            if displayStyle == "checkbox" {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(options.enumerated()), id: \.offset) { idx, opt in
                        let optVal = opt.objectValue?["value"]?.stringValue ?? "\(idx)"
                        let optLabel = A2UIPointer.resolveDynamic(opt.objectValue?["label"], dataModel: dataModel, scope: scope).stringValue
                        let isSelected = selected.contains(optVal)
                        let symbol = multi
                            ? (isSelected ? "checkmark.square.fill" : "square")
                            : (isSelected ? "checkmark.circle.fill" : "circle")
                        Button { toggle(optVal) } label: {
                            HStack(spacing: 8) {
                                Image(systemName: symbol)
                                    .foregroundStyle(isSelected ? Theme.accent : Theme.muted)
                                    .font(.system(size: 13))
                                Text(optLabel.isEmpty ? optVal : optLabel)
                                    .font(.system(size: 13))
                                    .foregroundStyle(Theme.ink)
                                Spacer(minLength: 0)
                            }
                            .padding(.vertical, 5)
                            .padding(.horizontal, 8)
                            .background(isSelected ? Theme.accent.opacity(0.10) : Color.clear, in: RoundedRectangle(cornerRadius: 7))
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            } else {
                A2UIFlowLayout(spacing: 6) {
                    ForEach(Array(options.enumerated()), id: \.offset) { idx, opt in
                        let optVal = opt.objectValue?["value"]?.stringValue ?? "\(idx)"
                        let optLabel = A2UIPointer.resolveDynamic(opt.objectValue?["label"], dataModel: dataModel, scope: scope).stringValue
                        let isSelected = selected.contains(optVal)
                        Button { toggle(optVal) } label: {
                            Text(optLabel.isEmpty ? optVal : optLabel)
                                .font(.system(size: 12.5, weight: isSelected ? .semibold : .regular))
                                .foregroundStyle(isSelected ? Color.white : Theme.ink)
                                .padding(.horizontal, 11)
                                .padding(.vertical, 6)
                                .background(
                                    isSelected ? Theme.accent : Theme.sidebar,
                                    in: RoundedRectangle(cornerRadius: 8)
                                )
                                .overlay(
                                    RoundedRectangle(cornerRadius: 8)
                                        .stroke(isSelected ? Theme.accent : Theme.line.opacity(0.65), lineWidth: 0.75)
                                )
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            ForEach(errors, id: \.self) { err in
                Text(err).font(.caption).foregroundStyle(Theme.red)
            }
        }
    }

    private func sliderView(_ comp: A2UIComponent) -> some View {
        let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
        let minVal = comp.props["min"]?.doubleValue ?? 0
        let maxVal = max(minVal + 1, comp.props["max"]?.doubleValue ?? 100)
        let stepVal = comp.props["step"]?.doubleValue
        let path = comp.props["value"]?.bindingPath
        let binding = Binding<Double>(
            get: {
                let raw = A2UIPointer.resolveDynamic(comp.props["value"], dataModel: dataModel, scope: scope).doubleValue ?? minVal
                return min(max(raw, minVal), maxVal)
            },
            set: { next in
                if let path { dataModel = A2UIPointer.set(dataModel, pointer: path, value: .number(next)) }
            }
        )
        let formatted: String = {
            let v = binding.wrappedValue
            return v.truncatingRemainder(dividingBy: 1) == 0 ? String(format: "%.0f", v) : String(format: "%.2f", v)
        }()
        return VStack(alignment: .leading, spacing: 4) {
            HStack {
                if !label.isEmpty { Text(label).font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.muted) }
                Spacer()
                Text(formatted).font(.system(size: 12, weight: .medium)).monospacedDigit().foregroundStyle(Theme.ink)
            }
            if let stepVal, stepVal > 0 {
                Slider(value: binding, in: minVal...maxVal, step: stepVal)
            } else {
                Slider(value: binding, in: minVal...maxVal)
            }
        }
    }

    private func dateTimeInputView(_ comp: A2UIComponent) -> some View {
        let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
        let enableDate = comp.props["enableDate"]?.boolValue ?? true
        let enableTime = comp.props["enableTime"]?.boolValue ?? false
        let path = comp.props["value"]?.bindingPath
        let components: DatePicker.Components = (enableDate && enableTime) ? [.date, .hourAndMinute]
            : (enableTime ? [.hourAndMinute] : [.date])
        let binding = Binding<Date>(
            get: {
                let s = A2UIPointer.resolveDynamic(comp.props["value"], dataModel: dataModel, scope: scope).stringValue
                return ISO8601DateFormatter().date(from: s) ?? Date()
            },
            set: { next in
                if let path {
                    let iso = ISO8601DateFormatter().string(from: next)
                    dataModel = A2UIPointer.set(dataModel, pointer: path, value: .string(iso))
                }
            }
        )
        return DatePicker(label.isEmpty ? "Date" : label, selection: binding, displayedComponents: components)
    }

    private func tabsView(_ comp: A2UIComponent) -> some View {
        let tabs = comp.props["tabs"]?.arrayValue ?? []
        return Group {
            if !tabs.isEmpty {
                let idx = min(selectedTab, tabs.count - 1)
                VStack(alignment: .leading, spacing: 10) {
                    A2UIFlowLayout(spacing: 6) {
                        ForEach(Array(tabs.enumerated()), id: \.offset) { i, tab in
                            let t = A2UIPointer.resolveDynamic(tab.objectValue?["title"], dataModel: dataModel, scope: scope).stringValue
                            let active = i == idx
                            Button { selectedTab = i } label: {
                                Text(t.isEmpty ? "Tab \(i + 1)" : t)
                                    .font(.system(size: 12.5, weight: active ? .semibold : .regular))
                                    .foregroundStyle(active ? Color.white : Theme.ink)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .background(active ? Theme.accent : Theme.sidebar, in: RoundedRectangle(cornerRadius: 7))
                                    .overlay(RoundedRectangle(cornerRadius: 7).stroke(active ? Theme.accent : Theme.line.opacity(0.6), lineWidth: 0.75))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    if let cid = tabs[idx].objectValue?["child"]?.stringValue, !cid.isEmpty {
                        childView(cid)
                    }
                }
            }
        }
    }

    private func modalView(_ comp: A2UIComponent) -> some View {
        Button { modalOpen = true } label: {
            if let tid = comp.props["trigger"]?.stringValue, !tid.isEmpty {
                childView(tid)
            } else {
                Text("Open").font(.system(size: 13, weight: .medium))
            }
        }
        .buttonStyle(SubtleButtonStyle())
        .sheet(isPresented: $modalOpen) {
            VStack(alignment: .leading, spacing: 12) {
                if let cid = comp.props["content"]?.stringValue, !cid.isEmpty {
                    childView(cid)
                }
                HStack { Spacer(); Button("Close") { modalOpen = false }.buttonStyle(SubtleButtonStyle()) }
            }
            .padding(20)
            .frame(minWidth: 380)
        }
    }

    // MARK: Children & Icons

    private struct ChildDescriptor {
        let componentID: String
        let scope: A2UIValue?
    }

    private func resolvedChildDescriptors(_ prop: A2UIValue?) -> [ChildDescriptor] {
        if let arr = prop?.arrayValue {
            return arr.map { ChildDescriptor(componentID: $0.stringValue, scope: nil) }
        }
        if let tpl = prop?.objectValue,
           let tplID = tpl["componentId"]?.stringValue,
           !tplID.isEmpty,
           let listPath = tpl["path"]?.bindingPath ?? tpl["path"]?.stringValue,
           !listPath.isEmpty,
           let list = A2UIPointer.resolve(dataModel, pointer: listPath, scope: scope).arrayValue {
            return list.map { ChildDescriptor(componentID: tplID, scope: $0) }
        }
        return []
    }

    private func childView(_ cid: String, childScope: A2UIValue? = nil) -> AnyView {
        AnyView(
            A2UINodeView(
                id: cid,
                map: map,
                dataModel: $dataModel,
                showValidation: showValidation,
                scope: childScope ?? scope,
                depth: depth + 1,
                dispatchAction: dispatchAction
            )
        )
    }

    private func renderChildren(_ prop: A2UIValue?) -> some View {
        let items = resolvedChildDescriptors(prop)
        return ForEach(Array(items.enumerated()), id: \.offset) { _, item in
            childView(item.componentID, childScope: item.scope)
        }
    }

    private func sfSymbol(for name: String) -> String {
        switch name.lowercased() {
        case "mail", "email": return "envelope"
        case "check", "checkmark", "done": return "checkmark.circle.fill"
        case "close", "cancel": return "xmark"
        case "warning", "alert": return "exclamationmark.triangle.fill"
        case "error": return "xmark.octagon.fill"
        case "info": return "info.circle"
        case "search": return "magnifyingglass"
        case "settings", "gear": return "gearshape"
        case "star", "favorite": return "star.fill"
        case "calendar", "event": return "calendar"
        case "clock", "time", "schedule": return "clock"
        case "send": return "paperplane.fill"
        case "play": return "play.fill"
        case "add", "plus": return "plus"
        case "delete", "trash": return "trash"
        case "edit", "pencil": return "pencil"
        case "link", "open": return "link"
        case "chart", "analytics": return "chart.bar.fill"
        case "code", "terminal": return "chevron.left.forwardslash.chevron.right"
        case "folder": return "folder"
        case "file", "document": return "doc.text"
        case "user", "person": return "person.circle"
        case "lock", "security": return "lock.fill"
        case "bolt", "flash", "deploy": return "bolt.fill"
        default: return "sparkles"
        }
    }
}

/// An A2UI `Image`. The model writes its address, and a page the agent read can have the model
/// write one, so the image is loaded as a reply's is (see `MarkdownImageCache.showsUnasked`): a
/// file on this Mac or bytes written in the card show at once, and an image at a web address
/// waits for the reader to click it, because the request tells its server that the card was read,
/// when, and from which address.
struct A2UIImageView: View {
    let url: URL
    let alt: String
    /// Fills the card's width, cropped, instead of fitting inside it.
    let cover: Bool
    @State private var shown: NSImage? = nil
    @State private var failed = false
    @State private var fetching = false
    /// How many times the reader asked for a web image: a click after a failure tries again.
    @State private var clicks = 0
    @ObservedObject private var language = L10n.state

    private var showsUnasked: Bool { MarkdownImageCache.showsUnasked(url) }
    /// At a web address: read only once the reader asks.
    private var isOnTheWeb: Bool { ["http", "https"].contains(url.scheme?.lowercased() ?? "") }

    var body: some View {
        Group {
            if let shown {
                picture(shown)
            } else if fetching || (showsUnasked && !failed) {
                ProgressView().controlSize(.small).frame(height: 48)
            } else if isOnTheWeb {
                loadButton
            } else {
                // A file that is not there, bytes that are no image, or an address of some other kind.
                Label(alt.isEmpty ? "Image unavailable" : alt, systemImage: "photo")
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.muted)
                    .padding(10)
                    .background(Theme.sidebar.opacity(0.6), in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .accessibilityLabel(alt.isEmpty ? "Image" : alt)
        .task(id: clicks) { await load() }
    }

    @ViewBuilder
    private func picture(_ image: NSImage) -> some View {
        if cover {
            Image(nsImage: image).resizable().scaledToFill()
                .frame(maxWidth: .infinity, maxHeight: 240)
                .clipShape(RoundedRectangle(cornerRadius: 10))
        } else {
            Image(nsImage: image).resizable().scaledToFit()
                .frame(maxHeight: 240)
                .clipShape(RoundedRectangle(cornerRadius: 10))
        }
    }

    /// Stands in for a web image that is not showing, and says where a click would load it from.
    private var loadButton: some View {
        let hint = L10n.t("image_load_hint", "Click to load this image from {host}", ["host": url.host ?? url.absoluteString])
        return Button { clicks += 1 } label: {
            HStack(spacing: 10) {
                Image(systemName: failed ? "photo.badge.exclamationmark" : "photo.badge.arrow.down")
                    .font(.system(size: 16))
                    .foregroundStyle(Theme.accent)
                VStack(alignment: .leading, spacing: 2) {
                    if !alt.isEmpty {
                        Text(alt)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Theme.ink)
                    }
                    Text(hint)
                        .font(.system(size: 11))
                        .foregroundStyle(Theme.muted)
                }
                .lineLimit(2)
                .multilineTextAlignment(.leading)
            }
            .padding(10)
            .background(Theme.sidebar.opacity(0.6), in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.line.opacity(0.5), lineWidth: 0.75))
            .contentShape(RoundedRectangle(cornerRadius: 10))
        }
        .buttonStyle(.plain)
        .help(hint)
        .accessibilityHint(hint)
    }

    private func load() async {
        // An image the reader asked for earlier is kept, and shows again without a request.
        if let kept = MarkdownImageCache.shared.image(for: url) {
            shown = kept
            return
        }
        guard showsUnasked || (isOnTheWeb && clicks > 0) else { return }
        fetching = !showsUnasked
        let image = await MarkdownImageCache.shared.fetch(url)
        fetching = false
        guard !Task.isCancelled else { return }
        shown = image
        failed = image == nil
    }
}
