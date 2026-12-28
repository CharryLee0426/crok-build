// Adapted from Freefall (https://github.com/walidboulanouar/freefall)
// Copyright (c) 2026 Freefall contributors
// Licensed under the MIT License.

import AppKit
import Combine
import QuartzCore
import SwiftUI

// MARK: - Skydive / Freefall Companion Design Tokens

enum ComputerTheme {
    private static func dynamic(_ light: UInt32, _ dark: UInt32, la: CGFloat = 1, da: CGFloat = 1) -> Color {
        Color(nsColor: NSColor(name: nil) { app in
            let isDark = app.bestMatch(from: [.darkAqua, .vibrantDark, .accessibilityHighContrastDarkAqua]) != nil
            return isDark ? hexColor(dark, alpha: da) : hexColor(light, alpha: la)
        })
    }

    private static func hexColor(_ hex: UInt32, alpha: CGFloat = 1) -> NSColor {
        NSColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255,
                green: CGFloat((hex >> 8) & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255,
                alpha: alpha)
    }

    enum Palette {
        static let canopy = dynamic(0xFF6233, 0xFF7246)
        static let canopyHi = dynamic(0xFF8F61, 0xFF9C73)
        static let canopyDeep = dynamic(0xE34A1C, 0xF0582B)
        static let canopySoft = dynamic(0xFF6233, 0xFF7246, la: 0.12, da: 0.16)
        static let sky = dynamic(0x5E9BFF, 0x7EAFFF)
        static let hold = dynamic(0xF2A600, 0xFFBB2E)
        static let holdDeep = dynamic(0xD48A00, 0xE8A010)
        static let cutaway = dynamic(0xE3365A, 0xFF5577)
        static let landed = dynamic(0x1FA971, 0x38C98B)
        static let ink = dynamic(0x15171C, 0xF3F4F7)
        static let ink2 = dynamic(0x5A606C, 0xA4A9B5)
        static let ink3 = dynamic(0x8C919C, 0x6D7380)
        static let hairline = dynamic(0x15171C, 0xFFFFFF, la: 0.10, da: 0.09)
        static let hairlineStrong = dynamic(0x15171C, 0xFFFFFF, la: 0.16, da: 0.16)
        static let surface = dynamic(0xFFFFFF, 0x1D1F26)
        static let surfaceSunken = dynamic(0xF2F3F5, 0x15171C)
        static let materialTint = dynamic(0xFFFFFF, 0x1E2028, la: 0.72, da: 0.78)
    }

    enum Typography {
        static let title = Font.system(size: 15, weight: .semibold)
        static let headline = Font.system(size: 13, weight: .semibold)
        static let body = Font.system(size: 13)
        static let bubble = Font.system(size: 13.5, weight: .medium)
        static let label = Font.system(size: 12, weight: .semibold)
        static let callout = Font.system(size: 12)
        static let caption = Font.system(size: 11, weight: .medium)
        static let mono = Font.system(size: 11, design: .monospaced)
        static let monoStrong = Font.system(size: 11, weight: .semibold, design: .monospaced)
    }

    enum Radius {
        static let bubble: CGFloat = 14
        static let card: CGFloat = 10
        static let field: CGFloat = 8
    }

    enum Motion {
        static var reduce: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
        static func spring(_ r: Double, _ d: Double) -> Animation {
            reduce ? .easeOut(duration: 0.2) : .spring(response: r, dampingFraction: d)
        }
        static var snappy: Animation { spring(0.28, 0.82) }
        static var soft: Animation { spring(0.55, 0.90) }
    }

    enum Duration {
        static let fast = 0.18
        static let slow = 0.40
    }

    enum Buddy {
        static let size: CGFloat = 28
        static let tipToCenter = CGSize(width: 13, height: 13)
        static let restOffset = CGSize(width: 24, height: 20)
        static let breathPeriod: Double = 3.6
        static let trailSamples = 12
        static let trailStep: Double = 0.022
        static let maxTilt: Double = 40
        static let pillGap: CGFloat = 22

        private static let speedLock = NSLock()
        private static var _speed: ComputerCompanionSpeed = .fast
        static var speed: ComputerCompanionSpeed {
            get { speedLock.lock(); defer { speedLock.unlock() }; return _speed }
            set { speedLock.lock(); _speed = newValue; speedLock.unlock() }
        }

        static func flightDuration(_ d: CGFloat) -> Double {
            min(max(Double(d) / 2200, 0.14), 0.34) / speed.factor
        }

        static func arcLift(_ d: CGFloat) -> CGFloat { min(d * 0.18, 92) }
    }

