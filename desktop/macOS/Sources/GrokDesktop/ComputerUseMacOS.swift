// Adapted from Freefall (https://github.com/walidboulanouar/freefall)
// Copyright (c) 2026 Freefall contributors
// Licensed under the MIT License.

import AppKit
import ApplicationServices
import AVFoundation
import Carbon
import CoreGraphics
import CoreImage
import CoreMedia
import Darwin
import Foundation
import ImageIO
import ScreenCaptureKit
import UniformTypeIdentifiers

// MARK: - Process Identity (PID + Kernel Start Time)

struct ComputerProcessIdentity: Equatable, Hashable, Sendable {
    var pid: pid_t
    var startSec: Int
    var startUsec: Int

    static func of(_ pid: pid_t) -> ComputerProcessIdentity? {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, pid]
        guard sysctl(&mib, u_int(mib.count), &info, &size, nil, 0) == 0, size > 0, info.kp_proc.p_pid == pid else {
            return nil
        }
        let t = info.kp_proc.p_starttime
        return ComputerProcessIdentity(pid: pid, startSec: Int(t.tv_sec), startUsec: Int(t.tv_usec))
    }

    static func stillBound(_ bound: ComputerProcessIdentity, current: ComputerProcessIdentity?) -> Bool {
        current == bound
    }
}

// MARK: - Display & App Lookups

enum ComputerDisplays {
    static func all() -> [ComputerDisplayGeometry] {
        var count: UInt32 = 0
        CGGetActiveDisplayList(0, nil, &count)
        guard count > 0 else { return [] }
        var ids = [CGDirectDisplayID](repeating: 0, count: Int(count))
        CGGetActiveDisplayList(count, &ids, &count)
        let main = CGMainDisplayID()
        return ids.sorted { a, _ in a == main }.map(geometry(for:))
    }

    static func geometry(for id: CGDirectDisplayID) -> ComputerDisplayGeometry {
        let b = CGDisplayBounds(id)
        var scale = 1.0
        if let mode = CGDisplayCopyDisplayMode(id), mode.width > 0 {
            scale = Double(mode.pixelWidth) / Double(mode.width)
        }
        return ComputerDisplayGeometry(id: id, x: b.origin.x, y: b.origin.y, widthPt: b.width, heightPt: b.height, scale: scale)
    }

    static var main: ComputerDisplayGeometry { geometry(for: CGMainDisplayID()) }
    static var pointer: CGPoint { CGEvent(source: nil)?.location ?? .zero }
}

enum ComputerApps {
    static func find(_ nameOrBundle: String) -> NSRunningApplication? {
        let q = nameOrBundle.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return nil }
        let apps = NSWorkspace.shared.runningApplications
        return apps.first { $0.bundleIdentifier?.lowercased() == q }
            ?? apps.first { $0.localizedName?.lowercased() == q }
            ?? apps.first { $0.executableURL?.lastPathComponent.lowercased() == q }
    }

    static var frontmost: NSRunningApplication? { NSWorkspace.shared.frontmostApplication }

    static func runningRegularAppNames() -> [String] {
        let own = ProcessInfo.processInfo.processIdentifier
        let names = NSWorkspace.shared.runningApplications
            .filter { $0.activationPolicy == .regular && $0.processIdentifier != own }
            .compactMap { $0.localizedName }
        return Array(Set(names)).sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }
    }

    static func pidAt(_ p: CGPoint, excluding: Set<pid_t> = []) -> pid_t? {
        guard let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            return nil
        }
        for w in info {
            guard let layer = w[kCGWindowLayer as String] as? Int, layer == 0,
                  let pid = w[kCGWindowOwnerPID as String] as? pid_t, !excluding.contains(pid),
                  let b = w[kCGWindowBounds as String] as? [String: CGFloat] else { continue }
            let r = CGRect(x: b["X"] ?? 0, y: b["Y"] ?? 0, width: b["Width"] ?? 0, height: b["Height"] ?? 0)
            if r.contains(p) { return pid }
        }
        return nil
    }
}

// MARK: - Accessibility Wrapper & Element Reader

struct ComputerAXNode: CustomStringConvertible {
    let element: AXUIElement

    init(_ element: AXUIElement) { self.element = element }
    static func application(pid: pid_t) -> ComputerAXNode { ComputerAXNode(AXUIElementCreateApplication(pid)) }
    static var systemWide: ComputerAXNode { ComputerAXNode(AXUIElementCreateSystemWide()) }

    func setTimeout(_ seconds: Float = 0.15) {
        AXUIElementSetMessagingTimeout(element, seconds)
    }

    func attr(_ name: String) -> CFTypeRef? {
        var value: CFTypeRef?
        let err = AXUIElementCopyAttributeValue(element, name as CFString, &value)
        return err == .success ? value : nil
    }

    func string(_ name: String) -> String? {
        guard let v = attr(name) else { return nil }
        if let s = v as? String { return s }
        if let n = v as? NSNumber { return n.stringValue }
        return nil
    }

    var role: String { string(kAXRoleAttribute) ?? "" }
    var subrole: String { string(kAXSubroleAttribute) ?? "" }
    var title: String { string(kAXTitleAttribute) ?? "" }
    var identifier: String { string(kAXIdentifierAttribute) ?? "" }
    var label: String { string(kAXDescriptionAttribute) ?? "" }
    var value: String? { isSecure ? nil : string(kAXValueAttribute) }
    var enabled: Bool { (attr(kAXEnabledAttribute) as? Bool) ?? true }
    var isFocused: Bool { (attr(kAXFocusedAttribute) as? Bool) ?? false }
    var pid: pid_t {
        var p: pid_t = 0
        AXUIElementGetPid(element, &p)
        return p
    }

    var children: [ComputerAXNode] {
        guard let arr = attr(kAXChildrenAttribute) as? [AXUIElement] else { return [] }
        return arr.map(ComputerAXNode.init)
    }

    var parent: ComputerAXNode? {
        guard let v = attr(kAXParentAttribute), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
        return ComputerAXNode(v as! AXUIElement)
    }

    var focused: ComputerAXNode? {
        guard let v = attr(kAXFocusedUIElementAttribute), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
        return ComputerAXNode(v as! AXUIElement)
    }

    var windows: [ComputerAXNode] {
        guard let arr = attr(kAXWindowsAttribute) as? [AXUIElement] else { return [] }
        return arr.map(ComputerAXNode.init)
    }

    private func node(_ name: String) -> ComputerAXNode? {
        guard let v = attr(name), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
        return ComputerAXNode(v as! AXUIElement)
    }

    var allWindows: [ComputerAXNode] {
        var out = windows
        let extra = [node(kAXMainWindowAttribute), node(kAXFocusedWindowAttribute), focused?.node(kAXWindowAttribute),
                     focused.flatMap { $0.role == "AXWindow" ? $0 : nil }]
        for case let w? in extra where !out.contains(where: { CFEqual($0.element, w.element) }) { out.append(w) }
        for c in children where c.role == "AXWindow" && !out.contains(where: { CFEqual($0.element, c.element) }) { out.append(c) }
        return out
    }

    var frame: CGRect? {
        guard let p = attr(kAXPositionAttribute), let s = attr(kAXSizeAttribute) else { return nil }
        var point = CGPoint.zero, size = CGSize.zero
        guard CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID() else { return nil }
        AXValueGetValue(p as! AXValue, .cgPoint, &point)
        AXValueGetValue(s as! AXValue, .cgSize, &size)
        guard point.x.isFinite, point.y.isFinite, size.width.isFinite, size.height.isFinite, size.width > 0, size.height > 0 else {
            return nil
        }
        return CGRect(origin: point, size: size)
    }

    var actions: [String] {
        var names: CFArray?
        guard AXUIElementCopyActionNames(element, &names) == .success, let arr = names as? [String] else { return [] }
        return arr
    }

    func isSettable(_ name: String) -> Bool {
        var settable = DarwinBoolean(false)
        return AXUIElementIsAttributeSettable(element, name as CFString, &settable) == .success && settable.boolValue
    }

    @discardableResult
    func perform(_ action: String) -> Bool {
        AXUIElementPerformAction(element, action as CFString) == .success
    }

    @discardableResult
    func set(_ name: String, _ value: CFTypeRef) -> Bool {
        AXUIElementSetAttributeValue(element, name as CFString, value) == .success
    }

    func element(at point: CGPoint) -> ComputerAXNode? {
        var out: AXUIElement?
        guard AXUIElementCopyElementAtPosition(element, Float(point.x), Float(point.y), &out) == .success, let e = out else {
            return nil
        }
        return ComputerAXNode(e)
    }

