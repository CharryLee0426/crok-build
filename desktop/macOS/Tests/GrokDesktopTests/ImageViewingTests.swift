import AppKit
import SwiftUI
import XCTest
@testable import GrokDesktop

/// Transcript images: what the reducer keeps of each, the full-size store, and the viewer's gallery.
@MainActor
final class ImageViewingTests: XCTestCase {
    private var directory: URL!
    private var savedStoreDirectory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("crok-image-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        savedStoreDirectory = ImageStore.directory
        ImageStore.directory = directory.appendingPathComponent("images", isDirectory: true)
    }

    override func tearDownWithError() throws {
        ImageStore.directory = savedStoreDirectory
        try? FileManager.default.removeItem(at: directory)
    }

    private func imageBlock(_ data: Data, uri: String? = nil) -> [String: Any] {
        var block: [String: Any] = ["type": "image", "data": data.base64EncodedString(), "mimeType": "image/png"]
        if let uri { block["uri"] = uri }
        return block
    }

    private func eventually(timeout: TimeInterval = 3, _ predicate: () -> Bool) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while !predicate() && Date() < deadline { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertTrue(predicate())
    }

    // MARK: Reducer

    func testPromptImagesKeepTheWholeImageInTheStore() async throws {
        let png = SidePanelAndAttachmentTests.png(width: 900, height: 600)
        var messages: [Message] = []
        TranscriptReducer.apply(["sessionUpdate": "user_message_chunk", "content": imageBlock(png, uri: "file:///tmp/shots/window.png")], to: &messages)
        let image = try XCTUnwrap(messages.first?.attachments?.first)
        XCTAssertEqual(image.name, "window.png")
        XCTAssertEqual(image.path, "/tmp/shots/window.png")
        XCTAssertEqual(image.mimeType, "image/png")
        XCTAssertEqual(image.pixelSize, CGSize(width: 900, height: 600))
        XCTAssertNotNil(image.thumbnail)
        XCTAssertLessThan(image.thumbnail?.count ?? .max, png.count, "the row keeps only a small preview")
        let blob = try XCTUnwrap(image.blob)
        XCTAssertTrue(blob.hasSuffix(".png"))
        try await eventually { FileManager.default.fileExists(atPath: ImageStore.url(blob).path) }
        XCTAssertEqual(try Data(contentsOf: ImageStore.url(blob)), png)
        XCTAssertEqual(image.fullImageURL, ImageStore.url(blob), "the uri's file does not exist, so the stored copy is read")
    }

    func testToolImagesBecomeAttachmentsInsteadOfPlaceholderText() {
        let png = SidePanelAndAttachmentTests.png(width: 64, height: 32)
        var messages: [Message] = []
        TranscriptReducer.apply(["sessionUpdate": "tool_call", "toolCallId": "read", "title": "Read `shot.png`", "status": "in_progress"], to: &messages)
        TranscriptReducer.apply(["sessionUpdate": "tool_call_update", "toolCallId": "read", "status": "completed",
                                 "content": [["type": "content", "content": ["type": "text", "text": "Read image file"]],
                                             ["type": "content", "content": imageBlock(png, uri: "file:///tmp/shot.png")]]], to: &messages)
        XCTAssertEqual(messages.count, 1)
        XCTAssertEqual(messages[0].detail, "Read image file", "no \"[Image]\" placeholder")
        XCTAssertEqual(messages[0].attachments?.map(\.kind), [.image])
        XCTAssertEqual(messages[0].attachments?.first?.origin, .tool)
        XCTAssertEqual(messages[0].attachments?.first?.name, "shot.png")

        // PDF pages: several unnamed images, numbered.
        TranscriptReducer.apply(["sessionUpdate": "tool_call", "toolCallId": "pdf", "title": "Read `a.pdf`", "status": "completed",
                                 "content": [["type": "content", "content": imageBlock(png)], ["type": "content", "content": imageBlock(png)]]], to: &messages)
        XCTAssertEqual(messages[1].attachments?.map(\.name), ["Image 1", "Image 2"])
        XCTAssertEqual(messages[1].detail, "")
    }

    func testRepeatedToolUpdatesKeepTheImagesShown() {
        let png = SidePanelAndAttachmentTests.png(width: 40, height: 40)
        let update: [String: Any] = ["sessionUpdate": "tool_call_update", "toolCallId": "shot", "status": "completed",
                                     "content": [["type": "content", "content": imageBlock(png)]]]
        var messages: [Message] = []
        TranscriptReducer.apply(["sessionUpdate": "tool_call", "toolCallId": "shot", "title": "Screenshot", "status": "in_progress"], to: &messages)
        TranscriptReducer.apply(update, to: &messages)
        let first = messages[0].attachments?.map(\.id)
        TranscriptReducer.apply(update, to: &messages)
        XCTAssertEqual(messages[0].attachments?.map(\.id), first, "the same image again is not a new attachment")
        TranscriptReducer.apply(["sessionUpdate": "tool_call_update", "toolCallId": "shot", "status": "completed"], to: &messages)
        XCTAssertEqual(messages[0].attachments?.count, 1, "an update without content keeps the images")

        let other = SidePanelAndAttachmentTests.png(width: 50, height: 20)
        TranscriptReducer.apply(["sessionUpdate": "tool_call_update", "toolCallId": "shot", "content": [["type": "content", "content": imageBlock(other)]]], to: &messages)
        XCTAssertNotEqual(messages[0].attachments?.map(\.id), first)
        XCTAssertEqual(messages[0].attachments?.first?.pixelSize, CGSize(width: 50, height: 20))
    }

