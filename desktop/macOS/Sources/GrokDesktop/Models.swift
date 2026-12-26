import Foundation
import ImageIO
import UniformTypeIdentifiers

struct Project: Identifiable, Codable, Equatable, Sendable {
    var id = UUID()
    var path: String
    var name: String { URL(fileURLWithPath: path).lastPathComponent }
}

struct Conversation: Identifiable, Codable, Sendable {
    var id = UUID()
    var projectID: UUID
    var title: String = "New task"
    var sessionID: String?
    var messages: [Message] = []
    var updatedAt = Date()
    var isArchived = false
    var isPinned = false
    var modelID: String?
    var reasoningID: String?
    /// Side questions (`/btw`) asked about this task, with their answers.
    var sideChat: [SideChatMessage]?
    /// The composer footer's token figures when the task last counted, so a task opened again shows them at once.
    var tokenUsage: SavedTokenUsage?
    /// Set for a session of another computer (`sessionID` is `relay:…`): which computer has it.
    var remote: RemoteTaskInfo?
}

extension Conversation {
    /// A copy without its transcript, for views that list tasks. A view keeps what it was given
    /// until it renders again, and a transcript kept that way is copied whole on every streamed
    /// update instead of grown in place.
    var listing: Conversation {
        var copy = self
        copy.messages = []
        copy.sideChat = nil
        return copy
    }
}

struct Message: Identifiable, Codable, Sendable {
    enum Kind: String, Codable, Sendable { case user, assistant, thought, tool, system, a2ui }
    var id = UUID()
    var kind: Kind
    var text: String
    var toolID: String?
    var status: String?
    var detail: String?
    /// When the message began streaming or was sent; unknown for replayed history.
    var createdAt: Date?
    /// Images, files, and folders sent with a prompt; images a tool returned or a reply carried.
    var attachments: [MessageAttachment]?
    /// A browser or computer call, which the transcript words in the interface language.
    var device: DeviceCall?
    /// A prompt sent from a phone or the web through remote control: who sent it ("Charlie's
    /// iPhone"), or empty when the relay did not say. Nil for a prompt typed here.
    var remoteFrom: String?
    /// The user's thumbs verdict on a reply: 1 up, -1 down, nil unrated. Clicking the selected
    /// thumb again clears it, which retracts the rating from the feedback evaluation.
    var rating: Int?
    /// Materialized interactive A2UI surface rendered inline in the transcript.
    var a2uiSurface: A2UISurfaceSnapshot?
}

extension Message {
    /// The 0-based turn a reply at `index` belongs to: one less than the number of prompts that
    /// came with or before it, which is the shell's prompt index.
    static func turnNumber(ofReplyAt index: Int, in messages: [Message]) -> Int {
        guard messages.indices.contains(index) else { return 0 }
        let prompts = messages[...index].reduce(0) { $0 + ($1.kind == .user ? 1 : 0) }
        return max(0, prompts - 1)
    }
}

/// What a sent prompt carried, or an image a tool or reply showed, as the transcript shows it:
/// images keep a small preview, and the whole image in the `ImageStore`.
struct MessageAttachment: Identifiable, Codable, Sendable, Equatable {
    enum Kind: String, Codable, Sendable { case image, file, folder }
    /// Where a transcript image came from, when it was not sent with a prompt.
    enum Origin: String, Codable, Sendable { case tool, generated, reply }
    var id = UUID()
    var kind: Kind
    var name: String
    var path: String?
    /// A downscaled JPEG or PNG of an image.
    var thumbnail: Data?
    /// The whole image's file name in the `ImageStore`.
    var blob: String?
    var mimeType: String?
    var pixelWidth: Int?
    var pixelHeight: Int?
    var origin: Origin?
}

/// One entry of a task's side chat.
struct SideChatMessage: Identifiable, Codable, Sendable, Equatable {
    enum Role: String, Codable, Sendable { case question, answer, failure }
    var id = UUID()
    var role: Role
    var text: String
    var createdAt = Date()
}

struct ModelOption: Identifiable, Equatable, Codable, Sendable {
    var id: String
    var name: String
    var reasoningOptions: [ModelOption] = []
    var defaultReasoningID = ""
    /// The model's context window in tokens (`_meta.totalContextTokens`), when the catalog says.
    var contextWindow: Int?
}