    func elementOrDeepest(at p: CGPoint) -> ComputerAXNode? {
        let hit = element(at: p).flatMap { h -> ComputerAXNode? in
            guard h.role != "AXApplication" else { return h }
            return (h.frame?.contains(p) ?? false) ? h : nil
        }
        let containers: Set<String> = ["AXApplication", "AXWindow", "AXGroup", "AXScrollArea", "AXSplitGroup", "AXLayoutArea"]
        if let h = hit, !containers.contains(h.role) { return h }
        var best: (ComputerAXNode, CGFloat)?
        let roots = hit.map { $0.role == "AXApplication" ? allWindows : [$0] } ?? allWindows
        var stack = roots.filter { $0.frame?.contains(p) ?? false }
        var seen = 0
        while let n = stack.popLast(), seen < 3000 {
            seen += 1
            guard let f = n.frame, f.contains(p) else { continue }
            let area = f.width * f.height
            if best == nil || area <= best!.1 { best = (n, area) }
            stack.append(contentsOf: n.children)
        }
        return best?.0
    }

    static let textRoles: Set<String> = ["AXTextField", "AXTextArea", "AXSearchField", "AXComboBox"]
    static let pressRoles: Set<String> = [
        "AXButton", "AXCheckBox", "AXRadioButton", "AXMenuItem", "AXMenuButton", "AXPopUpButton",
        "AXLink", "AXDisclosureTriangle", "AXMenuBarItem", "AXTab",
    ]
    static let menuRoles: Set<String> = ["AXMenu", "AXMenuItem", "AXPopover"]
    static let dialogRoles: Set<String> = ["AXSheet", "AXDialog"]

    var isText: Bool { Self.textRoles.contains(role) }
    var isPressable: Bool { Self.pressRoles.contains(role) || (actions.contains(kAXPressAction) && role != "AXWindow") }
    var isSecure: Bool { ComputerElementOrdering.isSecure(role: role, subrole: subrole) }

    var description: String {
        let name = [title, label, identifier].first(where: { !$0.isEmpty }) ?? ""
        return "\(role)\(name.isEmpty ? "" : " '\(name)'")"
    }
}

enum ComputerElementReader {
    static let actionable: Set<String> = ComputerAXNode.textRoles
        .union(ComputerAXNode.pressRoles)
        .union(["AXCell", "AXRow", "AXSecureTextField"])

    static func snapshot(_ n: ComputerAXNode) -> ComputerElementSnapshot? {
        let role = n.role
        guard !role.isEmpty, let f = n.frame else { return nil }
        let name = n.isSecure
            ? ""
            : [n.title, n.label, n.string("AXPlaceholderValue") ?? "", n.identifier].joined(separator: "\u{1F}")
        return ComputerElementSnapshot(role: role, name: name,
                                       frame: [Double(f.minX), Double(f.minY), Double(f.width), Double(f.height)],
                                       enabled: n.enabled, pid: n.pid)
    }

    static func table(of app: NSRunningApplication?, mapping: ComputerMapping?,
                      limit: Int = ComputerElementOrdering.defaultLimit,
                      maxNodes: Int = 4000) -> (entries: [ComputerElementEntry<ComputerAXNode>], truncated: Bool) {
        guard AXIsProcessTrusted(), let app else { return ([], false) }
        let root = ComputerAXNode.application(pid: app.processIdentifier)
        root.setTimeout(0.12)
        var stack: [(ComputerAXNode, ComputerElementLayer)] = []
        for win in root.allWindows.reversed() {
            let sub = win.subrole
            let layer: ComputerElementLayer = (ComputerAXNode.dialogRoles.contains(win.role) || sub == "AXDialog" || sub == "AXSystemDialog")
                ? .dialog : .window
            stack.append((win, layer))
        }
        // Also inspect open menus/popovers on the application element so active dropdowns rank first.
        for child in root.children where ComputerAXNode.menuRoles.contains(child.role) {
            stack.append((child, .menu))
        }

        var entries: [ComputerElementEntry<ComputerAXNode>] = []
        var seen = 0
        var truncated = false
        let deadline = ProcessInfo.processInfo.systemUptime + 0.45

        while let (node, parentLayer) = stack.popLast() {
            guard seen < maxNodes, ProcessInfo.processInfo.systemUptime < deadline else { truncated = true; break }
            seen += 1
            node.setTimeout(0.08)
            let role = node.role
            guard !role.isEmpty else { continue }
            let subrole = node.subrole
            let layer: ComputerElementLayer
            if ComputerAXNode.menuRoles.contains(role) { layer = .menu }
            else if ComputerAXNode.dialogRoles.contains(role) || subrole == "AXDialog" { layer = .dialog }
            else { layer = parentLayer }

            let secure = ComputerElementOrdering.isSecure(role: role, subrole: subrole)
            if let f = node.frame {
                let pxFrame: [Int]?
                if let m = mapping {
                    let p1 = m.fromGlobal(Double(f.minX), Double(f.minY))
                    let p2 = m.fromGlobal(Double(f.maxX), Double(f.maxY))
                    if p1.x >= -2 && p1.y >= -2 && p1.x < Double(m.shotW) && p1.y < Double(m.shotH) {
                        pxFrame = [max(0, Int(p1.x.rounded())), max(0, Int(p1.y.rounded())),
                                   max(1, Int((p2.x - p1.x).rounded())), max(1, Int((p2.y - p1.y).rounded()))]
                    } else {
                        pxFrame = nil
                    }
                } else {
                    pxFrame = [Int(f.minX.rounded()), Int(f.minY.rounded()), Int(f.width.rounded()), Int(f.height.rounded())]
                }
                if let frame = pxFrame, let snap = snapshot(node) {
                    let isAct = actionable.contains(role) || secure
                    let title = secure ? "" : String(node.title.prefix(80))
                    let label = secure ? "" : String((node.label.isEmpty ? (node.string("AXPlaceholderValue") ?? "") : node.label).prefix(80))
                    let value = secure ? "" : String((node.value ?? "").prefix(80))
                    if isAct || !title.isEmpty || !label.isEmpty {
                        let info = ComputerElementInfo(
                            id: 0, role: secure ? "AXSecureTextField" : role, subrole: subrole,
                            title: title, label: label, value: value,
                            enabled: node.enabled, focused: node.isFocused, secure: secure,
                            frame: frame, layer: layer
                        )
                        entries.append(ComputerElementEntry(info: info, actionable: isAct, snapshot: snap, ref: node))
                        if entries.count >= limit * 3 { truncated = true; break }
                    }
                }
            }
            // Never walk children of a password field.
            if secure { continue }
            for child in node.children.reversed() {
                stack.append((child, layer))
            }
        }
        let (numbered, cut) = ComputerElementOrdering.numbered(entries, limit: limit)
        return (numbered, truncated || cut)
    }
}

// MARK: - Fail-Closed Secure Field Mask

final class ComputerSecureFieldMask: @unchecked Sendable {
    static let shared = ComputerSecureFieldMask()

    enum Verdict: Equatable, Sendable {
        case mask([CGRect])
        case hold(Hold)
    }

    enum Hold: String, Equatable, Sendable {
        case focusedUnknown = "frame held: focused element could not be checked for a password"
        case noBounds = "frame held: focused password field has no bounds"
        case noAccess = "frame held: Accessibility is off, so password fields cannot be hidden"
        case webFieldUnknown = "frame held: focused web field could not be checked for passwords"

        var overlayText: String {
            switch self {
            case .noAccess: return L10n.t("device_hold_no_access", "Allow Accessibility to share the screen")
            case .noBounds: return L10n.t("device_hold_password", "Screen paused: a password field is focused")
            case .focusedUnknown: return L10n.t("device_hold_unknown", "Paused: click into the app to verify no password field is focused")
            case .webFieldUnknown: return L10n.t("device_hold_web", "Paused: verifying web page has no focused password field")
            }
        }
    }

    enum Scope: Equatable, Sendable {
        case screen(front: pid_t?)
        case app(pid_t)
    }

    private let lock = NSLock()
    private var lastScan: (pid: pid_t, at: Double, rects: [CGRect])?
    private var scanning = false
    private var enabledManualPIDs = Set<pid_t>()

    static let messagingTimeout: Float = 0.08
    private static let scanTTL: Double = 0.5

