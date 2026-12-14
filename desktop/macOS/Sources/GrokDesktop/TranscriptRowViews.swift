import AppKit
import SwiftUI

/// What one transcript row shows: a message and how it is shown right now.
struct TranscriptRowModel {
    var message: Message
    /// This is the newest message of a turn that is still producing output.
    var isStreaming = false
    /// When the message was sent; shown on prompts and replies while timestamps are on.
    var timestamp: Date?
    var highlight: TranscriptRowHighlight = .none
    /// Whether a reasoning or tool block is open.
    var isExpanded = false
    /// A turn is still going, so a tool call that has not finished is at work. Set for tool calls only.
    var isTurnRunning = false
    /// No message of the turn follows this one, so its answer is the reply the controls rate.
    var isTurnEnd = false

    /// A finished reply shows its copy and feedback controls under the text.
    var showsReplyActions: Bool {
        message.kind == .assistant && !message.text.isEmpty && !isStreaming && isTurnEnd
    }

    /// The height of a row that is as tall whatever its width and its text, so it never needs
    /// laying out to be placed: a folded reasoning block that has finished, which is most of a long task.
    var fixedHeight: CGFloat? {
        message.kind == .thought && !isStreaming && !isExpanded ? TranscriptFoldHeader.minHeight : nil
    }

    /// Roughly how tall the row is, until it has been laid out.
    func estimatedHeight(width: CGFloat) -> CGFloat {
        let column = max(width, 240)
        func lines(_ text: String, characterWidth: CGFloat, in width: CGFloat) -> CGFloat {
            max(1, (CGFloat(text.utf8.count) * characterWidth / max(width, 80)).rounded(.up))
        }
        let images: CGFloat = message.attachments?.isEmpty == false ? 132 : 0
        switch message.kind {
        case .user:
            return min(lines(message.text, characterWidth: 8.5, in: column - 92) * 20 + 26, 446) + images + (message.remoteFrom == nil ? 0 : 19)
        case .assistant:
            return 30 + lines(message.text, characterWidth: 8, in: column) * 26 + (images > 0 ? images + 12 : 0)
                + (showsReplyActions ? TranscriptAssistantRow.actionsHeight + 4 : 0)
        case .thought:
            let open = isExpanded ? min(360, lines(message.text, characterWidth: 7, in: column - 56) * 20) + 12 : 0
            return TranscriptFoldHeader.minHeight + open + (isStreaming ? ThoughtPreview.height + 14 : 0)
        case .tool:
            let open = isExpanded ? min(260, CGFloat((message.detail ?? "").utf8.count / 60 + 1) * 18) + 12 : 0
            return TranscriptFoldHeader.minHeight + open + (images > 0 ? images + 12 : 0)
        case .system:
            return 26 + lines(message.text, characterWidth: 7.5, in: column - 50) * 18
        case .a2ui:
            return message.a2uiSurface?.deleted == true ? 44 : 240
        }
    }
}

/// One row of the transcript. A row is laid out by hand: it says how tall it is at a width, and
/// puts its subviews where they go at the size the list gives it. Nothing in it sizes itself.
@MainActor
class TranscriptRowView: NSView {
    private(set) var model: TranscriptRowModel
    weak var list: TranscriptListView?
    private var highlightView: TranscriptHighlightView?
    private var arrangedSize = NSSize(width: -1, height: -1)
    private var needsArrange = true

    /// A row for a message, in `superview` when there is one. It goes there before it shows its
    /// message, so its text is rendered once, for the appearance it will be seen in.
    static func make(_ model: TranscriptRowModel, list: TranscriptListView?, in superview: NSView? = nil, width: CGFloat = 0) -> TranscriptRowView {
        let row: TranscriptRowView
        switch model.message.kind {
        case .user: row = TranscriptUserRow(model: model, list: list)
        case .assistant: row = TranscriptAssistantRow(model: model, list: list)
        case .thought: row = TranscriptThoughtRow(model: model, list: list)
        case .tool: row = TranscriptToolRow(model: model, list: list)
        case .system: row = TranscriptSystemRow(model: model, list: list)
        case .a2ui: row = TranscriptA2UIRow(model: model, list: list)
        }
        // Its width too, when that is known: its text is then laid out once, at that width.
        if width > 1 { row.setFrameSize(NSSize(width: width, height: 0)) }
        superview?.addSubview(row)
        row.configure(model)
        return row
    }

    required init(model: TranscriptRowModel, list: TranscriptListView?) {
        self.model = model
        self.list = list
        super.init(frame: .zero)
        build()
    }

    required init?(coder: NSCoder) { nil }