    enum Accessibility {
        static var increaseContrast: Bool { NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast }
        static var reduceTransparency: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency }
    }

    static func gradientColors(for s: ComputerBuddyState) -> [Color] {
        switch s {
        case .waiting, .paused: return [Palette.hold.opacity(0.85), Palette.hold, Palette.holdDeep]
        case .error: return [Palette.cutaway.opacity(0.85), Palette.cutaway, Palette.cutaway]
        default: return [Palette.canopyHi, Palette.canopy, Palette.canopyDeep]
        }
    }

    static func bodyGradient(for s: ComputerBuddyState) -> LinearGradient {
        LinearGradient(colors: gradientColors(for: s), startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}

struct ComputerFloatingSurface<S: Shape>: ViewModifier {
    let shape: S
    let material: Material

    func body(content: Content) -> some View {
        let solid = ComputerTheme.Accessibility.reduceTransparency || ComputerTheme.Accessibility.increaseContrast
        content
            .background {
                if solid {
                    shape.fill(ComputerTheme.Palette.surface)
                } else {
                    shape.fill(material).overlay(shape.fill(ComputerTheme.Palette.materialTint))
                }
            }
            .overlay(shape.stroke(ComputerTheme.Accessibility.increaseContrast
                                  ? ComputerTheme.Palette.ink.opacity(0.35) : ComputerTheme.Palette.hairline,
                                  lineWidth: ComputerTheme.Accessibility.increaseContrast ? 1 : 0.5))
            .shadow(color: .black.opacity(0.16), radius: 9, y: 6)
            .shadow(color: .black.opacity(0.10), radius: 1, y: 1)
    }
}

extension View {
    func computerFloatingSurface<S: Shape>(_ shape: S, material: Material = .ultraThinMaterial) -> some View {
        modifier(ComputerFloatingSurface(shape: shape, material: material))
    }
}

// MARK: - Companion State & Quadratic Bezier Flight

enum ComputerBuddyState: String, CaseIterable, Sendable {
    case idle, listening, thinking, working, waiting, paused, error, done

    init(label: String) {
        switch label.lowercased() {
        case "listening": self = .listening
        case "thinking": self = .thinking
        case "working": self = .working
        case "paused": self = .paused
        case "waiting", "waiting for you": self = .waiting
        case "error": self = .error
        case "done": self = .done
        default: self = .idle
        }
    }

    var word: String {
        switch self {
        case .idle: return ""
        case .listening: return L10n.t("device_state_listening", "Listening")
        case .thinking: return L10n.t("device_state_thinking", "Thinking")
        case .working: return L10n.t("device_state_working", "Working")
        case .waiting: return L10n.t("device_state_waiting", "Waiting for you")
        case .paused: return L10n.t("device_state_paused", "Paused")
        case .error: return L10n.t("device_state_error", "Error")
        case .done: return L10n.t("device_state_done", "Done")
        }
    }

    var dot: Color {
        switch self {
        case .waiting, .paused: return ComputerTheme.Palette.hold
        case .error: return ComputerTheme.Palette.cutaway
        case .done: return ComputerTheme.Palette.landed
        default: return ComputerTheme.Palette.canopy
        }
    }

    var usesCanopy: Bool { !(self == .waiting || self == .paused || self == .error) }
}

/// Quadratic Bezier flight that arcs over (up-screen) toward the target of an action.
struct ComputerFlight: Equatable, Sendable {
    var start: CGPoint
    var control: CGPoint
    var end: CGPoint
    var duration: Double
    var startTime: Double

    static func plan(from s: CGPoint, to t: CGPoint, at time: Double) -> ComputerFlight {
        let dx = t.x - s.x, dy = t.y - s.y
        let d = max(0.001, hypot(dx, dy))
        let mid = CGPoint(x: (s.x + t.x) / 2, y: (s.y + t.y) / 2)
        var n = CGPoint(x: -dy / d, y: dx / d)
        if n.y > 0 || (n.y == 0 && n.x > 0) { n = CGPoint(x: -n.x, y: -n.y) }
        let lift = ComputerTheme.Buddy.arcLift(d)
        let c = CGPoint(x: mid.x + n.x * lift, y: mid.y + n.y * lift)
        return ComputerFlight(start: s, control: c, end: t, duration: ComputerTheme.Buddy.flightDuration(d), startTime: time)
    }

    static func easeInOutCubic(_ u: Double) -> Double {
        u < 0.5 ? 4 * u * u * u : 1 - pow(-2 * u + 2, 3) / 2
    }

    func progress(at time: Double) -> Double { min(max((time - startTime) / duration, 0), 1) }
    func finished(at time: Double) -> Bool { time >= startTime + duration }

    func point(_ e: Double) -> CGPoint {
        let a = (1 - e) * (1 - e), b = 2 * (1 - e) * e, c = e * e
        return CGPoint(x: a * start.x + b * control.x + c * end.x, y: a * start.y + b * control.y + c * end.y)
    }

    func tangent(_ e: Double) -> CGPoint {
        CGPoint(x: 2 * (1 - e) * (control.x - start.x) + 2 * e * (end.x - control.x),
                y: 2 * (1 - e) * (control.y - start.y) + 2 * e * (end.y - control.y))
    }

    func pose(at time: Double) -> (point: CGPoint, tilt: Double, scale: Double) {
        let u = progress(at: time)
        let e = Self.easeInOutCubic(u)
        let tan = tangent(e)
        var angle = atan2(tan.y, tan.x) * 180 / .pi + 135
        while angle > 180 { angle -= 360 }
        while angle < -180 { angle += 360 }
        let w = sin(.pi * u)
        let tilt = max(-ComputerTheme.Buddy.maxTilt, min(ComputerTheme.Buddy.maxTilt, angle * w))
        return (point(e), tilt, 1 + 0.12 * w)
    }

    func trail(at time: Double) -> [(CGPoint, CGFloat, Double)] {
        guard !finished(at: time) else { return [] }
        var out: [(CGPoint, CGFloat, Double)] = []
        let n = ComputerTheme.Buddy.trailSamples
        for i in 1...n {
            let t = time - Double(i) * ComputerTheme.Buddy.trailStep
            guard t > startTime else { break }
            let k = Double(i - 1) / Double(n - 1)
            out.append((point(Self.easeInOutCubic(progress(at: t))), CGFloat(7 - 6 * k), 0.45 * (1 - k)))
        }
        return out
    }
}

// MARK: - Companion Buddy Model (60 Hz)

final class ComputerBuddyModel: ObservableObject {
    struct Pose: Equatable {
        var tip: CGPoint = .zero
        var tilt: Double = 0
        var scale: Double = 1
        var breath: Double = 0
        var trail: [TrailDot] = []
        var shake: CGFloat = 0
        var time: Double = 0
    }

    struct TrailDot: Equatable, Identifiable {
        var id: Int
        var point: CGPoint
        var size: CGFloat
        var alpha: Double
    }

    struct Bubble: Equatable {
        enum Style: Equatable { case transcript, say }
        var text: String
        var style: Style
        var start: Double

        func visible(at time: Double) -> Int {
            guard style == .say else { return text.count }
            let per = min(0.022, 0.9 / Double(max(1, text.count)))
            return min(text.count, max(0, Int((time - start) / per)))
        }

        func expired(at time: Double) -> Bool {
            guard style == .say else { return false }
            let typed = min(0.9, 0.022 * Double(text.count))
            let words = Double(text.split(separator: " ").count)
            return time > start + typed + 3 + 0.04 * words + ComputerTheme.Duration.slow
        }

        func opacity(at time: Double) -> Double {
            guard style == .say else { return 1 }
            let typed = min(0.9, 0.022 * Double(text.count))
            let words = Double(text.split(separator: " ").count)
            let fadeStart = start + typed + 3 + 0.04 * words
            return time < fadeStart ? 1 : max(0, 1 - (time - fadeStart) / ComputerTheme.Duration.slow)
        }
    }

    struct Confirm: Equatable {
        var id: String
        var summary: String
        var total: Double
        var start: Double
        var pausedFor: Double = 0
        var hoverStart: Double?

        func remaining(at time: Double) -> Double {
            let paused = pausedFor + (hoverStart.map { time - $0 } ?? 0)
            return max(0, total - (time - start - paused))
        }
    }

    enum ConfirmSource: String, Sendable {
        case click, key, accessibility, program
    }

    static let approveSettle = 0.5
    static let guideHoldSeconds = 6.0

    @Published var state: ComputerBuddyState = .idle
    @Published var labelText: String = ""
    @Published private(set) var pose = Pose()
    @Published var bubble: Bubble?
    @Published var confirm: Confirm?
    @Published var micLevel: Double = 0
    @Published var visible = true
    @Published private(set) var burstStart: Double?
    @Published private(set) var ripple: (point: CGPoint, time: Double)?

    // The overlay stays mounted for speech, status, and approvals. A bridge or
    // instant command may point or draw without starting a planner run.
    var showsCursor: Bool {
        guard visible, state != .waiting, state != .paused, state != .error else { return false }
        return state == .working || flight != nil || tracePath != nil || holdUntil != nil
    }

    var followPointer = true
    var pillRect: CGRect?
    var onStop: (() -> Void)?
    var onConfirm: ((String, Bool) -> Void)?
    var clock: () -> Double = { CACurrentMediaTime() }
    var injectedReason: () -> String? = { ComputerBuddyModel.liveInjectedReason() }

    private var flight: ComputerFlight?
    private var landing: [(Double, () -> Void)] = []
    private var velocity = CGPoint.zero
    private var lastAdvance: Double = 0
    private var lastStateChange: Double = 0
    private var stateRevision: UInt = 0
    private var errorStart: Double?
    private var stateReset: Double?
    private var rawLevel: Double = 0
    private var holdUntil: Double?
    private var tracePath: (points: [CGPoint], start: Double, duration: Double)?
    private var flightRipples = true

    init() {
        let p = ComputerDisplays.pointer
        pose.tip = CGPoint(x: p.x + ComputerTheme.Buddy.restOffset.width,
                           y: p.y + ComputerTheme.Buddy.restOffset.height)
    }

    static var now: Double { CACurrentMediaTime() }

    static func liveInjectedReason() -> String? {
        if let e = (NSApp as NSApplication?)?.currentEvent, ComputerInjectedInput.isOurs(e.cgEvent) {
            return "event was posted by Crok"
        }
        return ComputerInjectedInput.shared.posting ? "Crok was posting input" : nil
    }

    static func approvalRefusal(sinceShown: Double, injected: String?) -> String? {
        if sinceShown < approveSettle { return "arrived within the \(approveSettle) s settle window" }
        return injected
    }

    func set(state s: ComputerBuddyState, text: String? = nil) {
        stateRevision &+= 1
        let changed = s != state
        if s == .paused || s == .error {
            cancelMotion()
        }
        state = s
        labelText = text ?? s.word
        if changed { lastStateChange = Self.now }
        errorStart = s == .error ? Self.now : nil
        if s == .done { burstStart = Self.now }
        stateReset = (s == .error || s == .done) ? Self.now + 4 : nil
        if s != .waiting, let c = confirm {
            confirm = nil
            onConfirm?(c.id, false)
        }
    }

    func beginObservation() -> () -> Void {
        set(state: .working, text: L10n.t("device_state_observing", "Looking…"))
        let revision = stateRevision
        return { [weak self] in
            guard let self, self.stateRevision == revision else { return }
            self.set(state: .idle)
        }
    }

    func showError(_ text: String) {
        set(state: .error, text: String(text.prefix(40)))
    }

    func say(_ text: String) { bubble = Bubble(text: text, style: .say, start: Self.now) }
    func transcript(_ text: String) { bubble = Bubble(text: text, style: .transcript, start: Self.now) }
    func clearBubble() { bubble = nil }
    func setMicLevel(_ level: Double) { rawLevel = min(1, max(0, level)) }

    func requestConfirm(id: String, summary: String, countdown: Double = 8.0) {
        // The single pill can represent only one request. Never strand another bridge client
        // by replacing its continuation or asking while the countdown timer is hidden.
        guard visible, confirm == nil else {
            onConfirm?(id, false)
            return
        }
        confirm = Confirm(id: id, summary: summary, total: max(1, countdown), start: clock())
        set(state: .waiting, text: ComputerBuddyState.waiting.word)
    }

    func answerConfirm(_ approved: Bool, source: ConfirmSource = .program) {
        guard let c = confirm else { return }
        if approved, c.remaining(at: clock()) <= 0 {
            answerConfirm(false)
            return
        }
        if approved, Self.approvalRefusal(sinceShown: clock() - c.start, injected: injectedReason()) != nil {
            return
        }
        confirm = nil
        onConfirm?(c.id, approved)
        // Approval alone does not mean an action started. The client may disconnect.
        set(state: .idle)
    }

    func hoverConfirm(_ inside: Bool) {
        guard var c = confirm else { return }
        let t = Self.now
        if inside, c.hoverStart == nil { c.hoverStart = t }
        if !inside, let h = c.hoverStart { c.pausedFor += t - h; c.hoverStart = nil }
        confirm = c
    }

    func point(to target: CGPoint, hold: Double = ComputerBuddyModel.guideHoldSeconds) {
        fly(to: target)
        holdUntil = Self.now + hold + (flight?.duration ?? 0)
    }

    func fly(to target: CGPoint, ripple: Bool = true, then: (() -> Void)? = nil) {
        let t = Self.now
        holdUntil = nil
        flightRipples = ripple
        if ComputerTheme.Motion.reduce {
            pose.tip = target
            flight = nil
            if let then { landing.append((t + 0.12, then)) }
            return
        }
        flight = ComputerFlight.plan(from: pose.tip, to: target, at: t)
        if let then, let f = flight { landing.append((f.startTime + f.duration + 0.05, then)) }
    }

    @discardableResult
    func trace(_ points: [CGPoint], duration: Double) -> Double {
        guard let first = points.first, !ComputerTheme.Motion.reduce else { return 0 }
        fly(to: first, ripple: false)
        let t = Self.now
        let begin = (flight.map { $0.startTime + $0.duration } ?? t) + 0.05
        tracePath = (points, begin, duration)
        holdUntil = begin + duration + 1.5
        return begin - t
    }

    func clickRipple(at p: CGPoint) { ripple = (p, Self.now) }

    func cancelMotion() {
        clearHold()
        flight = nil
        landing.removeAll()
        ripple = nil
        pose.trail = []
        pose.tilt = 0
        pose.scale = 1
        velocity = .zero
    }

    func clearHold() {
        holdUntil = nil
        tracePath = nil
    }

    func advance(pointer: CGPoint, now t: Double = ComputerBuddyModel.now) {
        let dt = lastAdvance == 0 ? 1.0 / 60 : min(0.05, t - lastAdvance)
        lastAdvance = t
        var p = pose
        p.time = t
        let tau = rawLevel > micLevel ? 0.04 : 0.18
        let lv = micLevel + (rawLevel - micLevel) * (1 - exp(-dt / tau))
        if abs(lv - micLevel) > 0.002 { micLevel = lv }

        if let tr = tracePath, t >= tr.start, flight.map({ $0.finished(at: t) }) ?? true {
            flight = nil
            let done = t >= tr.start + tr.duration
            p.tip = (done ? tr.points.last : ComputerPolyline.point(tr.points, at: (t - tr.start) / max(tr.duration, 0.01))) ?? p.tip
            p.trail = []
            p.tilt = 0
            p.scale = 1
            if done { tracePath = nil }
        } else if let f = flight {
            let pz = f.pose(at: t)
            p.tip = pz.point
            p.tilt = pz.tilt
            p.scale = pz.scale
            p.trail = f.trail(at: t).enumerated().map { TrailDot(id: $0.offset, point: $0.element.0, size: $0.element.1, alpha: $0.element.2) }
            if f.finished(at: t) {
                flight = nil
                p.trail = []
                p.tilt = 0
                p.scale = 1
                if flightRipples { clickRipple(at: f.end) }
            }
        } else if followPointer && state != .working && state != .waiting && !(holdUntil.map { t < $0 } ?? false) {
            let target = CGPoint(x: pointer.x + ComputerTheme.Buddy.restOffset.width,
                                 y: pointer.y + ComputerTheme.Buddy.restOffset.height)
            let k = 180.0, damp = 2 * sqrt(k) * 0.78
            let ax = k * (target.x - p.tip.x) - damp * velocity.x
            let ay = k * (target.y - p.tip.y) - damp * velocity.y
            velocity = CGPoint(x: velocity.x + ax * dt, y: velocity.y + ay * dt)
            p.tip = CGPoint(x: p.tip.x + velocity.x * dt, y: p.tip.y + velocity.y * dt)
            p.trail = []
        }

        if !landing.isEmpty {
            let due = landing.filter { $0.0 <= t }
            landing.removeAll { $0.0 <= t }
            due.forEach { $0.1() }
        }
        if !ComputerTheme.Motion.reduce, flight == nil, t - lastStateChange > 2 {
            p.breath = (1 - cos(2 * .pi * (t - lastStateChange - 2) / ComputerTheme.Buddy.breathPeriod)) / 2
        } else {
            p.breath = 0
        }
        if let e = errorStart, t - e < 0.4, !ComputerTheme.Motion.reduce {
            p.shake = 6 * sin((t - e) / 0.4 * 3 * 2 * .pi) * (1 - (t - e) / 0.4)
        } else {
            p.shake = 0
        }
        if let r = stateReset, t > r { stateReset = nil; set(state: .idle, text: "") }
        if let b = bubble, b.expired(at: t) { bubble = nil }
        if let c = confirm, c.remaining(at: t) <= 0 { answerConfirm(false) }
        if let h = holdUntil, t >= h { holdUntil = nil; velocity = .zero }
        if let r = ripple, t - r.time > 0.6 { ripple = nil }
        if let b = burstStart, t - b > 0.7 { burstStart = nil }
        pose = p
    }
}

// MARK: - Companion Drop & Pills Views

struct ComputerDropShape: Shape {
    func path(in rect: CGRect) -> Path {
        let k = rect.width / 28
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: rect.minX + x * k, y: rect.minY + y * k) }
        var path = Path()
        path.move(to: p(3, 3))
        path.addLine(to: p(18.43, 7.34))
        let c = p(16, 16)
        let a0 = atan2(7.34 - 16, 18.43 - 16)
        let a1 = atan2(18.43 - 16, 7.34 - 16)
        path.addArc(center: c, radius: 9 * k, startAngle: .radians(a0), endAngle: .radians(a1), clockwise: false)
        path.closeSubpath()
        return path
    }
}