    func enableManualAccessibility(pid: pid_t) {
        guard pid != getpid() else { return }
        lock.lock()
        let inserted = enabledManualPIDs.insert(pid).inserted
        lock.unlock()
        guard inserted else { return }
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, Self.messagingTimeout)
        _ = AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    }

    func verdict(_ scope: Scope) -> Verdict {
        guard AXIsProcessTrusted() else { return .hold(.noAccess) }
        var out: [CGRect] = []
        let targetPID: pid_t?
        switch scope {
        case .screen(let front): targetPID = front
        case .app(let pid): targetPID = pid
        }

        // Focused element check (fail-closed)
        let appEl: AXUIElement?
        switch scope {
        case .screen(let front):
            var focusedAppRef: CFTypeRef?
            let err = AXUIElementCopyAttributeValue(AXUIElementCreateSystemWide(), kAXFocusedApplicationAttribute as CFString, &focusedAppRef)
            if err == .success, let ref = focusedAppRef, CFGetTypeID(ref) == AXUIElementGetTypeID() {
                appEl = (ref as! AXUIElement)
            } else if err == .apiDisabled {
                return .hold(.noAccess)
            } else if let front {
                appEl = AXUIElementCreateApplication(front)
            } else {
                appEl = nil
            }
        case .app(let pid):
            appEl = AXUIElementCreateApplication(pid)
        }

        if let appEl {
            AXUIElementSetMessagingTimeout(appEl, Self.messagingTimeout)
            var focusedRef: CFTypeRef?
            let err = AXUIElementCopyAttributeValue(appEl, kAXFocusedUIElementAttribute as CFString, &focusedRef)
            if err == .apiDisabled { return .hold(.noAccess) }
            if err == .success, let ref = focusedRef, CFGetTypeID(ref) == AXUIElementGetTypeID() {
                let node = ComputerAXNode(ref as! AXUIElement)
                node.setTimeout(Self.messagingTimeout)
                if node.isSecure {
                    guard let f = node.frame else { return .hold(.noBounds) }
                    out.append(f)
                } else if node.role == "AXWebArea" {
                    // Check focused element inside web area if exposed
                    if let inner = node.focused, inner.isSecure {
                        guard let f = inner.frame else { return .hold(.noBounds) }
                        out.append(f)
                    }
                }
            } else if err != .noValue && err != .attributeUnsupported && IsSecureEventInputEnabled() {
                return .hold(.focusedUnknown)
            }
        }

        if IsSecureEventInputEnabled() && out.isEmpty {
            // Secure input active (e.g. Terminal Secure Keyboard Entry or hidden password prompt):
            // fail closed unless we already found and masked the secure field frame.
            return .hold(.noBounds)
        }

        if let pid = targetPID {
            let now = ProcessInfo.processInfo.systemUptime
            lock.lock()
            let known = lastScan?.pid == pid ? (lastScan?.rects ?? []) : []
            let due = !scanning && (lastScan?.pid != pid || now - (lastScan?.at ?? 0) >= Self.scanTTL)
            if due { scanning = true }
            lock.unlock()
            if due {
                let runScan: @Sendable () -> Void = { [self] in
                    let rects = Self.scanSecureRects(pid: pid)
                    self.lock.lock()
                    self.lastScan = (pid, ProcessInfo.processInfo.systemUptime, rects)
                    self.scanning = false
                    self.lock.unlock()
                }
                if pid == getpid() {
                    DispatchQueue.main.async(execute: runScan)
                } else {
                    DispatchQueue.global(qos: .utility).async(execute: runScan)
                }
            }
            out += known
        }
        return .mask(out)
    }

    static func scanSecureRects(pid: pid_t, maxNodes: Int = 1500, deadline: Double = 0.3) -> [CGRect] {
        if pid != getpid() { ComputerSecureFieldMask.shared.enableManualAccessibility(pid: pid) }
        let app = ComputerAXNode.application(pid: pid)
        app.setTimeout(messagingTimeout)
        let end = ProcessInfo.processInfo.systemUptime + deadline
        var out: [CGRect] = []
        var stack = app.windows
        var seen = 0
        while let node = stack.popLast(), seen < maxNodes, ProcessInfo.processInfo.systemUptime < end {
            seen += 1
            node.setTimeout(messagingTimeout)
            if node.isSecure {
                if let f = node.frame { out.append(f) }
                continue
            }
            stack.append(contentsOf: node.children)
        }
        return out
    }

    static func covers(_ place: ComputerDrawPlacement, shape: ComputerDrawShape, fields: [CGRect]) -> Bool {
        guard !fields.isEmpty else { return false }
        let r: CGRect
        switch shape {
        case .step, .label, .text, .card, .answer:
            r = CGRect(x: place.anchor.x - 14, y: place.anchor.y - 14, width: 28, height: 28).union(place.rect)
        default:
            r = place.rect.insetBy(dx: -4, dy: -4)
        }
        return fields.contains { $0.intersects(r) }
    }
}

// MARK: - Continuous ScreenCaptureKit Capturer

struct ComputerCapturedFrame: Sendable {
    var jpeg: Data
    var seq: UInt32
    var ts: Double
    var width: Int
    var height: Int
    var display: ComputerDisplayGeometry
    var changedRect: [Int]?
    var cropped: Bool
    var windows: Int?

    var mapping: ComputerMapping { ComputerMapping(shotW: width, shotH: height, display: display) }
}

struct ComputerCaptureOptions: Sendable {
    var maxFPS: Double = 4
    var maxEdge: Int = 1280
    var jpegQuality: Double = 0.72
    var heartbeat: Double = 1.0
    var includeOwnWindows = false
    var hidePasswordManagers = true
    var mode: ComputerCaptureMode = .screen
    var targetApp: String?
    var cropToTarget = true
    var displayID: CGDirectDisplayID = CGMainDisplayID()

    var guardsFrames: Bool { mode.guardsFrames(targetApp: targetApp) }
}

