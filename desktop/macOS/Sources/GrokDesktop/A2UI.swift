import SwiftUI

// MARK: - Google A2UI v1.0 & A2A Team Models (macOS Desktop)

/// Type-safe JSON value for A2UI v1.0 data models and component properties.
enum A2UIValue: Equatable, Sendable {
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
        case .number(let n): return n.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(n)) : String(n)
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

struct A2UIComponent: Identifiable, Equatable, Sendable {
    var id: String
    var component: String
    var props: [String: A2UIValue]
    var checks: [A2UIValue]

    init?(dict: [String: Any]) {
        guard let id = dict["id"] as? String,
              let component = dict["component"] as? String else { return nil }
        self.id = id
        self.component = component
        var props: [String: A2UIValue] = [:]
        var checks: [A2UIValue] = []
        for (k, v) in dict {
            if k == "id" || k == "component" { continue }
            if k == "@checks", let arr = v as? [Any] {
                checks = arr.map { A2UIValue(any: $0) }
                continue
            }
            props[k] = A2UIValue(any: v)
        }
        self.props = props
        self.checks = checks
    }
}

struct A2UISurfaceSnapshot: Identifiable, Equatable, Sendable {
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

    init?(update: [String: Any]) {
        let snap = (update["snapshot"] as? [String: Any]) ?? update
        guard let sid = (snap["surfaceId"] as? String)
                ?? (update["surface_id"] as? String)
                ?? (update["surfaceId"] as? String) else { return nil }
        self.surfaceID = sid
        self.catalogID = (snap["catalogId"] as? String)
            ?? (update["catalog_id"] as? String)
            ?? "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"
        self.sendDataModel = (snap["sendDataModel"] as? Bool) ?? true
        self.root = (snap["root"] as? String) ?? "root"
        self.title = (snap["title"] as? String) ?? (update["title"] as? String)
        self.deleted = (snap["deleted"] as? Bool) ?? (update["deleted"] as? Bool) ?? false
        let rawComps = (snap["components"] as? [[String: Any]]) ?? []
        self.components = rawComps.compactMap { A2UIComponent(dict: $0) }
        self.dataModel = A2UIValue(any: snap["dataModel"] ?? [:])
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
        let segments = trimmed.split(separator: "/").map {
            $0.replacingOccurrences(of: "~1", with: "/").replacingOccurrences(of: "~0", with: "~")
        }
        func update(_ node: A2UIValue, idx: Int) -> A2UIValue {
            if idx == segments.count { return value }
            let key = segments[idx]
            var dict = node.objectValue ?? [:]
            dict[key] = update(dict[key] ?? .object([:]), idx: idx + 1)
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
        case "not":
            return .bool(!arg("value").boolValue)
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

// MARK: - Native macOS SwiftUI A2UI Surface Renderer

struct A2UISurfaceCardView: View {
    let surface: A2UISurfaceSnapshot
    let onAction: (_ surfaceID: String, _ name: String, _ sourceComponentID: String, _ context: [String: Any], _ dataModel: Any?) -> Void
    let onDismiss: () -> Void

    @State private var dataModel: A2UIValue
    @State private var isExpanded = true
    @State private var showValidation = false
    @State private var lastAction: String?

    init(
        surface: A2UISurfaceSnapshot,
        onAction: @escaping (_ surfaceID: String, _ name: String, _ sourceComponentID: String, _ context: [String: Any], _ dataModel: Any?) -> Void,
        onDismiss: @escaping () -> Void
    ) {
        self.surface = surface
        self.onAction = onAction
        self.onDismiss = onDismiss
        _dataModel = State(initialValue: surface.dataModel)
    }

    private var componentMap: [String: A2UIComponent] {
        Dictionary(surface.components.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Text("A2UI")
                    .font(.system(size: 10, weight: .semibold))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Theme.accent.opacity(0.18), in: RoundedRectangle(cornerRadius: 5))
                    .foregroundStyle(Theme.accent)
                Text(surface.title ?? surface.surfaceID)
                    .font(.system(size: 13, weight: .semibold))
                    .lineLimit(1)
                Spacer()
                if let lastAction {
                    Text("Sent: \(lastAction)")
                        .font(.system(size: 11))
                        .foregroundStyle(Theme.muted)
                }
                Button { isExpanded.toggle() } label: {
                    Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(Theme.muted)
                }.buttonStyle(.plain)
                Button(action: onDismiss) {
                    Image(systemName: "xmark")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(Theme.muted)
                }.buttonStyle(.plain)
            }

            if isExpanded {
                Divider().overlay(Theme.line.opacity(0.5))
                ScrollView {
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
                .frame(maxHeight: 340)
            }
        }
        .padding(14)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line.opacity(0.6), lineWidth: 1))
        .onChange(of: surface.revision) { _, _ in
            dataModel = surface.dataModel
        }
    }