struct ComputerDropMark: View {
    var size: CGFloat = 16
    var body: some View {
        ZStack {
            ComputerDropShape().fill(ComputerTheme.bodyGradient(for: .idle))
            ComputerDropShape().stroke(.white.opacity(0.9), lineWidth: max(0.8, size * 0.06))
        }
        .frame(width: size, height: size)
    }
}

struct ComputerBuddyView: View {
    let state: ComputerBuddyState
    var micLevel: Double = 0
    var time: Double = 0
    var breath: Double = 0
    var burst: Double? = nil

    private var glow: (Color, CGFloat, CGFloat) {
        switch state {
        case .waiting, .paused: return (ComputerTheme.Palette.hold.opacity(0.45), 7, 4)
        case .error: return (ComputerTheme.Palette.cutaway.opacity(0.4), 6, 4)
        case .working: return (ComputerTheme.Palette.canopy.opacity(0.55), 10, 6)
        default: return (ComputerTheme.Palette.canopy.opacity(0.40), 6, 4)
        }
    }

    var body: some View {
        let reduce = ComputerTheme.Motion.reduce
        ZStack {
            if state == .listening {
                Circle().stroke(ComputerTheme.Palette.canopy, lineWidth: 1.6)
                    .frame(width: 22, height: 22)
                    .scaleEffect(reduce ? 1.3 : 1 + micLevel * 0.9)
                    .opacity(reduce ? 0.2 + micLevel * 0.5 : 0.55)
                    .position(x: 16, y: 16)
                if !reduce {
                    Circle().stroke(ComputerTheme.Palette.canopy, lineWidth: 1.2)
                        .frame(width: 22, height: 22)
                        .scaleEffect(1.3 + micLevel * 1.3)
                        .opacity(0.22)
                        .position(x: 16, y: 16)
                }
            }
            if let b = burst, b < 0.6 {
                Circle().stroke(ComputerTheme.Palette.landed, lineWidth: 2)
                    .frame(width: 22, height: 22)
                    .scaleEffect(0.6 + 1.6 * (b / 0.6))
                    .opacity(0.5 * (1 - b / 0.6))
                    .position(x: 16, y: 16)
            }
            ComputerDropShape().fill(ComputerTheme.bodyGradient(for: .idle)).opacity(state.usesCanopy ? 1 : 0)
            ComputerDropShape().fill(ComputerTheme.bodyGradient(for: state)).opacity(state.usesCanopy ? 0 : 1)
            if state == .thinking {
                let phase = time.truncatingRemainder(dividingBy: 1.1) / 1.1
                LinearGradient(colors: [.clear, .white.opacity(0.8), ComputerTheme.Palette.sky.opacity(0.5), .clear],
                               startPoint: .leading, endPoint: .trailing)
                    .frame(width: 14, height: 48)
                    .rotationEffect(.degrees(25))
                    .offset(x: -24 + 48 * CGFloat(phase))
                    .frame(width: 28, height: 28)
                    .clipped()
                    .mask(ComputerDropShape())
            }
            Ellipse().fill(.white.opacity(0.35)).frame(width: 9, height: 6)
                .rotationEffect(.degrees(-45)).position(x: 12.5, y: 12.5)
            ComputerDropShape().stroke(.white.opacity(0.95), lineWidth: 1.6)
            glyph
        }
        .frame(width: 28, height: 28)
        .compositingGroup()
        .shadow(color: glow.0, radius: glow.1, y: glow.2)
        .scaleEffect(1 + 0.035 * breath, anchor: UnitPoint(x: 16 / 28, y: 16 / 28))
        .offset(y: -1.5 * breath)
        .animation(.easeInOut(duration: ComputerTheme.Duration.fast), value: state)
        .accessibilityHidden(true)
    }

    @ViewBuilder private var glyph: some View {
        Group {
            switch state {
            case .paused, .waiting:
                HStack(spacing: 2.2) {
                    RoundedRectangle(cornerRadius: 0.8).frame(width: 2.2, height: 7)
                    RoundedRectangle(cornerRadius: 0.8).frame(width: 2.2, height: 7)
                }
            case .error:
                Text("!").font(.system(size: 10, weight: .heavy))
            case .done:
                Image(systemName: "checkmark").font(.system(size: 7.5, weight: .heavy))
            default:
                EmptyView()
            }
        }
        .foregroundStyle(.white)
        .position(x: 16, y: 16)
    }
}

struct ComputerLabelPill: View {
    let state: ComputerBuddyState
    let text: String
    var time: Double = 0
    var onStop: () -> Void

    var body: some View {
        HStack(spacing: 7) {
            Circle().fill(state.dot).frame(width: 6, height: 6)
                .opacity(state == .listening ? 0.55 + 0.45 * cos(2 * .pi * time / 1.2) : 1)
            Text(text).font(ComputerTheme.Typography.label).foregroundStyle(ComputerTheme.Palette.ink)
            Button(action: onStop) {
                ZStack {
                    Circle().fill(ComputerTheme.Palette.ink.opacity(0.10))
                    RoundedRectangle(cornerRadius: 1.5).fill(ComputerTheme.Palette.ink).frame(width: 7, height: 7)
                }
                .frame(width: 18, height: 18)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Stop task")
        }
        .padding(.leading, 10)
        .padding(.trailing, 4)
        .frame(height: 26)
        .computerFloatingSurface(Capsule(), material: .ultraThinMaterial)
        .fixedSize()
    }
}

struct ComputerConfirmPill: View {
    let summary: String
    let remaining: Double
    let total: Double
    var hovering = false
    var onApprove: (ComputerBuddyModel.ConfirmSource) -> Void
    var onCancel: () -> Void