final class ComputerScreenCapturer: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    let options: ComputerCaptureOptions
    let clock: ComputerSessionClock
    var onFrame: ((ComputerCapturedFrame) -> Void)?
    var onHold: ((ComputerSecureFieldMask.Hold?) -> Void)?
    var onError: ((String) -> Void)?

    private let queue = DispatchQueue(label: "dev.chenli.crok.computer.capture")
    private let ci = CIContext(options: [.cacheIntermediates: false])
    private let stateLock = NSLock()
    private var _stopped = false
    private var _latest: ComputerCapturedFrame?
    private var _bound: ComputerProcessIdentity?
    private var _changeWaiters: [(id: UUID, sinceSeq: UInt32, resume: (UInt32) -> Void)] = []

    private var stream: SCStream?
    private var snapshotFilter: SCContentFilter?
    private var gate = ComputerFrameGate()
    private var seq: UInt32 = 0
    private var lastSent: Double = -1
    private var lastCallback: Double = -1
    private var lastPasswordRects: [CGRect] = []
    private var fullDisplay: ComputerDisplayGeometry
    private var display: ComputerDisplayGeometry
    private var watchdog: DispatchSourceTimer?
    private var lastHold: ComputerSecureFieldMask.Hold?

    init(options: ComputerCaptureOptions, clock: ComputerSessionClock) {
        self.options = options
        self.clock = clock
        self.fullDisplay = ComputerDisplays.geometry(for: options.displayID)
        self.display = self.fullDisplay
    }

    var latestFrame: ComputerCapturedFrame? {
        stateLock.lock()
        defer { stateLock.unlock() }
        return _latest
    }

    var boundIdentity: ComputerProcessIdentity? {
        stateLock.lock()
        defer { stateLock.unlock() }
        return _bound
    }

    var stopped: Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return _stopped
    }

    func start() async throws {
        var content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        var targetApp: SCRunningApplication?
        if options.mode == .app, let target = options.targetApp {
            let deadline = Date().addingTimeInterval(3.0)
            while true {
                if let pid = Int32(target) ?? ComputerApps.find(target)?.processIdentifier {
                    let wins = content.windows.compactMap { w in
                        w.owningApplication.map { ComputerCaptureSource.Window(pid: $0.processID, onScreen: w.isOnScreen, layer: w.windowLayer) }
                    }
                    if ComputerCaptureSource.capturable(pid: pid, windows: wins) {
                        targetApp = content.applications.first { $0.processID == pid }
                    }
                }
                if targetApp != nil || Date() >= deadline { break }
                try await Task.sleep(nanoseconds: 200_000_000)
                content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
            }
        }
        guard !stopped else { return }
        let plan = ComputerCaptureSource.choose(mode: options.mode, targetApp: options.targetApp, appCapturable: targetApp != nil)
        if plan == .refuse {
            let why = options.targetApp.map { "Private target app '\($0)' has no capturable window; refusing to capture anything else." }
                ?? "Private capture mode requires a target app."
            throw NSError(domain: "CrokComputerUse", code: 2, userInfo: [NSLocalizedDescriptionKey: why])
        }

        var displayID = options.displayID
        if let app = targetApp, let w = content.windows.first(where: {
            $0.owningApplication?.processID == app.processID && $0.isOnScreen && $0.windowLayer == 0
        }), let d = content.displays.first(where: { $0.frame.contains(CGPoint(x: w.frame.midX, y: w.frame.midY)) }) {
            displayID = d.displayID
        }
        guard let scDisplay = content.displays.first(where: { $0.displayID == displayID }) ?? content.displays.first else {
            throw NSError(domain: "CrokComputerUse", code: 1, userInfo: [NSLocalizedDescriptionKey: "No display available to capture."])
        }
        fullDisplay = ComputerDisplays.geometry(for: scDisplay.displayID)
        display = fullDisplay
        let me = ProcessInfo.processInfo.processIdentifier
        let filter: SCContentFilter
        switch plan {
        case .targetApp:
            guard let app = targetApp, let id = ComputerProcessIdentity.of(app.processID) else {
                throw NSError(domain: "CrokComputerUse", code: 3, userInfo: [NSLocalizedDescriptionKey: "Target app exited before capture started."])
            }
            filter = SCContentFilter(display: scDisplay, including: [app], exceptingWindows: [])
            stateLock.lock(); _bound = id; stateLock.unlock()
            if options.cropToTarget, let cropped = ComputerCaptureSource.cropRegion(windows: Self.windowBounds(pid: id.pid), display: fullDisplay) {
                display = cropped
            }
        case .display:
            let layer = ComputerOwnWindows.drawLayer()
            switch ComputerOwnWindowFilter.choose(includeOwn: options.includeOwnWindows, drawVisible: layer.visible, drawWindows: layer.ids) {
            case .excludeApp(let except):
                let own = content.applications.filter { $0.processID == me }
                let keep = content.windows.filter { except.contains($0.windowID) }
                filter = SCContentFilter(display: scDisplay, excludingApplications: own, exceptingWindows: keep)
            case .excludeWindows(let ids):
                filter = SCContentFilter(display: scDisplay, excludingWindows: content.windows.filter { ids.contains($0.windowID) })
            }
        case .refuse:
            return
        }

        let cfg = configuration(for: display)
        let s = SCStream(filter: filter, configuration: cfg, delegate: self)
        try s.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        try await s.startCapture()
        stream = s
        queue.async { [weak self] in
            guard let self, !self.stopped else { return }
            self.snapshotFilter = filter
            self.lastCallback = self.clock.now()
            self.startWatchdog()
        }
    }

    func stop() {
        stateLock.lock()
        _stopped = true
        let currentSeq = _latest?.seq ?? 0
        let pending = _changeWaiters
        _changeWaiters.removeAll()
        stateLock.unlock()
        for w in pending { w.resume(currentSeq) }
        queue.async { [weak self] in
            self?.watchdog?.cancel()
            self?.watchdog = nil
        }
        let s = stream
        stream = nil
        Task { try? await s?.stopCapture() }
    }

    /// Wait reactively until ScreenCaptureKit delivers a changed frame newer than `sinceSeq`
    /// (plus a brief `settleMs` debounce), waking early instead of sleeping blindly.
    func waitForChange(sinceSeq: UInt32, timeoutMs: Int = 350, settleMs: Int = 60) async -> (changed: Bool, seq: UInt32, waitedMs: Double) {
        let t0 = clock.now()
        let clampedTimeout = max(20, min(timeoutMs, 5000))
        let clampedSettle = max(0, min(settleMs, 400))

        let arrivedSeq: UInt32 = await withCheckedContinuation { cont in
            let waiterID = UUID()
            stateLock.lock()
            let curSeq = _latest?.seq ?? 0
            if curSeq > sinceSeq || _stopped {
                stateLock.unlock()
                cont.resume(returning: curSeq)
                return
            }
            _changeWaiters.append((id: waiterID, sinceSeq: sinceSeq, resume: { newSeq in
                cont.resume(returning: newSeq)
            }))
            stateLock.unlock()

            DispatchQueue.global(qos: .userInteractive).asyncAfter(deadline: .now() + .milliseconds(clampedTimeout)) { [weak self] in
                guard let self else { return }
                self.stateLock.lock()
                if let idx = self._changeWaiters.firstIndex(where: { $0.id == waiterID }) {
                    let waiter = self._changeWaiters.remove(at: idx)
                    let seqNow = self._latest?.seq ?? sinceSeq
                    self.stateLock.unlock()
                    waiter.resume(seqNow)
                } else {
                    self.stateLock.unlock()
                }
            }
        }

        let changed = arrivedSeq > sinceSeq
        if changed && clampedSettle > 0 && !stopped {
            try? await Task.sleep(nanoseconds: UInt64(clampedSettle) * 1_000_000)
        }
        let finalSeq = latestFrame?.seq ?? arrivedSeq
        return (finalSeq > sinceSeq, finalSeq, clock.ms(since: t0))
    }

    /// Take one fresh frame immediately through SCScreenshotManager using the same privacy filter & masks.
    func captureFreshFrame() async -> ComputerCapturedFrame? {
        guard let filter = snapshotFilter else { return latestFrame }
        let cfg = configuration(for: display)
        let pb: CVPixelBuffer? = await withCheckedContinuation { cont in
            SCScreenshotManager.captureSampleBuffer(contentFilter: filter, configuration: cfg) { sb, _ in
                cont.resume(returning: sb?.imageBuffer)
            }
        }
        guard let pb else { return latestFrame }
        return queue.sync { encodeAndEmit(pb, changed: nil) }
    }

    private func configuration(for area: ComputerDisplayGeometry) -> SCStreamConfiguration {
        let cfg = SCStreamConfiguration()
        let (w, h) = ComputerMapping.frameSize(widthPt: area.widthPt, heightPt: area.heightPt, scale: area.scale, maxEdge: options.maxEdge)
        cfg.width = w
        cfg.height = h
        if area != fullDisplay {
            cfg.sourceRect = CGRect(x: area.x - fullDisplay.x, y: area.y - fullDisplay.y, width: area.widthPt, height: area.heightPt)
        }
        cfg.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(max(1, options.maxFPS.rounded())))
        cfg.pixelFormat = kCVPixelFormatType_32BGRA
        cfg.showsCursor = true
        cfg.queueDepth = 3
        return cfg
    }

    private func startWatchdog() {
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + options.heartbeat, repeating: max(0.25, options.heartbeat / 2))
        timer.setEventHandler { [weak self] in
            guard let self, !self.stopped, let filter = self.snapshotFilter else { return }
            let now = self.clock.now()
            guard now - self.lastCallback >= self.options.heartbeat, now - self.lastSent >= self.options.heartbeat else { return }
            SCScreenshotManager.captureSampleBuffer(contentFilter: filter, configuration: self.configuration(for: self.display)) { [weak self] sb, _ in
                guard let self, let pb = sb?.imageBuffer else { return }
                self.queue.async { _ = self.encodeAndEmit(pb, changed: []) }
            }
        }
        timer.resume()
        watchdog = timer
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        onError?("capture stopped: \(error.localizedDescription)")
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sb: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, sb.isValid, let pb = sb.imageBuffer else { return }
        lastCallback = clock.now()
        let info = (CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]])?.first
        let status = (info?[.status] as? Int).flatMap { SCFrameStatus(rawValue: $0) }
        if let status, status != .complete {
            if status == .idle, clock.now() - lastSent >= options.heartbeat {
                _ = encodeAndEmit(pb, changed: [])
            }
            return
        }
        let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb)
        CVPixelBufferLockBaseAddress(pb, .readOnly)
        let grid = CVPixelBufferGetBaseAddress(pb).map {
            ComputerFrameGate.grid(bytes: $0, width: w, height: h, bytesPerRow: CVPixelBufferGetBytesPerRow(pb))
        }
        CVPixelBufferUnlockBaseAddress(pb, .readOnly)
        guard let grid else { return }
        let changed = gate.feed(grid, width: w, height: h)
        if changed != nil || clock.now() - lastSent >= options.heartbeat {
            _ = encodeAndEmit(pb, changed: changed ?? [])
        }
    }

    @discardableResult
    private func encodeAndEmit(_ pb: CVPixelBuffer, changed: [Int]?) -> ComputerCapturedFrame? {
        guard !stopped else { return nil }
        let width = CVPixelBufferGetWidth(pb), height = CVPixelBufferGetHeight(pb)
        let area = display

        var hiddenRects: [CGRect] = []
        if options.hidePasswordManagers {
            let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
            let currentPM = ComputerPasswordManagers.rects(list) { NSRunningApplication(processIdentifier: $0)?.bundleIdentifier }
            hiddenRects = lastPasswordRects + currentPM
            lastPasswordRects = currentPM
        }

        let jpeg: Data?
        var winCount: Int?
        if options.guardsFrames {
            guard let id = boundIdentity, ComputerProcessIdentity.stillBound(id, current: ComputerProcessIdentity.of(id.pid)) else {
                stop()
                onError?("Private capture stopped: target app exited.")
                return nil
            }
            switch ComputerSecureFieldMask.shared.verdict(.app(id.pid)) {
            case .hold(let reason):
                reportHold(reason)
                return nil
            case .mask(let fields):
                reportHold(nil)
                let redacted = Self.redact(CIImage(cvPixelBuffer: pb), fields: fields + hiddenRects, width: width, height: height, area: area)
                let wins = Self.windowBounds(pid: id.pid)
                let rects = ComputerCaptureSource.maskRects(windows: wins, mapping: ComputerMapping(shotW: width, shotH: height, display: area))
                guard !rects.isEmpty else { return nil }
                winCount = rects.count
                let masked = Self.mask(redacted, rects: rects, height: height)
                jpeg = Self.encodeJPEG(masked, quality: options.jpegQuality, context: ci)
            }
        } else {
            switch ComputerSecureFieldMask.shared.verdict(.screen(front: ComputerApps.frontmost?.processIdentifier)) {
            case .hold(let reason):
                reportHold(reason)
                return nil
            case .mask(let fields):
                reportHold(nil)
                let redacted = Self.redact(CIImage(cvPixelBuffer: pb), fields: fields + hiddenRects, width: width, height: height, area: area)
                jpeg = Self.encodeJPEG(redacted, quality: options.jpegQuality, context: ci)
            }
        }

        guard let jpeg, !stopped else { return nil }
        seq &+= 1
        let ts = clock.now()
        lastSent = ts
        let frame = ComputerCapturedFrame(jpeg: jpeg, seq: seq, ts: ts, width: width, height: height,
                                          display: area, changedRect: changed, cropped: area != fullDisplay, windows: winCount)
        var wakeList: [(UInt32) -> Void] = []
        stateLock.lock()
        _latest = frame
        if !_changeWaiters.isEmpty {
            var remaining: [(id: UUID, sinceSeq: UInt32, resume: (UInt32) -> Void)] = []
            for w in _changeWaiters {
                if seq > w.sinceSeq {
                    wakeList.append(w.resume)
                } else {
                    remaining.append(w)
                }
            }
            _changeWaiters = remaining
        }
        stateLock.unlock()
        for resume in wakeList { resume(seq) }
        onFrame?(frame)
        return frame
    }

    private func reportHold(_ hold: ComputerSecureFieldMask.Hold?) {
        guard hold != lastHold else { return }
        lastHold = hold
        onHold?(hold)
    }

    static func windowBounds(pid: pid_t) -> [(x: Double, y: Double, w: Double, h: Double)] {
        guard let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            return []
        }
        return info.compactMap { w in
            guard (w[kCGWindowOwnerPID as String] as? pid_t) == pid, (w[kCGWindowLayer as String] as? Int) == 0,
                  let b = w[kCGWindowBounds as String] as? [String: CGFloat] else { return nil }
            return (Double(b["X"] ?? 0), Double(b["Y"] ?? 0), Double(b["Width"] ?? 0), Double(b["Height"] ?? 0))
        }
    }

    static func redact(_ img: CIImage, fields: [CGRect], width: Int, height: Int, area: ComputerDisplayGeometry) -> CIImage {
        guard !fields.isEmpty, area.widthPt > 0, area.heightPt > 0 else { return img }
        let sx = Double(width) / area.widthPt, sy = Double(height) / area.heightPt
        var out = img
        for f in fields where f.width > 0 && f.height > 0 && f.minX.isFinite && f.minY.isFinite {
            let top = (Double(f.minY) - area.y) * sy
            let px = CGRect(x: (Double(f.minX) - area.x) * sx, y: Double(height) - top - Double(f.height) * sy,
                            width: Double(f.width) * sx, height: Double(f.height) * sy)
            let r = px.insetBy(dx: -2, dy: -2).integral.intersection(img.extent)
            if !r.isNull && !r.isEmpty {
                out = CIImage(color: .black).cropped(to: r).composited(over: out)
            }
        }
        return out
    }

    static func mask(_ img: CIImage, rects: [[Int]], height: Int) -> CIImage {
        var out = CIImage(color: .black).cropped(to: img.extent)
        for r in rects {
            let ci = CGRect(x: r[0], y: height - r[1] - r[3], width: r[2], height: r[3])
            out = img.cropped(to: ci).composited(over: out)
        }
        return out
    }

    static func encodeJPEG(_ img: CIImage, quality: Double, context: CIContext) -> Data? {
        guard let cg = context.createCGImage(img, from: img.extent) else { return nil }
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, cg, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        return CGImageDestinationFinalize(dest) ? (data as Data) : nil
    }
}