    private func handleAction(sourceID: String, actionVal: A2UIValue?, scope: A2UIValue?) {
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
        let errors = showValidation ? A2UIPointer.evaluateChecks(comp, dataModel: dataModel, scope: scope) : []
        switch comp.component {
        case "Column":
            let align: HorizontalAlignment = comp.props["align"]?.stringValue == "center" ? .center
                : comp.props["align"]?.stringValue == "end" ? .trailing : .leading
            VStack(alignment: align, spacing: 8) {
                renderChildren(comp.props["children"])
            }
        case "Row":
            let align: VerticalAlignment = comp.props["align"]?.stringValue == "center" ? .center
                : comp.props["align"]?.stringValue == "end" ? .bottom : .top
            HStack(alignment: align, spacing: 8) {
                renderChildren(comp.props["children"])
            }
        case "List":
            VStack(alignment: .leading, spacing: 6) {
                renderChildren(comp.props["children"])
            }
        case "Card":
            VStack(alignment: .leading, spacing: 8) {
                if let cid = comp.props["child"]?.stringValue {
                    childView(cid)
                } else {
                    renderChildren(comp.props["children"])
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.hover.opacity(0.35), in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.line.opacity(0.45), lineWidth: 1))
        case "Divider":
            Divider()
        case "Text":
            let text = A2UIPointer.resolveDynamic(comp.props["text"], dataModel: dataModel, scope: scope).stringValue
            let variant = comp.props["variant"]?.stringValue ?? "body"
            switch variant {
            case "h1": Text(text).font(.title2.bold())
            case "h2": Text(text).font(.title3.weight(.semibold))
            case "h3": Text(text).font(.headline)
            case "h4", "h5": Text(text).font(.subheadline.weight(.semibold))
            case "caption": Text(text).font(.caption).foregroundStyle(Theme.muted)
            default: Text(text).font(.system(size: 13.5))
            }
        case "Icon":
            let name = A2UIPointer.resolveDynamic(comp.props["name"], dataModel: dataModel, scope: scope).stringValue
            Image(systemName: sfSymbol(for: name)).foregroundStyle(Theme.muted)
        case "Image":
            let urlStr = A2UIPointer.resolveDynamic(comp.props["url"], dataModel: dataModel, scope: scope).stringValue
            if A2UIPointer.isSafeURL(urlStr), let url = URL(string: urlStr) {
                AsyncImage(url: url) { image in
                    image.resizable().scaledToFit().frame(maxHeight: 220).clipShape(RoundedRectangle(cornerRadius: 8))
                } placeholder: {
                    ProgressView().controlSize(.small)
                }
            }
        case "Button":
            let variant = comp.props["variant"]?.stringValue ?? "secondary"
            let labelText = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
            Button {
                dispatchAction(comp.id, comp.props["action"], scope)
            } label: {
                if let cid = comp.props["child"]?.stringValue {
                    childView(cid)
                } else {
                    Text(labelText.isEmpty ? "Action" : labelText)
                }
            }
            .buttonStyle(.borderedProminent)
            .tint(variant == "primary" ? Theme.accent : Theme.hover)
        case "TextField":
            let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
            let placeholder = A2UIPointer.resolveDynamic(comp.props["placeholder"], dataModel: dataModel, scope: scope).stringValue
            let variant = comp.props["variant"]?.stringValue ?? "shortText"
            let path = comp.props["value"]?.bindingPath ?? comp.props["text"]?.bindingPath
            let binding = Binding<String>(
                get: { A2UIPointer.resolveDynamic(comp.props["value"] ?? comp.props["text"], dataModel: dataModel, scope: scope).stringValue },
                set: { next in
                    guard let path else { return }
                    let val: A2UIValue = (variant == "number" ? Double(next).map { .number($0) } : nil) ?? .string(next)
                    dataModel = A2UIPointer.set(dataModel, pointer: path, value: val)
                }
            )
            VStack(alignment: .leading, spacing: 4) {
                if !label.isEmpty { Text(label).font(.caption).foregroundStyle(Theme.muted) }
                if variant == "obscured" {
                    SecureField(placeholder.isEmpty ? label : placeholder, text: binding).textFieldStyle(.roundedBorder)
                } else if variant == "longText" {
                    TextEditor(text: binding)
                        .font(.system(size: 13))
                        .frame(minHeight: 64, maxHeight: 110)
                        .overlay(RoundedRectangle(cornerRadius: 6).stroke(Theme.line.opacity(0.6)))
                } else {
                    TextField(placeholder.isEmpty ? label : placeholder, text: binding).textFieldStyle(.roundedBorder)
                }
                ForEach(errors, id: \.self) { err in
                    Text(err).font(.caption2).foregroundStyle(.red)
                }
            }
        case "CheckBox":
            let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
            let path = comp.props["value"]?.bindingPath
            let binding = Binding<Bool>(
                get: { A2UIPointer.resolveDynamic(comp.props["value"], dataModel: dataModel, scope: scope).boolValue },
                set: { next in
                    if let path { dataModel = A2UIPointer.set(dataModel, pointer: path, value: .bool(next)) }
                }
            )
            Toggle(label, isOn: binding).toggleStyle(.checkbox)
        case "ChoicePicker":
            let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
            let multi = comp.props["variant"]?.stringValue == "multipleSelection"
            let path = comp.props["value"]?.bindingPath
            let currentRaw = A2UIPointer.resolveDynamic(comp.props["value"], dataModel: dataModel, scope: scope)
            let selected: [String] = currentRaw.arrayValue?.map(\.stringValue)
                ?? (currentRaw.stringValue.isEmpty ? [] : [currentRaw.stringValue])
            let options = comp.props["options"]?.arrayValue ?? []
            VStack(alignment: .leading, spacing: 6) {
                if !label.isEmpty { Text(label).font(.caption).foregroundStyle(Theme.muted) }
                HStack(spacing: 6) {
                    ForEach(Array(options.enumerated()), id: \.offset) { idx, opt in
                        let optVal = opt.objectValue?["value"]?.stringValue ?? "\(idx)"
                        let optLabel = A2UIPointer.resolveDynamic(opt.objectValue?["label"], dataModel: dataModel, scope: scope).stringValue
                        let isSelected = selected.contains(optVal)
                        Button(optLabel.isEmpty ? optVal : optLabel) {
                            guard let path else { return }
                            if multi {
                                let next = isSelected ? selected.filter { $0 != optVal } : (selected + [optVal])
                                dataModel = A2UIPointer.set(dataModel, pointer: path, value: .array(next.map { .string($0) }))
                            } else {
                                let nextVal: A2UIValue = currentRaw.arrayValue != nil ? .array([.string(optVal)]) : .string(optVal)
                                dataModel = A2UIPointer.set(dataModel, pointer: path, value: nextVal)
                            }
                        }
                        .buttonStyle(.bordered)
                        .tint(isSelected ? Theme.accent : Theme.muted)
                    }
                }
                ForEach(errors, id: \.self) { err in
                    Text(err).font(.caption2).foregroundStyle(.red)
                }
            }
        case "Slider":
            let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
            let minVal = comp.props["min"]?.doubleValue ?? 0
            let maxVal = max(minVal + 1, comp.props["max"]?.doubleValue ?? 100)
            let path = comp.props["value"]?.bindingPath
            let binding = Binding<Double>(
                get: { A2UIPointer.resolveDynamic(comp.props["value"], dataModel: dataModel, scope: scope).doubleValue ?? minVal },
                set: { next in
                    if let path { dataModel = A2UIPointer.set(dataModel, pointer: path, value: .number(next)) }
                }
            )
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    if !label.isEmpty { Text(label).font(.caption).foregroundStyle(Theme.muted) }
                    Spacer()
                    Text(String(format: "%.0f", binding.wrappedValue)).font(.caption).monospacedDigit()
                }
                Slider(value: binding, in: minVal...maxVal)
            }
        case "DateTimeInput":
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
            DatePicker(label.isEmpty ? "Date" : label, selection: binding, displayedComponents: components)
        case "Tabs":
            let tabs = comp.props["tabs"]?.arrayValue ?? []
            if !tabs.isEmpty {
                let idx = min(selectedTab, tabs.count - 1)
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        ForEach(Array(tabs.enumerated()), id: \.offset) { i, tab in
                            let t = A2UIPointer.resolveDynamic(tab.objectValue?["title"], dataModel: dataModel, scope: scope).stringValue
                            Button(t.isEmpty ? "Tab \(i + 1)" : t) { selectedTab = i }
                                .buttonStyle(.bordered)
                                .tint(i == idx ? Theme.accent : Theme.muted)
                        }
                    }
                    if let cid = tabs[idx].objectValue?["child"]?.stringValue {
                        childView(cid)
                    }
                }
            }
        case "Modal":
            Button { modalOpen = true } label: {
                if let tid = comp.props["trigger"]?.stringValue {
                    childView(tid)
                } else {
                    Text("Open")
                }
            }
            .buttonStyle(.plain)
            .sheet(isPresented: $modalOpen) {
                VStack(alignment: .leading, spacing: 12) {
                    if let cid = comp.props["content"]?.stringValue {
                        childView(cid)
                    }
                    HStack { Spacer(); Button("Close") { modalOpen = false } }
                }
                .padding(20)
                .frame(minWidth: 360)
            }
        default:
            EmptyView()
        }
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

    @ViewBuilder
    private func renderChildren(_ prop: A2UIValue?) -> some View {
        if let arr = prop?.arrayValue {
            ForEach(Array(arr.enumerated()), id: \.offset) { _, item in
                childView(item.stringValue)
            }
        } else if let tpl = prop?.objectValue,
                  let tplID = tpl["componentId"]?.stringValue,
                  let listPath = tpl["path"]?.stringValue ?? tpl["path"]?.bindingPath,
                  let list = A2UIPointer.resolve(dataModel, pointer: listPath, scope: scope).arrayValue {
            ForEach(Array(list.enumerated()), id: \.offset) { _, item in
                childView(tplID, childScope: item)
            }
        }
    }

    private func sfSymbol(for name: String) -> String {
        switch name.lowercased() {
        case "mail": return "envelope"
        case "check": return "checkmark.circle"
        case "close": return "xmark"
        case "warning": return "exclamationmark.triangle"
        case "info": return "info.circle"
        case "search": return "magnifyingglass"
        case "settings": return "gearshape"
        case "star": return "star.fill"
        case "calendar": return "calendar"
        case "clock": return "clock"
        case "send": return "paperplane.fill"
        case "play": return "play.fill"
        case "add": return "plus"
        case "delete": return "trash"
        default: return "sparkles"
        }
    }
}