enum SessionOptions {
    static func models(_ state: [String: Any]) -> [ModelOption] {
        (state["availableModels"] as? [[String: Any]] ?? []).compactMap { value in
            guard let id = value["modelId"] as? String else { return nil }
            let meta = value["_meta"] as? [String: Any] ?? [:]
            var model = ModelOption(id: id, name: value["name"] as? String ?? id)
            model.contextWindow = (meta["totalContextTokens"] as? Int).flatMap { $0 > 0 ? $0 : nil }
            guard meta["supportsReasoningEffort"] as? Bool == true else { return model }
            let valid = Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"])
            let efforts = (meta["reasoningEfforts"] as? [Any] ?? []).compactMap { entry -> (ModelOption, String, Bool)? in
                let item = entry as? [String: Any] ?? ["value": entry]
                guard let canonical = item["value"] as? String, valid.contains(canonical) else { return nil }
                let id = item["id"] as? String ?? canonical
                return (ModelOption(id: id, name: item["label"] as? String ?? label(canonical)), canonical, item["default"] as? Bool ?? false)
            }
            model.reasoningOptions = efforts.isEmpty
                ? ["minimal", "low", "medium", "high", "xhigh"].map { ModelOption(id: $0, name: label($0)) }
                : efforts.map { $0.0 }
            let current = meta["reasoningEffort"] as? String ?? ""
            model.defaultReasoningID = efforts.first(where: { $0.1 == current })?.0.id
                ?? model.reasoningOptions.first(where: { $0.id == current })?.id
                ?? (valid.contains(current) ? current : nil)
                ?? efforts.first(where: { $0.2 })?.0.id ?? model.reasoningOptions.first?.id ?? ""
            return model
        }
    }

    static func choices(_ option: [String: Any]) -> [ModelOption] {
        (option["options"] as? [[String: Any]] ?? []).flatMap { item -> [ModelOption] in
            if item["options"] != nil { return choices(item) }
            guard let id = item["value"] as? String else { return [] }
            return [ModelOption(id: id, name: item["name"] as? String ?? id)]
        }
    }

    private static func label(_ value: String) -> String { value == "xhigh" ? "Extra high" : value.capitalized }
}

struct PermissionOption: Identifiable {
    var id: String
    var name: String
    var kind: String
}

struct Approval: Identifiable {
    var id = UUID()
    var requestedAt = Date()
    var requestID: Any
    var title: String
    var detail: String
    var options: [PermissionOption]
    /// A browser or computer action, which the card words in the interface language.
    var device: DeviceCall?
    /// The tool call it asks about; remote control drops the card when another device answers it.
    var toolCallID: String?
}

struct PlanEntry: Identifiable {
    var id: Int
    var content: String
    var status: String
}

struct AgentQuestion: Identifiable {
    var id: String { question }
    var question: String
    var options: [String]
    var multiSelect: Bool
    /// What picking a choice means, by its label (the agent writes one for most choices).
    var descriptions: [String: String] = [:]

    /// A question of an `x.ai/ask_user_question` request; nil without its text.
    init?(params value: [String: Any]) {
        guard let question = value["question"] as? String else { return nil }
        let options = value["options"] as? [[String: Any]] ?? []
        self.init(question: question, options: options.compactMap { $0["label"] as? String },
                  multiSelect: value["multiSelect"] as? Bool ?? value["multi_select"] as? Bool ?? false)
        for option in options {
            if let label = option["label"] as? String, let detail = option["description"] as? String,
               !detail.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { descriptions[label] = detail }
        }
    }

    init(question: String, options: [String], multiSelect: Bool, descriptions: [String: String] = [:]) {
        self.question = question
        self.options = options
        self.multiSelect = multiSelect
        self.descriptions = descriptions
    }
}

struct QuestionRequest: Identifiable {
    var id = UUID()
    var requestedAt = Date()
    var requestID: Any
    var questions: [AgentQuestion]
    /// The `ask_user_question` tool call it is for, so a request answered on another device can be withdrawn.
    var toolCallID: String?