    func testGeneratedImagesAreReadFromTheSavedFile() throws {
        let file = directory.appendingPathComponent("7.png")
        try SidePanelAndAttachmentTests.png(width: 300, height: 200).write(to: file)
        var messages: [Message] = []
        TranscriptReducer.apply(["sessionUpdate": "tool_call", "toolCallId": "gen", "title": "Generate image", "status": "in_progress"], to: &messages)
        TranscriptReducer.apply(["sessionUpdate": "tool_call_update", "toolCallId": "gen", "status": "completed",
                                 "content": [["type": "content", "content": ["type": "text", "text": "Image generated and saved to \(file.path)."]]],
                                 "rawOutput": ["type": "ImageGen", "path": file.path, "filename": "7.png", "session_folder": "images"]], to: &messages)
        let image = try XCTUnwrap(messages[0].attachments?.first)
        XCTAssertEqual(image.origin, .generated)
        XCTAssertEqual(image.path, file.path)
        XCTAssertEqual(image.pixelSize, CGSize(width: 300, height: 200))
        XCTAssertNotNil(image.thumbnail)
        XCTAssertEqual(image.fullImageURL, file)
        XCTAssertEqual(image.revealablePath, file.path)

        // Other tools' raw output is not an image.
        TranscriptReducer.apply(["sessionUpdate": "tool_call", "toolCallId": "bash", "title": "Run", "status": "completed",
                                 "rawOutput": ["type": "Bash", "path": file.path]], to: &messages)
        XCTAssertNil(messages[1].attachments)
    }

    func testReplyImagesAttachToTheReply() {
        let png = SidePanelAndAttachmentTests.png(width: 20, height: 20)
        var messages: [Message] = []
        TranscriptReducer.apply(["sessionUpdate": "agent_message_chunk", "content": ["type": "text", "text": "Here it is:"]], to: &messages)
        TranscriptReducer.apply(["sessionUpdate": "agent_message_chunk", "content": imageBlock(png)], to: &messages)
        TranscriptReducer.apply(["sessionUpdate": "agent_message_chunk", "content": ["type": "text", "text": " done."]], to: &messages)
        XCTAssertEqual(messages.count, 1)
        XCTAssertEqual(messages[0].text, "Here it is: done.")
        XCTAssertEqual(messages[0].attachments?.first?.origin, .reply)
    }

    func testReplayWithStoredImagesDiffersFromOneWithout() {
        let a = Message(kind: .user, text: "", attachments: [MessageAttachment(kind: .image, name: "Image", blob: "a.png")])
        let b = Message(kind: .user, text: "", attachments: [MessageAttachment(kind: .image, name: "Image", blob: "b.png")])
        XCTAssertTrue(TranscriptReducer.sameContent([a], [a]))
        XCTAssertFalse(TranscriptReducer.sameContent([a], [b]))
    }

    func testAttachmentsSavedByEarlierVersionsStillDecode() throws {
        let id = UUID()
        let old = #"{"id":"\#(id.uuidString)","kind":"image","name":"Image","thumbnail":"AQI="}"#
        let attachment = try JSONDecoder().decode(MessageAttachment.self, from: Data(old.utf8))
        XCTAssertEqual(attachment.id, id)
        XCTAssertEqual(attachment.thumbnail, Data([1, 2]))
        XCTAssertNil(attachment.blob)
        XCTAssertNil(attachment.origin)
        XCTAssertNil(attachment.fullImageURL)

        let new = MessageAttachment(kind: .image, name: "x.png", blob: "abc.png", mimeType: "image/png", pixelWidth: 4, pixelHeight: 3, origin: .generated)
        XCTAssertEqual(try JSONDecoder().decode(MessageAttachment.self, from: JSONEncoder().encode(new)), new)
    }

    // MARK: Store

    func testStoreNamesImagesByContentAndSweepsUnreferencedOnes() async throws {
        let one = SidePanelAndAttachmentTests.png(width: 10, height: 10)
        let two = SidePanelAndAttachmentTests.png(width: 11, height: 10)
        let a = ImageStore.store(one, mimeType: "image/png")
        XCTAssertEqual(ImageStore.store(one, mimeType: "image/png"), a)
        XCTAssertEqual(ImageStore.blobName(one, mimeType: "image/jpeg").split(separator: ".").last, "jpeg")
        let b = ImageStore.store(two, mimeType: "image/png")
        XCTAssertNotEqual(a, b)
        try await eventually { FileManager.default.fileExists(atPath: ImageStore.url(a).path) && FileManager.default.fileExists(atPath: ImageStore.url(b).path) }

        let conversation = Conversation(projectID: UUID(), messages: [Message(kind: .user, text: "", attachments: [MessageAttachment(kind: .image, name: "Image", blob: a)])])
        XCTAssertEqual(ImageStore.referenced(by: [conversation]), [a])
        // Within the grace period nothing goes; well after it, only the unreferenced image does.
        ImageStore.sweep(keeping: [a])
        try await Task.sleep(nanoseconds: 200_000_000)
        XCTAssertTrue(FileManager.default.fileExists(atPath: ImageStore.url(b).path))
        ImageStore.sweep(keeping: [a], now: Date().addingTimeInterval(ImageStore.sweepGrace * 2))
        try await eventually { !FileManager.default.fileExists(atPath: ImageStore.url(b).path) }
        XCTAssertTrue(FileManager.default.fileExists(atPath: ImageStore.url(a).path))
    }

    func testSentAttachmentsKeepTheirBytes() {
        let png = SidePanelAndAttachmentTests.png(width: 30, height: 20)
        var attachment = PromptAttachment(kind: .image, name: "Pasted.png", url: nil)
        attachment.imageData = png
        attachment.mimeType = "image/png"
        let sent = attachment.messageAttachment
        XCTAssertEqual(sent.blob, ImageStore.blobName(png, mimeType: "image/png"))
        XCTAssertEqual(sent.pixelSize, CGSize(width: 30, height: 20))
    }