    override var isFlipped: Bool { true }

    /// Shows the row's message as it is now.
    final func configure(_ model: TranscriptRowModel) {
        self.model = model
        show(model)
        showHighlight()
        needsArrange = true
    }

    final func height(forWidth width: CGFloat) -> CGFloat { ceil(layoutContent(width: width, place: false)) }

    /// Puts the row's subviews where they go in its current size.
    final func arrange() {
        guard needsArrange || bounds.size != arrangedSize else { return }
        needsArrange = false
        arrangedSize = bounds.size
        _ = layoutContent(width: bounds.width, place: true)
        highlightView?.frame = bounds.insetBy(dx: -TranscriptHighlightView.reach, dy: -TranscriptHighlightView.reach)
    }

    /// The transcript scrolled: what follows the pointer is no longer under it.
    func forgetHover() {}

    /// Whether the height the row gave is the one it will keep. A reply still waiting for an
    /// image is measured again when it next comes into sight, loaded by then or not.
    var isHeightSettled: Bool { true }

    // MARK: For the rows

    /// Creates the subviews every state of the row has.
    func build() {}
    /// Shows `model`, adding and removing the subviews its state calls for.
    func show(_ model: TranscriptRowModel) {}
    /// The row's height at `width`; with `place`, its subviews are put there too.
    func layoutContent(width: CGFloat, place: Bool) -> CGFloat { 0 }

    /// Something in the row takes another height without the message having changed.
    final func contentResized() {
        needsArrange = true
        list?.rowResized(model.message.id)
    }

    final func imageGrid(_ attachments: [MessageAttachment]) -> some View {
        TranscriptImageGrid(attachments: attachments).environment(\.openImage, list?.openImage)
    }

    private func showHighlight() {
        guard model.highlight != .none else {
            highlightView?.removeFromSuperview()
            highlightView = nil
            setAccessibilitySelected(false)
            return
        }
        let view = highlightView ?? {
            let view = TranscriptHighlightView()
            addSubview(view, positioned: .below, relativeTo: subviews.first)
            highlightView = view
            return view
        }()
        view.highlight = model.highlight
        view.frame = bounds.insetBy(dx: -TranscriptHighlightView.reach, dy: -TranscriptHighlightView.reach)
        setAccessibilitySelected(true)
    }
}

// MARK: - Prompt

/// A prompt: a bubble at the trailing edge, as wide as its text, under what was sent with it.
final class TranscriptUserRow: TranscriptRowView {
    /// Past this size a prompt (usually pasted logs) is shown in a scrolling text view.
    static let longPromptBytes = 8_000

    private let bubble = TranscriptFillView(color: Theme.palette.sidebarNS, radius: 16)
    private var text: TranscriptSelectableText?
    private var longText: TranscriptTextBox?
    private var timestamp: TranscriptTextLabel?
    private var attachments: TranscriptHostedView?
    private var shownAttachments: [UUID] = []
    /// "from Charlie's iPhone" under a prompt that a phone or the web sent.
    private var remoteIcon: NSImageView?
    private var remoteCaption: TranscriptTextLabel?

    override func build() {
        addSubview(bubble)
    }

    /// The caption under a prompt sent through remote control, worded in the interface language.
    /// The relay names a phone by its device name and a browser "Web".
    static func remoteCaption(_ from: String) -> String {
        if from.isEmpty { return L10n.t("remote_from_unnamed", "from your phone or the web") }
        if isWeb(from) { return L10n.t("remote_from_web", "from the web") }
        return L10n.t("remote_from", "from {name}", ["name": from])
    }

    /// The glyph beside that caption: a globe for the web, a phone otherwise.
    static func remoteSymbol(_ from: String) -> String { isWeb(from) ? "globe" : "iphone" }

    private static func isWeb(_ from: String) -> Bool { from.caseInsensitiveCompare("Web") == .orderedSame }

