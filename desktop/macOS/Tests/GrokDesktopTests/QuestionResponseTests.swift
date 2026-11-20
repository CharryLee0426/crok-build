import AppKit
import SwiftUI
import XCTest
@testable import GrokDesktop

final class QuestionResponseTests: XCTestCase {
    func testSelectedAnswersArePreservedWithExplanatoryNotes() {
        let request = QuestionRequest(requestID: 1, questions: [AgentQuestion(question: "Which targets?", options: ["macOS", "Linux"], multiSelect: true)])
        let result = request.response(answers: ["Which targets?": ["Linux", "macOS"]], notes: ["Which targets?": "Start with macOS."])
        XCTAssertEqual((result["answers"] as? [String: [String]])?["Which targets?"], ["macOS", "Linux"])
        XCTAssertEqual((result["annotations"] as? [String: [String: String]])?["Which targets?"]?["notes"], "Start with macOS.")
    }

    func testFreeformAnswersUseHarnessOtherConvention() {
        let request = QuestionRequest(requestID: 1, questions: [AgentQuestion(question: "Which target?", options: ["macOS"], multiSelect: false)])
        let result = request.response(answers: [:], notes: ["Which target?": "An embedded device"])
        XCTAssertEqual((result["answers"] as? [String: [String]])?["Which target?"], ["Other"])
        XCTAssertEqual((result["annotations"] as? [String: [String: String]])?["Which target?"]?["notes"], "An embedded device")
    }
}

final class QuestionCardTests: XCTestCase {
    func testUnansweredQuestionsAreLeftOut() {
        let request = QuestionRequest(requestID: 1, questions: [
            AgentQuestion(question: "Which color?", options: ["Red", "Blue"], multiSelect: false),
            AgentQuestion(question: "Which size?", options: ["Small"], multiSelect: false),
        ])
        let result = request.response(answers: ["Which color?": ["Blue"], "Which size?": []], notes: ["Which size?": "  "])
        XCTAssertEqual(result["answers"] as? [String: [String]], ["Which color?": ["Blue"]])
        XCTAssertEqual((result["annotations"] as? [String: [String: String]])?.isEmpty, true)
    }

    func testAQuestionOfTheRequestKeepsItsChoicesDescriptionsAndKind() {
        let question = AgentQuestion(params: [
            "question": "Which sizes?",
            "multiSelect": true,
            "options": [["label": "Small", "description": "S"], ["label": "Large", "description": ""], ["description": "no label"]],
        ])
        XCTAssertEqual(question?.options, ["Small", "Large"])
        XCTAssertEqual(question?.descriptions, ["Small": "S"])
        XCTAssertEqual(question?.multiSelect, true)
        XCTAssertNil(AgentQuestion(params: ["options": []]))
        // The harness sends `multiSelect: null` for a single-choice question.
        XCTAssertEqual(AgentQuestion(params: ["question": "One?", "multiSelect": NSNull(), "options": []])?.multiSelect, false)
    }

    func testAnsweredMeansAChoiceOrWords() {
        let question = AgentQuestion(question: "Q", options: ["A"], multiSelect: false)
        XCTAssertFalse(QuestionRequest.isAnswered(question, selections: [:], notes: ["Q": " \n"]))
        XCTAssertTrue(QuestionRequest.isAnswered(question, selections: ["Q": ["A"]], notes: [:]))
        XCTAssertTrue(QuestionRequest.isAnswered(question, selections: ["Q": []], notes: ["Q": "Mine"]))
    }

    /// The card sat above the composer with a transcript taking every free point, and its scroll view, which has no
    /// height of its own, was squeezed to one line: only the first question and choice showed, so all the person could
    /// do was Skip. The list is now as tall as its questions (up to a cap), whatever else wants the room.
    @MainActor
    func testTheQuestionListIsNotSqueezedByTheTranscript() throws {
        let store = AppStore(stateFile: FileManager.default.temporaryDirectory.appendingPathComponent("question-card-\(UUID()).json"), binaryPath: "/usr/bin/false")
        defer { store.shutdown() }
        let request = QuestionRequest(requestID: 1, questions: [
            AgentQuestion(question: "Which color do you like?", options: ["Red", "Blue"], multiSelect: false, descriptions: ["Red": "Warm"]),
            AgentQuestion(question: "Which sizes?", options: ["Small", "Large"], multiSelect: true),
        ])
        let view = VStack(spacing: 10) {
            Color.clear.frame(maxHeight: .infinity)
            QuestionCard(request: request)
            Color.gray.frame(height: 150)
        }
        .frame(width: 860, height: 760)
        .environmentObject(store)
        let host = NSHostingView(rootView: view)
        host.frame = NSRect(x: 0, y: 0, width: 860, height: 760)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = host
        for _ in 0..<4 {
            host.layoutSubtreeIfNeeded()
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        }
        func scrollViews(_ view: NSView) -> [NSScrollView] { (view as? NSScrollView).map { [$0] } ?? view.subviews.flatMap(scrollViews) }
        let list = try XCTUnwrap(scrollViews(host).first)
        let content = try XCTUnwrap(list.documentView).fittingSize.height
        XCTAssertGreaterThan(list.frame.height, 200, "the list shows its questions, not a sliver")
        XCTAssertGreaterThanOrEqual(list.frame.height + 1, min(content, QuestionCard.maxListHeight))
        XCTAssertLessThanOrEqual(list.frame.height, QuestionCard.maxListHeight + 1)
    }
}