    func testDataURLsDecode() throws {
        let png = SidePanelAndAttachmentTests.png(width: 8, height: 8)
        let url = try XCTUnwrap(URL(string: "data:image/png;base64," + png.base64EncodedString()))
        XCTAssertEqual(MarkdownImageCache.decodeDataURL(url), png)
        XCTAssertNil(MarkdownImageCache.decodeDataURL(URL(string: "data:text/plain;base64,aGk=")!))
        XCTAssertNil(MarkdownImageCache.decodeDataURL(URL(string: "https://example.com/a.png")!))
    }

    // MARK: Web images

    /// A reply that shows a web image tells the image's server that it was read, and from where: a
    /// page the agent fetched can have the model write such an image. Nothing is fetched unasked.
    func testRepliesDoNotFetchWebImagesUnasked() async throws {
        let address = WebImageRecorder.begin()
        defer { WebImageRecorder.end() }
        let box = TranscriptTextBox(style: .reply(.response), maxHeight: .infinity, width: 400)
        box.update(text: "The chart:\n\n![the chart](\(address.absoluteString))\n")
        let panel = NSHostingView(rootView: MarkdownContent(text: "![the chart](\(address.absoluteString)?panel)", style: .panel).frame(width: 400))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 300), styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.ignoresMouseEvents = true
        window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) - 1)
        window.contentView = panel
        window.orderFrontRegardless()
        defer { window.orderOut(nil); window.contentView = nil }
        try await Task.sleep(nanoseconds: 800_000_000)
        XCTAssertEqual(WebImageRecorder.requests, [])
        let storage = try XCTUnwrap(box.textView?.textStorage)
        let index = (storage.string as NSString).range(of: "the chart").location
        XCTAssertEqual(storage.attribute(.link, at: index, effectiveRange: nil) as? URL, address, "the image stays a link")

        // Asking the cache for it as a reply's renderer does is not asking either.
        MarkdownImageCache.shared.load(address) { XCTFail("a web image is not loaded for a reply") }
        try await Task.sleep(nanoseconds: 200_000_000)
        XCTAssertEqual(WebImageRecorder.requests, [])
        XCTAssertNil(MarkdownImageCache.shared.image(for: address))
    }

    /// AsyncImage fetches as soon as it is on screen, through a session of its own that no test
    /// can watch: no view may use it for an address that comes from text. The one use left shows
    /// the signed-in account's own picture, whose address comes from the sign-in.
    func testNoViewLoadsImagesWithAsyncImage() throws {
        let sources = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Sources/GrokDesktop")
        let files = try FileManager.default.contentsOfDirectory(at: sources, includingPropertiesForKeys: nil).filter { $0.pathExtension == "swift" }
        XCTAssertGreaterThan(files.count, 100, "the scan found too few files to be reading the sources")
        for file in files where file.lastPathComponent != "RemoteControlSettings.swift" {
            XCTAssertFalse(try String(contentsOf: file, encoding: .utf8).contains("AsyncImage("), file.lastPathComponent)
        }
    }

    /// An A2UI card's image has an address the model wrote, so it waits to be asked for as a
    /// reply's does: showing the card fetches nothing, and a click on the image's placeholder
    /// fetches it, once.
    func testAnA2UICardFetchesAWebImageOnlyWhenItsPlaceholderIsClicked() async throws {
        let address = WebImageRecorder.begin()
        defer { WebImageRecorder.end() }
        let inline = try XCTUnwrap(URL(string: "data:image/png;base64," + SidePanelAndAttachmentTests.png(width: 7, height: 5).base64EncodedString()))
        let surface = A2UISurfaceSnapshot(surfaceID: "chart", title: "Chart", components: [
            A2UIComponent(id: "root", component: "Column", props: ["children": .array([.string("web"), .string("inline")])]),
            A2UIComponent(id: "web", component: "Image", props: ["url": .string(address.absoluteString), "alt": .string("Weekly totals")]),
            A2UIComponent(id: "inline", component: "Image", props: ["url": .string(inline.absoluteString)]),
        ])
        let card = A2UISurfaceCardView(surface: surface, onAction: { _, _, _, _, _ in }).padding(20)
        let first = show(card, size: CGSize(width: 480, height: 360))
        defer { close(first) }
        try await eventually { MarkdownImageCache.shared.image(for: inline) != nil }
        try await Task.sleep(nanoseconds: 800_000_000)
        XCTAssertEqual(WebImageRecorder.requests, [], "showing the card asks no server for anything")
        XCTAssertNil(MarkdownImageCache.shared.image(for: address))

        // The image by itself, so its placeholder is in the middle of the window.
        let size = CGSize(width: 480, height: 160)
        let alone = show(A2UIImageView(url: address, alt: "Weekly totals", cover: false), size: size)
        defer { close(alone) }
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(WebImageRecorder.requests, [])
        try await click(alone, at: CGPoint(x: size.width / 2, y: size.height / 2)) { MarkdownImageCache.shared.image(for: address) != nil }
        XCTAssertEqual(Set(WebImageRecorder.requests), [address])
        XCTAssertEqual(MarkdownImageCache.shared.image(for: address).flatMap(ImageViewerOverlay.pixelSize), CGSize(width: 12, height: 8))

        // It is kept for the session: a card that shows it again asks no one.
        let asked = WebImageRecorder.requests.count
        let second = show(card, size: CGSize(width: 480, height: 360))
        defer { close(second) }
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertEqual(WebImageRecorder.requests.count, asked)
    }

    /// Shows a view in a window a test can click in.
    private func show<V: View>(_ view: V, size: CGSize) -> NSWindow {
        let host = NSHostingView(rootView: view.frame(width: size.width, height: size.height).background(Theme.canvas))
        host.frame = CGRect(origin: .zero, size: size)
        let window = ClickableWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = host
        window.orderFrontRegardless()
        window.makeKey()
        host.layoutSubtreeIfNeeded()
        return window
    }

    private func close(_ window: NSWindow) {
        window.orderOut(nil)
        window.contentView = nil
    }

    /// Clicks at a point in window coordinates, as the mouse would, and waits for `done`.
    private func click(_ window: NSWindow, at point: CGPoint, file: StaticString = #filePath, line: UInt = #line,
                       until done: () -> Bool) async throws {
        let content = try XCTUnwrap(window.contentView, file: file, line: line)
        func event(_ type: NSEvent.EventType) -> NSEvent? {
            NSEvent.mouseEvent(with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                               windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1,
                               pressure: type == .leftMouseDown ? 1 : 0)
        }
        // Through the window, as AppKit delivers a click…
        if let down = event(.leftMouseDown) { window.sendEvent(down) }
        try await Task.sleep(nanoseconds: 30_000_000)
        if let up = event(.leftMouseUp) { window.sendEvent(up) }
        if try await wait(content, timeout: 2, done) { return }
        // …or straight to the view under the pointer, should the window keep a click for itself.
        let target = content.hitTest(content.superview?.convert(point, from: nil) ?? point) ?? content
        if let down = event(.leftMouseDown) { target.mouseDown(with: down) }
        try await Task.sleep(nanoseconds: 30_000_000)
        if let up = event(.leftMouseUp) { target.mouseUp(with: up) }
        let reached = try await wait(content, timeout: 8, done)
        XCTAssertTrue(reached, "The click at \(point) did not do what was expected", file: file, line: line)
    }

    /// Waits for `condition`, letting the view update meanwhile; false if it never held.
    private func wait(_ view: NSView, timeout: TimeInterval, _ condition: () -> Bool) async throws -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while !condition() && Date() < deadline {
            try await Task.sleep(nanoseconds: 50_000_000)
            view.layoutSubtreeIfNeeded()
        }
        return condition()
    }

    /// A click on a web image's placeholder, or opening the viewer on one, is the reader asking.
    func testAWebImageIsFetchedOnceWhenTheReaderAsks() async throws {
        let address = WebImageRecorder.begin()
        defer { WebImageRecorder.end() }
        XCTAssertFalse(MarkdownImageCache.showsUnasked(address))
        XCTAssertFalse(MarkdownImageCache.showsUnasked(URL(string: "HTTP://example.com/a.png")!))
        XCTAssertTrue(MarkdownImageCache.showsUnasked(URL(fileURLWithPath: "/tmp/a.png")))
        XCTAssertTrue(MarkdownImageCache.showsUnasked(URL(string: "data:image/png;base64,AAAA")!))

        let shown = await ImageViewerActions.image(at: address)
        XCTAssertEqual(shown.flatMap(ImageViewerOverlay.pixelSize), CGSize(width: 12, height: 8))
        XCTAssertEqual(Set(WebImageRecorder.requests), [address])
        // ⌘C copies the image the viewer shows, and neither that nor a placeholder fetches it again.
        let asked = WebImageRecorder.requests.count
        let copied = await ImageViewerActions.image(at: address)
        XCTAssertNotNil(copied)
        let again = await MarkdownImageCache.shared.fetch(address)
        XCTAssertNotNil(again)
        XCTAssertEqual(WebImageRecorder.requests.count, asked)

        // The viewer still reads files and inline images as before.
        let file = directory.appendingPathComponent("local.png")
        try SidePanelAndAttachmentTests.png(width: 200, height: 100).write(to: file)
        let local = await ImageViewerActions.image(at: file)
        XCTAssertEqual(local?.size, CGSize(width: 200, height: 100))
        // Its own pixels, not those of a snapshot at the screen's scale (twice as many on a Retina display).
        XCTAssertEqual(local.flatMap(ImageViewerOverlay.pixelSize), CGSize(width: 200, height: 100))
        let inline = try XCTUnwrap(URL(string: "data:image/png;base64," + SidePanelAndAttachmentTests.png(width: 6, height: 4).base64EncodedString()))
        let decoded = await ImageViewerActions.image(at: inline)
        XCTAssertEqual(decoded.flatMap(ImageViewerOverlay.pixelSize), CGSize(width: 6, height: 4))
        XCTAssertNotNil(NSImage(systemSymbolName: "photo.badge.arrow.down", accessibilityDescription: nil), "the placeholder's symbol exists")
    }

    // MARK: Files that change

    /// A message keeps the image it was sent with: the file it came from may be written again.
    func testATranscriptImageIsTheOneItsMessageSaw() async throws {
        let file = directory.appendingPathComponent("screenshot.png")
        let first = SidePanelAndAttachmentTests.png(width: 40, height: 30)
        try first.write(to: file)
        let attachment = try XCTUnwrap(MessageAttachment.image(data: first, mimeType: "image/png", name: "screenshot.png", path: file.path))
        let blob = try XCTUnwrap(attachment.blob)
        try await eventually { FileManager.default.fileExists(atPath: ImageStore.url(blob).path) }
        try SidePanelAndAttachmentTests.png(width: 80, height: 60).write(to: file)
        XCTAssertEqual(attachment.fullImageURL, ImageStore.url(blob))
        XCTAssertEqual(try Data(contentsOf: try XCTUnwrap(attachment.fullImageURL)), first)
        XCTAssertEqual(attachment.revealablePath, file.path, "Show in Finder still goes to the file")
        // Without the stored copy (swept, or never written) the file is what there is.
        try FileManager.default.removeItem(at: ImageStore.url(blob))
        XCTAssertEqual(attachment.fullImageURL, file)
    }

    /// A reply's image file is shown as it is now: one written after the reply was first drawn
    /// appears, and one written again is read again.
    func testAReplyImageFollowsItsFile() async throws {
        let file = directory.appendingPathComponent("chart.png")
        let cache = MarkdownImageCache.shared
        var loads = 0
        cache.load(file) { loads += 1 }
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertNil(cache.image(for: file))
        XCTAssertEqual(loads, 0)

        try SidePanelAndAttachmentTests.png(width: 8, height: 8).write(to: file)
        cache.load(file) { loads += 1 }
        try await eventually { loads == 1 }
        XCTAssertEqual(cache.image(for: file).flatMap(ImageViewerOverlay.pixelSize), CGSize(width: 8, height: 8))

        try SidePanelAndAttachmentTests.png(width: 32, height: 16).write(to: file)
        XCTAssertNil(cache.image(for: file), "the earlier picture is not shown for the new file")
        cache.load(file) { loads += 1 }
        try await eventually { loads == 2 }
        XCTAssertEqual(cache.image(for: file).flatMap(ImageViewerOverlay.pixelSize), CGSize(width: 32, height: 16))
    }

    // MARK: Saving

    func testSavingAnImageReplacesAFileOnlyWithAWholeCopy() throws {
        let source = directory.appendingPathComponent("source.png")
        let png = SidePanelAndAttachmentTests.png(width: 24, height: 24)
        try png.write(to: source)
        let image = try XCTUnwrap(NSImage(data: png))
        let item = ImageViewerItem(name: "source.png", url: source)
        let destination = directory.appendingPathComponent("saved.png")

        try ImageViewerActions.write(item, image: image, to: destination)
        XCTAssertEqual(try Data(contentsOf: destination), png, "a new file")
        try Data("older".utf8).write(to: destination)
        try ImageViewerActions.write(item, image: image, to: destination)
        XCTAssertEqual(try Data(contentsOf: destination), png, "a file that was there is replaced")
        try ImageViewerActions.write(item, image: image, to: source)
        XCTAssertEqual(try Data(contentsOf: source), png, "saving over the image's own file keeps it")

        // The source is gone: the save fails, says so, and what was at the destination stays.
        try Data("keep me".utf8).write(to: destination)
        let gone = ImageViewerItem(name: "gone.png", url: directory.appendingPathComponent("gone.png"))
        XCTAssertThrowsError(try ImageViewerActions.write(gone, image: image, to: destination))
        XCTAssertEqual(try Data(contentsOf: destination), Data("keep me".utf8))
        let left = try FileManager.default.contentsOfDirectory(atPath: directory.path).filter { $0.hasPrefix(".saved.png") }
        XCTAssertEqual(left, [], "no half-written copy is left beside it")

        // An image with no file of its own is written as a PNG.
        let inline = ImageViewerItem(name: "Image", url: URL(string: "data:image/png;base64,AAAA"))
        try ImageViewerActions.write(inline, image: image, to: destination)
        XCTAssertEqual(NSImage(contentsOf: destination).flatMap(ImageViewerOverlay.pixelSize), CGSize(width: 24, height: 24))
    }

    // MARK: Viewer

    func testGalleryListsEveryImageInTranscriptOrder() {
        let sent = MessageAttachment(kind: .image, name: "sent.png")
        let file = MessageAttachment(kind: .file, name: "notes.md", path: "/tmp/notes.md")
        let read = MessageAttachment(kind: .image, name: "read.png", origin: .tool)
        let generated = MessageAttachment(kind: .image, name: "1.jpg", origin: .generated)
        let messages = [
            Message(kind: .user, text: "Look", attachments: [sent, file]),
            Message(kind: .tool, text: "Read", toolID: "r", attachments: [read]),
            Message(kind: .assistant, text: "Here"),
            Message(kind: .tool, text: "Generate", toolID: "g", attachments: [generated]),
        ]
        XCTAssertEqual(ImageGallery.items(in: messages).map(\.name), ["sent.png", "read.png", "1.jpg"])

        let store = AppStore(stateFile: directory.appendingPathComponent("state.json"), binaryPath: "/usr/bin/false")
        let project = Project(path: directory.path)
        let task = Conversation(projectID: project.id, messages: messages)
        store.state.projects = [project]; store.state.conversations = [task]; store.state.selectedConversationID = task.id
        store.openImage(read)
        XCTAssertEqual(store.imageViewer?.index, 1)
        XCTAssertEqual(store.imageViewer?.items.count, 3)
        store.openImage(MessageAttachment(kind: .image, name: "elsewhere.png"))
        XCTAssertEqual(store.imageViewer?.items.map(\.name), ["elsewhere.png"], "an image outside the transcript opens alone")
        store.openImage(url: URL(string: "data:image/png;base64,AAAA")!)
        XCTAssertEqual(store.imageViewer?.current?.name, "Image")
        store.closeImageViewer()
        XCTAssertNil(store.imageViewer)
    }

    func testViewerStepsWithinTheGalleryAndResetsZoom() {
        var request = ImageViewerRequest(items: (1...3).map { ImageViewerItem(name: "\($0)", url: nil) }, index: 0)
        XCTAssertFalse(request.canGoBack)
        request.step(-1)
        XCTAssertEqual(request.index, 0)
        request.setZoom(3); request.offset = CGSize(width: 40, height: 10)
        request.step(1)
        XCTAssertEqual(request.index, 1)
        XCTAssertEqual(request.zoom, 1)
        XCTAssertEqual(request.offset, .zero)
        request.step(5)
        XCTAssertEqual(request.index, 2)
        XCTAssertFalse(request.canGoForward)
        request.setZoom(100)
        XCTAssertEqual(request.zoom, ImageViewerRequest.zoomRange.upperBound)
        request.setZoom(0.1)
        XCTAssertEqual(request.zoom, 1)
    }

    func testImageLayoutFitsWithinItsBox() {
        let wide = MessageAttachment(kind: .image, name: "w", pixelWidth: 2000, pixelHeight: 500)
        let fitted = TranscriptImageLayout.fitted(wide, in: CGSize(width: 360, height: 180))
        XCTAssertEqual(fitted, CGSize(width: 360, height: 90))
        let small = MessageAttachment(kind: .image, name: "s", pixelWidth: 240, pixelHeight: 160)
        XCTAssertEqual(TranscriptImageLayout.fitted(small, in: CGSize(width: 360, height: 180)), CGSize(width: 160, height: 107),
                       "a small image is not blown up past its Retina size (with a floor)")
        XCTAssertEqual(TranscriptImageLayout.tile(wide, height: 100).width, 220, "tiles clamp extreme aspect ratios")
    }

    // MARK: Image links

    func testImageFilePathsAreFoundInCodeSpansAndProse() {
        XCTAssertEqual(ImageFileLink.url(forPath: "/tmp/qr/auth.png"), URL(fileURLWithPath: "/tmp/qr/auth.png"))
        XCTAssertEqual(ImageFileLink.url(forPath: " ~/Desktop/Screenshot 2026-10-13 at 9.17.00 AM.PNG "),
                       URL(fileURLWithPath: NSHomeDirectory() + "/Desktop/Screenshot 2026-10-13 at 9.17.00 AM.PNG"))
        XCTAssertEqual(ImageFileLink.url(forPath: "file:///tmp/shot.jpeg"), URL(fileURLWithPath: "/tmp/shot.jpeg"))
        for other in ["/tmp/notes.md", "src/shot.png", "./shot.png", "shot.png", "/tmp/qr", "https://example.com/a.png", "cp /tmp/a.png /tmp/b"] {
            XCTAssertNil(ImageFileLink.url(forPath: other), other)
        }

        func found(_ text: String) -> [String] { ImageFileLink.paths(in: text).map { (text as NSString).substring(with: $0.range) } }
        XCTAssertEqual(found("QR code: /tmp/qr/auth.png"), ["/tmp/qr/auth.png"])
        XCTAssertEqual(found("Saved to /tmp/shots/home.png. Then (see ~/Pictures/b.webp), and /x/c.JPG!"),
                       ["/tmp/shots/home.png", "~/Pictures/b.webp", "/x/c.JPG"])
        XCTAssertEqual(found("二维码：/tmp/qr/auth.png。"), ["/tmp/qr/auth.png"])
        XCTAssertEqual(found("a/b.png, ./c.png, /tmp/a.png.bak, /tmp/a.pngx, //example.com/d.png, file:///tmp/e.png, /tmp/notes.md"), [])
    }

    func testRepliesLinkImageFilePaths() {
        let markdown = """
        QR code: `/tmp/qr/auth.png`

        Saved to /tmp/shots/home.png. The code is in `src/main.rs`, notes are in `/tmp/notes.md`, and [the logo](~/logo.jpg).
        """
        let text = MarkdownAttributedRenderer.reply(.response, dark: false).render(MarkdownParser.parse(markdown))
        let string = text.string as NSString
        func link(_ fragment: String) -> URL? { text.attribute(.link, at: string.range(of: fragment).location, effectiveRange: nil) as? URL }
        XCTAssertEqual(link("/tmp/qr/auth.png"), URL(fileURLWithPath: "/tmp/qr/auth.png"))
        XCTAssertEqual(link("/tmp/shots/home.png"), URL(fileURLWithPath: "/tmp/shots/home.png"))
        XCTAssertNil(text.attribute(.link, at: NSMaxRange(string.range(of: "home.png.")) - 1, effectiveRange: nil), "the full stop is not part of the path")
        XCTAssertNil(link("src/main.rs"))
        XCTAssertNil(link("/tmp/notes.md"))
        XCTAssertEqual(link("the logo"), URL(fileURLWithPath: NSHomeDirectory() + "/logo.jpg"))
    }

    func testThePointerOnAnImageLinkFindsItsFile() throws {
        let box = TranscriptTextBox(style: .reply(.response), maxHeight: .infinity, width: 600)
        box.update(text: "QR code: `/tmp/qr/auth.png`\n\nTell me when you've authorized.")
        box.setFrameSize(NSSize(width: 600, height: box.height(forWidth: 600)))
        let textView = try XCTUnwrap(box.textView as? MarkdownSourceTextView)
        XCTAssertTrue(textView.previewsImageLinks)
        let layoutManager = try XCTUnwrap(textView.layoutManager), container = try XCTUnwrap(textView.textContainer)
        func center(_ fragment: String) -> NSPoint {
            let glyphs = layoutManager.glyphRange(forCharacterRange: (textView.string as NSString).range(of: fragment), actualCharacterRange: nil)
            let rect = layoutManager.boundingRect(forGlyphRange: glyphs, in: container)
            return NSPoint(x: rect.midX + textView.textContainerOrigin.x, y: rect.midY + textView.textContainerOrigin.y)
        }
        let hit = try XCTUnwrap(textView.imageLink(at: center("auth.png")))
        XCTAssertEqual(hit.url, URL(fileURLWithPath: "/tmp/qr/auth.png"))
        XCTAssertTrue(hit.rect.contains(center("/tmp/qr")), "the popover points at the whole path")
        XCTAssertNil(textView.imageLink(at: center("QR code")))
        XCTAssertNil(textView.imageLink(at: center("authorized")))
        XCTAssertNil(textView.imageLink(at: NSPoint(x: center("auth.png").x + 300, y: center("auth.png").y)), "past the end of the line")

        let output = TranscriptTextBox(style: .monospaced, maxHeight: 260, width: 600)
        output.update(text: "/tmp/qr/auth.png")
        XCTAssertEqual((output.textView as? MarkdownSourceTextView)?.previewsImageLinks, false, "only Markdown has links")
    }

    func testAClickOnAnImageLinkOpensTheFile() throws {
        let file = directory.appendingPathComponent("auth.png")
        try SidePanelAndAttachmentTests.png(width: 64, height: 64).write(to: file)
        var opened: [URL] = []
        let open = ImageFileLink.open
        ImageFileLink.open = { opened.append($0) }
        defer { ImageFileLink.open = open }
        let box = TranscriptTextBox(style: .reply(.response), maxHeight: .infinity, width: 600)
        box.update(text: "QR code: `\(file.path)`")
        let textView = try XCTUnwrap(box.textView)
        let storage = try XCTUnwrap(textView.textStorage)
        let index = (storage.string as NSString).range(of: "auth.png").location
        textView.clicked(onLink: try XCTUnwrap(storage.attribute(.link, at: index, effectiveRange: nil)), at: index)
        XCTAssertEqual(opened, [file])
    }

    func testLinkPreviewReadsTheFileAsItIsNow() throws {
        let file = directory.appendingPathComponent("auth.png")
        try SidePanelAndAttachmentTests.png(width: 256, height: 256).write(to: file)
        let code = try XCTUnwrap(ImageLinkPreview.read(file, maxPixels: ImageLinkPreview.maxPixels))
        XCTAssertEqual(code.pixelSize, CGSize(width: 256, height: 256))
        XCTAssertEqual(ImageLinkPreview.displaySize(for: code.pixelSize), CGSize(width: 240, height: 240), "a QR code shows large enough to scan")
        // A new sign-in writes its code to the same path; the preview shows the new one.
        try SidePanelAndAttachmentTests.png(width: 300, height: 300).write(to: file)
        XCTAssertEqual(ImageLinkPreview.read(file, maxPixels: ImageLinkPreview.maxPixels)?.pixelSize, CGSize(width: 300, height: 300))

        let screen = directory.appendingPathComponent("screen.png")
        try SidePanelAndAttachmentTests.png(width: 2400, height: 1200).write(to: screen)
        let large = try XCTUnwrap(ImageLinkPreview.read(screen, maxPixels: 640))
        XCTAssertEqual(large.pixelSize, CGSize(width: 2400, height: 1200), "the caption gives the file's own size")
        XCTAssertEqual(large.image.size, NSSize(width: 640, height: 320), "only as many pixels as the popover needs are read")
        XCTAssertEqual(ImageLinkPreview.displaySize(for: large.pixelSize), CGSize(width: 280, height: 140))
        XCTAssertEqual(ImageLinkPreview.displaySize(for: CGSize(width: 48, height: 48)), CGSize(width: 48, height: 48), "a small image is not blown up")

        XCTAssertNil(ImageLinkPreview.read(directory.appendingPathComponent("gone.png"), maxPixels: 640))
        let notImage = directory.appendingPathComponent("notes.png")
        try Data("not an image".utf8).write(to: notImage)
        XCTAssertNil(ImageLinkPreview.read(notImage, maxPixels: 640))
    }
}