// MARK: - Tagged Event Poster (HID & Background PID-Targeted)

final class ComputerEventPoster {
    enum Target: Hashable {
        case system
        case process(pid_t)
    }

    private let source: CGEventSource?
    private static let windowUnderPointer = CGEventField(rawValue: 91)!
    private static let windowThatCanHandle = CGEventField(rawValue: 92)!

    init() {
        source = CGEventSource(stateID: .privateState)
        source?.userData = ComputerEventTag.value
        source?.localEventsSuppressionInterval = 0
    }

    static func windowID(pid: pid_t, at p: CGPoint) -> CGWindowID? {
        guard let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            return nil
        }
        var fallback: CGWindowID?
        for w in info {
            guard (w[kCGWindowOwnerPID as String] as? pid_t) == pid, (w[kCGWindowLayer as String] as? Int) == 0,
                  let id = w[kCGWindowNumber as String] as? CGWindowID,
                  let b = w[kCGWindowBounds as String] as? [String: CGFloat] else { continue }
            let r = CGRect(x: b["X"] ?? 0, y: b["Y"] ?? 0, width: b["Width"] ?? 0, height: b["Height"] ?? 0)
            if r.contains(p) { return id }
            if fallback == nil { fallback = id }
        }
        return fallback
    }

    private func deliver(_ ev: CGEvent, flags: CGEventFlags = [], to target: Target) {
        ev.setIntegerValueField(.eventSourceUserData, value: ComputerEventTag.value)
        if !flags.isEmpty { ev.flags = flags }
        switch target {
        case .system: ev.post(tap: .cghidEventTap)
        case .process(let pid): ev.postToPid(pid)
        }
    }

    func moveMouse(to point: CGPoint, to target: Target) {
        guard let ev = CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left) else { return }
        attachWindow(ev, target: target, at: point)
        deliver(ev, to: target)
    }

    func click(at point: CGPoint, button: String = "left", count: Int = 1, flags: CGEventFlags = [], to target: Target) {
        let (downType, upType, cgButton): (CGEventType, CGEventType, CGMouseButton) = {
            switch button.lowercased() {
            case "right": return (.rightMouseDown, .rightMouseUp, .right)
            case "middle": return (.otherMouseDown, .otherMouseUp, .center)
            default: return (.leftMouseDown, .leftMouseUp, .left)
            }
        }()
        for c in 1...max(1, min(count, 3)) {
            if let down = CGEvent(mouseEventSource: source, mouseType: downType, mouseCursorPosition: point, mouseButton: cgButton) {
                down.setIntegerValueField(.mouseEventClickState, value: Int64(c))
                attachWindow(down, target: target, at: point)
                deliver(down, flags: flags, to: target)
            }
            usleep(10_000)
            if let up = CGEvent(mouseEventSource: source, mouseType: upType, mouseCursorPosition: point, mouseButton: cgButton) {
                up.setIntegerValueField(.mouseEventClickState, value: Int64(c))
                attachWindow(up, target: target, at: point)
                deliver(up, flags: flags, to: target)
            }
            if c < count { usleep(28_000) }
        }
    }

    func mouseDown(at point: CGPoint, button: String = "left", to target: Target) {
        let (downType, cgButton): (CGEventType, CGMouseButton) = button == "right" ? (.rightMouseDown, .right) : (.leftMouseDown, .left)
        guard let ev = CGEvent(mouseEventSource: source, mouseType: downType, mouseCursorPosition: point, mouseButton: cgButton) else { return }
        attachWindow(ev, target: target, at: point)
        deliver(ev, to: target)
    }

    func mouseUp(at point: CGPoint, button: String = "left", to target: Target) {
        let (upType, cgButton): (CGEventType, CGMouseButton) = button == "right" ? (.rightMouseUp, .right) : (.leftMouseUp, .left)
        guard let ev = CGEvent(mouseEventSource: source, mouseType: upType, mouseCursorPosition: point, mouseButton: cgButton) else { return }
        attachWindow(ev, target: target, at: point)
        deliver(ev, to: target)
    }

    func drag(from start: CGPoint, to end: CGPoint, to target: Target) {
        mouseDown(at: start, to: target)
        let steps = 12
        for i in 1...steps {
            let t = CGFloat(i) / CGFloat(steps)
            let p = CGPoint(x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t)
            if let ev = CGEvent(mouseEventSource: source, mouseType: .leftMouseDragged, mouseCursorPosition: p, mouseButton: .left) {
                attachWindow(ev, target: target, at: p)
                deliver(ev, to: target)
            }
            usleep(6_000)
        }
        mouseUp(at: end, to: target)
    }

    func scroll(at point: CGPoint, dx: Int, dy: Int, to target: Target) {
        guard let ev = CGEvent(scrollWheelEvent2Source: source, units: .line, wheelCount: 2,
                               wheel1: Int32(dy), wheel2: Int32(dx), wheel3: 0) else { return }
        ev.location = point
        deliver(ev, to: target)
    }

    func pressChord(_ rawKeys: [String], to target: Target) -> Bool {
        let keys = rawKeys.map { ComputerShortcut.normalizeKey($0) }
        var flags = CGEventFlags()
        var mainKey: String?
        for k in keys {
            switch k {
            case "cmd": flags.insert(.maskCommand)
            case "shift": flags.insert(.maskShift)
            case "option": flags.insert(.maskAlternate)
            case "control": flags.insert(.maskControl)
            default: mainKey = k
            }
        }
        guard let main = mainKey, let code = ComputerShortcut.keyCodes[main] else { return false }
        for down in [true, false] {
            guard let ev = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(code), keyDown: down) else { return false }
            deliver(ev, flags: flags, to: target)
            if down { usleep(10_000) }
        }
        return true
    }

    /// Batches up to 20 UTF-16 code units per `CGEvent` (`keyboardSetUnicodeString`), cutting
    /// typing latency by ~15-30x for URLs, queries, and paragraphs while preserving `\n`/`\t`.
    func typeUnicode(_ text: String, to target: Target) {
        var batch: [UniChar] = []
        let maxChunk = 20

        func flushBatch() {
            guard !batch.isEmpty else { return }
            let units = batch
            batch.removeAll(keepingCapacity: true)
            for down in [true, false] {
                guard let ev = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down) else { continue }
                units.withUnsafeBufferPointer {
                    ev.keyboardSetUnicodeString(stringLength: units.count, unicodeString: $0.baseAddress)
                }
                deliver(ev, to: target)
            }
            usleep(4_000)
        }

        for ch in text {
            if ch == "\n" {
                flushBatch()
                _ = pressChord(["return"], to: target)
                continue
            }
            if ch == "\t" {
                flushBatch()
                _ = pressChord(["tab"], to: target)
                continue
            }
            let units = Array(String(ch).utf16)
            if batch.count + units.count > maxChunk {
                flushBatch()
            }
            batch.append(contentsOf: units)
        }
        flushBatch()
    }

    private func attachWindow(_ ev: CGEvent, target: Target, at point: CGPoint) {
        if case .process(let pid) = target, let wid = Self.windowID(pid: pid, at: point) {
            ev.setIntegerValueField(Self.windowUnderPointer, value: Int64(wid))
            ev.setIntegerValueField(Self.windowThatCanHandle, value: Int64(wid))
        }
    }
}