    /// Whether a question has an answer: a choice picked, or words of the person's own.
    static func isAnswered(_ question: AgentQuestion, selections: [String: Set<String>], notes: [String: String]) -> Bool {
        !(selections[question.question] ?? []).isEmpty || !(notes[question.question] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// The `accepted` answer for the agent. A question with neither a choice nor words is left out (unanswered); one
    /// answered in words only is "Other", with the words as its notes.
    func response(answers: [String: [String]], notes: [String: String] = [:]) -> [String: Any] {
        var wireAnswers: [String: [String]] = [:]
        var annotations: [String: [String: String]] = [:]
        for question in questions {
            let supplied = answers[question.question] ?? []
            let selected = question.options.filter { supplied.contains($0) }
            let custom = supplied.filter { !question.options.contains($0) }
            let note = ([notes[question.question] ?? ""] + custom).filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.joined(separator: "\n")
            guard !selected.isEmpty || !note.isEmpty else { continue }
            wireAnswers[question.question] = selected.isEmpty ? ["Other"] : selected
            if !note.isEmpty { annotations[question.question] = ["notes": note] }
        }
        return ["outcome": "accepted", "answers": wireAnswers, "annotations": annotations]
    }
}

struct RunState {
    var isRunning = false
    /// This turn requested the computer tool. Reset before every new turn.
    var usesComputer = false
    var isConfiguring = false
    var phase = "Ready"
    var approvals: [Approval] = []
    var models: [ModelOption] = []
    var modes: [ModelOption] = []
    var modelID = ""
    var modeID = ""
    var reasoningOptions: [ModelOption] = []
    var reasoningID = ""
    var plan: [PlanEntry] = []
    var questions: [QuestionRequest] = []
    var commands: [SlashCommand] = []
    var commandsLoaded = false
    var availableTools: [String]?
    var goal: GoalState?
    var subagents: [SubagentState] = []
    var a2uiSurfaces: [A2UISurfaceSnapshot] = []
    var a2aTeams: [A2ATeamState] = []
}

struct DesktopState: Codable, Sendable {
    var projects: [Project] = []
    var conversations: [Conversation] = []
    var selectedProjectID: UUID?
    var selectedConversationID: UUID?
    var selectedModelID: String?
    var selectedReasoningID: String?
    /// The newest model catalog a harness gave, so model names and thinking levels show at launch
    /// before any harness has answered.
    var modelCatalog: [ModelOption] = []
    var deletedSessionIDs: Set<String> = []
    /// Project folders the user folded in the sidebar. Folders are expanded by default.
    var collapsedProjectIDs: Set<UUID> = []
    /// Task order the user dragged a project folder into, keyed by project ID. A folder without
    /// one lists its tasks newest first.
    var taskOrder: [String: [UUID]] = [:]
    /// Pinned tasks in the order the user dragged them into; empty lists them newest first.
    var pinnedOrder: [UUID] = []
    /// The models each of the person's other computers offered when one of its sessions was last
    /// opened here, by device id: what a task of that computer's lists until its session loads.
    /// Kept apart from `modelCatalog`, which is this Mac's own.
    var remoteModelCatalogs: [String: [ModelOption]] = [:]
    /// Sessions another device started on this Mac that were added as tasks (crok session ids): each is added
    /// once, so one whose task or project the person removed does not come back.
    var startedHereSessionIDs: Set<String> = []
}

extension DesktopState {
    private enum CodingKeys: String, CodingKey {
        case projects, conversations, selectedProjectID, selectedConversationID
        case selectedModelID, selectedReasoningID, modelCatalog, deletedSessionIDs, collapsedProjectIDs
        case taskOrder, pinnedOrder, remoteModelCatalogs, startedHereSessionIDs
    }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        projects = try values.decodeIfPresent([Project].self, forKey: .projects) ?? []
        conversations = try values.decodeIfPresent([Conversation].self, forKey: .conversations) ?? []
        selectedProjectID = try values.decodeIfPresent(UUID.self, forKey: .selectedProjectID)
        selectedConversationID = try values.decodeIfPresent(UUID.self, forKey: .selectedConversationID)
        selectedModelID = try values.decodeIfPresent(String.self, forKey: .selectedModelID)
        selectedReasoningID = try values.decodeIfPresent(String.self, forKey: .selectedReasoningID)
        modelCatalog = (try? values.decodeIfPresent([ModelOption].self, forKey: .modelCatalog)) ?? []
        deletedSessionIDs = try values.decodeIfPresent(Set<String>.self, forKey: .deletedSessionIDs) ?? []
        collapsedProjectIDs = try values.decodeIfPresent(Set<UUID>.self, forKey: .collapsedProjectIDs) ?? []
        taskOrder = try values.decodeIfPresent([String: [UUID]].self, forKey: .taskOrder) ?? [:]
        pinnedOrder = try values.decodeIfPresent([UUID].self, forKey: .pinnedOrder) ?? []
        remoteModelCatalogs = (try? values.decodeIfPresent([String: [ModelOption]].self, forKey: .remoteModelCatalogs)) ?? [:]
        startedHereSessionIDs = try values.decodeIfPresent(Set<String>.self, forKey: .startedHereSessionIDs) ?? []
    }
}

enum DesktopVersion {
    /// Packaging writes the repository's `VERSION` into Info.plist; unpackaged development runs have none.
    static var current: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.0" }
}

enum DesktopPaths {
    static var stateFile: URL {
        if let path = ProcessInfo.processInfo.environment["CROK_DESKTOP_STATE_FILE"], path.hasPrefix("/") {
            return URL(fileURLWithPath: path)
        }
        if let path = Bundle.main.object(forInfoDictionaryKey: "GrokDesktopStateFile") as? String, path.hasPrefix("/") {
            return URL(fileURLWithPath: path)
        }
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Crok Desktop", isDirectory: true).appendingPathComponent("state.json")
    }