/// A borderless window that can take the keyboard, so a test can click in it as in the app's own.
private final class ClickableWindow: NSWindow {
    override var canBecomeKey: Bool { true }
}

/// Records the requests made for images on a host that does not exist, and answers each with a picture.
final class WebImageRecorder: URLProtocol {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var seen: [URL] = []
    nonisolated(unsafe) private static var picture = Data()
    static let host = "images.crok.invalid"

    static var requests: [URL] { lock.lock(); defer { lock.unlock() }; return seen }

    /// Starts recording, and returns an address no test has asked for before.
    @MainActor static func begin() -> URL {
        let png = SidePanelAndAttachmentTests.png(width: 12, height: 8)
        lock.lock(); seen = []; picture = png; lock.unlock()
        URLProtocol.registerClass(WebImageRecorder.self)
        return URL(string: "https://\(host)/\(UUID().uuidString).png")!
    }

    static func end() { URLProtocol.unregisterClass(WebImageRecorder.self) }

    override class func canInit(with request: URLRequest) -> Bool {
        guard let url = request.url, url.host == host else { return false }
        lock.lock(); seen.append(url); lock.unlock()
        return true
    }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let url = request.url, let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "image/png"]) else { return }
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        Self.lock.lock(); let png = Self.picture; Self.lock.unlock()
        client?.urlProtocol(self, didLoad: png)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

