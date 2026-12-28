import AppKit
import ApplicationServices
import AVFoundation
import CoreGraphics
import SwiftUI

/// A `browser`, `computer` or `phone` tool call as the model made it. The transcript and the
/// approval card word it from this each time they draw, so it follows the interface language.
struct DeviceCall: Codable, Sendable, Equatable {
    /// The `computer` tool; the `browser` tool otherwise (unless `phone`).
    var computer: Bool
    /// The `phone` tool. Optional so tasks saved before phone use keep loading.
    var phone: Bool?
    /// The phone a `phone` call names: "iphone" or "android".
    var device: String?
    var action: String
    var ref: String?
    var coordinate: [Double]?
    var url: String?
    var text: String?
    var query: String?
    var tab: String?
    var direction: String?
    var duration: Double?
    var paths: [String]?
    /// Freefall `#N` element index (optional so old saved tasks keep decoding).
    var element: Int?
    /// Target app, folder, or link for `open` (optional).
    var targetName: String?
    /// Draw shape name for `draw` (optional).
    var shape: String?

    /// The call in a tool call's `rawInput`, which names its tool in `variant`.
    init?(rawInput: Any?) {
        guard let input = rawInput as? [String: Any], let action = input["action"] as? String else { return nil }
        switch input["variant"] as? String {
        case "Browser": computer = false
        case "Computer": computer = true
        case "Phone": computer = false; phone = true
        default: return nil
        }
        device = input["device"] as? String
        self.action = action
        ref = input["ref"] as? String
        coordinate = (input["coordinate"] as? [Any])?.compactMap { ($0 as? NSNumber)?.doubleValue }
        url = input["url"] as? String
        text = input["text"] as? String
        query = input["query"] as? String
        tab = input["tab_id"] as? String ?? (input["tab_id"] as? NSNumber)?.stringValue
        direction = input["scroll_direction"] as? String ?? input["direction"] as? String
        duration = (input["duration"] as? NSNumber)?.doubleValue
        paths = (input["paths"] as? [Any])?.compactMap { $0 as? String }
        element = (input["element"] as? NSNumber)?.intValue
        targetName = input["target"] as? String
        shape = input["shape"] as? String
    }

    var isPhone: Bool { phone == true }

    /// The tool's name, as a title starts. A phone call that names its phone says which.
    var family: String {
        if isPhone {
            switch device {
            case "iphone"?: return "iPhone"
            case "android"?: return "Android"
            default: return L10n.t("device_phone", "Phone")
            }
        }
        return computer ? L10n.t("device_computer", "Computer") : L10n.t("device_browser", "Browser")
    }

    var symbol: String { isPhone ? "iphone" : computer ? "cursorarrow.rays" : "globe" }

    /// The tool and the action on one line: "Browser: Click ref_3".
    var title: String { L10n.t("device_title", "{family}: {action}", ["family": family, "action": phrase]) }

    /// What would be typed, run, uploaded, or opened, for the approval card to show under its title.
    var approvalDetail: String {
        // The pairing code is the user's to read out, not a card to keep.
        if isPhone, action == "pair_android" { return "" }
        switch action {
        case "type", "type_element", "javascript_exec", "command_lines":
            return (text ?? "").split(separator: "\n", omittingEmptySubsequences: false).prefix(40).joined(separator: "\n")
        case "file_upload": return (paths ?? []).joined(separator: "\n")
        // The title shortens a long address.
        case "navigate": return (url?.count ?? 0) > Self.urlLength ? url ?? "" : ""
        case "open": return (targetName?.count ?? 0) > Self.urlLength ? targetName ?? "" : ""
        default: return ""
        }
    }

    /// What a phone call does: "Tap “Weather”", "Open Settings".
    private var phonePhrase: String? {
        switch action {
        case "status": return L10n.t("device_phone_status", "Check the phone connection")
        case "connect": return L10n.t("device_phone_connect", "Connect the phone")
        case "read_screen": return L10n.t("device_phone_read", "Read the screen")
        case "tap":
            return target.map { L10n.t("device_phone_tap_target", "Tap {target}", ["target": $0]) } ?? L10n.t("device_phone_tap", "Tap")
        case "long_press":
            return target.map { L10n.t("device_phone_long_press_target", "Long-press {target}", ["target": $0]) } ?? L10n.t("device_phone_long_press", "Long-press")
        case "swipe":
            switch Self.trimmed(direction) {
            case "up"?: return L10n.t("device_phone_swipe_up", "Swipe up")
            case "down"?: return L10n.t("device_phone_swipe_down", "Swipe down")
            case "left"?: return L10n.t("device_phone_swipe_left", "Swipe left")
            case "right"?: return L10n.t("device_phone_swipe_right", "Swipe right")
            default: return L10n.t("device_phone_swipe", "Swipe")
            }
        case "scroll":
            switch Self.trimmed(direction) {
            case "up"?: return L10n.t("device_scroll_up", "Scroll up")
            case "down"?: return L10n.t("device_scroll_down", "Scroll down")
            case "left"?: return L10n.t("device_scroll_left", "Scroll left")
            case "right"?: return L10n.t("device_scroll_right", "Scroll right")
            default: return L10n.t("device_phone_scroll", "Scroll the screen")
            }
        case "drag":
            return target.map { L10n.t("device_drag_to", "Drag to {target}", ["target": $0]) } ?? L10n.t("device_drag", "Drag")
        case "home": return L10n.t("device_phone_home", "Go to the Home Screen")
        case "back": return L10n.t("device_go_back", "Go back")
        case "app_switcher": return L10n.t("device_phone_app_switcher", "Open the app switcher")
        case "open_app": return L10n.t("device_phone_open_app", "Open {app}", ["app": shortText])
        case "list_apps": return L10n.t("device_phone_list_apps", "List apps")
        case "pair_android": return L10n.t("device_phone_pair", "Pair an Android phone")
        default: return nil
        }
    }