    override func show(_ model: TranscriptRowModel) {
        let message = model.message
        if let from = message.remoteFrom {
            let caption = remoteCaption ?? {
                let label = TranscriptParts.label(size: 11, color: Theme.palette.mutedNS)
                addSubview(label)
                remoteCaption = label
                return label
            }()
            caption.text = Self.remoteCaption(from)
            caption.toolTip = L10n.t("remote_from_help", "Sent through remote control")
            if let remoteIcon {
                remoteIcon.image = TranscriptParts.symbol(Self.remoteSymbol(from), size: 10)
            } else {
                let icon = TranscriptParts.symbolView(Self.remoteSymbol(from), size: 10, color: Theme.palette.mutedNS)
                addSubview(icon)
                remoteIcon = icon
            }
        } else {
            remoteCaption?.removeFromSuperview(); remoteCaption = nil
            remoteIcon?.removeFromSuperview(); remoteIcon = nil
        }
        bubble.isHidden = message.text.isEmpty
        if message.text.isEmpty {
            text?.removeFromSuperview(); text = nil
            longText?.removeFromSuperview(); longText = nil
        } else if message.text.utf8.count > Self.longPromptBytes {
            text?.removeFromSuperview(); text = nil
            let box = longText ?? {
                let box = TranscriptTextBox(style: .body, maxHeight: 420)
                addSubview(box)
                longText = box
                return box
            }()
            box.update(text: message.text)
        } else {
            longText?.removeFromSuperview(); longText = nil
            let view = text ?? {
                let view = TranscriptSelectableText.make()
                addSubview(view)
                text = view
                return view
            }()
            view.show(message.text, font: .systemFont(ofSize: 16), color: Theme.palette.inkNS)
        }
        if let date = model.timestamp {
            let label = TranscriptParts.timestamp(date, into: timestamp)
            if timestamp == nil { addSubview(label); timestamp = label }
        } else {
            timestamp?.removeFromSuperview(); timestamp = nil
        }
        let sent = message.attachments ?? []
        if sent.isEmpty {
            attachments?.removeFromSuperview(); attachments = nil
            shownAttachments = []
        } else if shownAttachments != sent.map(\.id) {
            shownAttachments = sent.map(\.id)
            let content = SentAttachmentsView(attachments: sent).environment(\.openImage, list?.openImage)
            if let attachments { attachments.show(content) } else {
                let view = TranscriptHostedView(content)
                addSubview(view)
                attachments = view
            }
        }
    }

    override func layoutContent(width: CGFloat, place: Bool) -> CGFloat {
        let stamp = timestamp?.size() ?? .zero
        // A 48 pt margin at the leading edge, then the time, then the prompt, 10 pt apart.
        let available = max(40, width - 48 - 10 - (timestamp == nil ? 0 : stamp.width + 10))
        var y: CGFloat = 0
        var stackWidth: CGFloat = 0
        var sentSize = NSSize.zero
        if let attachments {
            sentSize = attachments.size(fitting: available)
            stackWidth = sentSize.width
            y = sentSize.height
        }
        var textSize = NSSize.zero, bubbleY: CGFloat = 0
        if longText != nil || text != nil {
            let inner = max(1, available - 34)
            if let longText { textSize = NSSize(width: inner, height: longText.height(forWidth: inner)) }
            else if let text { textSize = text.fit(width: inner) }
            if y > 0 { y += 8 }
            bubbleY = y
            y += textSize.height + 26
            stackWidth = max(stackWidth, textSize.width + 34)
        }
        var captionSize = NSSize.zero, captionY: CGFloat = 0
        if let remoteCaption {
            captionSize = remoteCaption.size(fitting: max(20, available - 20))
            y += 5
            captionY = y
            y += captionSize.height
        }
        let height = max(y, timestamp == nil ? 0 : 16 + stamp.height)
        guard place else { return height }
        if let remoteCaption {
            let captionFrame = NSRect(x: width - 6 - captionSize.width, y: captionY, width: captionSize.width, height: captionSize.height)
            remoteCaption.frame = captionFrame
            remoteIcon?.frame = NSRect(x: captionFrame.minX - 15, y: captionY, width: 12, height: captionSize.height)
        }
        attachments?.frame = NSRect(x: width - sentSize.width, y: 0, width: sentSize.width, height: sentSize.height)
        let bubbleFrame = NSRect(x: width - textSize.width - 34, y: bubbleY, width: textSize.width + 34, height: textSize.height + 26)
        bubble.frame = bubbleFrame
        let textFrame = NSRect(x: bubbleFrame.minX + 17, y: bubbleY + 13, width: textSize.width, height: textSize.height)
        text?.frame = textFrame
        longText?.frame = textFrame
        timestamp?.frame = NSRect(x: width - stackWidth - 10 - stamp.width, y: 16, width: stamp.width, height: stamp.height)
        return height
    }
}

// MARK: - Reply