    var body: some View {
        let secs = Int(remaining.rounded(.up))
        HStack(spacing: 8) {
            ZStack {
                Circle().stroke(hovering ? ComputerTheme.Palette.hold.opacity(0.2) : ComputerTheme.Palette.ink.opacity(0.12), lineWidth: 2.2)
                Circle().trim(from: 0, to: total > 0 ? remaining / total : 0)
                    .stroke(ComputerTheme.Palette.hold, style: StrokeStyle(lineWidth: 2.2, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text("\(secs)").font(ComputerTheme.Typography.monoStrong).foregroundStyle(ComputerTheme.Palette.ink)
            }
            .frame(width: 22, height: 22)
            Text(summary).font(ComputerTheme.Typography.label).foregroundStyle(ComputerTheme.Palette.ink).lineLimit(1)
            Text("in \(secs) s").font(ComputerTheme.Typography.callout.monospacedDigit()).foregroundStyle(ComputerTheme.Palette.ink2)
            Rectangle().fill(ComputerTheme.Palette.hairlineStrong).frame(width: 0.5, height: 18)
            Button(L10n.t("device_confirm_cancel", "Cancel"), action: onCancel)
                .buttonStyle(ComputerPillButtonStyle(color: ComputerTheme.Palette.ink, filled: true))
                .keyboardShortcut(.cancelAction)
            // Deliberately no Return shortcut so a synthetic Return can never self-approve.
            Button(L10n.t("device_confirm_now", "Now")) {
                let src: ComputerBuddyModel.ConfirmSource = {
                    switch (NSApp as NSApplication?)?.currentEvent?.type {
                    case .keyDown?, .keyUp?: return .key
                    default: return .click
                    }
                }()
                onApprove(src)
            }
            .buttonStyle(ComputerPillButtonStyle(color: ComputerTheme.Palette.canopy, filled: false))
        }
        .padding(.horizontal, 6)
        .frame(height: 34)
        .computerFloatingSurface(Capsule(), material: .ultraThinMaterial)
        .fixedSize()
    }
}

private struct ComputerPillButtonStyle: ButtonStyle {
    let color: Color
    let filled: Bool
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(ComputerTheme.Typography.label)
            .foregroundStyle(color)
            .padding(.horizontal, 9)
            .frame(height: 22)
            .background(Capsule().fill(filled ? ComputerTheme.Palette.ink.opacity(configuration.isPressed ? 0.14 : 0.07) : .clear))
            .contentShape(Capsule())
    }
}

struct ComputerBubbleShape: Shape {
    var tailOnLeft: Bool
    func path(in r: CGRect) -> Path {
        let tail: CGFloat = 8
        let rect = CGRect(x: tailOnLeft ? r.minX + tail : r.minX, y: r.minY, width: r.width - tail, height: r.height)
        var p = Path(roundedRect: rect, cornerRadius: min(ComputerTheme.Radius.bubble, rect.height / 2), style: .continuous)
        let cy = r.midY
        if tailOnLeft {
            p.move(to: CGPoint(x: rect.minX + 1, y: cy - 5))
            p.addQuadCurve(to: CGPoint(x: r.minX, y: cy), control: CGPoint(x: rect.minX - 2, y: cy - 1))
            p.addQuadCurve(to: CGPoint(x: rect.minX + 1, y: cy + 5), control: CGPoint(x: rect.minX - 2, y: cy + 1))
        } else {
            p.move(to: CGPoint(x: rect.maxX - 1, y: cy - 5))
            p.addQuadCurve(to: CGPoint(x: r.maxX, y: cy), control: CGPoint(x: rect.maxX + 2, y: cy - 1))
            p.addQuadCurve(to: CGPoint(x: rect.maxX - 1, y: cy + 5), control: CGPoint(x: rect.maxX + 2, y: cy + 1))
        }
        return p
    }
}

struct ComputerSpeechBubble: View {
    let bubble: ComputerBuddyModel.Bubble
    let time: Double
    let tailOnLeft: Bool

    var body: some View {
        let shown = String(bubble.text.prefix(bubble.visible(at: time)))
        HStack(spacing: 1) {
            Text(shown)
                .font(ComputerTheme.Typography.bubble)
                .foregroundStyle(bubble.style == .transcript ? ComputerTheme.Palette.ink2 : ComputerTheme.Palette.ink)
            if bubble.style == .transcript {
                Rectangle().fill(ComputerTheme.Palette.canopy).frame(width: 1.5, height: 15)
                    .opacity(time.truncatingRemainder(dividingBy: 1) < 0.5 ? 1 : 0)
            }
        }
        .lineLimit(4)
        .frame(maxWidth: 216, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.vertical, 9)
        .padding(.leading, 12 + (tailOnLeft ? 8 : 0))
        .padding(.trailing, 12 + (tailOnLeft ? 0 : 8))
        .computerFloatingSurface(ComputerBubbleShape(tailOnLeft: tailOnLeft), material: .regularMaterial)
        .opacity(bubble.opacity(at: time))
        .offset(y: -4 * (1 - bubble.opacity(at: time)))
        .accessibilityHidden(true)
    }
}

// MARK: - Companion Overlay Panel & Controller

private struct ComputerPillFrameKey: PreferenceKey {
    static var defaultValue: CGRect = .null
    static func reduce(value: inout CGRect, nextValue: () -> CGRect) {
        let n = nextValue()
        if !n.isNull { value = n }
    }
}

final class ComputerOverlayPanel: NSPanel {
    let displayID: CGDirectDisplayID

    init(screen: NSScreen, displayID: CGDirectDisplayID) {
        self.displayID = displayID
        super.init(contentRect: screen.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        level = .screenSaver
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        ignoresMouseEvents = true
        isReleasedWhenClosed = false
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = true
        collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        sharingType = .none
        setFrame(screen.frame, display: false)
    }

    override var ignoresMouseEvents: Bool {
        didSet { ComputerOwnWindows.set(windowNumber, ignoresMouseEvents: ignoresMouseEvents) }
    }
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    override func sendEvent(_ event: NSEvent) {
        if Self.dropsInjected(event.type, event.cgEvent) { return }
        super.sendEvent(event)
    }

    private static let inputTypes: Set<NSEvent.EventType> = [
        .keyDown, .keyUp, .flagsChanged, .leftMouseDown, .leftMouseUp,
        .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp,
    ]

    static func dropsInjected(_ type: NSEvent.EventType, _ event: CGEvent?) -> Bool {
        inputTypes.contains(type) && ComputerInjectedInput.isOurs(event)
    }
}

private struct ComputerOverlayRootView: View {
    @ObservedObject var model: ComputerBuddyModel
    let origin: CGPoint
    let size: CGSize

    private func local(_ p: CGPoint) -> CGPoint { CGPoint(x: p.x - origin.x, y: p.y - origin.y) }

    var body: some View {
        let pose = model.pose
        let tip = local(pose.tip)
        let center = CGPoint(x: tip.x + ComputerTheme.Buddy.tipToCenter.width,
                             y: tip.y + ComputerTheme.Buddy.tipToCenter.height)
        let onThisScreen = CGRect(origin: .zero, size: size).insetBy(dx: -60, dy: -60).contains(tip)
        ZStack(alignment: .topLeading) {
            Color.clear
            if model.showsCursor && !pose.trail.isEmpty && !ComputerTheme.Motion.reduce {
                Canvas { ctx, _ in
                    for d in pose.trail {
                        let p = local(d.point)
                        ctx.fill(Path(ellipseIn: CGRect(x: p.x - d.size / 2, y: p.y - d.size / 2, width: d.size, height: d.size)),
                                 with: .color(ComputerTheme.Palette.canopy.opacity(d.alpha)))
                    }
                }
                .allowsHitTesting(false)
            }
            if model.visible, let r = model.ripple {
                let k = max(0, (pose.time - r.time) / 0.6)
                Circle().stroke(ComputerTheme.Palette.canopy, lineWidth: 2)
                    .frame(width: 26, height: 26)
                    .scaleEffect(0.4 + 1.2 * k)
                    .opacity(max(0, 0.7 * (1 - k)))
                    .position(local(r.point))
                    .allowsHitTesting(false)
            }
            if model.visible && onThisScreen {
                if model.showsCursor {
                    ComputerBuddyView(state: model.state, micLevel: model.micLevel, time: pose.time,
                                      breath: pose.breath, burst: model.burstStart.map { pose.time - $0 })
                        .scaleEffect(pose.scale, anchor: UnitPoint(x: 16 / 28, y: 16 / 28))
                        .rotationEffect(.degrees(pose.tilt), anchor: UnitPoint(x: 16 / 28, y: 16 / 28))
                        .position(x: tip.x - 3 + 14 + pose.shake, y: tip.y - 3 + 14)
                        .allowsHitTesting(false)
                }
                if let b = model.bubble {
                    let flip = center.x + 24 + 240 > size.width
                    let w: CGFloat = 264, h: CGFloat = 140
                    let x = flip ? center.x - 16 - w / 2 : center.x + 16 + w / 2
                    ComputerSpeechBubble(bubble: b, time: pose.time, tailOnLeft: !flip)
                        .frame(width: w, height: h, alignment: flip ? .trailing : .leading)
                        .position(x: x, y: center.y)
                        .allowsHitTesting(false)
                }
                pillView(time: pose.time)
                    .background(GeometryReader { g in
                        Color.clear.preference(key: ComputerPillFrameKey.self, value: g.frame(in: .named("crokOverlay")))
                    })
                    .frame(width: 600, height: 60)
                    .position(x: center.x, y: center.y + ComputerTheme.Buddy.pillGap + 15)
            }
        }
        .coordinateSpace(name: "crokOverlay")
        .frame(width: size.width, height: size.height)
        .onPreferenceChange(ComputerPillFrameKey.self) { r in
            model.pillRect = r.isNull ? nil : r.offsetBy(dx: origin.x, dy: origin.y)
        }
    }

    @ViewBuilder private func pillView(time: Double) -> some View {
        Group {
            if let c = model.confirm {
                ComputerConfirmPill(summary: c.summary, remaining: c.remaining(at: time), total: c.total,
                                    hovering: c.hoverStart != nil,
                                    onApprove: { if model.confirm?.id == c.id { model.answerConfirm(true, source: $0) } },
                                    onCancel: { if model.confirm?.id == c.id { model.answerConfirm(false) } })
                    .onHover { model.hoverConfirm($0) }
            } else if model.state != .idle && !model.labelText.isEmpty {
                ComputerLabelPill(state: model.state, text: model.labelText, time: time, onStop: { model.onStop?() })
            }
        }
        .animation(ComputerTheme.Motion.snappy, value: model.state)
    }
}

@MainActor
final class ComputerOverlayController {
    let model = ComputerBuddyModel()
    let drawing = ComputerDrawOverlayController()
    private var panels: [ComputerOverlayPanel] = []
    private var timer: Timer?
    private var observer: NSObjectProtocol?