    static func findHarness(in project: String? = nil) -> String {
        let fm = FileManager.default
        var candidates: [String] = []
        if let bundled = Bundle.main.resourceURL?.appendingPathComponent("crok").path { candidates.append(bundled) }
        for base in [project, ProcessInfo.processInfo.environment["CROK_BUILD_ROOT"], fm.currentDirectoryPath].compactMap({ $0 }) {
            candidates += ["\(base)/target/release/xai-grok-pager", "\(base)/target/debug/xai-grok-pager"]
        }
        let home = fm.homeDirectoryForCurrentUser.path
        candidates += ["\(home)/.local/bin/crok", "/usr/local/bin/crok"]
        candidates += (ProcessInfo.processInfo.environment["PATH"] ?? "").split(separator: ":").map { "\($0)/crok" }
        return candidates.first(where: { fm.isExecutableFile(atPath: $0) }) ?? ""
    }
}

enum TranscriptReducer {
    /// Whether two transcripts show the same thing, ignoring message ids and times, which a replay
    /// assigns afresh. Lengths are compared first, so a differing transcript rarely reads its text.
    static func sameContent(_ lhs: [Message], _ rhs: [Message]) -> Bool {
        guard lhs.count == rhs.count else { return false }
        return zip(lhs, rhs).allSatisfy { a, b in
            a.kind == b.kind && a.status == b.status && a.toolID == b.toolID
                && a.text.utf8.count == b.text.utf8.count && (a.detail?.utf8.count ?? -1) == (b.detail?.utf8.count ?? -1)
                && a.attachments?.count == b.attachments?.count
                && a.attachments?.map(\.blob) == b.attachments?.map(\.blob)
                && a.a2uiSurface == b.a2uiSurface
        } && zip(lhs, rhs).allSatisfy { a, b in a.text == b.text && a.detail == b.detail }
    }

    private static func sameSurfacePayload(_ a: A2UISurfaceSnapshot, _ b: A2UISurfaceSnapshot) -> Bool {
        a.surfaceID == b.surfaceID
            && a.catalogID == b.catalogID
            && a.sendDataModel == b.sendDataModel
            && a.root == b.root
            && a.title == b.title
            && a.components == b.components
            && a.dataModel == b.dataModel
            && a.deleted == b.deleted
    }

    /// Insert or update an inline `.a2ui` card in the transcript keyed by `toolID = "a2ui:\(surfaceID)"`.
    @discardableResult
    static func upsertA2UISurface(_ surface: A2UISurfaceSnapshot, in messages: inout [Message], date: Date? = nil) -> Int {
        let key = "a2ui:\(surface.surfaceID)"
        if let index = messages.lastIndex(where: { $0.kind == .a2ui && $0.toolID == key }) {
            var next = surface
            if let existing = messages[index].a2uiSurface {
                if sameSurfacePayload(existing, surface) {
                    return index
                }
                next.revision = max(surface.revision, existing.revision + 1)
            }
            messages[index].text = next.title ?? next.surfaceID
            messages[index].status = next.deleted ? "deleted" : "active"
            messages[index].a2uiSurface = next
            return index
        }
        messages.append(Message(
            kind: .a2ui,
            text: surface.title ?? surface.surfaceID,
            toolID: key,
            status: surface.deleted ? "deleted" : "active",
            createdAt: date,
            a2uiSurface: surface
        ))
        return messages.count - 1
    }

