import AppKit
import XCTest
@testable import GrokDesktop

/// Hostile and partial input must never crash or hang.
final class MathRobustnessTests: XCTestCase {
    /// Every prefix of every corpus formula (what a streaming chat shows mid-message).
    func testAllPrefixesOfCorpus() {
        var rendered = 0
        for formula in MathCorpusTests.corpus {
            let scalars = Array(formula.unicodeScalars)
            for end in stride(from: 1, through: scalars.count, by: 1) {
                var prefix = ""
                prefix.unicodeScalars.append(contentsOf: scalars[0..<end])
                if MathRenderer.render(prefix, fontSize: 13, color: .black, display: end % 2 == 0) != nil { rendered += 1 }
            }
        }
        XCTAssertGreaterThan(rendered, 1000)
    }

    func testRandomTokenSoup() {
        let vocabulary = [
            "{", "}", "^", "_", "&", "\\\\", "x", "2", "+", "=", "(", ")", "[", "]", "|", "\\left(", "\\right)",
            "\\left.", "\\right|", "\\middle|", "\\frac", "\\sqrt", "\\sqrt[3]", "\\sum", "\\int", "\\limits",
            "\\begin{matrix}", "\\end{matrix}", "\\begin{cases}", "\\end{cases}", "\\begin{array}{c|c}", "\\end{array}",
            "\\hline", "\\text{", "$", "\\hat", "\\overbrace", "\\underbrace", "\\not", "\\color{red}", "\\textcolor{blue}",
            "\\mathbf", "\\mathbb", "\\operatorname", "\\big(", "\\Bigg]", "\\xrightarrow[a]", "\\binom", "\\over", "'",
            "\\tag{1}", "\\newcommand{\\a}{\\a}", "\\def\\b#1{#1#1}", "\\b", "\\a", "%", "\n", " ", "\\,", "\\!", "\\foo",
            "\\substack{", "\\\\[2pt]", "\\overset", "\\boxed", "\\cancel", "\\phantom", "\\smash[t]", "α", "√", "²", "ᵢ",
            "\\hspace{", "1em", "-3mu", "\\kern", "\\middle", "\\right", "\\left", "\\end{", "\\begin{", "\\dots",
        ]
        var generator = SystemRandomNumberGenerator()
        for _ in 0..<4000 {
            let count = Int.random(in: 1...30, using: &generator)
            var source = ""
            for _ in 0..<count { source += vocabulary.randomElement(using: &generator)! }
            _ = MathRenderer.render(source, fontSize: 12, color: .black, display: Bool.random(using: &generator))
        }
    }

    func testDeepNestingIsRejectedNotCrashing() {
        let deep = [
            String(repeating: "{", count: 5000) + "x" + String(repeating: "}", count: 5000),
            String(repeating: "\\sqrt", count: 5000) + "x",
            String(repeating: "\\left(", count: 3000) + "x" + String(repeating: "\\right)", count: 3000),
            String(repeating: "x^", count: 3000) + "x",
            String(repeating: "\\frac{1}{", count: 2000) + "x" + String(repeating: "}", count: 2000),
            String(repeating: "\\begin{matrix}", count: 1000) + "x" + String(repeating: "\\end{matrix}", count: 1000),
            String(repeating: "\\text{$", count: 1000) + "x" + String(repeating: "$}", count: 1000),
        ]
        // Run on a thread with a small (1 MB) stack; the main thread has 8 MB.
        let done = expectation(description: "deep")
        let thread = Thread {
            for source in deep {
                _ = MathRenderer.render(source, fontSize: 12, color: .black, display: true)
            }
            // Realistic nesting (20 levels) still renders.
            let nested = String(repeating: "\\frac{1}{1+", count: 20) + "x" + String(repeating: "}", count: 20)
            XCTAssertNotNil(MathRenderer.render(nested, fontSize: 12, color: .black, display: true))
            done.fulfill()
        }
        thread.stackSize = 1024 * 1024
        thread.start()
        wait(for: [done], timeout: 60)
    }

