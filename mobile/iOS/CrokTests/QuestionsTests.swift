import XCTest

@testable import Crok

/// The agent's questions from any device (relay/DESIGN.md §2 "Questions from any device"): decoding a question
/// request, the card's draft (picks, words, when Send is enabled), the `commands:answer` payload, and answering from
/// the session screen against the demo relay.
@MainActor
final class QuestionsTests: XCTestCase {
    private static let questions = [
        PendingQuestion(
            question: "Which database?",
            options: [
                PendingQuestionOption(label: "Postgres", description: "Managed, already in prod"),
                PendingQuestionOption(label: "SQLite"),
            ]),
        PendingQuestion(
            question: "Which checks?", multiSelect: true,
            options: [
                PendingQuestionOption(label: "Unit"), PendingQuestionOption(label: "Lint"),
                PendingQuestionOption(label: "E2E"),
            ]),
    ]

    // MARK: Decoding

    func testSessionDetailDecodesAPendingQuestion() throws {
        let json = #"""
            {"_id":"jd7abc","sessionId":"0199e2e0","title":"Fix it","cwd":"/a/b","model":null,"effort":null,
             "gitBranch":null,"status":"waiting","online":true,"app":"tui","deviceId":"k57x","deviceName":"Studio",
             "devicePlatform":"macOS","deviceOnline":true,"createdAt":1.0,"lastActivityAt":2.0,"plan":[],"usage":null,
             "pinned":false,"archived":false,"unread":0.0,"eventSeq":4.0,"projectKey":"k57x:/a","projectPath":"/a",
             "projectName":"a","historyState":null,
             "pending":{"id":"call_ask#1","kind":"question","title":"2 questions from Crok",
               "detail":"Which database?\n- Postgres\n- SQLite","toolKind":"other","at":1792098432719.0,
               "options":[{"optionId":"skip","name":"Skip","kind":"reject_once"}],
               "questions":[
                 {"question":"Which database?","multiSelect":false,"options":[
                   {"label":"Postgres","description":"Managed, already in prod"},{"label":"SQLite"}]},
                 {"question":"Which checks?","multiSelect":true,"options":[
                   {"label":"Unit","description":""},{"label":"Lint"},{"label":"E2E","extra":1}]}]}}
            """#
        let detail = try JSONDecoder().decode(SessionDetail.self, from: Data(json.utf8))
        let pending = try XCTUnwrap(detail.pending)
        XCTAssertEqual(pending.kind, "question")
        XCTAssertEqual(pending.options.map(\.optionId), ["skip"], "what an older client answers with")
        let questions = try XCTUnwrap(pending.answerableQuestions)
        XCTAssertEqual(questions.map(\.question), ["Which database?", "Which checks?"])
        XCTAssertEqual(questions.map(\.multiSelect), [false, true])
        XCTAssertEqual(questions[0].options.map(\.label), ["Postgres", "SQLite"])
        XCTAssertEqual(questions[0].options.map(\.description), ["Managed, already in prod", nil])
        XCTAssertNil(questions[1].options[0].description, "a blank description is none")
        XCTAssertEqual(questions, Self.questions)
        XCTAssertEqual(detail.presence, .waiting)
    }

    func testQuestionsDecodeLeniently() throws {
        let decoder = JSONDecoder()
        // A permission request has no questions.
        let permission = try decoder.decode(
            PendingInteraction.self, from: Data(#"{"id":"p#1","kind":"permission","title":"Run it?","options":[]}"#.utf8))
        XCTAssertNil(permission.questions)
        XCTAssertNil(permission.answerableQuestions)
        // Sparse questions: no multiSelect means one pick; choices without a label are dropped.
        let sparse = try decoder.decode(
            PendingInteraction.self,
            from: Data(#"{"id":"q#1","kind":"question","questions":[{"question":"Go?","options":[{"label":"Yes"},{}]}]}"#.utf8))
        XCTAssertEqual(sparse.answerableQuestions, [PendingQuestion(question: "Go?", options: [PendingQuestionOption(label: "Yes")])])
        // A question request without questions this build can read falls back to the permission card (title + Skip).
        let empty = try decoder.decode(
            PendingInteraction.self, from: Data(#"{"id":"q#2","kind":"question","title":"Go?","questions":[]}"#.utf8))
        XCTAssertNil(empty.answerableQuestions)
        let broken = try decoder.decode(
            PendingInteraction.self, from: Data(#"{"id":"q#3","kind":"question","title":"Go?","questions":"x"}"#.utf8))
        XCTAssertNil(broken.questions, "a field this build cannot read never hides the session")
    }

    // MARK: The draft

    func testSingleChoicePicksOneAndASecondTapClearsIt() {
        var draft = QuestionDraft(requestId: "q#1")
        draft.toggle("Postgres", question: 0, multiSelect: false)
        draft.toggle("SQLite", question: 0, multiSelect: false)
        XCTAssertFalse(draft.isPicked("Postgres", question: 0))
        XCTAssertTrue(draft.isPicked("SQLite", question: 0))
        draft.toggle("SQLite", question: 0, multiSelect: false)
        XCTAssertFalse(draft.isAnswered(0))
    }

    func testMultipleChoiceKeepsEveryPickInTheChoicesOrder() {
        var draft = QuestionDraft(requestId: "q#1")
        draft.toggle("E2E", question: 1, multiSelect: true)
        draft.toggle("Unit", question: 1, multiSelect: true)
        draft.toggle("Lint", question: 1, multiSelect: true)
        draft.toggle("Lint", question: 1, multiSelect: true)
        XCTAssertEqual(
            draft.answers(for: Self.questions), [QuestionAnswer(question: "Which checks?", selected: ["Unit", "E2E"])])
    }

    func testSendIsEnabledOnceAnyQuestionHasAPickOrWords() {
        var draft = QuestionDraft(requestId: "q#1")
        XCTAssertFalse(draft.canSend(Self.questions))
        XCTAssertEqual(draft.answeredCount(of: Self.questions), 0)
        draft.setText("   \n", question: 1)
        XCTAssertFalse(draft.canSend(Self.questions), "blank words are no answer")
        XCTAssertEqual(draft.answers(for: Self.questions), [])
        draft.setText("  only the fast ones ", question: 1)
        XCTAssertTrue(draft.canSend(Self.questions))
        XCTAssertEqual(draft.answeredCount(of: Self.questions), 1, "Send (1 of 2)")
        draft.toggle("SQLite", question: 0, multiSelect: false)
        XCTAssertEqual(draft.answeredCount(of: Self.questions), 2)
    }

    func testAnswersCarryPicksAndWordsTogether() {
        var draft = QuestionDraft(requestId: "q#1")
        draft.toggle("Postgres", question: 0, multiSelect: false)
        draft.setText(" with read replicas ", question: 0)
        draft.setText("Lint only", question: 1)
        draft.setText(String(repeating: "x", count: 5_000), question: 7)  // no such question: ignored
        XCTAssertEqual(
            draft.answers(for: Self.questions),
            [
                QuestionAnswer(question: "Which database?", selected: ["Postgres"], text: "with read replicas"),
                QuestionAnswer(question: "Which checks?", selected: [], text: "Lint only"),
            ])
        var long = QuestionDraft()
        long.setText(String(repeating: "y", count: 5_000), question: 0)
        XCTAssertEqual(long.answers(for: Self.questions).first?.text?.count, QuestionDraft.maxTextLength)
    }

    /// The `answers` argument of `commands:answer`: an array of `{question, selected, text?}`.
    func testTheAnswerPayload() throws {
        let answers = [
            QuestionAnswer(question: "Which database?", selected: ["Postgres"], text: "with read replicas"),
            QuestionAnswer(question: "Which checks?", selected: ["Unit", "E2E"]),
        ]
        let data = try JSONEncoder().encode(JSONValue.array(answers.map(\.json)))
        let decoded = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [[String: Any]])
        XCTAssertEqual(decoded.count, 2)
        XCTAssertEqual(decoded[0]["question"] as? String, "Which database?")
        XCTAssertEqual(decoded[0]["selected"] as? [String], ["Postgres"])
        XCTAssertEqual(decoded[0]["text"] as? String, "with read replicas")
        XCTAssertEqual(decoded[1]["selected"] as? [String], ["Unit", "E2E"])
        XCTAssertNil(decoded[1]["text"], "no words: the field is left out")
    }

    // MARK: Answering (demo relay)

    private func makeEngine(_ world: DemoWorld) -> CrokEngine {
        let credentials = StoredCredentials(
            serverURL: "https://demo", deviceId: "demo-phone", refreshToken: "r", user: AccountUser(), deviceName: "Phone",
            signedInAt: 0)
        let drafts = DraftStore(defaults: UserDefaults(suiteName: "crok.questions.\(UUID().uuidString)")!)
        return CrokEngine(backend: DemoRelay(world: world), credentials: credentials, isDemo: true, drafts: drafts, cache: nil)
    }

    private func eventually(_ timeout: Double = 5, _ condition: () -> Bool) async throws -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while !condition(), Date() < deadline { try await Task.sleep(for: .milliseconds(20)) }
        return condition()
    }

    private func questionWorld() throws -> DemoWorld {
        let world = DemoWorld()
        let deps = try world.index(of: "s-deps")
        DemoWorld.askQuestions(&world.sessions[deps], at: 0)
        return world
    }

    func testTheDemoRelayChecksAnswersAsTheRelayDoes() async throws {
        let world = try questionWorld()
        let relay = DemoRelay(world: world)
        let pending = try XCTUnwrap(world.sessions[try world.index(of: "s-deps")].detail.pending)
        let questions = try XCTUnwrap(pending.answerableQuestions)
        XCTAssertEqual(questions.map(\.multiSelect), [false, true])
        XCTAssertTrue(questions.allSatisfy { $0.options.contains { $0.description != nil } })

        func code(_ optionId: String, _ answers: [QuestionAnswer]?) async -> RelayError.Code? {
            do {
                _ = try await relay.answer("s-deps", interactionId: pending.id, optionId: optionId, answers: answers)
                return nil
            } catch {
                return error.relayCode
            }
        }
        let q0 = questions[0].question
        let empty = await code("answer", [])
        XCTAssertEqual(empty, .invalid)
        let twoPicks = await code("answer", [QuestionAnswer(question: q0, selected: ["Latest", "Only convex"])])
        XCTAssertEqual(twoPicks, .invalid, "one pick only")
        let unknown = await code("answer", [QuestionAnswer(question: "What?", selected: [], text: "x")])
        XCTAssertEqual(unknown, .invalid)
        let allow = await code("allow-once", nil)
        XCTAssertEqual(allow, .invalid)
        let ok = await code("answer", [QuestionAnswer(question: q0, selected: ["Latest"])])
        XCTAssertNil(ok)
        let second = await code("skip", nil)
        XCTAssertEqual(second, .expired, "the first answer counts")
    }

    func testAnsweringQuestionsFromTheSessionScreen() async throws {
        let world = try questionWorld()
        let engine = makeEngine(world)
        engine.start()
        let model = SessionViewModel(sessionDocId: "s-deps", engine: engine)
        model.appear()
        let shown = try await eventually { model.pendingRequest != nil }
        XCTAssertTrue(shown)
        let request = try XCTUnwrap(model.pendingRequest)
        let questions = try XCTUnwrap(request.answerableQuestions)
        XCTAssertEqual(model.questionDraft.requestId, request.id, "a draft for this request")

        // Nothing picked: Send does nothing.
        await model.answerQuestions(request)
        XCTAssertFalse(model.isAnsweringRequest)

        model.questionDraft.toggle("Patch releases only", question: 0, multiSelect: false)
        model.questionDraft.toggle("Type check", question: 1, multiSelect: true)
        model.questionDraft.setText("and lint", question: 1)
        XCTAssertEqual(model.questionDraft.answeredCount(of: questions), 2)
        await model.answerQuestions(request)
        XCTAssertNil(model.actionError)
        XCTAssertTrue(model.isAnsweringRequest, "controls disabled until the computer takes it")
        let taken = try await eventually { model.pendingRequest == nil }
        XCTAssertTrue(taken)
        XCTAssertFalse(model.isAnsweringRequest)
        XCTAssertNil(model.questionDraft.requestId, "the draft went with the request")
        let deps = try world.index(of: "s-deps")
        let finished = try await eventually { world.sessions[deps].detail.status == .idle }
        XCTAssertTrue(finished)
        let reply = try XCTUnwrap(world.sessions[deps].events.last(where: { $0.kind == .assistant })?.text)
        XCTAssertTrue(reply.contains("Patch releases only"), reply)
        XCTAssertTrue(reply.contains("Type check, and lint"), reply)

        model.tearDown()
        await engine.shutdown()
    }

    func testSkippingQuestions() async throws {
        let world = try questionWorld()
        let engine = makeEngine(world)
        engine.start()
        let model = SessionViewModel(sessionDocId: "s-deps", engine: engine)
        model.appear()
        let shown = try await eventually { model.pendingRequest != nil }
        XCTAssertTrue(shown)
        let request = try XCTUnwrap(model.pendingRequest)
        await model.skipQuestions(request)
        XCTAssertNil(model.actionError)
        let taken = try await eventually { model.pendingRequest == nil }
        XCTAssertTrue(taken)
        let deps = try world.index(of: "s-deps")
        let finished = try await eventually { world.sessions[deps].detail.status == .idle }
        XCTAssertTrue(finished)
        XCTAssertEqual(world.sessions[deps].events.last(where: { $0.kind == .assistant })?.text, DemoWorld.questionsSkippedReply)
        XCTAssertEqual(world.sessions[deps].events.first(where: { $0.id == "e-deps-4" })?.status, "failed")

        model.tearDown()
        await engine.shutdown()
    }
}