/// A reply: the Crok mark and name, the reply as one TextKit text view, and its images.
final class TranscriptAssistantRow: TranscriptRowView {
    private let mark = TranscriptMarkView()
    private let name = TranscriptParts.label("Crok", size: 13, weight: .semibold, color: Theme.palette.inkNS)
    private var timestamp: TranscriptTextLabel?
    private var reply: TranscriptTextBox?
    private var images: TranscriptHostedView?
    private var shownImages: [UUID] = []
    private var shownRating: Int?
    private let copyButton = TranscriptAssistantRow.actionButton(symbol: "doc.on.doc", label: "Copy Markdown")
    private let upButton = TranscriptAssistantRow.actionButton(symbol: "hand.thumbsup", label: "Good response")
    private let downButton = TranscriptAssistantRow.actionButton(symbol: "hand.thumbsdown", label: "Not so well")

    private static let headerHeight: CGFloat = 18
    /// The row of reply controls under the text.
    nonisolated static let actionsHeight: CGFloat = 22
    private static let actionGap: CGFloat = 6

    override var isHeightSettled: Bool { reply?.awaitsImage != true }

    override func build() {
        addSubview(mark)
        addSubview(name)
        copyButton.target = self
        copyButton.action = #selector(copyReply)
        upButton.target = self
        upButton.action = #selector(thumbsUp)
        downButton.target = self
        downButton.action = #selector(thumbsDown)
        for button in [copyButton, upButton, downButton] { addSubview(button) }
    }

    private static func actionButton(symbol: String, label: String) -> NSButton {
        let button = NSButton()
        button.isBordered = false
        button.imagePosition = .imageOnly
        button.imageScaling = .scaleNone
        button.contentTintColor = Theme.palette.mutedNS
        button.image = TranscriptParts.symbol(symbol, size: 13)
        button.toolTip = label
        button.setAccessibilityLabel(label)
        button.setButtonType(.momentaryChange)
        return button
    }

    override func show(_ model: TranscriptRowModel) {
        let message = model.message
        let pictures = (message.attachments ?? []).filter { $0.kind == .image }
        if !message.text.isEmpty || message.attachments?.isEmpty != false {
            let box = reply ?? {
                let box = TranscriptTextBox(style: .reply(.response), maxHeight: .infinity, width: bounds.width)
                box.onContentResized = { [weak self] in self?.contentResized() }
                addSubview(box)
                reply = box
                return box
            }()
            box.update(text: message.text, isStreaming: model.isStreaming)
        } else {
            reply?.removeFromSuperview(); reply = nil
        }
        if let date = model.timestamp {
            let label = TranscriptParts.timestamp(date, into: timestamp)
            if timestamp == nil { addSubview(label); timestamp = label }
        } else {
            timestamp?.removeFromSuperview(); timestamp = nil
        }
        if pictures.isEmpty {
            images?.removeFromSuperview(); images = nil
            shownImages = []
        } else if shownImages != pictures.map(\.id) {
            shownImages = pictures.map(\.id)
            if let images { images.show(imageGrid(pictures)) } else {
                let view = TranscriptHostedView(imageGrid(pictures))
                addSubview(view)
                images = view
            }
        }
        let showsActions = model.showsReplyActions
        for button in [copyButton, upButton, downButton] { button.isHidden = !showsActions }
        let rating = message.rating ?? 0
        upButton.state = rating == 1 ? .on : .off
        downButton.state = rating == -1 ? .on : .off
        // A selected thumb fills in, so the verdict reads at a glance.
        if rating != shownRating {
            shownRating = rating
            upButton.image = TranscriptParts.symbol(rating == 1 ? "hand.thumbsup.fill" : "hand.thumbsup", size: 13)
            downButton.image = TranscriptParts.symbol(rating == -1 ? "hand.thumbsdown.fill" : "hand.thumbsdown", size: 13)
        }
        upButton.contentTintColor = rating == 1 ? Theme.palette.accentNS : Theme.palette.mutedNS
        downButton.contentTintColor = rating == -1 ? Theme.palette.accentNS : Theme.palette.mutedNS
        copyButton.contentTintColor = Theme.palette.mutedNS
    }

