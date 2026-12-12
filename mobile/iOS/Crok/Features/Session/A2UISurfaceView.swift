import SwiftUI

// MARK: - Google A2UI v1.0 Protocol Models (iOS, Swift 6 Sendable)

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
        case .null: NSNull()
        case .bool(let b): b
        case .number(let n): n
        case .string(let s): s
        case .array(let a): a.map(\.toAny)
        case .object(let o): o.mapValues(\.toAny)
        }
    }

    var jsonString: String? {
        guard JSONSerialization.isValidJSONObject(toAny),
              let data = try? JSONSerialization.data(withJSONObject: toAny) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    var stringValue: String {
        switch self {
        case .null: ""
        case .bool(let b): b ? "true" : "false"
        case .number(let n): n.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(n)) : String(n)
        case .string(let s): s
        case .array(let a): a.map(\.stringValue).joined(separator: ", ")
        case .object: ""
        }
    }

    var boolValue: Bool {
        switch self {
        case .null: false
        case .bool(let b): b
        case .number(let n): n != 0
        case .string(let s): !s.isEmpty && s.lowercased() != "false"
        case .array(let a): !a.isEmpty
        case .object(let o): !o.isEmpty
        }
    }

    var doubleValue: Double? {
        switch self {
        case .number(let n): n
        case .string(let s): Double(s)
        default: nil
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

    var bindingPath: String? {
        guard case .object(let dict) = self else { return nil }
        if case .string(let p) = dict["@path"] { return p }
        if dict.count == 1, case .string(let p) = dict["path"] { return p }
        return nil
    }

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
}

struct A2UIComponent: Identifiable, Equatable, Sendable {
    var id: String
    var component: String
    var props: [String: A2UIValue]
    var checks: [A2UIValue]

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

struct A2UISurfaceSnapshot: Equatable, Sendable {
    var surfaceId: String
    var root: String
    var sendDataModel: Bool
    var title: String?
    var components: [A2UIComponent]
    var dataModel: A2UIValue
    var deleted: Bool

    static func parse(_ raw: String) -> A2UISurfaceSnapshot? {
        guard let data = raw.data(using: .utf8),
              let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let surfaceId = dict["surfaceId"] as? String else { return nil }
        let rawComps = (dict["components"] as? [[String: Any]]) ?? []
        let parsedRoot = (dict["root"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? (dict["rootId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? "root"
        return A2UISurfaceSnapshot(
            surfaceId: surfaceId,
            root: parsedRoot,
            sendDataModel: (dict["sendDataModel"] as? Bool) ?? true,
            title: dict["title"] as? String,
            components: rawComps.compactMap { A2UIComponent(dict: $0) },
            dataModel: A2UIValue(any: dict["dataModel"] ?? [:]),
            deleted: (dict["deleted"] as? Bool) ?? false
        )
    }
}

struct A2UIActionPayload: Sendable {
    var surfaceId: String
    var name: String
    var sourceComponentId: String
    var contextJson: String?
    var dataModelJson: String?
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
            return .bool(s.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) != nil)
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

// MARK: - Native iOS SwiftUI A2UI Surface Renderer

struct A2UISurfaceView: View {
    let raw: String
    let fallbackTitle: String?
    let onAction: (A2UIActionPayload) -> Void

    @Environment(\.openURL) private var openURL
    @State private var dataModel: A2UIValue = .object([:])
    @State private var showValidation = false
    @State private var sentAction: String?

    private var snapshot: A2UISurfaceSnapshot? { A2UISurfaceSnapshot.parse(raw) }

    var body: some View {
        if let snapshot {
            if snapshot.deleted {
                let closedTitle = snapshot.title ?? fallbackTitle ?? ""
                HStack(spacing: 6) {
                    Text("A2UI")
                        .font(.caption2.weight(.semibold))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Theme.accent.opacity(0.15), in: Capsule())
                        .foregroundStyle(Theme.accent)
                    Text(closedTitle.isEmpty ? "UI closed" : "UI closed: \(closedTitle)")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(Theme.agentBubble, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            } else {
                let map = Dictionary(snapshot.components.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
                HStack(alignment: .bottom, spacing: 0) {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(spacing: 6) {
                            Text("A2UI")
                                .font(.caption2.weight(.bold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Theme.accent.opacity(0.16), in: RoundedRectangle(cornerRadius: 5))
                                .foregroundStyle(Theme.accent)
                            if let header = snapshot.title ?? fallbackTitle, !header.isEmpty {
                                Text(header)
                                    .font(.subheadline.weight(.semibold))
                                    .lineLimit(1)
                            }
                            Spacer()
                            if let sentAction {
                                Text("Sent: \(sentAction)")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        Divider()
                        A2UIIOSNodeView(
                            id: snapshot.root,
                            map: map,
                            dataModel: $dataModel,
                            showValidation: showValidation,
                            scope: nil,
                            depth: 0,
                            dispatchAction: { sourceID, actionVal, scope in
                                handleAction(snapshot: snapshot, sourceID: sourceID, actionVal: actionVal, scope: scope)
                            }
                        )
                    }
                    .padding(14)
                    .frame(maxWidth: 440, alignment: .leading)
                    .background(Theme.agentBubble, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    Spacer(minLength: 16)
                }
                .accessibilityIdentifier("a2ui-surface-\(snapshot.surfaceId)")
                .onAppear { dataModel = snapshot.dataModel }
                .onChange(of: raw) { _, newRaw in
                    if let updated = A2UISurfaceSnapshot.parse(newRaw) {
                        dataModel = updated.dataModel
                    }
                }
            }
        }
    }

    private func handleAction(
        snapshot: A2UISurfaceSnapshot,
        sourceID: String,
        actionVal: A2UIValue?,
        scope: A2UIValue?
    ) {
        if case .object(let dict) = actionVal {
            let fnObj = dict["functionCall"]?.objectValue ?? (dict["call"] != nil || dict["@call"] != nil ? dict : nil)
            if let fnObj, let callName = fnObj["call"]?.stringValue ?? fnObj["@call"]?.stringValue, callName == "openUrl" {
                let args = fnObj["args"]?.objectValue ?? [:]
                let rawURL = A2UIPointer.resolveDynamic(args["url"], dataModel: dataModel, scope: scope).stringValue
                if A2UIPointer.isSafeURL(rawURL), let url = URL(string: rawURL) {
                    openURL(url)
                    sentAction = "openUrl"
                }
                return
            }
        }
        showValidation = true
        for comp in snapshot.components {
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
        let resolvedContext = A2UIPointer.resolveDynamic(rawContext, dataModel: dataModel, scope: scope)
        sentAction = name
        onAction(
            A2UIActionPayload(
                surfaceId: snapshot.surfaceId,
                name: name,
                sourceComponentId: sourceID,
                contextJson: resolvedContext.jsonString,
                dataModelJson: snapshot.sendDataModel ? dataModel.jsonString : nil
            )
        )
    }
}

private struct A2UIIOSNodeView: View {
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
            .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        case "Divider":
            Divider()
        case "Text":
            let rawText = A2UIPointer.resolveDynamic(comp.props["text"], dataModel: dataModel, scope: scope).stringValue
            let variant = comp.props["variant"]?.stringValue ?? "body"
            let display: Text = {
                if let attr = try? AttributedString(markdown: rawText, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)) {
                    return Text(attr)
                }
                return Text(rawText)
            }()
            switch variant {
            case "h1": display.font(.title2.bold())
            case "h2": display.font(.title3.weight(.semibold))
            case "h3": display.font(.headline)
            case "h4", "h5": display.font(.subheadline.weight(.semibold))
            case "caption": display.font(.caption).foregroundStyle(.secondary)
            default: display.font(.body)
            }
        case "Icon":
            let name = A2UIPointer.resolveDynamic(comp.props["name"], dataModel: dataModel, scope: scope).stringValue
            Image(systemName: sfSymbol(for: name)).foregroundStyle(.secondary)
        case "Image":
            let urlStr = A2UIPointer.resolveDynamic(comp.props["url"], dataModel: dataModel, scope: scope).stringValue
            if A2UIPointer.isSafeURL(urlStr), let url = URL(string: urlStr) {
                AsyncImage(url: url) { image in
                    image.resizable().scaledToFit().frame(maxHeight: 220).clipShape(RoundedRectangle(cornerRadius: 10))
                } placeholder: {
                    ProgressView()
                }
            }
        case "Button":
            let variant = comp.props["variant"]?.stringValue ?? "secondary"
            let labelText = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
            if variant == "primary" {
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
                .tint(Theme.accent)
            } else {
                Button {
                    dispatchAction(comp.id, comp.props["action"], scope)
                } label: {
                    if let cid = comp.props["child"]?.stringValue {
                        childView(cid)
                    } else {
                        Text(labelText.isEmpty ? "Action" : labelText)
                    }
                }
                .buttonStyle(.bordered)
                .tint(.secondary)
            }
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
                if !label.isEmpty { Text(label).font(.caption).foregroundStyle(.secondary) }
                if variant == "obscured" {
                    SecureField(placeholder.isEmpty ? label : placeholder, text: binding)
                        .textFieldStyle(.roundedBorder)
                } else {
                    TextField(placeholder.isEmpty ? label : placeholder, text: binding, axis: variant == "longText" ? .vertical : .horizontal)
                        .textFieldStyle(.roundedBorder)
                        .lineLimit(variant == "longText" ? 3...6 : 1...1)
                }
                ForEach(errors, id: \.self) { err in
                    Text(err).font(.caption2).foregroundStyle(Theme.danger)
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
            Toggle(label, isOn: binding)
        case "ChoicePicker":
            let label = A2UIPointer.resolveDynamic(comp.props["label"], dataModel: dataModel, scope: scope).stringValue
            let multi = comp.props["variant"]?.stringValue == "multipleSelection"
            let path = comp.props["value"]?.bindingPath
            let currentRaw = A2UIPointer.resolveDynamic(comp.props["value"], dataModel: dataModel, scope: scope)
            let selected: [String] = currentRaw.arrayValue?.map(\.stringValue)
                ?? (currentRaw.stringValue.isEmpty ? [] : [currentRaw.stringValue])
            let options = comp.props["options"]?.arrayValue ?? []
            VStack(alignment: .leading, spacing: 6) {
                if !label.isEmpty { Text(label).font(.caption).foregroundStyle(.secondary) }
                ScrollView(.horizontal, showsIndicators: false) {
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
                            .tint(isSelected ? Theme.accent : .secondary)
                        }
                    }
                }
                ForEach(errors, id: \.self) { err in
                    Text(err).font(.caption2).foregroundStyle(Theme.danger)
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
                    if !label.isEmpty { Text(label).font(.caption).foregroundStyle(.secondary) }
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
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(Array(tabs.enumerated()), id: \.offset) { i, tab in
                                let t = A2UIPointer.resolveDynamic(tab.objectValue?["title"], dataModel: dataModel, scope: scope).stringValue
                                Button(t.isEmpty ? "Tab \(i + 1)" : t) { selectedTab = i }
                                    .buttonStyle(.bordered)
                                    .tint(i == idx ? Theme.accent : .secondary)
                            }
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
                NavigationStack {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 12) {
                            if let cid = comp.props["content"]?.stringValue {
                                childView(cid)
                            }
                        }
                        .padding()
                    }
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Close") { modalOpen = false }
                        }
                    }
                }
            }
        default:
            EmptyView()
        }
    }

    private func childView(_ cid: String, childScope: A2UIValue? = nil) -> AnyView {
        AnyView(
            A2UIIOSNodeView(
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
                  !tplID.isEmpty,
                  let listPath = tpl["path"]?.bindingPath ?? tpl["path"]?.stringValue,
                  !listPath.isEmpty,
                  let list = A2UIPointer.resolve(dataModel, pointer: listPath, scope: scope).arrayValue {
            ForEach(Array(list.enumerated()), id: \.offset) { _, item in
                childView(tplID, childScope: item)
            }
        }
    }

    private func sfSymbol(for name: String) -> String {
        switch name.lowercased() {
        case "mail": "envelope"
        case "check": "checkmark.circle"
        case "close": "xmark"
        case "warning": "exclamationmark.triangle"
        case "info": "info.circle"
        case "search": "magnifyingglass"
        case "settings": "gearshape"
        case "star": "star.fill"
        case "calendar": "calendar"
        case "clock": "clock"
        case "send": "paperplane.fill"
        case "play": "play.fill"
        case "add": "plus"
        case "delete": "trash"
        default: "sparkles"
        }
    }
}