    static func text(from block: [String: Any]) -> String {
        if let text = block["text"] as? String { return text }
        if let resource = block["resource"] as? [String: Any] {
            return resource["text"] as? String ?? resource["uri"] as? String ?? ""
        }
        if block["type"] as? String == "image" { return "[Image]" }
        return ""
    }

    /// An ACP image block as a transcript image; one whose data does not decode is dropped.
    static func image(from block: [String: Any], name fallback: String = "Image", origin: MessageAttachment.Origin? = nil) -> MessageAttachment? {
        guard block["type"] as? String == "image" else { return nil }
        let url = (block["uri"] as? String).flatMap(URL.init(string:))
        let path = url?.isFileURL == true ? url?.path : nil
        let name = url.map(\.lastPathComponent).flatMap { $0.isEmpty || $0 == "/" ? nil : $0 } ?? fallback
        if let data = (block["data"] as? String).flatMap({ Data(base64Encoded: $0, options: .ignoreUnknownCharacters) }), !data.isEmpty {
            return MessageAttachment.image(data: data, mimeType: block["mimeType"] as? String, name: name, path: path, origin: origin)
        }
        // No bytes: a file the viewer can still open.
        guard let path else { return nil }
        return MessageAttachment(kind: .image, name: name, path: path, mimeType: block["mimeType"] as? String, origin: origin)
    }