    override func layoutContent(width: CGFloat, place: Bool) -> CGFloat {
        var y = Self.headerHeight
        var replyFrame = NSRect.zero, imagesFrame = NSRect.zero, actionsFrame = NSRect.zero
        if let reply {
            y += 12
            replyFrame = NSRect(x: 0, y: y, width: width, height: reply.height(forWidth: width))
            y = replyFrame.maxY
        }
        if let images {
            y += 12
            let size = images.size(fitting: width)
            imagesFrame = NSRect(x: 0, y: y, width: size.width, height: size.height)
            y = imagesFrame.maxY
        }
        if !copyButton.isHidden {
            y += 4
            actionsFrame = NSRect(x: 0, y: y, width: width, height: Self.actionsHeight)
            y = actionsFrame.maxY
        }
        guard place else { return y }
        mark.frame = NSRect(x: 0, y: 0, width: Self.headerHeight, height: Self.headerHeight)
        let nameSize = name.size()
        name.frame = NSRect(x: Self.headerHeight + 7, y: ((Self.headerHeight - nameSize.height) / 2).rounded(), width: nameSize.width, height: nameSize.height)
        if let timestamp {
            let size = timestamp.size()
            timestamp.frame = NSRect(x: width - size.width, y: ((Self.headerHeight - size.height) / 2).rounded(), width: size.width, height: size.height)
        }
        reply?.frame = replyFrame
        images?.frame = imagesFrame
        if !copyButton.isHidden {
            let buttonSize = NSSize(width: 24, height: 22)
            var x = actionsFrame.minX
            for button in [copyButton, upButton, downButton] {
                button.frame = NSRect(x: x, y: actionsFrame.minY, width: buttonSize.width, height: buttonSize.height)
                x += buttonSize.width + Self.actionGap
            }
        }
        return y
    }

    @objc private func copyReply() {
        list?.copyReply?(model.message)
        let original = copyButton.image
        copyButton.image = TranscriptParts.symbol("checkmark", size: 13)
        copyButton.contentTintColor = Theme.palette.greenNS
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
            self?.copyButton.image = original
            self?.copyButton.contentTintColor = Theme.palette.mutedNS
        }
    }

    @objc private func thumbsUp() {
        list?.rateReply?(model.message, model.message.rating == 1 ? nil : 1)
    }

    @objc private func thumbsDown() {
        list?.rateReply?(model.message, model.message.rating == -1 ? nil : -1)
    }
}

// MARK: - Reasoning

/// A reasoning block: folded to its header, open to its text, and while it streams folded, a
/// glimpse of its newest lines with the thinking colours around it.
final class TranscriptThoughtRow: TranscriptRowView {
    private static let cornerRadius: CGFloat = 12

    private let card = TranscriptFillView(color: Theme.palette.sidebarNS.fading(0.4), radius: TranscriptThoughtRow.cornerRadius)
    private let header = TranscriptFoldHeader()
    private let title = TranscriptThinkingTitle()
    private var liquid: ThinkingLayerView?
    private var bar: ThinkingLayerView?
    private var text: TranscriptTextBox?
    private var preview: TranscriptTextBox?

    override func build() {
        addSubview(card)
        header.addSubview(title)
        header.onToggle = { [weak self] in
            guard let self else { return }
            self.list?.setExpanded(self.model.message.id, !self.model.isExpanded)
        }
        addSubview(header)
    }

    override func show(_ model: TranscriptRowModel) {
        let message = model.message, streaming = model.isStreaming
        title.isStreaming = streaming
        header.isOpen = model.isExpanded
        header.setAccessibilityLabel(streaming ? "Thinking…" : "Thinking")
        if model.isExpanded {
            let box = text ?? {
                let box = TranscriptTextBox(style: .markdown, maxHeight: 360, width: bounds.width - TranscriptFoldHeader.contentLeading - 14)
                box.onContentResized = { [weak self] in self?.contentResized() }
                addSubview(box)
                text = box
                return box
            }()
            box.update(text: message.text, followsTail: streaming, isStreaming: streaming)
        } else {
            text?.removeFromSuperview(); text = nil
        }
        if streaming && !model.isExpanded && !message.text.isEmpty {
            let box = preview ?? {
                let box = TranscriptTextBox(style: .markdown, maxHeight: ThoughtPreview.height, showsScroller: false, width: bounds.width - TranscriptFoldHeader.contentLeading - 14)
                box.setAccessibilityLabel("Latest reasoning")
                addSubview(box)
                preview = box
                return box
            }()
            box.update(text: message.text, followsTail: true, isStreaming: true)
        } else {
            preview?.removeFromSuperview(); preview = nil
        }
        let animated = !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        if streaming {
            if liquid == nil {
                let view = ThinkingLayerView(kind: .card(cornerRadius: Self.cornerRadius), animated: animated)
                addSubview(view, positioned: .below, relativeTo: card)
                liquid = view
            }
            if bar == nil {
                let view = ThinkingLayerView(kind: .bar, animated: animated)
                addSubview(view)
                bar = view
            }
            liquid?.setAnimated(animated)
            bar?.setAnimated(animated)
        } else {
            liquid?.removeFromSuperview(); liquid = nil
            bar?.removeFromSuperview(); bar = nil
        }
    }

    override func forgetHover() { header.forgetHover() }