/// PNGs of transcript images and the viewer, written when CROK_DESKTOP_SNAPSHOT_DIR is set.
@MainActor
final class ImageViewingSnapshotTests: XCTestCase {
    private var output: URL!
    private var directory: URL!
    private var savedStoreDirectory: URL!

    override func setUpWithError() throws {
        guard let path = ProcessInfo.processInfo.environment["CROK_DESKTOP_SNAPSHOT_DIR"] else { throw XCTSkip("Set CROK_DESKTOP_SNAPSHOT_DIR to render snapshots") }
        output = URL(fileURLWithPath: path)
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("crok-image-snapshots-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        savedStoreDirectory = ImageStore.directory
        ImageStore.directory = directory.appendingPathComponent("images", isDirectory: true)
    }

    override func tearDownWithError() throws {
        if let savedStoreDirectory { ImageStore.directory = savedStoreDirectory }
        if let directory { try? FileManager.default.removeItem(at: directory) }
    }

    /// A photo-like image: a sky gradient over hills, so scaling and cropping are easy to judge.
    static func scene(width: Int, height: Int, hue: CGFloat = 0.58) -> Data {
        let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        let sky = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!, colors: [
            NSColor(hue: hue, saturation: 0.55, brightness: 0.95, alpha: 1).cgColor,
            NSColor(hue: hue + 0.08, saturation: 0.35, brightness: 1, alpha: 1).cgColor] as CFArray, locations: [0, 1])!
        context.drawLinearGradient(sky, start: CGPoint(x: 0, y: height), end: .zero, options: [])
        for (index, level) in [0.42, 0.3, 0.18].enumerated() {
            context.setFillColor(NSColor(hue: 0.3 + CGFloat(index) * 0.03, saturation: 0.45, brightness: 0.45 + CGFloat(index) * 0.12, alpha: 1).cgColor)
            context.beginPath()
            context.move(to: .zero)
            for x in stride(from: 0, through: width, by: 8) {
                let y = CGFloat(height) * level + sin(CGFloat(x) / CGFloat(width) * .pi * CGFloat(2 + index)) * CGFloat(height) * 0.06
                context.addLine(to: CGPoint(x: CGFloat(x), y: y))
            }
            context.addLine(to: CGPoint(x: width, y: 0))
            context.closePath(); context.fillPath()
        }
        context.setFillColor(NSColor(calibratedRed: 1, green: 0.93, blue: 0.7, alpha: 1).cgColor)
        context.fillEllipse(in: CGRect(x: width * 7 / 10, y: height * 6 / 10, width: height / 7, height: height / 7))
        return PromptAttachmentsModel.encode(context.makeImage()!, as: .png)!
    }

