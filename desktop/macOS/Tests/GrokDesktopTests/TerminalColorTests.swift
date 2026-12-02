import AppKit
import SwiftTerm
import XCTest
@testable import GrokDesktop

/// The panel's terminal has no background of its own (the glass shows through), so every place
/// that paints the default background as a solid color must still pick one that can be read.
@MainActor
final class TerminalColorTests: XCTestCase {
    /// What zsh prints when text is pasted: the paste in reverse video (`zle_highlight` paste:standout).
    private let pastedCommand = "\u{1B}[7mecho pasted-command\u{1B}[27m"

    func testPastedTextInReverseVideoCanBeReadInLightMode() throws {
        try assertReverseVideoReadable(appearance: .aqua, name: "light")
    }

    func testPastedTextInReverseVideoCanBeReadInDarkMode() throws {
        try assertReverseVideoReadable(appearance: .darkAqua, name: "dark")
    }

    func testColorQueriesReportTheBackgroundTheTextIsDrawnOn() {
        for (appearance, expectLight) in [(NSAppearance.Name.aqua, true), (.darkAqua, false)] {
            let terminal = GrokTerminalView(frame: CGRect(x: 0, y: 0, width: 480, height: 120))
            terminal.appearance = NSAppearance(named: appearance)
            terminal.viewDidChangeEffectiveAppearance()
            let colors = terminal.getColors(source: terminal.getTerminal())
            let background = (Int(colors.background.red) + Int(colors.background.green) + Int(colors.background.blue)) / 3
            let foreground = (Int(colors.foreground.red) + Int(colors.foreground.green) + Int(colors.foreground.blue)) / 3
            // Transparent is "black with no opacity"; reporting it as black told programs a light
            // panel was dark, so they chose light text for it.
            XCTAssertEqual(background > 0x8000, expectLight, "\(appearance.rawValue): background \(background)")
            XCTAssertEqual(foreground > 0x8000, !expectLight, "\(appearance.rawValue): foreground \(foreground)")
        }
    }

    private func assertReverseVideoReadable(appearance: NSAppearance.Name, name: String) throws {
        let dark = appearance == .darkAqua
        let size = CGSize(width: 480, height: 120)
        let terminal = GrokTerminalView(frame: CGRect(origin: .zero, size: size))
        let window = NSWindow(contentRect: terminal.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = NSAppearance(named: appearance)
        window.contentView = terminal
        terminal.viewDidChangeEffectiveAppearance()
        // From the first column, so the only cells painted in the default foreground are the block's.
        terminal.feed(text: pastedCommand)
        terminal.layoutSubtreeIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        let bitmap = try XCTUnwrap(terminal.bitmapImageRepForCachingDisplay(in: terminal.bounds))
        terminal.cacheDisplay(in: terminal.bounds, to: bitmap)
        if let directory = ProcessInfo.processInfo.environment["CROK_DESKTOP_SNAPSHOT_DIR"] {
            let url = URL(fileURLWithPath: directory).appendingPathComponent("terminal-paste-\(name).png")
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try XCTUnwrap(bitmap.representation(using: .png, properties: [:])).write(to: url)
        }

        // The terminal paints no background, so only opaque pixels are its drawing.
        func luminance(_ color: NSColor?) -> CGFloat? {
            guard let color = color?.usingColorSpace(.sRGB), color.alphaComponent > 0.5 else { return nil }
            return (color.redComponent + color.greenComponent + color.blueComponent) / 3
        }
        func luminance(_ x: Int, _ y: Int) -> CGFloat? { luminance(bitmap.colorAt(x: x, y: y)) }
        // The highlight is the default foreground painted as a block: the most common opaque
        // shade. It is read from the picture, as the bitmap's color space can shift it a little.
        var shades: [Int: Int] = [:]
        for y in 0..<bitmap.pixelsHigh {
            for x in 0..<bitmap.pixelsWide {
                guard let value = luminance(x, y) else { continue }
                shades[Int((value * 50).rounded()), default: 0] += 1
            }
        }
        let blockLuminance = CGFloat(try XCTUnwrap(shades.max { $0.value < $1.value }?.key, "\(name): nothing was drawn")) / 50
        XCTAssertEqual(blockLuminance, dark ? 0.93 : 0.1, accuracy: 0.08, "\(name): the highlight should be the default foreground")
        var block: (minX: Int, maxX: Int, minY: Int, maxY: Int)?
        for y in 0..<bitmap.pixelsHigh {
            for x in 0..<bitmap.pixelsWide {
                guard let value = luminance(x, y), abs(value - blockLuminance) < 0.03 else { continue }
                block = (min(block?.minX ?? x, x), max(block?.maxX ?? x, x), min(block?.minY ?? y, y), max(block?.maxY ?? y, y))
            }
        }
        let found = try XCTUnwrap(block, "\(name): no reverse-video block was drawn")
        XCTAssertGreaterThan(found.maxX - found.minX, bitmap.pixelsWide / 6, "\(name): the block should cover the pasted command")
        // The text inside the block must stand out from it.
        var total = 0, text = 0
        for y in found.minY...found.maxY {
            for x in found.minX...found.maxX {
                guard let value = luminance(x, y) else { continue }
                total += 1
                if abs(value - blockLuminance) > 0.45 { text += 1 }
            }
        }
        XCTAssertGreaterThan(Double(text) / Double(max(total, 1)), 0.04, "\(name): the pasted text is not visible on its highlight")
    }
}