    /// What the call does: "Click ref_3", "Open https://example.com".
    var phrase: String {
        if isPhone, let phrase = phonePhrase { return phrase }
        switch action {
        case "navigate":
            switch Self.trimmed(url) {
            case "back"?: return L10n.t("device_go_back", "Go back")
            case "forward"?: return L10n.t("device_go_forward", "Go forward")
            case "reload"?: return L10n.t("device_reload", "Reload page")
            case let url?: return L10n.t("device_open_url", "Open {url}", ["url": Self.short(url, Self.urlLength)])
            case nil: return L10n.t("device_open_page", "Open a page")
            }
        case "screenshot": return L10n.t("device_screenshot", "Take a screenshot")
        case "observe": return L10n.t("device_observe", "Inspect the screen")
        case "zoom": return L10n.t("device_zoom", "Zoom in")
        case "left_click":
            return target.map { L10n.t("device_click_target", "Click {target}", ["target": $0]) } ?? L10n.t("device_click", "Click")
        case "right_click":
            return target.map { L10n.t("device_right_click_target", "Right-click {target}", ["target": $0]) } ?? L10n.t("device_right_click", "Right-click")
        case "middle_click":
            return target.map { L10n.t("device_middle_click_target", "Middle-click {target}", ["target": $0]) } ?? L10n.t("device_middle_click", "Middle-click")
        case "double_click":
            return target.map { L10n.t("device_double_click_target", "Double-click {target}", ["target": $0]) } ?? L10n.t("device_double_click", "Double-click")
        case "triple_click":
            return target.map { L10n.t("device_triple_click_target", "Triple-click {target}", ["target": $0]) } ?? L10n.t("device_triple_click", "Triple-click")
        case "hover":
            return target.map { L10n.t("device_hover_target", "Hover over {target}", ["target": $0]) } ?? L10n.t("device_move_pointer", "Move the pointer")
        case "mouse_move":
            return target.map { L10n.t("device_move_pointer_to", "Move the pointer to {target}", ["target": $0]) } ?? L10n.t("device_move_pointer", "Move the pointer")
        case "left_click_drag":
            return target.map { L10n.t("device_drag_to", "Drag to {target}", ["target": $0]) } ?? L10n.t("device_drag", "Drag")
        case "left_mouse_down": return L10n.t("device_mouse_down", "Press the mouse button")
        case "left_mouse_up": return L10n.t("device_mouse_up", "Release the mouse button")
        case "scroll":
            switch Self.trimmed(direction) {
            case "up"?: return L10n.t("device_scroll_up", "Scroll up")
            case "down"?: return L10n.t("device_scroll_down", "Scroll down")
            case "left"?: return L10n.t("device_scroll_left", "Scroll left")
            case "right"?: return L10n.t("device_scroll_right", "Scroll right")
            default: return L10n.t("device_scroll_page", "Scroll the page")
            }
        case "scroll_to":
            return target.map { L10n.t("device_scroll_to", "Scroll to {target}", ["target": $0]) } ?? L10n.t("device_scroll_page", "Scroll the page")
        case "type": return L10n.t("device_type", "Type “{text}”", ["text": shortText])
        case "key": return L10n.t("device_press", "Press {keys}", ["keys": shortText])
        case "hold_key": return L10n.t("device_hold", "Hold {keys}", ["keys": shortText])
        case "wait": return L10n.t("device_wait", "Wait {seconds} s", ["seconds": seconds])
        case "press_element":
            return L10n.t("device_press_element", "Press element #{n}", ["n": String(element ?? 0)])
        case "type_element":
            return L10n.t("device_type_element", "Type “{text}” into #{n}", ["text": shortText, "n": String(element ?? 0)])
        case "focus_element":
            return L10n.t("device_focus_element", "Focus element #{n}", ["n": String(element ?? 0)])
        case "open":
            let item = Self.trimmed(targetName) ?? Self.trimmed(url) ?? shortText
            return L10n.t("device_open_target", "Open {target}", ["target": Self.short(item, Self.urlLength)])
        case "point": return L10n.t("device_point", "Point on screen")
        case "draw": return L10n.t("device_draw", "Draw on screen")
        case "clear_drawings": return L10n.t("device_clear_drawings", "Clear drawings")
        case "say": return L10n.t("device_say", "Say “{text}”", ["text": shortText])
        case "command_lines": return L10n.t("device_command_lines", "Run computer commands")
        case "instant": return L10n.t("device_instant", "Instant: {text}", ["text": shortText])
        case "read_page": return L10n.t("device_read_page", "Read the page")
        case "find": return L10n.t("device_find", "Find “{query}”", ["query": Self.short(Self.trimmed(query) ?? "", 48)])
        case "get_page_text": return L10n.t("device_page_text", "Read the page text")
        case "form_input":
            return target.map { L10n.t("device_fill_target", "Fill in {target}", ["target": $0]) } ?? L10n.t("device_fill_field", "Fill in a field")
        case "file_upload": return L10n.t("device_upload", "Upload files")
        case "read_console": return L10n.t("device_console", "Read the console")
        case "read_network": return L10n.t("device_network", "Read network requests")
        case "javascript_exec": return L10n.t("device_javascript", "Run JavaScript")
        case "new_tab": return L10n.t("device_new_tab", "Open a new tab")
        case "list_tabs": return L10n.t("device_list_tabs", "List tabs")
        case "switch_tab": return L10n.t("device_switch_tab", "Switch to {tab}", ["tab": Self.trimmed(tab) ?? ""])
        case "close_tab": return L10n.t("device_close_tab", "Close {tab}", ["tab": Self.trimmed(tab) ?? ""])
        case "cursor_position": return L10n.t("device_cursor", "Find the pointer")
        default: return action
        }
    }

    private static let urlLength = 96

    /// What the call points at: an element reference, a point in the screenshot, or (on a phone)
    /// the visible text it touches.
    private var target: String? {
        if let ref = Self.trimmed(ref) { return ref }
        if let element, computer { return "#\(element)" }
        if let point = coordinate, point.count == 2 {
            return "(\(Int(point[0].rounded())), \(Int(point[1].rounded())))"
        }
        guard isPhone, Self.trimmed(text) != nil else { return nil }
        return "“" + shortText + "”"
    }

    /// The text typed or the keys pressed, on one line and cut short.
    private var shortText: String { Self.short((Self.trimmed(text) ?? "").replacingOccurrences(of: "\n", with: " "), 48) }

    private var seconds: String {
        guard let duration else { return "" }
        return duration.rounded() == duration ? String(Int(duration)) : String(duration)
    }

    private static func trimmed(_ value: String?) -> String? {
        guard let value = value?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return nil }
        return value
    }

    private static func short(_ text: String, _ length: Int) -> String {
        text.count > length ? String(text.prefix(length)) + "…" : text
    }
}

extension Message {
    /// A tool call's title: a browser or computer call worded in the interface language, any other as the harness titled it.
    var toolTitle: String { device?.title ?? text }

    /// A tool call's status in the interface language.
    var statusLabel: String {
        switch status ?? "pending" {
        case "pending": return L10n.t("tool_status_pending", "pending")
        case "in_progress": return L10n.t("tool_status_in_progress", "in progress")
        case "completed": return L10n.t("tool_status_completed", "completed")
        case "failed": return L10n.t("tool_status_failed", "failed")
        case let other: return other.replacingOccurrences(of: "_", with: " ")
        }
    }
}

extension Approval {
    /// The card's title: a browser or computer action worded in the interface language.
    var shownTitle: String { device.map { L10n.t("device_allow", "Allow {tool}?", ["tool": $0.title]) } ?? title }
}

extension PermissionOption {
    /// The answer in the interface language when the harness worded it; any other as it arrived.
    var shownName: String {
        switch name {
        case "Yes": return L10n.t("permission_yes", "Yes")
        case "Yes, proceed": return L10n.t("permission_yes_proceed", "Yes, proceed")
        case "Yes, allow once": return L10n.t("permission_yes_allow_once", "Yes, allow once")
        case "Yes, send once": return L10n.t("permission_yes_send_once", "Yes, send once")
        case "Yes, allow all edits during this session": return L10n.t("permission_edits_session", "Yes, allow all edits during this session")
        case "Yes, allow browser actions for this session": return L10n.t("permission_browser_session", "Yes, allow browser actions for this session")
        case "Yes, allow computer use for this session": return L10n.t("permission_computer_session", "Yes, allow computer use for this session")
        case "Yes, allow phone actions for this session": return L10n.t("permission_phone_session", "Yes, allow phone actions for this session")
        case "Yes, and don't ask again for anything (always-approve mode)":
            return L10n.t("permission_always_approve", "Yes, and don't ask again for anything (always-approve mode)")
        case "Yes, and don't ask again for bash commands": return L10n.t("permission_always_bash", "Yes, and don't ask again for bash commands")
        case "No, and tell Crok what to do differently": return L10n.t("permission_reject_tell", "No, and tell Crok what to do differently")
        case "No, and don't ask again for this command": return L10n.t("permission_reject_command", "No, and don't ask again for this command")
        case "always allow": return L10n.t("permission_always_allow", "always allow")
        case "allow once": return L10n.t("permission_allow_once", "allow once")
        case "reject once": return L10n.t("permission_reject_once", "reject once")
        default: break
        }
        // Answers that name a site or a tool, recognized by the words around the name.
        let named: [(pattern: String, word: (String) -> String)] = [
            ("Yes, always allow {name} for this project", { L10n.t("permission_always_project", "Yes, always allow {name} for this project", ["name": $0]) }),
            ("No, never allow {name} for this project", { L10n.t("permission_never_project", "No, never allow {name} for this project", ["name": $0]) }),
            ("Always allow: {name}", { L10n.t("permission_always_named", "Always allow: {name}", ["name": $0]) }),
            ("Never allow: {name}", { L10n.t("permission_never_named", "Never allow: {name}", ["name": $0]) }),
        ]
        for answer in named {
            let (head, tail) = L10n.split(answer.pattern, around: "name")
            guard name.count > head.count + tail.count, name.hasPrefix(head), name.hasSuffix(tail) else { continue }
            return answer.word(String(name.dropFirst(head.count).dropLast(tail.count)))
        }
        return name
    }
}