    private func image(_ name: String, width: Int, height: Int, hue: CGFloat = 0.58, origin: MessageAttachment.Origin? = .tool) throws -> MessageAttachment {
        let data = Self.scene(width: width, height: height, hue: hue)
        let file = directory.appendingPathComponent(name)
        try data.write(to: file)
        var attachment = try XCTUnwrap(MessageAttachment.image(data: data, mimeType: "image/png", name: name, path: file.path, origin: origin))
        attachment.blob = nil
        return attachment
    }

    func testTranscriptImages() throws {
        let messages = [
            Message(kind: .user, text: "Why does the header overlap the sidebar here?", attachments: [try image("overlap.png", width: 1440, height: 900, origin: nil)]),
            Message(kind: .tool, text: "Read `docs/screenshot.png`", toolID: "read", status: "completed", detail: "Read image file [image/png]",
                    attachments: [try image("screenshot.png", width: 1600, height: 1000)]),
            Message(kind: .tool, text: "Read `design.pdf`", toolID: "pdf", status: "completed",
                    attachments: try (1...9).map { try image("page-\($0).png", width: 850, height: 1100, hue: 0.05 * CGFloat($0)) }),
            Message(kind: .tool, text: "Generate image", toolID: "gen", status: "completed", detail: "Image generated and saved to images/1.png.",
                    attachments: [try image("1.png", width: 1024, height: 1024, hue: 0.8, origin: .generated)]),
            Message(kind: .assistant, text: "The header's leading inset ignores the sidebar width; the generated mock shows the fix."),
        ]
        for (name, appearance) in [("transcript-images-light", NSAppearance.Name.aqua), ("transcript-images-dark", .darkAqua)] {
            let view = VStack(alignment: .leading, spacing: 23) { ForEach(messages) { MessageView(message: $0) } }
                .padding(36).frame(width: 800, alignment: .topLeading)
            try SnapshotRenderer.write(view, size: CGSize(width: 800, height: 1320), appearance: appearance,
                                       to: output.appendingPathComponent(name + ".png"))
        }
    }