    func show() {
        drawing.show()
        rebuild()
        timer?.invalidate()
        let t = Timer(timeInterval: 1.0 / 60, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in self?.step() }
        }
        RunLoop.main.add(t, forMode: .common)
        timer = t
        if observer == nil {
            observer = NotificationCenter.default.addObserver(
                forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main
            ) { [weak self] _ in
                Task { @MainActor [weak self] in
                    guard self?.timer != nil else { return }
                    self?.drawing.rebuild()
                    self?.rebuild()
                }
            }
        }
    }

    func hide() {
        model.answerConfirm(false)
        model.cancelMotion()
        model.set(state: .idle)
        if let observer { NotificationCenter.default.removeObserver(observer) }
        observer = nil
        timer?.invalidate()
        timer = nil
        panels.forEach { $0.orderOut(nil) }
        ComputerOwnWindows.setTakingClicks([])
        drawing.hide()
    }

    func rebuild() {
        for p in panels {
            p.orderOut(nil)
            ComputerOwnWindows.set(p.windowNumber, ignoresMouseEvents: false)
        }
        panels = NSScreen.screens.map { screen in
            let id = (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? CGMainDisplayID()
            let p = ComputerOverlayPanel(screen: screen, displayID: id)
            let b = CGDisplayBounds(id)
            p.contentView = NSHostingView(rootView: ComputerOverlayRootView(model: model, origin: b.origin, size: b.size))
            p.orderFrontRegardless()
            ComputerOwnWindows.set(p.windowNumber, ignoresMouseEvents: p.ignoresMouseEvents)
            return p
        }
    }

    private func step() {
        let pointer = ComputerDisplays.pointer
        model.advance(pointer: pointer)
        drawing.step(pointer: pointer, now: model.pose.time)
        let pill = model.pillRect?.insetBy(dx: -2, dy: -2)
        ComputerOwnWindows.setTakingClicks(pill.map { [$0] } ?? [])
        let overPill = pill?.contains(pointer) ?? false
        for p in panels where p.ignoresMouseEvents == overPill {
            p.ignoresMouseEvents = !overPill
        }
    }
}

// MARK: - Guide Drawing Layer & Answer Cards

@MainActor
final class ComputerDrawStore: ObservableObject {
    @Published private(set) var board = ComputerDrawBoard()
    @Published private(set) var now: Double = 0
    @Published var hover: String?
    @Published private(set) var paused = false
    var cardFrames: [String: CGRect] = [:]
    var elements: [String: ComputerAXNode] = [:]

    var items: [ComputerDrawItem] { board.items }

    func add(_ item: ComputerDrawItem, element: ComputerAXNode? = nil) throws {
        if paused { throw ComputerDrawError.limit("draw_paused: drawing overlay is paused") }
        let evicted = try board.add(item)
        for id in evicted { forget(id) }
        if let element { elements[item.id] = element }
        now = ComputerBuddyModel.now
    }

    private func forget(_ id: String) {
        elements[id] = nil
        cardFrames[id] = nil
        if hover == id { hover = nil }
    }

    @discardableResult
    func erase(name: String) -> Bool {
        guard let it = board.erase(name: name) else { return false }
        forget(it.id)
        return true
    }

    @discardableResult
    func erase(touching r: CGRect) -> Int {
        let gone = board.erase(touching: r)
        gone.forEach { forget($0.id) }
        return gone.count
    }

    func clear() {
        _ = board.clear()
        elements.removeAll()
        cardFrames.removeAll()
        hover = nil
    }

    func dismiss(id: String) {
        guard board.dismiss(id: id) != nil else { return }
        forget(id)
    }

    func dismiss(window: UInt32) {
        let gone = board.dismiss(window: window)
        gone.forEach { forget($0.id) }
    }

    func setPaused(_ on: Bool) {
        paused = on
        if on { clear() }
    }

    func move(window: UInt32, dx: Double, dy: Double) {
        _ = board.move(window: window, dx: dx, dy: dy)
    }

    func setPlace(id: String, _ place: ComputerDrawPlacement) {
        board.setPlace(id: id, place)
    }

    func tick(_ t: Double) {
        guard !board.items.isEmpty else { return }
        let before = board.items.count
        board.expire(at: t)
        if board.items.count != before {
            let ids = Set(board.items.map(\.id))
            for k in Array(elements.keys) where !ids.contains(k) { elements[k] = nil }
            for k in Array(cardFrames.keys) where !ids.contains(k) { cardFrames[k] = nil }
        }
        now = t
    }
}

private enum ComputerDrawMetrics {
    static let labelFont = NSFont.systemFont(ofSize: 12.5, weight: .semibold)
    static let textFont = NSFont.systemFont(ofSize: 15, weight: .semibold)
    static let cardFont = NSFont.systemFont(ofSize: 12.5, weight: .regular)
    static let badge: CGFloat = 26
    static let close: CGFloat = 18
    static let cardWidth: CGFloat = 260
    static let answerWidth: CGFloat = 380
    static let answerMaxHeight: CGFloat = 420
    static let mark: CGFloat = 14
    static let markSpan: CGFloat = 18
    static let cardHeader: CGFloat = 20

    static func textSize(_ s: String, font: NSFont, width: CGFloat = 1000) -> CGSize {
        let r = (s as NSString).boundingRect(with: CGSize(width: width, height: 2000),
                                             options: [.usesLineFragmentOrigin, .usesFontLeading],
                                             attributes: [.font: font])
        return CGSize(width: ceil(r.width), height: ceil(r.height))
    }

    static func labelRect(_ text: String, icon: String?, at anchor: CGPoint) -> CGRect {
        let t = textSize(text, font: labelFont, width: 280)
        let w = t.width + 20 + markSpan + (icon == nil ? 0 : 18), h = max(22, t.height + 8)
        return CGRect(x: anchor.x - w / 2, y: anchor.y, width: w, height: h)
    }

    static func labelAnchor(for item: ComputerDrawItem, bounds: CGRect?) -> CGPoint {
        let p = item.place
        let size = labelRect(item.spec.text ?? "", icon: nil, at: .zero).size
        switch item.spec.shape {
        case .arrow, .line:
            let a = p.points.first ?? p.anchor, b = p.points.last ?? p.anchor
            return CGPoint(x: a.x, y: a.y <= b.y ? a.y - size.height - 8 : a.y + 8)
        case .step:
            let left = CGPoint(x: p.anchor.x - badge / 2 - 6 - size.width / 2, y: p.anchor.y - size.height / 2)
            if bounds.map({ left.x - size.width / 2 >= $0.minX + 8 }) ?? true { return left }
            return CGPoint(x: p.anchor.x + badge / 2 + 6 + size.width / 2, y: p.anchor.y - size.height / 2)
        default:
            let side = CGPoint(x: p.rect.maxX + 10 + size.width / 2, y: p.rect.midY - size.height / 2)
            if bounds.map({ side.x + size.width / 2 <= $0.maxX - 8 }) ?? true { return side }
            let below = CGPoint(x: p.rect.midX, y: p.rect.maxY + 8)
            if let b = bounds, below.y + size.height + 8 > b.maxY {
                return CGPoint(x: p.rect.midX, y: p.rect.minY - size.height - 8)
            }
            return below
        }
    }

    static func cardRect(for item: ComputerDrawItem, bounds: CGRect, pointer: CGPoint) -> CGRect {
        let text = item.spec.text ?? ""
        if item.spec.shape == .answer {
            let t = textSize(text, font: NSFont.systemFont(ofSize: 13), width: answerWidth - 28)
            let size = CGSize(width: answerWidth, height: min(answerMaxHeight, t.height + 64 + 8 * CGFloat(text.filter { $0 == "\n" }.count)))
            let target: CGRect? = item.spec.nums.isEmpty && item.spec.element == nil ? nil
                : (item.onElement ? item.place.rect : CGRect(origin: item.place.anchor, size: .zero))
            return ComputerOverlayGeometry.placeCard(size: size, near: target, pointer: pointer, in: bounds)
        }
        let t = textSize(text, font: cardFont, width: cardWidth - 36)
        let size = CGSize(width: min(cardWidth + 20, max(120, t.width + 36)), height: t.height + 22 + cardHeader)
        let a = item.place.anchor
        return ComputerOverlayGeometry.placeCard(size: size, near: CGRect(origin: a, size: .zero).insetBy(dx: -1, dy: -1),
                                                 pointer: pointer, in: bounds, margin: 8, topInset: 8)
    }

    static func closeRect(for item: ComputerDrawItem) -> CGRect {
        let p = item.place
        let corner: CGPoint
        switch item.spec.shape {
        case .arrow, .line: corner = p.points.first ?? p.anchor
        case .step, .label, .text: corner = CGPoint(x: p.anchor.x + 14, y: p.anchor.y - 14)
        default: corner = CGPoint(x: p.rect.maxX, y: p.rect.minY)
        }
        return CGRect(x: corner.x - close / 2, y: corner.y - close / 2, width: close, height: close)
    }
}

private extension ComputerDrawItem {
    var color: Color {
        if let c = ComputerDrawColor.rgba(spec.color) { return Color(.sRGB, red: c.r, green: c.g, blue: c.b, opacity: c.a) }
        return ComputerTheme.Palette.canopy
    }

    var lineWidth: CGFloat {
        if let w = spec.width { return CGFloat(w) }
        switch spec.shape {
        case .marker: return 16
        case .arrow, .stroke, .pen: return 3.5
        default: return 3
        }
    }