/// Whether new tasks get the `browser`, `computer` and `phone` tools (`[features]` in config.toml,
/// shared with the terminal), whose browser profile the `browser` tool uses (`[toolset.browser]`),
/// computer use execution & safety preferences (`[toolset.computer]`), and the macOS permissions
/// computer use and the iPhone need.
@MainActor
final class DeviceUseSettings: ObservableObject {
    /// Tests that run `/browser-use` or open Settings write a file of their own, never the user's config.toml.
    static let shared = DeviceUseSettings(configURL: NSClassFromString("XCTestCase") == nil ? GrokPaths.configFile
        : FileManager.default.temporaryDirectory.appendingPathComponent("crok-device-use-\(ProcessInfo.processInfo.processIdentifier).toml"))

    enum Feature {
        case browser, computer, phone
        /// The key under `[features]`.
        var key: String {
            switch self {
            case .browser: return "browser_use"
            case .computer: return "computer_use"
            case .phone: return "phone_use"
            }
        }
        /// What applies when config.toml says nothing: phone use is on until turned off.
        var defaultOn: Bool { self == .phone }
    }

    /// `[toolset.browser] profile`: whose browser the `browser` tool works in.
    enum BrowserProfile: String, CaseIterable {
        /// The user's own browser, signed in as they are; what applies when config.toml says nothing.
        case user
        /// A browser with a profile of Crok's own.
        case crok

        var title: String {
            switch self {
            case .user: return L10n.t("device_browser_profile_user", "Your own browser")
            case .crok: return L10n.t("device_browser_profile_crok", "Crok's own profile")
            }
        }
    }

    /// Where Chrome turns remote debugging on. Chrome opens `chrome://` addresses only from its own
    /// address bar, so Settings copies it rather than opening it.
    static let remoteDebuggingAddress = "chrome://inspect/#remote-debugging"

    enum Permission: Hashable {
        case screenRecording, accessibility, inputMonitoring, microphone
        /// Its page in System Settings › Privacy & Security.
        var settingsURL: URL {
            let anchor: String
            switch self {
            case .screenRecording: anchor = "Privacy_ScreenCapture"
            case .accessibility: anchor = "Privacy_Accessibility"
            case .inputMonitoring: anchor = "Privacy_ListenEvent"
            case .microphone: anchor = "Privacy_Microphone"
            }
            return URL(string: "x-apple.systempreferences:com.apple.preference.security?" + anchor)!
        }
    }

    @Published private(set) var browserUse = false
    @Published private(set) var browserProfile = BrowserProfile.user
    @Published private(set) var computerUse = false
    @Published private(set) var phoneUse = true
    @Published private(set) var screenRecording = false
    @Published private(set) var accessibility = false
    @Published private(set) var inputMonitoring = false
    @Published private(set) var microphone = false

    @Published private(set) var computerMode: ComputerInputMode = .background
    @Published private(set) var driveConsent = false
    @Published private(set) var captureMode: ComputerCaptureMode = .screen
    @Published private(set) var targetApp = ""
    @Published private(set) var confirmations = true
    @Published private(set) var hidePasswordManagers = true
    @Published private(set) var pointerTolerance: ComputerPointerTolerance = .standard
    @Published private(set) var speakReplies = false
    @Published private(set) var drawingsVisible = true
    @Published private(set) var showCompanion = true
    @Published private(set) var followCursor = true
    @Published private(set) var menuBarCompanion = true
    @Published private(set) var autoObserveAfterAct = true
    @Published private(set) var companionSpeed: ComputerCompanionSpeed = .fast
    @Published private(set) var liveBackend: ComputerLiveBackendKind = .auto
    @Published private(set) var liveAudioOut = true
    @Published private(set) var liveModel = ""
    @Published private(set) var fastStreamModel = ""
    @Published private(set) var appNotes = ComputerAppNotesStore()

    private let configURL: URL
    private let notesURL: URL
    /// The permissions macOS has been asked for since launch. It prompts once; after that Allow opens System Settings.
    private var asked: Set<Permission> = []

    init(configURL: URL, notesURL: URL? = nil) {
        self.configURL = configURL
        self.notesURL = notesURL ?? configURL.deletingLastPathComponent().appendingPathComponent("computer-app-notes.json")
        refresh()
    }

    func isOn(_ feature: Feature) -> Bool {
        switch feature {
        case .browser: return browserUse
        case .computer: return computerUse
        case .phone: return phoneUse
        }
    }

    func isGranted(_ permission: Permission) -> Bool {
        switch permission {
        case .screenRecording: return screenRecording
        case .accessibility: return accessibility
        case .inputMonitoring: return inputMonitoring
        case .microphone: return microphone
        }
    }

    /// Reads the switches and `[toolset.computer]` settings from config.toml and the permissions from macOS.
    func refresh() {
        let config = GrokConfig(url: configURL)
        browserUse = config.bool(Feature.browser.key, in: "features") ?? false
        browserProfile = config.string("profile", in: "toolset.browser").flatMap(BrowserProfile.init(rawValue:)) ?? .user
        computerUse = config.bool(Feature.computer.key, in: "features") ?? false
        phoneUse = config.bool(Feature.phone.key, in: "features") ?? Feature.phone.defaultOn

        computerMode = config.string("mode", in: "toolset.computer").flatMap(ComputerInputMode.parse) ?? .background
        driveConsent = config.bool("drive_consent", in: "toolset.computer") ?? false
        captureMode = config.string("capture_mode", in: "toolset.computer").flatMap(ComputerCaptureMode.parse) ?? .screen
        targetApp = config.string("target_app", in: "toolset.computer") ?? ""
        confirmations = config.bool("confirmations", in: "toolset.computer") ?? true
        hidePasswordManagers = config.bool("hide_password_managers", in: "toolset.computer") ?? true
        pointerTolerance = config.string("pointer_tolerance", in: "toolset.computer").flatMap(ComputerPointerTolerance.parse) ?? .standard
        speakReplies = config.bool("speak_replies", in: "toolset.computer") ?? false
        drawingsVisible = config.bool("drawings_visible", in: "toolset.computer") ?? true
        showCompanion = config.bool("show_companion", in: "toolset.computer") ?? true
        followCursor = config.bool("follow_cursor", in: "toolset.computer") ?? true
        menuBarCompanion = config.bool("menu_bar_companion", in: "toolset.computer") ?? true
        autoObserveAfterAct = config.bool("auto_observe_after_act", in: "toolset.computer") ?? true
        companionSpeed = config.string("companion_speed", in: "toolset.computer").flatMap(ComputerCompanionSpeed.parse) ?? .fast
        liveBackend = config.string("live_backend", in: "toolset.computer").flatMap(ComputerLiveBackendKind.parse) ?? .auto
        liveAudioOut = config.bool("live_audio_out", in: "toolset.computer") ?? true
        liveModel = config.string("live_model", in: "toolset.computer") ?? ""
        fastStreamModel = config.string("fast_stream_model", in: "toolset.computer") ?? ""
        appNotes = ComputerAppNotesStore.load(url: notesURL)

        screenRecording = CGPreflightScreenCaptureAccess()
        accessibility = AXIsProcessTrusted()
        inputMonitoring = CGPreflightListenEventAccess()
        microphone = AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
    }