// MARK: - 4-Mode Executor (Dry-Run / Background AX+PID / Drive HID / Guide Read-Only)

struct ComputerExecResult: Sendable {
    var ok: Bool
    var via: String
    var message: String
    var cursor: CGPoint?
    var error: String?
}

final class ComputerExecutor {
    var mode: ComputerInputMode = .background
    var driveConsent = false
    var targetApp: String?
    var restrictClicksToTarget = false
    var boundTarget: (() -> ComputerProcessIdentity?) = { nil }
    let poster = ComputerEventPoster()

    private let ownPID = ProcessInfo.processInfo.processIdentifier
    private var lastPID: pid_t?
    private var pressedAt: CGPoint?
    private var heldButton: String?

    static let sessionChords: [Set<String>] = [
        ["control", "cmd", "q"], ["cmd", "shift", "q"], ["cmd", "option", "shift", "q"],
        ["cmd", "option", "escape"], ["cmd", "option", "shift", "escape"],
    ]

    static let appOnlyChords: [Set<String>] = [
        ["cmd", "space"], ["cmd", "option", "space"], ["cmd", "tab"], ["cmd", "shift", "tab"],
        ["cmd", "option", "d"], ["cmd", "f5"], ["cmd", "option", "f5"],
        ["control", "f2"], ["control", "f3"], ["control", "f8"],
        ["cmd", "shift", "3"], ["cmd", "shift", "4"], ["cmd", "shift", "5"],
    ]

    func refusedChord(_ keys: [String]) -> String? {
        let norm = Set(keys.map { ComputerShortcut.normalizeKey($0) })
        if Self.sessionChords.contains(norm) {
            return "bad_command: system session chord (lock, log out, Force Quit) is never sent"
        }
        let appOnly = mode == .background || (mode == .drive && restrictClicksToTarget && targetApp != nil)
        if appOnly && Self.appOnlyChords.contains(norm) {
            return "bad_command: global system shortcut is refused in Background/Private mode; use `open` for apps"
        }
        return nil
    }

    func resolvePID(at point: CGPoint?) -> pid_t? {
        if let bound = boundTarget() { return bound.pid }
        if let target = targetApp, let pid = ComputerApps.find(target)?.processIdentifier { return pid }
        if let p = point, let pid = ComputerApps.pidAt(p, excluding: [ownPID]) { return pid }
        if let last = lastPID { return last }
        if let front = ComputerApps.frontmost?.processIdentifier, front != ownPID { return front }
        return nil
    }

    func releaseHeld() {
        guard let btn = heldButton, let at = pressedAt else { return }
        ComputerInjectedInput.shared.begin()
        defer { ComputerInjectedInput.shared.end() }
        let target: ComputerEventPoster.Target = mode == .drive ? .system : (resolvePID(at: at).map { .process($0) } ?? .system)
        poster.mouseUp(at: at, button: btn, to: target)
        heldButton = nil
        pressedAt = nil
    }

    func click(at point: CGPoint, button: String = "left", count: Int = 1) -> ComputerExecResult {
        if mode == .guide {
            return ComputerExecResult(ok: false, via: "refused", message: "", cursor: point, error: "guide_mode: Guide never acts; use point or draw instead")
        }
        if mode == .dryRun {
            return ComputerExecResult(ok: true, via: "dry-run", message: "Dry-run: would \(button)-click (\(Int(point.x)), \(Int(point.y)))", cursor: point)
        }
        ComputerInjectedInput.shared.begin()
        defer { ComputerInjectedInput.shared.end() }

        if mode == .background {
            guard let pid = resolvePID(at: point) else {
                return ComputerExecResult(ok: false, via: "background", message: "", cursor: point, error: "No target app found for background click")
            }
            lastPID = pid
            // AX-first for ordinary left click
            if button == "left" && count == 1 {
                let app = ComputerAXNode.application(pid: pid)
                if let hit = app.elementOrDeepest(at: point) {
                    if hit.isPressable && hit.perform(kAXPressAction) {
                        return ComputerExecResult(ok: true, via: "ax-press", message: "Pressed \(hit.description) in background", cursor: point)
                    }
                    if hit.isText && hit.set(kAXFocusedAttribute, kCFBooleanTrue) {
                        return ComputerExecResult(ok: true, via: "ax-focus", message: "Focused \(hit.description) in background", cursor: point)
                    }
                }
            }
            poster.click(at: point, button: button, count: count, to: .process(pid))
            return ComputerExecResult(ok: true, via: "pid-events", message: "Sent \(button)-click to pid \(pid) without moving pointer", cursor: point)
        }

        // Drive mode
        guard driveConsent else {
            return ComputerExecResult(ok: false, via: "refused", message: "", cursor: point, error: "drive_consent_required: enable Allow Drive in Settings or switch to Background mode")
        }
        if restrictClicksToTarget, let blocker = privateClickBlocker(at: point) {
            return ComputerExecResult(ok: false, via: "refused", message: "", cursor: point, error: "off_target_window: blocked by \(blocker)")
        }
        poster.click(at: point, button: button, count: count, to: .system)
        return ComputerExecResult(ok: true, via: "hid-events", message: "Clicked (\(Int(point.x)), \(Int(point.y)))", cursor: point)
    }