    func testMacroBombsTerminate() {
        let bombs = [
            "\\def\\a{\\a\\a}\\a",
            "\\newcommand{\\x}{\\x x}\\x",
            "\\def\\a{\\b}\\def\\b{\\a}\\a",
            "\\begin{array}{*{50}{*{50}{c}}} x \\end{array}",
            // A parameter count below zero means no parameters, not a range that ends before it starts.
            "\\newcommand{\\a}[-1]{x}\\a",
            "\\newcommand{\\a}[-3][d]{x}\\a",
        ]
        for source in bombs {
            _ = MathRenderer.render(source, fontSize: 12, color: .black, display: true)
        }
    }

    /// Work that doubles (or triples) with each level ends at the formula's limit. Rendering runs
    /// on the main thread, so without one each of these froze the app.
    func testExponentialWorkIsRefused() {
        // Thirty macros that each pass their argument on twice: 2^30 copies of `x`.
        let letters = Array("abcdefghijklmnopqrstuvwxyz").map(String.init)
        let names: [String] = (0...30).map { (index: Int) -> String in "\\m" + letters[index / 26] + letters[index % 26] }
        var doubling = ""
        for index in 0..<30 { doubling += "\\def" + names[index] + "#1{" + names[index + 1] + "{#1#1}}" }
        doubling += "\\def" + names[30] + "#1{#1}" + names[0] + "{x}"
        let bombs = [
            doubling,
            // A typed radical sign tries its argument, and on failure reads it again as a group.
            String(repeating: "√{", count: 30),
            // Each optional argument is parsed by a parser of its own.
            "\\def\\a{\\dv[\\a\\a\\a]{x}}\\a",
        ]
        for source in bombs {
            let start = CFAbsoluteTimeGetCurrent()
            XCTAssertThrowsError(try MathParser.parse(source), source)
            // Seconds only in a debug build on a busy machine; without the limit, no end at all.
            XCTAssertLessThan(CFAbsoluteTimeGetCurrent() - start, 3, String(source.prefix(40)))
        }
        // The limits are far above real formulas: a 100 × 50 matrix, and a macro used 500 times.
        let row = (1...50).map { "a_{\($0)}^{2}" }.joined(separator: " & ")
        let matrix = "\\begin{pmatrix}" + Array(repeating: row, count: 100).joined(separator: " \\\\ ") + "\\end{pmatrix}"
        XCTAssertNoThrow(try MathParser.parse(matrix))
        let norms = (1...500).map { "\\norm{x_{\($0)}}" }.joined(separator: " + ")
        XCTAssertNoThrow(try MathParser.parse("\\newcommand{\\norm}[1]{\\left\\lVert #1 \\right\\rVert}" + norms))
    }

    /// `\left…\middle…\right` lays its body out twice. Nested, that was twice per level.
    func testNestedMiddleDelimitersAreLaidOutInReasonableTime() {
        var source = "x"
        for _ in 0..<20 { source = "\\left( a \\middle| " + source + " \\right)" }
        let start = CFAbsoluteTimeGetCurrent()
        XCTAssertNotNil(MathRenderer.render(source, fontSize: 12, color: .black, display: true))
        XCTAssertLessThan(CFAbsoluteTimeGetCurrent() - start, 1)
    }

    /// A formula no screen could show is left as its source: a picture a million points wide
    /// would be laid out, and drawn, as one.
    func testAFormulaTooLargeToDrawIsNotDrawn() {
        for source in ["x\\hspace{100000em}y", "x\\hspace{99999999999999999999999999999999999999999999em}y"] {
            XCTAssertNil(MathRenderer.render(source, fontSize: 12, color: .black, display: true), source)
        }
        let wide = MathRenderer.render("x\\hspace{40em}y", fontSize: 12, color: .black, display: true)
        XCTAssertGreaterThan(wide?.width ?? 0, 480)
    }

    func testHugeButValidInputIsFast() {
        let row = (1...20).map { "a_{\($0)}" }.joined(separator: " & ")
        let matrix = "\\begin{pmatrix}" + Array(repeating: row, count: 40).joined(separator: " \\\\ ") + "\\end{pmatrix}"
        let start = CFAbsoluteTimeGetCurrent()
        XCTAssertNotNil(MathRenderer.render(matrix, fontSize: 12, color: .black, display: true))
        XCTAssertLessThan(CFAbsoluteTimeGetCurrent() - start, 0.5)
    }
}