    /// Saves a switch for new tasks; returns the banner that says what happened. Turning computer
    /// use on asks macOS for what it still lacks, so its prompts come while the user is here.
    @discardableResult
    func set(_ feature: Feature, _ on: Bool) -> String {
        do {
            try GrokConfig.update(url: configURL) { try $0.set(feature.key, to: .bool(on), in: "features") }
        } catch {
            refresh()
            return L10n.t("device_save_failed", "Could not save [features].{key}: {error}", ["key": feature.key, "error": error.localizedDescription])
        }
        switch feature {
        case .browser: browserUse = on
        case .computer: computerUse = on
        case .phone: phoneUse = on
        }
        if feature == .computer, on, NSClassFromString("XCTestCase") == nil {
            for permission in [Permission.screenRecording, .accessibility, .inputMonitoring] where !isGranted(permission) && !asked.contains(permission) {
                prompt(permission)
            }
            refresh()
        }
        switch feature {
        case .browser: return L10n.t("device_banner_browser", "✓ Browser use: {state} · new tasks get it", ["state": L10n.onOff(on)])
        case .computer: return L10n.t("device_banner_computer", "✓ Computer use: {state} · new tasks get it", ["state": L10n.onOff(on)])
        case .phone: return L10n.t("device_banner_phone", "✓ Phone use: {state} · new tasks get it", ["state": L10n.onOff(on)])
        }
    }

    /// Saves whose browser new tasks work in; returns the banner that says what happened.
    @discardableResult
    func setBrowserProfile(_ profile: BrowserProfile) -> String {
        do {
            try GrokConfig.update(url: configURL) { try $0.set("profile", to: .string(profile.rawValue), in: "toolset.browser") }
        } catch {
            refresh()
            return L10n.t("device_profile_save_failed", "Could not save [toolset.browser].profile: {error}", ["error": error.localizedDescription])
        }
        browserProfile = profile
        return L10n.t("device_banner_browser_profile", "✓ Browser profile: {profile} · new tasks get it", ["profile": profile.title])
    }

    private func saveComputerKey(_ key: String, value: GrokConfigValue?) -> String? {
        do {
            try GrokConfig.update(url: configURL) {
                if let value {
                    try $0.set(key, to: value, in: "toolset.computer")
                } else {
                    try $0.remove(key, in: "toolset.computer")
                }
            }
            return nil
        } catch {
            refresh()
            return L10n.t("device_computer_save_failed", "Could not save [toolset.computer].{key}: {error}",
                          ["key": key, "error": error.localizedDescription])
        }
    }

    @discardableResult
    func setComputerMode(_ mode: ComputerInputMode) -> String {
        if let err = saveComputerKey("mode", value: .string(mode.rawValue)) { return err }
        computerMode = mode
        if mode == .drive && !driveConsent {
            return L10n.t("device_banner_mode_drive_needs_consent", "✓ Computer mode: Drive · turn on Allow Drive before moving the real pointer")
        }
        return L10n.t("device_banner_computer_mode", "✓ Computer mode: {mode}", ["mode": mode.title])
    }

    @discardableResult
    func setDriveConsent(_ on: Bool) -> String {
        if let err = saveComputerKey("drive_consent", value: .bool(on)) { return err }
        driveConsent = on
        return L10n.t("device_banner_drive_consent", "✓ Allow Drive: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func setCaptureMode(_ mode: ComputerCaptureMode) -> String {
        if let err = saveComputerKey("capture_mode", value: .string(mode.rawValue)) { return err }
        captureMode = mode
        return L10n.t("device_banner_capture_mode", "✓ Screen sharing: {scope}", ["scope": mode.title])
    }

    @discardableResult
    func setTargetApp(_ app: String) -> String {
        let trimmed = app.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            if let err = saveComputerKey("target_app", value: nil) { return err }
            targetApp = ""
            return L10n.t("device_banner_target_cleared", "✓ Target app cleared")
        }
        if let err = saveComputerKey("target_app", value: .string(trimmed)) { return err }
        targetApp = trimmed
        return L10n.t("device_banner_target_app", "✓ Target app: {app}", ["app": trimmed])
    }