    func actOnElement(_ entry: ComputerElementEntry<ComputerAXNode>, action: String, text: String? = nil, confirmed: Bool = false) -> ComputerExecResult {
        let center = entry.ref.frame.map { CGPoint(x: $0.midX, y: $0.midY) }
        if mode == .guide {
            return ComputerExecResult(ok: false, via: "refused", message: "", cursor: center, error: "guide_mode: Guide never acts")
        }
        if let err = ComputerElementCheck.changed(was: entry.snapshot, now: ComputerElementReader.snapshot(entry.ref)) {
            return ComputerExecResult(ok: false, via: "stale", message: "", cursor: center, error: err)
        }
        if entry.ref.isSecure && action == "type" && !confirmed {
            return ComputerExecResult(ok: false, via: "refused", message: "", cursor: center, error: "secure_field: typing into a password field requires explicit confirmation")
        }
        if mode == .dryRun {
            return ComputerExecResult(ok: true, via: "dry-run", message: "Dry-run: would \(action) #\(entry.info.id) (\(entry.info.role))", cursor: center)
        }
        ComputerInjectedInput.shared.begin()
        defer { ComputerInjectedInput.shared.end() }
        lastPID = entry.snapshot.pid

        switch action {
        case "press":
            if entry.ref.perform(kAXPressAction) {
                return ComputerExecResult(ok: true, via: "ax-press", message: "Pressed #\(entry.info.id) (\(entry.info.role))", cursor: center)
            }
            if let center { return click(at: center) }
            return ComputerExecResult(ok: false, via: "ax-press", message: "", error: "Element #\(entry.info.id) could not be pressed")
        case "focus":
            if entry.ref.set(kAXFocusedAttribute, kCFBooleanTrue) {
                return ComputerExecResult(ok: true, via: "ax-focus", message: "Focused #\(entry.info.id) (\(entry.info.role))", cursor: center)
            }
            if let center { return click(at: center) }
            return ComputerExecResult(ok: false, via: "ax-focus", message: "", error: "Element #\(entry.info.id) could not be focused")
        case "type":
            let payload = text ?? ""
            _ = entry.ref.set(kAXFocusedAttribute, kCFBooleanTrue)
            if mode == .background && !entry.ref.isSecure && entry.ref.isSettable(kAXValueAttribute) {
                let existing = entry.ref.value ?? ""
                let nextVal = existing + payload
                if entry.ref.set(kAXValueAttribute, nextVal as CFString) {
                    // 200 ms AXValue settle verification (Freefall Chromium/Electron duplicate-type guard)
                    let deadline = ProcessInfo.processInfo.systemUptime + 0.2
                    while ProcessInfo.processInfo.systemUptime < deadline {
                        if let current = entry.ref.value, current.contains(payload) {
                            return ComputerExecResult(ok: true, via: "ax-value", message: "Typed into #\(entry.info.id)", cursor: center)
                        }
                        usleep(20_000)
                    }
                }
            }
            let target: ComputerEventPoster.Target = mode == .drive ? .system : .process(entry.snapshot.pid)
            poster.typeUnicode(payload, to: target)
            return ComputerExecResult(ok: true, via: mode == .drive ? "hid-events" : "pid-events",
                                      message: "Typed into #\(entry.info.id)", cursor: center)
        default:
            return ComputerExecResult(ok: false, via: "refused", message: "", error: "Unknown element action \(action)")
        }
    }

    func typeText(_ text: String, confirmed: Bool = false) -> ComputerExecResult {
        if mode == .guide {
            return ComputerExecResult(ok: false, via: "refused", message: "", error: "guide_mode: Guide never types")
        }
        if IsSecureEventInputEnabled() && !confirmed {
            return ComputerExecResult(ok: false, via: "refused", message: "", error: "secure_field: typing while Secure Input is active requires explicit confirmation")
        }
        if mode == .dryRun {
            return ComputerExecResult(ok: true, via: "dry-run", message: "Dry-run: would type \(text.count) characters")
        }
        ComputerInjectedInput.shared.begin()
        defer { ComputerInjectedInput.shared.end() }
        if mode == .background {
            guard let pid = resolvePID(at: nil) else {
                return ComputerExecResult(ok: false, via: "background", message: "", error: "No target app found for background typing")
            }
            poster.typeUnicode(text, to: .process(pid))
            return ComputerExecResult(ok: true, via: "pid-events", message: "Typed text into pid \(pid)")
        }
        guard driveConsent else {
            return ComputerExecResult(ok: false, via: "refused", message: "", error: "drive_consent_required: enable Allow Drive in Settings")
        }
        poster.typeUnicode(text, to: .system)
        return ComputerExecResult(ok: true, via: "hid-events", message: "Typed text")
    }

    func pressKeys(_ keys: [String]) -> ComputerExecResult {
        if mode == .guide {
            return ComputerExecResult(ok: false, via: "refused", message: "", error: "guide_mode: Guide never presses keys")
        }
        if let why = refusedChord(keys) {
            return ComputerExecResult(ok: false, via: "refused", message: "", error: why)
        }
        if mode == .dryRun {
            return ComputerExecResult(ok: true, via: "dry-run", message: "Dry-run: would press \(keys.joined(separator: "+"))")
        }
        ComputerInjectedInput.shared.begin()
        defer { ComputerInjectedInput.shared.end() }
        if mode == .background {
            guard let pid = resolvePID(at: nil) else {
                return ComputerExecResult(ok: false, via: "background", message: "", error: "No target app found for background key press")
            }
            let ok = poster.pressChord(keys, to: .process(pid))
            return ComputerExecResult(ok: ok, via: "pid-events", message: ok ? "Pressed \(keys.joined(separator: "+")) in background" : "",
                                      error: ok ? nil : "Unknown key in chord \(keys.joined(separator: "+"))")
        }
        guard driveConsent else {
            return ComputerExecResult(ok: false, via: "refused", message: "", error: "drive_consent_required: enable Allow Drive in Settings")
        }
        let ok = poster.pressChord(keys, to: .system)
        return ComputerExecResult(ok: ok, via: "hid-events", message: ok ? "Pressed \(keys.joined(separator: "+"))" : "",
                                  error: ok ? nil : "Unknown key in chord \(keys.joined(separator: "+"))")
    }

    func scroll(at point: CGPoint, dx: Int, dy: Int) -> ComputerExecResult {
        if mode == .guide {
            return ComputerExecResult(ok: false, via: "refused", message: "", cursor: point, error: "guide_mode: Guide never scrolls")
        }
        if mode == .dryRun {
            return ComputerExecResult(ok: true, via: "dry-run", message: "Dry-run: would scroll (\(dx), \(dy))", cursor: point)
        }
        ComputerInjectedInput.shared.begin()
        defer { ComputerInjectedInput.shared.end() }
        let target: ComputerEventPoster.Target
        if mode == .background {
            guard let pid = resolvePID(at: point) else {
                return ComputerExecResult(ok: false, via: "background", message: "", cursor: point, error: "No target app found for background scroll")
            }
            target = .process(pid)
        } else {
            guard driveConsent else {
                return ComputerExecResult(ok: false, via: "refused", message: "", cursor: point, error: "drive_consent_required: enable Allow Drive in Settings")
            }
            target = .system
        }
        poster.scroll(at: point, dx: dx, dy: dy, to: target)
        return ComputerExecResult(ok: true, via: mode == .drive ? "hid-events" : "pid-events",
                                  message: "Scrolled (\(dx), \(dy))", cursor: point)
    }

    func drag(from start: CGPoint, to end: CGPoint) -> ComputerExecResult {
        if mode == .guide {
            return ComputerExecResult(ok: false, via: "refused", message: "", cursor: end, error: "guide_mode: Guide never drags")
        }
        if mode == .dryRun {
            return ComputerExecResult(ok: true, via: "dry-run", message: "Dry-run: would drag to (\(Int(end.x)), \(Int(end.y)))", cursor: end)
        }
        ComputerInjectedInput.shared.begin()
        defer { ComputerInjectedInput.shared.end() }
        let target: ComputerEventPoster.Target
        if mode == .background {
            guard let pid = resolvePID(at: start) else {
                return ComputerExecResult(ok: false, via: "background", message: "", error: "No target app found for background drag")
            }
            target = .process(pid)
        } else {
            guard driveConsent else {
                return ComputerExecResult(ok: false, via: "refused", message: "", error: "drive_consent_required: enable Allow Drive in Settings")
            }
            target = .system
        }
        pressedAt = start
        heldButton = "left"
        poster.drag(from: start, to: end, to: target)
        pressedAt = nil
        heldButton = nil
        return ComputerExecResult(ok: true, via: mode == .drive ? "hid-events" : "pid-events",
                                  message: "Dragged to (\(Int(end.x)), \(Int(end.y)))", cursor: end)
    }