    override func layoutContent(width: CGFloat, place: Bool) -> CGFloat {
        let inner = max(1, width - TranscriptFoldHeader.contentLeading - 14)
        var y = TranscriptFoldHeader.minHeight
        var textFrame = NSRect.zero, previewFrame = NSRect.zero, barFrame = NSRect.zero
        if let text {
            textFrame = NSRect(x: TranscriptFoldHeader.contentLeading, y: y, width: inner, height: text.height(forWidth: inner))
            y = textFrame.maxY + 12
        }
        if let preview {
            // Drawn 4 pt into the header's room, with 6 pt under it.
            previewFrame = NSRect(x: TranscriptFoldHeader.contentLeading, y: y - 4, width: inner, height: preview.height(forWidth: inner))
            y = previewFrame.maxY + 6
        }
        if bar != nil {
            barFrame = NSRect(x: 14, y: y + 2, width: max(1, width - 28), height: 2)
            y = barFrame.maxY + 8
        }
        guard place else { return y }
        header.frame = NSRect(x: 0, y: 0, width: width, height: TranscriptFoldHeader.minHeight)
        let titleSize = title.contentSize
        title.frame = NSRect(x: TranscriptFoldHeader.contentLeading, y: ((TranscriptFoldHeader.minHeight - titleSize.height) / 2).rounded(),
                             width: titleSize.width, height: titleSize.height)
        text?.frame = textFrame
        if let preview {
            preview.frame = previewFrame
            // Once the glimpse is full, its top edge fades so its lines seem to scroll up out of it.
            preview.fadesTop = previewFrame.height >= ThoughtPreview.height - 1
        }
        bar?.frame = barFrame
        card.frame = NSRect(x: 0, y: 0, width: width, height: y)
        liquid?.frame = card.frame.insetBy(dx: -ThinkingLayerView.glowRoom, dy: -ThinkingLayerView.glowRoom)
        return y
    }
}

// MARK: - Tool call

/// A tool call: its title and status, folded over what it printed; the images it returned stay
/// in sight under it. While it runs, a spinner and a blue sweep like reasoning's; once it is done,
/// a green card, or a red one when it failed.
final class TranscriptToolRow: TranscriptRowView {
    private static let cornerRadius: CGFloat = 9
    /// The icon and the spinner share a box this size, so the title stays put as the status changes.
    private static let iconBox: CGFloat = 16

    enum Tone: Equatable {
        /// Not finished, but its turn has ended: stopped, or its result never arrived.
        case idle
        case running, completed, failed

        init(_ model: TranscriptRowModel) {
            switch model.message.status {
            case "completed": self = .completed
            case "failed": self = .failed
            default: self = model.isTurnRunning ? .running : .idle
            }
        }
    }

    private let card = TranscriptFillView(color: Theme.palette.sidebarNS.fading(0.65), radius: TranscriptToolRow.cornerRadius)
    private let header = TranscriptFoldHeader()
    private let icon = NSImageView()
    private var spinner: SpinnerLayerView?
    private var liquid: ThinkingLayerView?
    private let title = TranscriptTextLabel()
    private let status = TranscriptParts.label(size: 12, color: Theme.palette.mutedNS)
    private var output: TranscriptTextBox?
    private var noOutput: TranscriptTextLabel?
    private var images: TranscriptHostedView?
    private var shownImages: [UUID] = []
    private var shownTitle = ""
    private var shownStatus: String?
    /// The icon while the call is not finished: a globe for the browser, a pointer for the computer, a terminal for any other tool.
    private var waitingSymbol = "terminal"
    private(set) var tone: Tone?

    override func build() {
        addSubview(card)
        icon.imageScaling = .scaleNone
        title.font = .systemFont(ofSize: 14)
        title.maximumLines = 2
        for view in [icon, title, status] as [NSView] { header.addSubview(view) }
        header.onToggle = { [weak self] in
            guard let self else { return }
            self.list?.setExpanded(self.model.message.id, !self.model.isExpanded)
        }
        addSubview(header)
    }