    @discardableResult
    func setConfirmations(_ on: Bool) -> String {
        if let err = saveComputerKey("confirmations", value: .bool(on)) { return err }
        confirmations = on
        return L10n.t("device_banner_confirmations", "✓ Safety confirmations: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func setHidePasswordManagers(_ on: Bool) -> String {
        if let err = saveComputerKey("hide_password_managers", value: .bool(on)) { return err }
        hidePasswordManagers = on
        return L10n.t("device_banner_hide_passwords", "✓ Hide password managers: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func setPointerTolerance(_ tolerance: ComputerPointerTolerance) -> String {
        if let err = saveComputerKey("pointer_tolerance", value: .string(tolerance.rawValue)) { return err }
        pointerTolerance = tolerance
        return L10n.t("device_banner_tolerance", "✓ Pointer tolerance: {level}", ["level": tolerance.title])
    }

    @discardableResult
    func setSpeakReplies(_ on: Bool) -> String {
        if let err = saveComputerKey("speak_replies", value: .bool(on)) { return err }
        speakReplies = on
        return L10n.t("device_banner_speak_replies", "✓ Speak replies: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func setDrawingsVisible(_ on: Bool) -> String {
        if let err = saveComputerKey("drawings_visible", value: .bool(on)) { return err }
        drawingsVisible = on
        return L10n.t("device_banner_drawings_visible", "✓ Drawings visible to model: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func setShowCompanion(_ on: Bool) -> String {
        if let err = saveComputerKey("show_companion", value: .bool(on)) { return err }
        showCompanion = on
        return L10n.t("device_banner_show_companion", "✓ Companion cursor: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func setFollowCursor(_ on: Bool) -> String {
        if let err = saveComputerKey("follow_cursor", value: .bool(on)) { return err }
        followCursor = on
        return L10n.t("device_banner_follow_cursor", "✓ Follow pointer: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func setMenuBarCompanion(_ on: Bool) -> String {
        if let err = saveComputerKey("menu_bar_companion", value: .bool(on)) { return err }
        menuBarCompanion = on
        return L10n.t("device_banner_menu_bar", "✓ Menu bar companion: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func setAutoObserveAfterAct(_ on: Bool) -> String {
        if let err = saveComputerKey("auto_observe_after_act", value: .bool(on)) { return err }
        autoObserveAfterAct = on
        return L10n.t("device_banner_auto_observe", "✓ Auto-observe after actions: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func setCompanionSpeed(_ speed: ComputerCompanionSpeed) -> String {
        if let err = saveComputerKey("companion_speed", value: .string(speed.rawValue)) { return err }
        companionSpeed = speed
        ComputerTheme.Buddy.speed = speed
        return L10n.t("device_banner_companion_speed", "✓ Companion speed: {speed}", ["speed": speed.title])
    }

    @discardableResult
    func setLiveBackend(_ backend: ComputerLiveBackendKind) -> String {
        if let err = saveComputerKey("live_backend", value: .string(backend.rawValue)) { return err }
        liveBackend = backend
        return L10n.t("device_banner_live_backend", "✓ Live engine: {backend}", ["backend": backend.title])
    }

    @discardableResult
    func setLiveAudioOut(_ on: Bool) -> String {
        if let err = saveComputerKey("live_audio_out", value: .bool(on)) { return err }
        liveAudioOut = on
        return L10n.t("device_banner_live_audio", "✓ Live voice replies: {state}", ["state": L10n.onOff(on)])
    }

    @discardableResult
    func addAppNote(app: String, note: String) -> String {
        var next = appNotes
        if let err = next.add(app: app, note: note) { return err }
        do {
            try next.save(url: notesURL)
            appNotes = next
            return L10n.t("device_banner_note_added", "✓ Saved note for {app}", ["app": ComputerAppNotesStore.plainNote(app)])
        } catch {
            return L10n.t("device_note_save_failed", "Could not save app notes: {error}", ["error": error.localizedDescription])
        }
    }

    @discardableResult
    func removeAppNote(app: String, at index: Int) -> String {
        var next = appNotes
        next.removeNote(app: app, at: index)
        do {
            try next.save(url: notesURL)
            appNotes = next
            return L10n.t("device_banner_note_removed", "✓ Removed note for {app}", ["app": app])
        } catch {
            return L10n.t("device_note_save_failed", "Could not save app notes: {error}", ["error": error.localizedDescription])
        }
    }

    /// Puts chrome://inspect/#remote-debugging on the clipboard; returns the banner.
    func copyRemoteDebuggingAddress() -> String {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(Self.remoteDebuggingAddress, forType: .string)
        return L10n.t("device_copied_inspect_address", "✓ Copied chrome://inspect/#remote-debugging · paste it into Chrome's address bar")
    }

    /// `/browser-use`, `/computer-use` and `/phone-use`: on, off, nothing to switch it, or
    /// Freefall-style `/computer-use` subcommands (`mode`, `live`, `speed`, `auto-observe`, `capture`,
    /// `target`, `drive-consent`, `tolerance`, `confirm`, `privacy`, `companion`, `do`, `stop`, `status`).
    func command(_ feature: Feature, arguments: String) -> String {
        refresh()
        let raw = arguments.trimmingCharacters(in: .whitespacesAndNewlines)
        let lowered = raw.lowercased()
        switch lowered {
        case "": return set(feature, !isOn(feature))
        case "on", "true", "yes", "enable", "enabled": return set(feature, true)
        case "off", "false", "no", "disable", "disabled": return set(feature, false)
        default: break
        }
        guard feature == .computer else {
            return L10n.t("device_command_usage", "Use on or off, or no argument to switch it")
        }
        let parts = raw.split(maxSplits: 1, whereSeparator: { $0.isWhitespace }).map(String.init)
        let sub = parts.first?.lowercased() ?? ""
        let rest = parts.count > 1 ? parts[1].trimmingCharacters(in: .whitespacesAndNewlines) : ""
        switch sub {
        case "mode":
            guard let mode = ComputerInputMode.parse(rest) else {
                return L10n.t("device_computer_mode_usage", "Use mode dry-run, background, drive, or guide")
            }
            return setComputerMode(mode)
        case "speed":
            guard let speed = ComputerCompanionSpeed.parse(rest) else {
                return L10n.t("device_computer_speed_usage", "Use speed slow, normal, or fast")
            }
            return setCompanionSpeed(speed)
        case "auto-observe", "auto_observe":
            guard let on = parseBoolArg(rest) else {
                return L10n.t("device_command_usage", "Use on or off, or no argument to switch it")
            }
            return setAutoObserveAfterAct(on)
        case "live":
            let liveParts = rest.split(maxSplits: 1, whereSeparator: { $0.isWhitespace }).map(String.init)
            let liveAction = liveParts.first?.lowercased() ?? "status"
            let liveTail = liveParts.count > 1 ? liveParts[1].trimmingCharacters(in: .whitespacesAndNewlines) : ""
            switch liveAction {
            case "start", "on", "connect":
                if NSClassFromString("XCTestCase") == nil {
                    ComputerUseController.shared.startLiveSession()
                }
                return L10n.t("device_banner_live_started", "✓ Live computer use started")
            case "stop", "off", "disconnect":
                if NSClassFromString("XCTestCase") == nil {
                    ComputerUseController.shared.stopLiveSession()
                }
                return L10n.t("device_banner_live_stopped", "✓ Live computer use stopped")
            case "backend":
                guard let kind = ComputerLiveBackendKind.parse(liveTail) else {
                    return L10n.t("device_computer_live_usage", "Use live start, stop, status, or backend auto|gemini|openai|fast")
                }
                return setLiveBackend(kind)
            case "status", "":
                return L10n.t("device_banner_live_backend", "✓ Live engine: {backend}", ["backend": liveBackend.title])
            default:
                return L10n.t("device_computer_live_usage", "Use live start, stop, status, or backend auto|gemini|openai|fast")
            }
        case "capture", "scope":
            let capParts = rest.split(maxSplits: 1, whereSeparator: { $0.isWhitespace }).map(String.init)
            guard let first = capParts.first, let mode = ComputerCaptureMode.parse(first) else {
                return L10n.t("device_computer_capture_usage", "Use capture screen or capture app <AppName>")
            }
            if capParts.count > 1 {
                _ = setTargetApp(capParts[1])
            }
            return setCaptureMode(mode)
        case "target", "app":
            let lowerRest = rest.lowercased()
            if rest.isEmpty || lowerRest == "clear" || lowerRest == "none" || lowerRest == "off" {
                return setTargetApp("")
            }
            return setTargetApp(rest)
        case "drive-consent", "drive_consent", "consent":
            guard let on = parseBoolArg(rest) else {
                return L10n.t("device_command_usage", "Use on or off, or no argument to switch it")
            }
            return setDriveConsent(on)
        case "tolerance":
            guard let tol = ComputerPointerTolerance.parse(rest) else {
                return L10n.t("device_computer_tolerance_usage", "Use tolerance sensitive, standard, or assistive")
            }
            return setPointerTolerance(tol)
        case "confirm", "confirmations":
            guard let on = parseBoolArg(rest) else {
                return L10n.t("device_command_usage", "Use on or off, or no argument to switch it")
            }
            return setConfirmations(on)
        case "privacy", "passwords":
            guard let on = parseBoolArg(rest) else {
                return L10n.t("device_command_usage", "Use on or off, or no argument to switch it")
            }
            return setHidePasswordManagers(on)
        case "companion", "open":
            if NSClassFromString("XCTestCase") == nil {
                ComputerUseController.shared.toggleCommandBox(preferFloating: true)
            }
            return L10n.t("device_banner_companion_opened", "✓ Opened Computer Use command box")
        case "stop", "cancel", "kill":
            if NSClassFromString("XCTestCase") == nil {
                ComputerUseController.shared.emergencyStop(reason: "/computer-use stop")
            }
            return L10n.t("device_banner_computer_stopped", "✓ Stopped computer use")
        case "do", "instant":
            guard !rest.isEmpty else {
                return L10n.t("device_computer_do_usage", "Give a command after /computer-use do")
            }
            if NSClassFromString("XCTestCase") == nil {
                ComputerUseController.shared.submitUtterance(rest)
            }
            return L10n.t("device_banner_computer_sent", "✓ Sent to Computer Use: {text}", ["text": rest])
        case "status", "doctor":
            let scope = captureMode == .app && !targetApp.isEmpty ? "Private (\(targetApp))" : captureMode.title
            return L10n.t("device_banner_computer_status",
                          "Computer use: {state} · mode {mode} · {scope} · Drive consent: {consent}",
                          ["state": L10n.onOff(computerUse),
                           "mode": computerMode.title,
                           "scope": scope,
                           "consent": L10n.onOff(driveConsent)])
        default:
            return L10n.t("device_computer_command_usage",
                          "Use on, off, mode, live, speed, auto-observe, capture, target, drive-consent, tolerance, confirm, privacy, companion, do, stop, or status")
        }
    }

    private func parseBoolArg(_ raw: String) -> Bool? {
        switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "on", "true", "yes", "1", "enable", "enabled": return true
        case "off", "false", "no", "0", "disable", "disabled": return false
        default: return nil
        }
    }

    /// The Allow button: macOS's own prompt the first time, the permission's page in System Settings after that.
    func request(_ permission: Permission) {
        if asked.contains(permission) { NSWorkspace.shared.open(permission.settingsURL) } else { prompt(permission) }
        refresh()
    }

    private func prompt(_ permission: Permission) {
        asked.insert(permission)
        switch permission {
        case .screenRecording:
            _ = CGRequestScreenCaptureAccess()
        case .accessibility:
            _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
        case .inputMonitoring:
            _ = CGRequestListenEventAccess()
        case .microphone:
            AVCaptureDevice.requestAccess(for: .audio) { [weak self] _ in
                Task { @MainActor [weak self] in self?.refresh() }
            }
        }
    }
}

/// Settings › Browser and computer use: the two switches, for browser use whose browser it works
/// in, and for computer use the Skydive/Freefall execution mode, privacy scope, companion controls,
/// per-app notes, and macOS permissions.
struct DeviceUseSettingsSection: View {
    @ObservedObject private var language = L10n.state
    @EnvironmentObject var store: AppStore
    @ObservedObject private var model: DeviceUseSettings
    @State private var runningApps: [String] = []
    @State private var noteApp = ""
    @State private var noteText = ""

    /// Tests pass a `model` reading a config file of their own.
    @MainActor
    init(model: DeviceUseSettings? = nil) {
        _model = ObservedObject(wrappedValue: model ?? .shared)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label(L10n.t("device_settings_title", "Browser and computer use"), systemImage: "cursorarrow.rays").font(.system(size: 15, weight: .semibold))
            row(L10n.t("device_browser_use", "Browser use"),
                detail: L10n.t("device_browser_use_detail", "Crok opens web pages in a window of your own Chrome, Edge, Brave, or Chromium, signed in as you, or in a browser with a profile of its own, and clicks, types, and reads in them. New tasks get it.")) {
                Toggle(L10n.t("device_browser_use", "Browser use"), isOn: binding(.browser)).labelsHidden().toggleStyle(.switch)
            }
            if model.browserUse {
                browserProfileRows.padding(.leading, 16)
            }
            Divider()
            row(L10n.t("device_computer_use", "Computer use"),
                detail: L10n.t("device_computer_use_detail", "Crok sees the screen and acts with Accessibility or real input, a floating Skydive companion, instant commands, and Esc×2 emergency stop. New tasks get it.")) {
                Toggle(L10n.t("device_computer_use", "Computer use"), isOn: binding(.computer)).labelsHidden().toggleStyle(.switch)
            }
            if model.computerUse {
                computerUseControls.padding(.leading, 16)
            }
            Divider()
            Text(L10n.t("device_approvals_note", "Crok asks before each action; from that prompt you can allow them for the rest of the session."))
                .font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
        .settingsCard()
        .onAppear {
            model.refresh()
            runningApps = ComputerApps.runningRegularAppNames()
        }
        // Back from System Settings with a permission granted.
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            model.refresh()
            runningApps = ComputerApps.runningRegularAppNames()
        }
    }

    private func binding(_ feature: DeviceUseSettings.Feature) -> Binding<Bool> {
        Binding(get: { model.isOn(feature) }, set: { store.banner = model.set(feature, $0) })
    }

    private var computerUseControls: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .center, spacing: 12) {
                Button(L10n.t("device_open_command_box", "Open Command Box")) {
                    ComputerUseController.shared.toggleCommandBox(preferFloating: true)
                }
                .buttonStyle(.bordered)
                Text(L10n.t("device_shortcuts_summary", "Hold ⌃Space to talk · ⇧⌘Space to open · Esc×2 to stop"))
                    .font(.system(size: 11.5)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }

            Divider()

            // Execution mode
            VStack(alignment: .leading, spacing: 6) {
                row(L10n.t("device_computer_mode", "Execution mode"), detail: model.computerMode.note) {
                    Picker(L10n.t("device_computer_mode", "Execution mode"),
                           selection: Binding(get: { model.computerMode }, set: { store.banner = model.setComputerMode($0) })) {
                        ForEach(ComputerInputMode.allCases, id: \.self) { Text($0.title).tag($0) }
                    }
                    .labelsHidden().pickerStyle(.segmented).frame(maxWidth: 290)
                }
            }

            row(L10n.t("device_drive_consent", "Allow Drive mode"),
                detail: L10n.t("device_drive_consent_detail", "Required before Drive mode can move your real mouse or type globally. Touching your mouse or keyboard pauses Crok immediately.")) {
                Toggle(L10n.t("device_drive_consent", "Allow Drive mode"),
                       isOn: Binding(get: { model.driveConsent }, set: { store.banner = model.setDriveConsent($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            Divider()

            // Capture scope & privacy
            row(L10n.t("device_capture_scope", "Screen sharing"),
                detail: L10n.t("device_capture_scope_detail", "Whole screen lets Crok see everything except hidden password managers; Private restricts frames, Accessibility, and clicks strictly to one app.")) {
                Picker(L10n.t("device_capture_scope", "Screen sharing"),
                       selection: Binding(get: { model.captureMode }, set: { store.banner = model.setCaptureMode($0) })) {
                    ForEach(ComputerCaptureMode.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .labelsHidden().pickerStyle(.menu).fixedSize()
            }

            if model.captureMode == .app || !model.targetApp.isEmpty {
                row(L10n.t("device_target_app", "Target app"),
                    detail: L10n.t("device_target_app_detail", "Bound to the running app instance (PID + launch time). Fails closed if the app closes.")) {
                    Menu {
                        Button(L10n.t("device_target_app_none", "None (frontmost app)")) {
                            store.banner = model.setTargetApp("")
                        }
                        if !runningApps.isEmpty {
                            Divider()
                            ForEach(runningApps, id: \.self) { app in
                                Button(app) { store.banner = model.setTargetApp(app) }
                            }
                        }
                    } label: {
                        Text(model.targetApp.isEmpty ? L10n.t("device_choose_app", "Choose app…") : model.targetApp)
                    }
                    .menuStyle(.borderedButton).fixedSize()
                }
            }

            row(L10n.t("device_hide_passwords", "Hide password managers"),
                detail: L10n.t("device_hide_passwords_detail", "Automatically blacks out 1Password, Bitwarden, Keychain, and focused password fields before frames leave your Mac.")) {
                Toggle(L10n.t("device_hide_passwords", "Hide password managers"),
                       isOn: Binding(get: { model.hidePasswordManagers }, set: { store.banner = model.setHidePasswordManagers($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            row(L10n.t("device_confirmations", "Safety confirmations"),
                detail: L10n.t("device_confirmations_detail", "Ask before sending, deleting, paying, or entering credentials. Quitting an app and closing windows or tabs always ask.")) {
                Toggle(L10n.t("device_confirmations", "Safety confirmations"),
                       isOn: Binding(get: { model.confirmations }, set: { store.banner = model.setConfirmations($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            row(L10n.t("device_pointer_tolerance", "Pointer takeover sensitivity"),
                detail: model.pointerTolerance.note) {
                Picker(L10n.t("device_pointer_tolerance", "Pointer takeover sensitivity"),
                       selection: Binding(get: { model.pointerTolerance }, set: { store.banner = model.setPointerTolerance($0) })) {
                    ForEach(ComputerPointerTolerance.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .labelsHidden().pickerStyle(.menu).fixedSize()
            }

            Divider()

            // Companion overlay & voice
            row(L10n.t("device_show_companion", "Floating companion cursor"),
                detail: L10n.t("device_show_companion_detail", "Shows the Skydive teardrop pointer, flight trails, status pills, and on-screen guide annotations.")) {
                Toggle(L10n.t("device_show_companion", "Floating companion cursor"),
                       isOn: Binding(get: { model.showCompanion }, set: { store.banner = model.setShowCompanion($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            row(L10n.t("device_follow_cursor", "Keep status near pointer"),
                detail: L10n.t("device_follow_cursor_detail", "Status messages follow your pointer between actions. The orange cursor appears only during computer use actions.")) {
                Toggle(L10n.t("device_follow_cursor", "Keep status near pointer"),
                       isOn: Binding(get: { model.followCursor }, set: { store.banner = model.setFollowCursor($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            row(L10n.t("device_drawings_visible", "Show guide drawings to model"),
                detail: L10n.t("device_drawings_visible_detail", "Lets the model see its own circles, arrows, and highlights in full-screen frames.")) {
                Toggle(L10n.t("device_drawings_visible", "Show guide drawings to model"),
                       isOn: Binding(get: { model.drawingsVisible }, set: { store.banner = model.setDrawingsVisible($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            row(L10n.t("device_menu_bar_companion", "Menu bar companion"),
                detail: L10n.t("device_menu_bar_companion_detail", "Keeps the quick command popover in the macOS menu bar for instant voice and text commands.")) {
                Toggle(L10n.t("device_menu_bar_companion", "Menu bar companion"),
                       isOn: Binding(get: { model.menuBarCompanion }, set: { store.banner = model.setMenuBarCompanion($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            row(L10n.t("device_speak_replies", "Speak replies aloud"),
                detail: L10n.t("device_speak_replies_detail", "Reads short companion answers using macOS on-device speech synthesis.")) {
                Toggle(L10n.t("device_speak_replies", "Speak replies aloud"),
                       isOn: Binding(get: { model.speakReplies }, set: { store.banner = model.setSpeakReplies($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            Divider()

            // Live realtime & end-to-end snappiness
            row(L10n.t("device_live_backend", "Live & streaming engine"),
                detail: model.liveBackend.note) {
                Picker(L10n.t("device_live_backend", "Live & streaming engine"),
                       selection: Binding(get: { model.liveBackend }, set: { store.banner = model.setLiveBackend($0) })) {
                    ForEach(ComputerLiveBackendKind.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .labelsHidden().pickerStyle(.menu).fixedSize()
            }

            row(L10n.t("device_live_audio_out", "Live voice replies"),
                detail: L10n.t("device_live_audio_out_detail", "Plays native spoken audio during Gemini Live and OpenAI Realtime sessions with instant barge-in.")) {
                Toggle(L10n.t("device_live_audio_out", "Live voice replies"),
                       isOn: Binding(get: { model.liveAudioOut }, set: { store.banner = model.setLiveAudioOut($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            row(L10n.t("device_companion_speed", "Companion cursor speed"),
                detail: L10n.t("device_companion_speed_detail", "Controls how quickly the floating companion arcs to each target (Fast feels snappiest).")) {
                Picker(L10n.t("device_companion_speed", "Companion cursor speed"),
                       selection: Binding(get: { model.companionSpeed }, set: { store.banner = model.setCompanionSpeed($0) })) {
                    ForEach(ComputerCompanionSpeed.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .labelsHidden().pickerStyle(.segmented).frame(maxWidth: 210)
            }

            row(L10n.t("device_auto_observe", "Auto-observe after actions"),
                detail: L10n.t("device_auto_observe_detail", "Waits reactively for the screen to settle after an action and attaches the fresh frame immediately, halving model round-trips.")) {
                Toggle(L10n.t("device_auto_observe", "Auto-observe after actions"),
                       isOn: Binding(get: { model.autoObserveAfterAct }, set: { store.banner = model.setAutoObserveAfterAct($0) }))
                    .labelsHidden().toggleStyle(.switch)
            }

            Divider()

            // macOS TCC permissions
            permissionRow(.screenRecording)
            permissionRow(.accessibility)
            permissionRow(.inputMonitoring)
            permissionRow(.microphone)
            Text(L10n.t("device_permissions_note", "macOS grants these to Crok Desktop. When Crok runs in a terminal, macOS asks for the terminal app instead."))
                .font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)

            Divider()

            // Per-app notes
            appNotesSection
        }
    }

    private var appNotesSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(L10n.t("device_app_notes_title", "Per-app notes"))
                .font(.system(size: 13.5, weight: .medium))
            Text(L10n.t("device_app_notes_detail", "Short hints sent only when that app is active (shared with the terminal via computer-app-notes.json)."))
                .font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)

            let sortedApps = model.appNotes.apps.keys.sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }
            ForEach(sortedApps, id: \.self) { app in
                if let notes = model.appNotes.apps[app], !notes.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(app).font(.system(size: 12, weight: .semibold))
                        ForEach(Array(notes.enumerated()), id: \.offset) { idx, note in
                            HStack(alignment: .center, spacing: 8) {
                                Text("• \(note)")
                                    .font(.system(size: 12))
                                    .foregroundStyle(Theme.muted)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                Button {
                                    store.banner = model.removeAppNote(app: app, at: idx)
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .font(.system(size: 12))
                                        .foregroundStyle(Theme.muted)
                                }
                                .buttonStyle(.plain)
                                .help(L10n.t("device_remove_note", "Remove note"))
                            }
                        }
                    }
                    .padding(.vertical, 2)
                }
            }

            HStack(spacing: 8) {
                TextField(L10n.t("device_note_app_placeholder", "App name"), text: $noteApp)
                    .textFieldStyle(.roundedBorder)
                    .frame(width: 130)
                TextField(L10n.t("device_note_text_placeholder", "Short hint for this app…"), text: $noteText)
                    .textFieldStyle(.roundedBorder)
                Button(L10n.t("device_note_add", "Add")) {
                    let banner = model.addAppNote(app: noteApp, note: noteText)
                    store.banner = banner
                    if banner.hasPrefix("✓") {
                        noteText = ""
                    }
                }
                .buttonStyle(.bordered)
                .disabled(noteApp.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                          || noteText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
    }

    /// Which browser profile, and what that one needs from the user.
    private var browserProfileRows: some View {
        VStack(alignment: .leading, spacing: 12) {
            row(L10n.t("device_browser_profile", "Browser profile"),
                detail: L10n.t("device_browser_profile_detail", "Your own browser keeps every sign-in. A profile of Crok's own keeps Crok apart from your browsing.")) {
                Picker(L10n.t("device_browser_profile", "Browser profile"),
                       selection: Binding(get: { model.browserProfile }, set: { store.banner = model.setBrowserProfile($0) })) {
                    ForEach(DeviceUseSettings.BrowserProfile.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .labelsHidden().pickerStyle(.menu).fixedSize()
            }
            if model.browserProfile == .user {
                HStack(alignment: .center, spacing: 16) {
                    Text(L10n.t("device_browser_user_note", "Once, in Chrome: open chrome://inspect/#remote-debugging and turn on “Allow remote debugging for this browser instance” (Chrome 144 or later). After that, Chrome asks you to allow each new task: click Allow."))
                        .font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 12)
                    Button(L10n.t("device_copy_inspect_address", "Copy Address")) { store.banner = model.copyRemoteDebuggingAddress() }
                        .buttonStyle(.bordered)
                        .help(L10n.t("device_copy_inspect_help", "Chrome opens chrome:// addresses only from its own address bar"))
                }
            } else {
                Text(L10n.t("device_browser_crok_note", "Crok runs a separate browser with a profile of its own: sign in to sites once in its window."))
                    .font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func permissionRow(_ permission: DeviceUseSettings.Permission) -> some View {
        let title: String
        let detail: String
        switch permission {
        case .screenRecording:
            title = L10n.t("device_screen_recording", "Screen Recording")
            detail = L10n.t("device_screen_recording_detail", "Lets Crok capture live screen frames while you work.")
        case .accessibility:
            title = L10n.t("device_accessibility", "Accessibility")
            detail = L10n.t("device_accessibility_detail", "Lets Crok read UI element tables, click buttons in Background mode, and post input.")
        case .inputMonitoring:
            title = L10n.t("device_input_monitoring", "Input Monitoring")
            detail = L10n.t("device_input_monitoring_detail", "Lets Crok detect Esc×2 emergency stop and yield immediately when you move the mouse or type.")
        case .microphone:
            title = L10n.t("device_microphone", "Microphone")
            detail = L10n.t("device_microphone_detail", "Optional. Lets hold-to-talk capture voice commands for the companion.")
        }
        return row(title, detail: detail) {
            if model.isGranted(permission) {
                Label(L10n.t("device_permission_allowed", "Allowed"), systemImage: "checkmark.circle.fill")
                    .font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.green).fixedSize()
            } else {
                Button(L10n.t("device_permission_allow", "Allow…")) { model.request(permission) }
                    .buttonStyle(.bordered)
                    .help(L10n.t("device_permission_allow_help", "Ask macOS for {permission}, or open its page in System Settings", ["permission": title]))
            }
        }
    }

    private func row<Control: View>(_ title: String, detail: String, @ViewBuilder control: () -> Control) -> some View {
        HStack(alignment: .center, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.system(size: 14, weight: .medium))
                Text(detail).font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 12)
            control()
        }
    }
}

/// Settings › Phone use: the switch, what an iPhone and an Android phone need, and for the iPhone
/// the macOS permissions it asks for.
struct PhoneUseSettingsSection: View {
    @ObservedObject private var language = L10n.state
    @EnvironmentObject var store: AppStore
    @ObservedObject private var model: DeviceUseSettings

    /// iPhone Mirroring, which comes with macOS 15 and later.
    static let mirroringApp = URL(fileURLWithPath: "/System/Applications/iPhone Mirroring.app")

    /// Tests pass a `model` reading a config file of their own.
    @MainActor
    init(model: DeviceUseSettings? = nil) {
        _model = ObservedObject(wrappedValue: model ?? .shared)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label(L10n.t("phone_settings_title", "Phone use"), systemImage: "iphone").font(.system(size: 15, weight: .semibold))
            row(L10n.t("device_phone_use", "Phone use"),
                detail: L10n.t("phone_use_detail", "Crok sees and uses your iPhone through iPhone Mirroring, or your Android phone over USB or Wi‑Fi debugging, with any provider. New tasks get it.")) {
                Toggle(L10n.t("device_phone_use", "Phone use"), isOn: binding).labelsHidden().toggleStyle(.switch)
            }
            if model.phoneUse {
                Divider()
                row(L10n.t("phone_iphone", "iPhone"),
                    detail: L10n.t("phone_iphone_detail", "Set up iPhone Mirroring once with your iPhone nearby; Crok then opens it and connects by itself. Lock the iPhone when the window says it is in use.")) {
                    if FileManager.default.fileExists(atPath: Self.mirroringApp.path) {
                        Button(L10n.t("phone_open_mirroring", "Open iPhone Mirroring")) { NSWorkspace.shared.open(Self.mirroringApp) }
                            .buttonStyle(.bordered)
                    } else {
                        Text(L10n.t("phone_mirroring_missing", "Needs macOS 15 or later"))
                            .font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize()
                    }
                }
                VStack(alignment: .leading, spacing: 12) {
                    permissionRow(.screenRecording)
                    permissionRow(.accessibility)
                }
                .padding(.leading, 16)
                Divider()
                row(L10n.t("phone_android", "Android"),
                    detail: L10n.t("phone_android_detail", "Turn on Developer options › USB debugging, plug the phone in and tap Allow; or use Wireless debugging and tell Crok the pairing code. Crok downloads Google's adb by itself if this Mac has none.")) {
                    EmptyView()
                }
            }
            Divider()
            Text(L10n.t("phone_approvals_note", "Looking at the phone never asks. Crok asks before each action on it; from that prompt you can allow them for the rest of the session. It never types a passcode."))
                .font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
        .settingsCard()
        .onAppear { model.refresh() }
        // Back from System Settings with a permission granted.
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in model.refresh() }
    }

    private var binding: Binding<Bool> {
        Binding(get: { model.isOn(.phone) }, set: { store.banner = model.set(.phone, $0) })
    }

    private func permissionRow(_ permission: DeviceUseSettings.Permission) -> some View {
        let screen = permission == .screenRecording
        let title = screen ? L10n.t("device_screen_recording", "Screen Recording") : L10n.t("device_accessibility", "Accessibility")
        let detail = screen
            ? L10n.t("phone_screen_recording_detail", "Lets Crok see the iPhone in the iPhone Mirroring window.")
            : L10n.t("phone_accessibility_detail", "Lets Crok connect iPhone Mirroring, and tap and type in it.")
        return row(title, detail: detail) {
            if model.isGranted(permission) {
                Label(L10n.t("device_permission_allowed", "Allowed"), systemImage: "checkmark.circle.fill")
                    .font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.green).fixedSize()
            } else {
                Button(L10n.t("device_permission_allow", "Allow…")) { model.request(permission) }
                    .buttonStyle(.bordered)
                    .help(L10n.t("device_permission_allow_help", "Ask macOS for {permission}, or open its page in System Settings", ["permission": title]))
            }
        }
    }

    private func row<Control: View>(_ title: String, detail: String, @ViewBuilder control: () -> Control) -> some View {
        HStack(alignment: .center, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.system(size: 14, weight: .medium))
                Text(detail).font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 12)
            control()
        }
    }
}