    func openTarget(_ raw: String) -> ComputerExecResult {
        if mode == .guide {
            return ComputerExecResult(ok: false, via: "refused", message: "", error: "guide_mode: Guide never opens apps or links")
        }
        do {
            if let url = try ComputerOpenTarget.linkURL(raw) {
                if mode == .dryRun {
                    return ComputerExecResult(ok: true, via: "dry-run", message: "Dry-run: would open link \(url.absoluteString)")
                }
                let config = NSWorkspace.OpenConfiguration()
                config.activates = (mode == .drive)
                NSWorkspace.shared.open(url, configuration: config)
                return ComputerExecResult(ok: true, via: "open", message: "Opened \(url.absoluteString)")
            }
        } catch let err as ComputerOpenTarget.LinkError {
            return ComputerExecResult(ok: false, via: "refused", message: "", error: "\(err.rawValue): refused link '\(raw)'")
        } catch {}

        guard let resolved = ComputerOpenTarget.resolve(raw) else {
            return ComputerExecResult(ok: false, via: "refused", message: "", error: "open_not_found: could not resolve app or folder '\(raw)'")
        }
        if mode == .dryRun {
            return ComputerExecResult(ok: true, via: "dry-run", message: "Dry-run: would open \(raw)")
        }
        let config = NSWorkspace.OpenConfiguration()
        config.activates = (mode == .drive)
        switch resolved {
        case .app(let path):
            NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: path), configuration: config)
            return ComputerExecResult(ok: true, via: mode == .background ? "open-bg" : "open", message: "Opened \(URL(fileURLWithPath: path).lastPathComponent)")
        case .folder(let path):
            NSWorkspace.shared.open(URL(fileURLWithPath: path), configuration: config)
            return ComputerExecResult(ok: true, via: "open", message: "Opened folder \(path)")
        case .link(let url):
            NSWorkspace.shared.open(url, configuration: config)
            return ComputerExecResult(ok: true, via: "open", message: "Opened \(url.absoluteString)")
        }
    }

    private func privateClickBlocker(at point: CGPoint) -> String? {
        guard let targetName = targetApp, let targetPID = ComputerApps.find(targetName)?.processIdentifier else {
            return "no running target app"
        }
        let own = ComputerOwnWindows.snapshot()
        for r in own.takingClicks where r.contains(point) { return "Crok Desktop overlay" }
        guard let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            return nil
        }
        for w in info {
            guard let b = w[kCGWindowBounds as String] as? [String: CGFloat] else { continue }
            if let a = (w[kCGWindowAlpha as String] as? NSNumber)?.doubleValue, a <= 0 { continue }
            let owner = (w[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value
            if owner == ownPID, let n = (w[kCGWindowNumber as String] as? NSNumber)?.intValue, own.clickThrough.contains(n) { continue }
            let rect = CGRect(x: b["X"] ?? 0, y: b["Y"] ?? 0, width: b["Width"] ?? 0, height: b["Height"] ?? 0)
            guard rect.contains(point) else { continue }
            if owner == targetPID { return nil }
            return (w[kCGWindowOwnerName as String] as? String) ?? "another window"
        }
        return "background area outside \(targetName)"
    }
}

// MARK: - Listen-Only CGEventTap (Esc×2 Kill Switch & User Takeover)

final class ComputerUserInputTap {
    var onDecision: ((ComputerInputArbiter.Decision, ComputerObservedInput) -> Void)?
    var onEscape: (() -> Void)?
    var agentBusy: () -> Bool = { false }
    private(set) var arbiter = ComputerInputArbiter()
    private(set) var error: String?

    private let clock: ComputerSessionClock
    private var tap: CFMachPort?
    private var source: CFRunLoopSource?

    var tolerance: ComputerPointerTolerance = .standard {
        didSet { arbiter.apply(tolerance) }
    }

    init(clock: ComputerSessionClock) { self.clock = clock }

    static let mask: CGEventMask = {
        let types: [CGEventType] = [
            .keyDown, .keyUp, .flagsChanged, .leftMouseDown, .rightMouseDown, .otherMouseDown,
            .leftMouseUp, .mouseMoved, .leftMouseDragged, .rightMouseDragged, .scrollWheel,
        ]
        return types.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << $1.rawValue) }
    }()

    static let modifierMask: UInt64 = (
        CGEventFlags.maskAlphaShift.rawValue | CGEventFlags.maskShift.rawValue
            | CGEventFlags.maskControl.rawValue | CGEventFlags.maskAlternate.rawValue
            | CGEventFlags.maskCommand.rawValue | CGEventFlags.maskSecondaryFn.rawValue
    )

    static func observe(_ type: CGEventType, _ event: CGEvent, time: Double) -> ComputerObservedInput? {
        let kind: ComputerObservedInput.Kind
        switch type {
        case .keyDown: kind = .keyDown
        case .keyUp: kind = .keyUp
        case .flagsChanged: kind = .flagsChanged
        case .leftMouseDown, .rightMouseDown, .otherMouseDown: kind = .mouseDown
        case .leftMouseUp, .rightMouseUp, .otherMouseUp: kind = .mouseUp
        case .mouseMoved: kind = .mouseMove
        case .leftMouseDragged, .rightMouseDragged, .otherMouseDragged: kind = .mouseDrag
        case .scrollWheel: kind = .scroll
        default: return nil
        }
        let isKey = kind == .keyDown || kind == .keyUp || kind == .flagsChanged
        let code = (kind == .keyDown || kind == .keyUp) ? UInt16(event.getIntegerValueField(.keyboardEventKeycode)) : nil
        let p = isKey ? nil : Optional(event.location)
        let flags = kind == .flagsChanged ? Optional(event.flags.rawValue & modifierMask) : nil
        return ComputerObservedInput(kind: kind, keyCode: code,
                                     userData: event.getIntegerValueField(.eventSourceUserData),
                                     time: time, x: p.map { Double($0.x) }, y: p.map { Double($0.y) }, flags: flags)
    }

    @discardableResult
    func handle(_ input: ComputerObservedInput) -> ComputerInputArbiter.Decision {
        if input.kind == .keyDown, input.keyCode == ComputerEventTag.escapeKeyCode, !input.isOurs {
            onEscape?()
        }
        let d = arbiter.observe(input, agentBusy: agentBusy())
        if d != .ignore { onDecision?(d, input) }
        return d
    }

    func resetKillSwitch() { arbiter.killSwitch.reset() }

    @discardableResult
    func start() -> Bool {
        guard tap == nil else { return true }
        let ref = Unmanaged.passUnretained(self).toOpaque()
        let cb: CGEventTapCallBack = { _, type, event, refcon in
            guard let refcon else { return Unmanaged.passUnretained(event) }
            let me = Unmanaged<ComputerUserInputTap>.fromOpaque(refcon).takeUnretainedValue()
            if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
                if let t = me.tap { CGEvent.tapEnable(tap: t, enable: true) }
            } else if let o = ComputerUserInputTap.observe(type, event, time: me.clock.now()) {
                me.handle(o)
            }
            return Unmanaged.passUnretained(event)
        }
        guard let t = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
                                        eventsOfInterest: Self.mask, callback: cb, userInfo: ref) else {
            error = "Grant Accessibility or Input Monitoring for global Esc×2 and takeover detection."
            return false
        }
        tap = t
        source = CFMachPortCreateRunLoopSource(nil, t, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: t, enable: true)
        error = nil
        return true
    }

    func stop() {
        if let t = tap { CGEvent.tapEnable(tap: t, enable: false) }
        if let s = source { CFRunLoopRemoveSource(CFRunLoopGetMain(), s, .commonModes) }
        tap = nil
        source = nil
    }
}

// MARK: - Opt-In On-Device Speech Synthesizer

final class ComputerSpeechEngine {
    private let synth = AVSpeechSynthesizer()
    var enabled = false

    func speak(_ text: String) {
        guard enabled else { return }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let utterance = AVSpeechUtterance(string: trimmed)
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        synth.speak(utterance)
    }

    func stop() {
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
    }
}

// MARK: - Carbon Global Hotkey (Press & Release)

final class ComputerGlobalHotkey {
    private var ref: EventHotKeyRef?
    private var handler: EventHandlerRef?
    private let id: UInt32
    private let down: () -> Void
    private let up: () -> Void
    private(set) var registered = false

    init(id: UInt32, shortcut: ComputerShortcut, down: @escaping () -> Void, up: @escaping () -> Void = {}) {
        self.id = id
        self.down = down
        self.up = up
        var types = [
            EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
            EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased)),
        ]
        let me = Unmanaged.passUnretained(self).toOpaque()
        InstallEventHandler(GetApplicationEventTarget(), { _, event, data in
            guard let data, let event else { return OSStatus(eventNotHandledErr) }
            let hk = Unmanaged<ComputerGlobalHotkey>.fromOpaque(data).takeUnretainedValue()
            var hid = EventHotKeyID()
            GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
                              MemoryLayout<EventHotKeyID>.size, nil, &hid)
            guard hid.id == hk.id else { return OSStatus(eventNotHandledErr) }
            if GetEventKind(event) == UInt32(kEventHotKeyPressed) { hk.down() } else { hk.up() }
            return noErr
        }, 2, &types, me, &handler)
        let status = RegisterEventHotKey(UInt32(shortcut.keyCode), shortcut.carbonModifiers,
                                         EventHotKeyID(signature: OSType(0x4352_4B43), id: id),
                                         GetApplicationEventTarget(), 0, &ref)
        registered = (status == noErr)
    }

    deinit {
        if let ref { UnregisterEventHotKey(ref) }
        if let handler { RemoveEventHandler(handler) }
    }
}