    override func show(_ model: TranscriptRowModel) {
        let message = model.message
        // Worded each time, so a change of interface language reaches rows already drawn.
        let statusText = message.statusLabel
        if shownStatus != statusText || self.tone == nil {
            shownStatus = statusText
            status.text = statusText
        }
        let tone = Tone(model)
        let symbol = message.device?.symbol ?? "terminal"
        if tone != self.tone || symbol != waitingSymbol {
            waitingSymbol = symbol
            showTone(tone)
        }
        let titleText = message.toolTitle
        if shownTitle != titleText || title.attributedText == nil {
            shownTitle = titleText
            let text = TranscriptParts.toolTitle(titleText, markdown: message.device == nil)
            title.attributedText = text
            header.setAccessibilityLabel(text.string)
        }
        header.isOpen = model.isExpanded
        let pictures = (message.attachments ?? []).filter { $0.kind == .image }
        let detail = message.detail ?? ""
        if model.isExpanded, !detail.isEmpty {
            noOutput?.removeFromSuperview(); noOutput = nil
            let box = output ?? {
                let box = TranscriptTextBox(style: .monospaced, wrapsLines: false, maxHeight: 260)
                addSubview(box)
                output = box
                return box
            }()
            box.update(text: detail)
        } else {
            output?.removeFromSuperview(); output = nil
            if model.isExpanded, message.attachments?.isEmpty != false {
                let text = L10n.t("tool_no_output", "No additional output.")
                if let noOutput {
                    noOutput.text = text
                } else {
                    let label = TranscriptParts.label(text, size: 13, color: Theme.palette.mutedNS)
                    addSubview(label)
                    noOutput = label
                }
            } else {
                noOutput?.removeFromSuperview(); noOutput = nil
            }
        }
        if pictures.isEmpty {
            images?.removeFromSuperview(); images = nil
            shownImages = []
        } else if shownImages != pictures.map(\.id) {
            shownImages = pictures.map(\.id)
            if let images { images.show(imageGrid(pictures)) } else {
                let view = TranscriptHostedView(imageGrid(pictures))
                addSubview(view)
                images = view
            }
        }
    }

    private func showTone(_ tone: Tone) {
        self.tone = tone
        let animated = !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        if tone == .running {
            if spinner == nil {
                let view = SpinnerLayerView(color: ExecutingPalette.tint)
                header.addSubview(view)
                spinner = view
            }
            if liquid == nil {
                let view = ThinkingLayerView(kind: .card(cornerRadius: Self.cornerRadius), animated: animated, colors: ExecutingPalette.nsColors)
                addSubview(view, positioned: .below, relativeTo: card)
                liquid = view
            }
            liquid?.setAnimated(animated)
        } else {
            spinner?.removeFromSuperview(); spinner = nil
            liquid?.removeFromSuperview(); liquid = nil
        }
        icon.isHidden = tone == .running
        let palette = Theme.palette
        switch tone {
        case .idle, .running:
            icon.image = TranscriptParts.symbol(waitingSymbol, size: 14)
            icon.contentTintColor = palette.mutedNS
            card.color = palette.sidebarNS.fading(0.65)
            card.stroke = nil
            status.color = tone == .running ? ExecutingPalette.tint : palette.mutedNS
        case .completed:
            icon.image = TranscriptParts.symbol("checkmark.circle.fill", size: 14)
            icon.contentTintColor = palette.greenNS
            card.color = palette.greenNS.fading(0.12)
            card.stroke = palette.greenNS.fading(0.4)
            status.color = palette.greenNS
        case .failed:
            icon.image = TranscriptParts.symbol("xmark.circle.fill", size: 14)
            icon.contentTintColor = palette.redNS
            card.color = palette.redNS.fading(0.12)
            card.stroke = palette.redNS.fading(0.45)
            status.color = palette.redNS
        }
    }

    override func forgetHover() { header.forgetHover() }