    func testViewerOverlay() throws {
        let items = try [
            image("overlap.png", width: 1440, height: 900, origin: nil),
            image("screenshot.png", width: 1600, height: 1000),
            image("1.png", width: 1024, height: 1024, hue: 0.8, origin: .generated),
            image("page-1.png", width: 850, height: 1100, hue: 0.05),
        ].map(ImageViewerItem.init)
        for (name, index, zoom) in [("image-viewer", 1, CGFloat(1)), ("image-viewer-zoomed", 2, 2.5)] {
            var request = ImageViewerRequest(items: items, index: index)
            request.zoom = zoom
            let view = ImageViewerOverlay(request: .constant(request), onClose: {})
            // The real viewer draws over the window; a plain canvas stands in for it here.
            let backdrop = ZStack { Theme.canvas; ImageViewingSnapshotTests.fakeWindow; view }
            try SnapshotRenderer.write(backdrop, size: CGSize(width: 1200, height: 800), appearance: .darkAqua,
                                       to: output.appendingPathComponent(name + ".png"))
        }
    }

    private static var fakeWindow: some View {
        HStack(spacing: 0) {
            Theme.sidebar.frame(width: 260)
            VStack(alignment: .leading, spacing: 18) {
                ForEach(0..<8, id: \.self) { _ in RoundedRectangle(cornerRadius: 6).fill(Theme.muted.opacity(0.25)).frame(height: 14) }
            }.padding(40)
        }
    }
}