    var path: Path? {
        let p = place
        switch spec.shape {
        case .box, .highlight:
            return Path(roundedRect: p.rect, cornerRadius: min(8, min(p.rect.width, p.rect.height) / 3))
        case .circle, .ellipse:
            var path = Path()
            let c = CGPoint(x: p.rect.midX, y: p.rect.midY), rx = p.rect.width / 2, ry = p.rect.height / 2
            let n = 72
            for i in 0...n {
                let a = CGFloat(-Double.pi / 2 + 2 * Double.pi * Double(i) / Double(n))
                let q = CGPoint(x: c.x + rx * cos(a), y: c.y + ry * sin(a))
                if i == 0 { path.move(to: q) } else { path.addLine(to: q) }
            }
            path.closeSubpath()
            return path
        case .line:
            guard let a = p.points.first, let b = p.points.last else { return nil }
            var path = Path(); path.move(to: a); path.addLine(to: b); return path
        case .arrow:
            guard let a = p.points.first, let b = p.points.last else { return nil }
            var path = Path(); path.move(to: a)
            if let c = ComputerDrawGeometry.arrowControl(from: a, to: b, straight: spec.straight) {
                path.addQuadCurve(to: b, control: c)
            } else {
                path.addLine(to: b)
            }
            return path
        case .stroke, .pen, .marker:
            guard let first = p.points.first else { return nil }
            var path = Path(); path.move(to: first)
            for s in ComputerSmooth.segments(p.points) { path.addCurve(to: s.end, control1: s.c1, control2: s.c2) }
            return path
        case .erase, .step, .label, .card, .text, .answer:
            return nil
        }
    }

    var isCard: Bool { spec.shape == .card || spec.shape == .answer }
}

private enum ComputerDrawHit: Equatable {
    case shape(String), close(String), card(String)
    var id: String { switch self { case .shape(let i), .close(let i), .card(let i): return i } }
}

private enum ComputerDrawHitTest {
    static func hit(_ p: CGPoint, items: [ComputerDrawItem], cards: [String: CGRect], hover: String?, time: Double,
                    bounds: (CGPoint) -> CGRect?) -> ComputerDrawHit? {
        if let h = hover, let it = items.first(where: { $0.id == h }), !it.isCard,
           ComputerDrawMetrics.closeRect(for: it).insetBy(dx: -3, dy: -3).contains(p) {
            return .close(h)
        }
        for it in items.reversed() where it.opacity(at: time) > 0.3 {
            if it.isCard {
                if let r = cards[it.id], r.contains(p) { return .card(it.id) }
                continue
            }
            if solids(it, bounds: bounds(it.place.anchor)).contains(where: { $0.contains(p) }) { return .shape(it.id) }
            if let path = it.path {
                let band = path.cgPath.copy(strokingWithWidth: max(12, it.lineWidth + 8), lineCap: .round, lineJoin: .round, miterLimit: 4)
                if band.contains(p) { return .shape(it.id) }
            }
        }
        return nil
    }

    static func solids(_ it: ComputerDrawItem, bounds: CGRect?) -> [CGRect] {
        let a = it.place.anchor
        switch it.spec.shape {
        case .step:
            var out = [CGRect(x: a.x - 13, y: a.y - 13, width: 26, height: 26)]
            if let l = it.spec.text, !l.isEmpty {
                out.append(ComputerDrawMetrics.labelRect(l, icon: it.spec.icon, at: ComputerDrawMetrics.labelAnchor(for: it, bounds: bounds)))
            }
            return out
        case .label:
            return [ComputerDrawMetrics.labelRect(it.spec.text ?? "", icon: it.spec.icon, at: a)]
        case .text:
            let s = ComputerDrawMetrics.textSize(it.spec.text ?? "", font: ComputerDrawMetrics.textFont)
            return [CGRect(x: a.x, y: a.y - s.height / 2, width: s.width + ComputerDrawMetrics.markSpan, height: s.height)]
        default:
            if let l = it.spec.text, !l.isEmpty {
                return [ComputerDrawMetrics.labelRect(l, icon: nil, at: ComputerDrawMetrics.labelAnchor(for: it, bounds: bounds))]
            }
            return []
        }
    }
}

final class ComputerDrawPanel: NSPanel {
    let display: ComputerDisplayGeometry
    weak var controller: ComputerDrawOverlayController?