    override func layoutContent(width: CGFloat, place: Bool) -> CGFloat {
        let iconBox = Self.iconBox
        let statusSize = status.size()
        // The icon, the title, and the status at the trailing edge, 8 pt apart and at least 8 pt between the last two.
        let titleX = TranscriptFoldHeader.contentLeading + iconBox + 8
        let titleSize = title.size(fitting: max(20, width - TranscriptFoldHeader.contentTrailing - statusSize.width - 24 - titleX))
        let headerHeight = max(TranscriptFoldHeader.minHeight, ceil(max(iconBox, titleSize.height, statusSize.height)) + 16)
        var y = headerHeight
        var outputFrame = NSRect.zero, noOutputFrame = NSRect.zero, imagesFrame = NSRect.zero
        let hasImages = images != nil
        if model.isExpanded {
            let inner = max(1, width - 28)
            if let output {
                outputFrame = NSRect(x: 14, y: y, width: inner, height: output.height(forWidth: inner))
                y = outputFrame.maxY
            } else if let noOutput {
                let size = noOutput.size()
                noOutputFrame = NSRect(x: 14, y: y, width: min(size.width, inner), height: size.height)
                y = noOutputFrame.maxY
            }
            y += hasImages && output == nil ? 0 : 12
        }
        if let images {
            let size = images.size(fitting: max(1, width - TranscriptFoldHeader.contentLeading - 14))
            imagesFrame = NSRect(x: TranscriptFoldHeader.contentLeading, y: y, width: size.width, height: size.height)
            y = imagesFrame.maxY + 12
        }
        guard place else { return y }
        header.frame = NSRect(x: 0, y: 0, width: width, height: headerHeight)
        let iconFrame = NSRect(x: TranscriptFoldHeader.contentLeading, y: ((headerHeight - iconBox) / 2).rounded(), width: iconBox, height: iconBox)
        icon.frame = iconFrame
        spinner?.frame = iconFrame.insetBy(dx: 1.5, dy: 1.5)
        title.frame = NSRect(x: titleX, y: ((headerHeight - titleSize.height) / 2).rounded(), width: titleSize.width, height: titleSize.height)
        status.frame = NSRect(x: width - TranscriptFoldHeader.contentTrailing - statusSize.width, y: ((headerHeight - statusSize.height) / 2).rounded(),
                              width: statusSize.width, height: statusSize.height)
        output?.frame = outputFrame
        noOutput?.frame = noOutputFrame
        images?.frame = imagesFrame
        card.frame = NSRect(x: 0, y: 0, width: width, height: y)
        liquid?.frame = card.frame.insetBy(dx: -ThinkingLayerView.glowRoom, dy: -ThinkingLayerView.glowRoom)
        return y
    }
}

// MARK: - The app's own lines

/// A line from the app itself, usually that something failed: as wide as what it says.
final class TranscriptSystemRow: TranscriptRowView {
    private let card = TranscriptFillView(color: Theme.palette.sidebarNS, radius: 9)
    private let icon = TranscriptParts.symbolView("exclamationmark.circle", size: 14, color: Theme.palette.mutedNS)
    private let text = TranscriptSelectableText.make()

    override func build() {
        addSubview(card)
        addSubview(icon)
        addSubview(text)
    }

    override func show(_ model: TranscriptRowModel) {
        text.show(model.message.text, font: .systemFont(ofSize: 14), color: Theme.palette.mutedNS)
    }

    override func layoutContent(width: CGFloat, place: Bool) -> CGFloat {
        let iconSize = icon.image?.size ?? NSSize(width: 16, height: 16)
        let textX = 13 + ceil(iconSize.width) + 9
        let textSize = text.fit(width: max(1, width - textX - 13))
        let height = 13 + max(ceil(iconSize.height), textSize.height) + 13
        guard place else { return height }
        card.frame = NSRect(x: 0, y: 0, width: min(width, textX + textSize.width + 13), height: height)
        icon.frame = NSRect(x: 13, y: 13, width: ceil(iconSize.width), height: ceil(iconSize.height))
        text.frame = NSRect(x: textX, y: 13, width: textSize.width, height: textSize.height)
        return height
    }
}

// MARK: - Interactive A2UI surface card

/// An inline interactive A2UI card rendered directly inside the conversation transcript.
final class TranscriptA2UIRow: TranscriptRowView {
    private var hosted: TranscriptHostedView?
    private var shownSurface: A2UISurfaceSnapshot?
    private var resizeScheduled = false

    override func show(_ model: TranscriptRowModel) {
        guard let surface = model.message.a2uiSurface else {
            hosted?.removeFromSuperview()
            hosted = nil
            shownSurface = nil
            return
        }
        guard shownSurface != surface || hosted == nil else { return }
        shownSurface = surface
        let card = A2UISurfaceCardView(
            surface: surface,
            scrollable: false,
            onHeightChange: { [weak self] in self?.scheduleContentResize() },
            onAction: { [weak self] sid, name, compID, ctx, dm in
                self?.list?.onA2UIAction?(sid, name, compID, ctx, dm)
            },
            onDismiss: { [weak self] in
                self?.list?.onDismissA2UI?(surface.surfaceID)
            }
        )
        if let hosted {
            hosted.show(card)
        } else {
            let view = TranscriptHostedView(card)
            addSubview(view)
            hosted = view
        }
    }

    private func scheduleContentResize() {
        guard !resizeScheduled else { return }
        resizeScheduled = true
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.resizeScheduled = false
            self.contentResized()
        }
    }

    override func layoutContent(width: CGFloat, place: Bool) -> CGFloat {
        guard let hosted else { return 0 }
        let safeWidth = max(1, width)
        let size = hosted.size(fitting: safeWidth)
        let height = max(44, size.height)
        if place {
            hosted.frame = NSRect(x: 0, y: 0, width: safeWidth, height: height)
        }
        return height
    }
}