    /// An image a media tool saved (`rawOutput` `{"type": "ImageGen", "path": …}`), read from disk.
    static func generatedImage(from rawOutput: Any?) -> MessageAttachment? {
        guard let output = rawOutput as? [String: Any], ["ImageGen", "ImageEdit"].contains(output["type"] as? String ?? ""),
              let path = output["path"] as? String, path.hasPrefix("/") else { return nil }
        let url = URL(fileURLWithPath: path)
        let name = (output["filename"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? url.lastPathComponent
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), CGImageSourceGetCount(source) > 0 else {
            return MessageAttachment(kind: .image, name: name, path: path, origin: .generated)
        }
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
        let thumbnail = PromptAttachmentsModel.downscaled(source, maxSide: PromptAttachmentsModel.thumbnailSide)
            .flatMap { PromptAttachmentsModel.encode($0, as: .jpeg, quality: 0.72) }
        return MessageAttachment(kind: .image, name: name, path: path, thumbnail: thumbnail,
                                 mimeType: (CGImageSourceGetType(source) as String?).flatMap { UTType($0)?.preferredMIMEType },
                                 pixelWidth: (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
                                 pixelHeight: (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue, origin: .generated)
    }

    /// An image or resource link in a prompt, as the transcript shows it.
    static func attachment(from block: [String: Any]) -> MessageAttachment? {
        switch block["type"] as? String {
        case "image":
            return image(from: block)
        case "resource_link":
            guard let uri = block["uri"] as? String else { return nil }
            let url = URL(string: uri)
            let path = url?.isFileURL == true ? url?.path : nil
            let isFolder = (block["_meta"] as? [String: Any])?["x.ai/kind"] as? String == "directory"
            return MessageAttachment(kind: isFolder ? .folder : .file, name: block["name"] as? String ?? url?.lastPathComponent ?? uri, path: path ?? uri)
        default:
            return nil
        }
    }

    /// How far back a `tool_call` looks for a call it repeats before adding a new one.
    static let newCallLookback = 256

    /// Applies a session update to a transcript. Returns the index of the message it changed or
    /// added, so that what shows the transcript need not look at every message to find it; nil
    /// when the update left the transcript as it was.
    @discardableResult
    static func apply(_ update: [String: Any], to messages: inout [Message], date: Date? = nil) -> Int? {
        let kind = update["sessionUpdate"] as? String ?? ""
        switch kind {
        case "agent_message_chunk", "agent_thought_chunk", "user_message_chunk":
            let role: Message.Kind = kind == "agent_message_chunk" ? .assistant : kind == "agent_thought_chunk" ? .thought : .user
            let block = update["content"] as? [String: Any] ?? [:]
            let attachment = role == .user ? attachment(from: block) : role == .assistant ? image(from: block, origin: .reply) : nil
            if let attachment {
                if messages.last?.kind == role { messages[messages.count - 1].attachments = (messages[messages.count - 1].attachments ?? []) + [attachment] }
                else { messages.append(Message(kind: role, text: "", createdAt: date, attachments: [attachment])) }
                return messages.count - 1
            }
            let content = text(from: block)
            guard !content.isEmpty else { return nil }
            let targetIndex: Int
            if messages.last?.kind == role {
                messages[messages.count - 1].text += content
                targetIndex = messages.count - 1
            } else {
                messages.append(Message(kind: role, text: content, createdAt: date))
                targetIndex = messages.count - 1
            }
            var earliest = targetIndex
            if role == .assistant, content.contains("```") {
                let inlineSurfaces = A2UIMarkdownExtractor.extractSurfaces(from: messages[targetIndex].text)
                for surface in inlineSurfaces {
                    let key = "a2ui:\(surface.surfaceID)"
                    if !messages.contains(where: { $0.kind == .a2ui && $0.toolID == key }) {
                        earliest = min(earliest, upsertA2UISurface(surface, in: &messages, date: date))
                    }
                }
            }
            return earliest
        case "a2ui_surface":
            guard let surface = A2UISurfaceSnapshot(update: update) else { return nil }
            return upsertA2UISurface(surface, in: &messages, date: date)
        case "tool_call", "tool_call_update":
            guard let id = update["toolCallId"] as? String else { return nil }
            let contents = update["content"] as? [[String: Any]] ?? []
            let detail = contents.compactMap { item -> String? in
                if item["type"] as? String == "diff" {
                    return "\(item["path"] as? String ?? "File")\n\(item["newText"] as? String ?? "")"
                }
                // Images show as images, under the call.
                if let content = item["content"] as? [String: Any], content["type"] as? String != "image" { return text(from: content) }
                return nil
            }.joined(separator: "\n")
            // Updates are for recent calls, so the search runs from the end. A new call is looked
            // for only among recent messages: searching all of a long transcript for each new call
            // made streaming, and loading, a task quadratic in its length.
            let searched = kind == "tool_call" ? messages.indices.suffix(Self.newCallLookback) : messages.indices.suffix(from: 0)
            let images = toolImages(contents, rawOutput: update["rawOutput"])
            let device = DeviceCall(rawInput: update["rawInput"])
            let rawSurfaces = A2UISurfaceSnapshot.fromRawOutput(update["rawOutput"])
            let toolIndex: Int
            if let index = searched.last(where: { messages[$0].toolID == id }) {
                if let title = update["title"] as? String { messages[index].text = title }
                if let device { messages[index].device = device }
                if let status = update["status"] as? String { messages[index].status = status }
                if !detail.isEmpty { messages[index].detail = detail }
                // An update that resends the same images keeps the ones shown, so the row does not redraw.
                if let images, images.map(\.blob) != messages[index].attachments?.map(\.blob)
                    || images.map(\.path) != messages[index].attachments?.map(\.path) {
                    messages[index].attachments = images
                }
                toolIndex = index
            } else {
                messages.append(Message(kind: .tool, text: update["title"] as? String ?? "Tool call", toolID: id,
                                        status: update["status"] as? String ?? "pending", detail: detail, createdAt: date, attachments: images, device: device))
                toolIndex = messages.count - 1
            }
            var earliest = toolIndex
            for surface in rawSurfaces {
                earliest = min(earliest, upsertA2UISurface(surface, in: &messages, date: date))
            }
            return earliest
        default: return nil
        }
    }

    /// The images a tool call's update shows: image content (a read image, PDF pages, an MCP
    /// screenshot) and the file a media tool saved. Nil when the update carries none.
    static func toolImages(_ contents: [[String: Any]], rawOutput: Any?) -> [MessageAttachment]? {
        let blocks = contents.compactMap { $0["content"] as? [String: Any] }.filter { $0["type"] as? String == "image" }
        var images = blocks.enumerated().compactMap { index, block in
            image(from: block, name: blocks.count == 1 ? "Image" : "Image \(index + 1)", origin: .tool)
        }
        if let generated = generatedImage(from: rawOutput), !images.contains(where: { $0.path == generated.path }) { images.append(generated) }
        return images.isEmpty ? nil : images
    }
}