    init(display d: ComputerDisplayGeometry, mainHeight: Double) {
        self.display = d
        let frame = ComputerOverlayGeometry.appKitFrame(of: d, mainHeight: mainHeight)
        super.init(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        level = NSWindow.Level(rawValue: NSWindow.Level.screenSaver.rawValue - 1)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        ignoresMouseEvents = true
        isReleasedWhenClosed = false
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = true
        isMovable = false
        collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        setFrame(frame, display: false)
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
    override var ignoresMouseEvents: Bool {
        didSet { ComputerOwnWindows.set(windowNumber, ignoresMouseEvents: ignoresMouseEvents) }
    }

    override func sendEvent(_ event: NSEvent) {
        if MainActor.assumeIsolated({ controller?.handle(event, in: self) }) == true { return }
        super.sendEvent(event)
    }
}

private final class ComputerFirstClickHostingView<V: View>: NSHostingView<V> {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

private final class ComputerBlockMenuItem: NSMenuItem {
    let block: () -> Void
    init(_ title: String, _ block: @escaping () -> Void) {
        self.block = block
        super.init(title: title, action: #selector(run), keyEquivalent: "")
        target = self
    }
    required init(coder: NSCoder) { fatalError("not used") }
    @objc func run() { block() }
}

@MainActor
final class ComputerDrawOverlayController {
    let store = ComputerDrawStore()
    private var panels: [ComputerDrawPanel] = []
    private var displays: [ComputerDisplayGeometry] = []
    private var lastTrack: Double = 0
    private var windowOrigins: [UInt32: CGPoint] = [:]
    private var elementFrames: [String: CGRect] = [:]
    private var tracking = false
    private let trackQueue = DispatchQueue(label: "dev.chenli.crok.computer.draw.track")
    private(set) var visibleToModel = true

    var windowNumbers: [UInt32] { panels.map { UInt32($0.windowNumber) } }

    func setVisibleToModel(_ on: Bool) {
        visibleToModel = on
        panels.forEach { $0.sharingType = on ? .readOnly : .none }
        ComputerOwnWindows.setDrawWindows(windowNumbers, visible: visibleToModel)
    }

    func show() { rebuild() }

    func hide() {
        panels.forEach { $0.orderOut(nil) }
        ComputerOwnWindows.setTakingClicks([], source: "drawings")
    }

    func rebuild() {
        for p in panels {
            p.orderOut(nil)
            ComputerOwnWindows.set(p.windowNumber, ignoresMouseEvents: false)
        }
        displays = ComputerDisplays.all()
        let mainH = CGDisplayBounds(CGMainDisplayID()).height
        panels = displays.map { d in
            let p = ComputerDrawPanel(display: d, mainHeight: mainH)
            p.controller = self
            p.sharingType = visibleToModel ? .readOnly : .none
            p.contentView = ComputerFirstClickHostingView(rootView: ComputerDrawLayerView(
                store: store, bounds: ComputerOverlayGeometry.frame(of: d)
            ))
            p.orderFrontRegardless()
            ComputerOwnWindows.set(p.windowNumber, ignoresMouseEvents: true)
            return p
        }
        ComputerOwnWindows.setDrawWindows(windowNumbers, visible: visibleToModel)
    }

    func bounds(for p: CGPoint) -> CGRect? {
        ComputerOverlayGeometry.display(for: p, in: displays).map(ComputerOverlayGeometry.frame(of:))
    }

    func anchor(window: UInt32, origin: CGPoint) {
        if windowOrigins[window] == nil { windowOrigins[window] = origin }
    }

    static func window(at p: CGPoint) -> (id: UInt32, origin: CGPoint, pid: pid_t)? {
        let own = ProcessInfo.processInfo.processIdentifier
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            return nil
        }
        for w in list {
            guard (w[kCGWindowLayer as String] as? Int) == 0,
                  let owner = w[kCGWindowOwnerPID as String] as? pid_t, owner != own,
                  ((w[kCGWindowAlpha as String] as? Double) ?? 1) > 0,
                  let b = w[kCGWindowBounds as String] as? NSDictionary,
                  let r = CGRect(dictionaryRepresentation: b), r.contains(p),
                  let id = w[kCGWindowNumber as String] as? UInt32 else { continue }
            return (id, r.origin, owner)
        }
        return nil
    }

    func step(pointer: CGPoint, now t: Double) {
        store.tick(t)
        let items = store.items
        let hit = items.isEmpty ? nil : ComputerDrawHitTest.hit(pointer, items: items, cards: store.cardFrames,
                                                                hover: store.hover, time: t, bounds: bounds(for:))
        let hover: String? = {
            if case .shape(let i)? = hit { return i }
            if case .close(let i)? = hit { return i }
            return nil
        }()
        if hover != store.hover { store.hover = hover }
        let interactive = hit != nil
        for p in panels {
            let on = interactive && ComputerOverlayGeometry.frame(of: p.display).contains(pointer)
            if p.ignoresMouseEvents == on { p.ignoresMouseEvents = !on }
        }
        var rects = Array(store.cardFrames.values)
        if let h = store.hover, let it = items.first(where: { $0.id == h }) {
            rects.append(ComputerDrawMetrics.closeRect(for: it))
            rects += ComputerDrawHitTest.solids(it, bounds: bounds(for: it.place.anchor))
        }
        ComputerOwnWindows.setTakingClicks(rects, source: "drawings")
        if t - lastTrack > 0.125, items.contains(where: { $0.window != nil || $0.onElement }) {
            lastTrack = t
            track()
        }
    }

    func handle(_ e: NSEvent, in panel: ComputerDrawPanel) -> Bool {
        guard e.type == .leftMouseDown || e.type == .rightMouseDown else { return false }
        let p = ComputerDisplays.pointer
        guard let hit = ComputerDrawHitTest.hit(p, items: store.items, cards: store.cardFrames,
                                                hover: store.hover, time: store.now, bounds: bounds(for:)) else { return false }
        let right = e.type == .rightMouseDown || e.modifierFlags.contains(.control)
        switch hit {
        case .card:
            if right { showMenu(for: hit.id, event: e, in: panel); return true }
            return false
        case .close(let id):
            store.dismiss(id: id)
            return true
        case .shape(let id):
            if right { showMenu(for: id, event: e, in: panel) } else { store.dismiss(id: id) }
            return true
        }
    }

    private func showMenu(for id: String, event: NSEvent, in panel: ComputerDrawPanel) {
        let m = NSMenu(title: "Drawing")
        m.addItem(ComputerBlockMenuItem("Erase this drawing") { [weak self] in self?.store.dismiss(id: id) })
        if let w = store.items.first(where: { $0.id == id })?.window {
            m.addItem(ComputerBlockMenuItem("Erase drawings in this window") { [weak self] in self?.store.dismiss(window: w) })
        }
        m.addItem(ComputerBlockMenuItem("Erase all drawings") { [weak self] in self?.store.clear() })
        if let v = panel.contentView { NSMenu.popUpContextMenu(m, with: event, for: v) }
    }

    private func track() {
        guard !tracking else { return }
        tracking = true
        let windows = Set(store.items.compactMap(\.window)).filter { w in
            store.items.contains { $0.window == w && !$0.onElement }
        }
        let elements = store.elements
        trackQueue.async { [weak self] in
            let origins: [(UInt32, CGPoint?)] = windows.map { w in
                let list = CGWindowListCopyWindowInfo([.optionIncludingWindow], w) as? [[String: Any]]
                let origin: CGPoint? = list?.first.flatMap { row in
                    guard (row[kCGWindowIsOnscreen as String] as? Bool) == true,
                          let b = row[kCGWindowBounds as String] as? NSDictionary,
                          let r = CGRect(dictionaryRepresentation: b) else { return nil }
                    return r.origin
                }
                return (w, origin)
            }
            let frames: [(String, CGRect?)] = elements.map { ($0.key, $0.value.frame) }
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.tracking = false
                for (w, o) in origins {
                    guard let o else { self.store.dismiss(window: w); self.windowOrigins[w] = nil; continue }
                    guard let old = self.windowOrigins[w] else { self.windowOrigins[w] = o; continue }
                    let dx = o.x - old.x, dy = o.y - old.y
                    if abs(dx) > 0.5 || abs(dy) > 0.5 {
                        self.windowOrigins[w] = o
                        self.store.move(window: w, dx: dx, dy: dy)
                    }
                }
                for (id, f) in frames {
                    guard let item = self.store.items.first(where: { $0.id == id }) else { continue }
                    guard let f, f.width > 0 else { self.store.dismiss(id: id); continue }
                    if let old = self.elementFrames[id], abs(old.minX - f.minX) <= 1, abs(old.minY - f.minY) <= 1,
                       abs(old.width - f.width) <= 1, abs(old.height - f.height) <= 1 { continue }
                    let first = self.elementFrames[id] == nil
                    self.elementFrames[id] = f
                    if first { continue }
                    if let place = ComputerDrawGeometry.place(item.spec, mapping: nil, element: f,
                                                              bounds: self.bounds(for: CGPoint(x: f.midX, y: f.midY))) {
                        self.store.setPlace(id: id, place)
                    }
                }
                for k in Array(self.elementFrames.keys) where !self.store.items.contains(where: { $0.id == k }) {
                    self.elementFrames[k] = nil
                }
            }
        }
    }
}

private struct ComputerDrawLayerView: View {
    @ObservedObject var store: ComputerDrawStore
    let bounds: CGRect

    var body: some View {
        let items = store.items.filter { touches($0) }
        let pointer = ComputerDisplays.pointer
        let reduce = ComputerTheme.Motion.reduce
        ZStack(alignment: .topLeading) {
            Color.clear
            Canvas { ctx, _ in
                ctx.translateBy(x: -bounds.minX, y: -bounds.minY)
                for item in items where !item.isCard {
                    ComputerDrawRenderer.draw(item, in: &ctx, time: store.now, bounds: bounds,
                                              hover: store.hover == item.id, reduce: reduce)
                }
                for item in items where item.isCard && (item.spec.element != nil || !item.spec.nums.isEmpty) {
                    ComputerDrawRenderer.connector(item, card: ComputerDrawMetrics.cardRect(for: item, bounds: bounds, pointer: pointer),
                                                   in: &ctx, time: store.now)
                }
            }
            .allowsHitTesting(false)
            ForEach(items.filter(\.isCard)) { item in
                let r = ComputerDrawMetrics.cardRect(for: item, bounds: bounds, pointer: pointer)
                let k = item.progress(at: store.now, reduceMotion: reduce)
                Group {
                    if item.spec.shape == .answer {
                        ComputerAnswerCardView(text: item.spec.text ?? "", icon: item.spec.icon, accent: item.color,
                                               onClose: { store.dismiss(id: item.id) })
                    } else {
                        ComputerNoteCardView(text: item.spec.text ?? "", icon: item.spec.icon, accent: item.color)
                            .frame(width: r.width, alignment: .leading)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .background(GeometryReader { g in
                    Color.clear
                        .onAppear {
                            store.cardFrames[item.id] = g.frame(in: .named("crokDraw")).offsetBy(dx: bounds.minX, dy: bounds.minY)
                        }
                        .onChange(of: g.size) { _, _ in
                            store.cardFrames[item.id] = g.frame(in: .named("crokDraw")).offsetBy(dx: bounds.minX, dy: bounds.minY)
                        }
                })
                .opacity(item.opacity(at: store.now))
                .scaleEffect(reduce ? 1 : 0.96 + 0.04 * k, anchor: .topLeading)
                .offset(x: r.minX - bounds.minX, y: r.minY - bounds.minY)
            }
        }
        .coordinateSpace(name: "crokDraw")
        .frame(width: bounds.width, height: bounds.height, alignment: .topLeading)
    }

    private func touches(_ it: ComputerDrawItem) -> Bool {
        if it.isCard {
            let p = it.spec.shape == .answer && it.spec.nums.isEmpty && it.spec.element == nil ? ComputerDisplays.pointer : it.place.anchor
            return bounds.contains(p)
        }
        return bounds.intersects(it.place.rect.insetBy(dx: -40, dy: -40)) || bounds.contains(it.place.anchor)
    }
}

private enum ComputerDrawRenderer {
    static func draw(_ item: ComputerDrawItem, in ctx: inout GraphicsContext, time: Double, bounds: CGRect, hover: Bool, reduce: Bool) {
        let alpha = item.opacity(at: time)
        guard alpha > 0.001 else { return }
        var c = ctx
        c.opacity = alpha
        let k = item.progress(at: time, reduceMotion: reduce)
        let color = item.color
        let w = item.lineWidth
        switch item.spec.shape {
        case .step:
            badge(item, in: &c, progress: k, reduce: reduce, bounds: bounds)
        case .label:
            pill(item.spec.text ?? "", icon: item.spec.icon, at: item.place.anchor, color: color, in: &c)
        case .text:
            drawText(item.spec.text ?? "", at: item.place.anchor, color: color, in: &c)
        default:
            guard let full = item.path else { break }
            let path = k < 1 ? full.trimmedPath(from: 0, to: k) : full
            if item.spec.shape == .marker {
                c.stroke(path, with: .color(color.opacity(0.38)), style: StrokeStyle(lineWidth: w, lineCap: .round, lineJoin: .round))
                break
            }
            c.drawLayer { l in
                l.addFilter(.blur(radius: 5))
                l.stroke(path, with: .color(color.opacity(0.55)), style: StrokeStyle(lineWidth: w + 5, lineCap: .round, lineJoin: .round))
            }
            c.stroke(path, with: .color(.black.opacity(0.28)), style: StrokeStyle(lineWidth: w + 2.5, lineCap: .round, lineJoin: .round))
            c.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: w, lineCap: .round, lineJoin: .round))
            if (item.spec.shape == .box || item.spec.shape == .highlight), k >= 1 {
                c.fill(full, with: .color(color.opacity(0.08)))
            }
            if item.spec.shape == .arrow, k > 0.8, let a = item.place.points.first, let b = item.place.points.last {
                var h = c
                h.opacity = alpha * min(1, (k - 0.8) / 0.2)
                arrowHead(from: a, to: b, straight: item.spec.straight, width: w, color: color, in: &h)
            }
            if let label = item.spec.text, !label.isEmpty, k > 0.6 {
                var l = c
                l.opacity = alpha * min(1, (k - 0.6) / 0.4)
                pill(label, icon: nil, at: ComputerDrawMetrics.labelAnchor(for: item, bounds: bounds), color: color, in: &l)
            }
        }
        if hover { closeButton(ComputerDrawMetrics.closeRect(for: item), in: &ctx) }
    }

    static func arrowHead(from a: CGPoint, to b: CGPoint, straight: Bool, width: CGFloat, color: Color, in c: inout GraphicsContext) {
        let control = ComputerDrawGeometry.arrowControl(from: a, to: b, straight: straight)
        let angle = ComputerDrawGeometry.headAngle(from: a, to: b, control: control)
        let size = 11 + Double(width) * 1.6
        let (l, r) = ComputerDrawGeometry.headCorners(tip: b, angle: angle, size: size)
        var tip = Path(); tip.move(to: b); tip.addLine(to: l); tip.addLine(to: r); tip.closeSubpath()
        c.stroke(tip, with: .color(.black.opacity(0.28)), style: StrokeStyle(lineWidth: 2.5, lineJoin: .round))
        c.fill(tip, with: .color(color))
    }

    static func pill(_ text: String, icon: String?, at anchor: CGPoint, color: Color, in c: inout GraphicsContext) {
        guard !text.isEmpty else { return }
        let r = ComputerDrawMetrics.labelRect(text, icon: icon, at: anchor)
        let shape = Path(roundedRect: r, cornerRadius: r.height / 2)
        c.drawLayer { l in
            l.addFilter(.shadow(color: .black.opacity(0.25), radius: 4, y: 2))
            l.fill(shape, with: .color(color))
        }
        c.stroke(shape, with: .color(.white.opacity(0.85)), lineWidth: 1)
        var x = r.minX + 8
        crokMark(at: CGPoint(x: x + ComputerDrawMetrics.mark / 2, y: r.midY), disc: .white, ink: color, in: &c)
        x += ComputerDrawMetrics.markSpan + 2
        if let icon {
            let img = c.resolve(Image(systemName: icon))
            c.draw(img, in: CGRect(x: x, y: r.midY - 7, width: 14, height: 14))
            x += 18
        }
        let t = c.resolve(Text(text).font(Font(ComputerDrawMetrics.labelFont)).foregroundColor(.white))
        c.draw(t, at: CGPoint(x: x, y: r.midY), anchor: .leading)
    }

    static func drawText(_ s: String, at p: CGPoint, color: Color, in c: inout GraphicsContext) {
        crokMark(at: CGPoint(x: p.x + ComputerDrawMetrics.mark / 2, y: p.y), disc: color, ink: .white, in: &c)
        var l = c
        l.addFilter(.shadow(color: .black.opacity(0.55), radius: 2))
        l.draw(l.resolve(Text(s).font(Font(ComputerDrawMetrics.textFont)).foregroundColor(color)),
               at: CGPoint(x: p.x + ComputerDrawMetrics.markSpan, y: p.y), anchor: .leading)
    }

    static func crokMark(at p: CGPoint, disc: Color, ink: Color, in c: inout GraphicsContext) {
        let d = ComputerDrawMetrics.mark
        let r = CGRect(x: p.x - d / 2, y: p.y - d / 2, width: d, height: d)
        c.fill(Path(ellipseIn: r), with: .color(disc))
        let f = c.resolve(Text("C").font(.system(size: 9.5, weight: .heavy, design: .rounded)).foregroundColor(ink))
        c.draw(f, at: p)
    }

    static func badge(_ item: ComputerDrawItem, in c: inout GraphicsContext, progress k: Double, reduce: Bool, bounds: CGRect?) {
        let p = item.place.anchor
        let s = reduce ? 1 : (k < 0.7 ? 0.6 + 0.48 * k / 0.7 : 1.08 - 0.08 * (k - 0.7) / 0.3)
        let d = ComputerDrawMetrics.badge * s
        let r = CGRect(x: p.x - d / 2, y: p.y - d / 2, width: d, height: d)
        c.drawLayer { l in
            l.addFilter(.shadow(color: .black.opacity(0.3), radius: 4, y: 2))
            l.fill(Path(ellipseIn: r), with: .color(item.color))
        }
        c.stroke(Path(ellipseIn: r), with: .color(.white), lineWidth: 2)
        let n = c.resolve(Text("\(item.spec.step ?? 1)").font(.system(size: 13 * s, weight: .bold, design: .rounded)).foregroundColor(.white))
        c.draw(n, at: p)
        if let label = item.spec.text, !label.isEmpty, k > 0.5 {
            pill(label, icon: item.spec.icon, at: ComputerDrawMetrics.labelAnchor(for: item, bounds: bounds), color: item.color, in: &c)
        }
    }

    static func closeButton(_ r: CGRect, in c: inout GraphicsContext) {
        c.drawLayer { l in
            l.addFilter(.shadow(color: .black.opacity(0.3), radius: 3, y: 1))
            l.fill(Path(ellipseIn: r), with: .color(Color(nsColor: .windowBackgroundColor).opacity(0.95)))
        }
        c.stroke(Path(ellipseIn: r), with: .color(.primary.opacity(0.15)), lineWidth: 0.5)
        var x = Path()
        let i = r.insetBy(dx: 5.5, dy: 5.5)
        x.move(to: CGPoint(x: i.minX, y: i.minY)); x.addLine(to: CGPoint(x: i.maxX, y: i.maxY))
        x.move(to: CGPoint(x: i.maxX, y: i.minY)); x.addLine(to: CGPoint(x: i.minX, y: i.maxY))
        c.stroke(x, with: .color(.primary.opacity(0.8)), style: StrokeStyle(lineWidth: 1.6, lineCap: .round))
    }

    static func connector(_ item: ComputerDrawItem, card: CGRect, in c: inout GraphicsContext, time: Double) {
        let target = item.onElement ? item.place.rect : CGRect(origin: item.place.anchor, size: .zero)
        let from = ComputerDrawGeometry.edgePoint(of: card, from: CGPoint(x: target.midX, y: target.midY),
                                                  center: CGPoint(x: card.midX, y: card.midY))
        let to = ComputerDrawGeometry.edgePoint(of: target.insetBy(dx: -4, dy: -4), from: from,
                                                center: CGPoint(x: target.midX, y: target.midY))
        guard hypot(to.x - from.x, to.y - from.y) > 12 else { return }
        var path = Path(); path.move(to: from); path.addLine(to: to)
        var l = c
        l.opacity = item.opacity(at: time) * 0.8
        l.stroke(path, with: .color(item.color), style: StrokeStyle(lineWidth: 1.5, lineCap: .round, dash: [4, 4]))
        l.fill(Path(ellipseIn: CGRect(x: to.x - 3, y: to.y - 3, width: 6, height: 6)), with: .color(item.color))
    }
}

private struct ComputerNoteCardView: View {
    let text: String
    let icon: String?
    let accent: Color
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 5) {
                Image(systemName: icon ?? "text.bubble.fill").foregroundStyle(accent).font(.system(size: 11, weight: .semibold))
                Text("Crok").font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.ink2)
            }
            .frame(height: ComputerDrawMetrics.cardHeader - 4)
            Text(text).font(Font(ComputerDrawMetrics.cardFont)).foregroundStyle(ComputerTheme.Palette.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .overlay(alignment: .leading) {
            RoundedRectangle(cornerRadius: 2).fill(accent).frame(width: 3).padding(.vertical, 8).padding(.leading, 4)
        }
        .computerFloatingSurface(RoundedRectangle(cornerRadius: ComputerTheme.Radius.card, style: .continuous))
    }
}

private struct ComputerAnswerCardView: View {
    let text: String
    let icon: String?
    let accent: Color
    var onClose: () -> Void
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Image(systemName: icon ?? "text.bubble.fill").foregroundStyle(accent).font(.system(size: 12, weight: .semibold))
                Text("Crok").font(ComputerTheme.Typography.caption).foregroundStyle(ComputerTheme.Palette.ink2)
                Spacer()
                Button {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(ComputerAnswerBlock.plain(text), forType: .string)
                    copied = true
                } label: {
                    Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc")
                        .font(ComputerTheme.Typography.caption)
                        .foregroundStyle(ComputerTheme.Palette.ink2)
                        .padding(.horizontal, 8)
                        .frame(height: 22)
                        .background(Capsule().fill(ComputerTheme.Palette.ink.opacity(0.06)))
                }
                .buttonStyle(.plain)
                Button(action: onClose) {
                    Image(systemName: "xmark")
                        .font(.system(size: 10, weight: .bold))
                        .foregroundStyle(ComputerTheme.Palette.ink2)
                        .frame(width: 22, height: 22)
                        .background(Capsule().fill(ComputerTheme.Palette.ink.opacity(0.06)))
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 14)
            .padding(.top, 10)
            .padding(.bottom, 4)
            ViewThatFits(in: .vertical) {
                blocksView
                ScrollView(.vertical) { blocksView }
            }
            .frame(maxHeight: ComputerDrawMetrics.answerMaxHeight - 40)
        }
        .frame(width: ComputerDrawMetrics.answerWidth, alignment: .leading)
        .computerFloatingSurface(RoundedRectangle(cornerRadius: ComputerTheme.Radius.bubble, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture(perform: onClose)
        .environment(\.openURL, OpenURLAction { _ in .discarded })
    }

    private var blocksView: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(ComputerAnswerBlock.parse(text).enumerated()), id: \.offset) { _, b in
                switch b {
                case .heading(let level, let t):
                    inline(t).font(.system(size: level == 1 ? 15 : 13.5, weight: .semibold)).foregroundStyle(ComputerTheme.Palette.ink).padding(.top, 2)
                case .paragraph(let t):
                    inline(t).font(.system(size: 13)).foregroundStyle(ComputerTheme.Palette.ink).fixedSize(horizontal: false, vertical: true)
                case .bullet(let t):
                    HStack(alignment: .firstTextBaseline, spacing: 7) {
                        Circle().fill(accent).frame(width: 5, height: 5)
                        inline(t).font(.system(size: 13)).foregroundStyle(ComputerTheme.Palette.ink).fixedSize(horizontal: false, vertical: true)
                    }
                case .numbered(let n, let t):
                    HStack(alignment: .firstTextBaseline, spacing: 7) {
                        Text("\(n)").font(.system(size: 11, weight: .bold, design: .rounded)).foregroundStyle(.white)
                            .frame(width: 18, height: 18).background(Circle().fill(accent))
                        inline(t).font(.system(size: 13)).foregroundStyle(ComputerTheme.Palette.ink).fixedSize(horizontal: false, vertical: true)
                    }
                case .code(let t):
                    Text(t).font(ComputerTheme.Typography.mono).foregroundStyle(ComputerTheme.Palette.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(8)
                        .background(RoundedRectangle(cornerRadius: 6).fill(ComputerTheme.Palette.surfaceSunken))
                case .rule:
                    Divider()
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 4)
        .padding(.bottom, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func inline(_ s: String) -> Text {
        var md = (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
        let linked = md.runs.filter { $0.link != nil }.map(\.range)
        for r in linked { md[r].link = nil }
        return Text(md)
    }
}
