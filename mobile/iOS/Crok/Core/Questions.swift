import Foundation

/// One choice of an agent's question (`pending.questions[].options[]`).
struct PendingQuestionOption: Codable, Hashable, Sendable {
    var label: String
    var description: String?

    init(label: String, description: String? = nil) {
        self.label = label
        self.description = description
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? ""
        description = (try? c.decodeIfPresent(String.self, forKey: .description))?.nilIfBlank
    }
}

/// One of the agent's questions (`ask_user_question`, relay/DESIGN.md §2 "Questions from any device"): a few choices,
/// one pick or several (`multiSelect`), and room for the person's own words.
struct PendingQuestion: Codable, Hashable, Sendable {
    var question: String
    var multiSelect: Bool
    var options: [PendingQuestionOption]

    init(question: String, multiSelect: Bool = false, options: [PendingQuestionOption]) {
        self.question = question
        self.multiSelect = multiSelect
        self.options = options
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        question = (try? c.decodeIfPresent(String.self, forKey: .question)) ?? ""
        multiSelect = (try? c.decodeIfPresent(Bool.self, forKey: .multiSelect)) ?? false
        options = ((try? c.decodeIfPresent([PendingQuestionOption].self, forKey: .options)) ?? [])
            .filter { !$0.label.isEmpty }
    }
}

/// One answer of `commands:answer({optionId: "answer", answers})`: the question it answers (its text), the labels
/// picked, and the person's own words.
struct QuestionAnswer: Hashable, Sendable {
    var question: String
    var selected: [String]
    var text: String?

    /// `text` is left out when there are no words.
    var json: JSONValue {
        var object: [String: JSONValue] = [
            "question": .string(question), "selected": .array(selected.map { .string($0) }),
        ]
        if let text { object["text"] = .string(text) }
        return .object(object)
    }
}

/// What the person has picked and written on a question card so far, by question index. Belongs to one pending
/// request (`requestId`); a new request starts a new draft.
struct QuestionDraft: Equatable, Sendable {
    /// The relay refuses longer words (relay/DESIGN.md §2).
    static let maxTextLength = 4_000

    var requestId: String?
    private(set) var picks: [Int: [String]] = [:]
    var texts: [Int: String] = [:]

    init(requestId: String? = nil) {
        self.requestId = requestId
    }

    func isPicked(_ label: String, question index: Int) -> Bool {
        picks[index]?.contains(label) ?? false
    }

    /// A tap on a choice: a multiple-choice question adds or removes it; a single-choice one picks it in place of the
    /// other (a second tap on the pick clears it, so words alone can answer).
    mutating func toggle(_ label: String, question index: Int, multiSelect: Bool) {
        var current = picks[index] ?? []
        if let at = current.firstIndex(of: label) {
            current.remove(at: at)
        } else if multiSelect {
            current.append(label)
        } else {
            current = [label]
        }
        picks[index] = current.isEmpty ? nil : current
    }

    func text(_ index: Int) -> String { texts[index] ?? "" }

    mutating func setText(_ text: String, question index: Int) {
        texts[index] = text.isEmpty ? nil : text
    }

    /// Whether question `index` has a pick or words that are not blank.
    func isAnswered(_ index: Int) -> Bool {
        !(picks[index] ?? []).isEmpty || trimmedText(index) != nil
    }

    func answeredCount(of questions: [PendingQuestion]) -> Int {
        questions.indices.filter(isAnswered).count
    }

    /// Send is enabled once any question has a pick or words.
    func canSend(_ questions: [PendingQuestion]) -> Bool { answeredCount(of: questions) > 0 }

    /// One answer per question with a pick or words, in the questions' order; the picks in the choices' order (only
    /// labels the question offers, at most one unless `multiSelect`); the words trimmed and capped.
    func answers(for questions: [PendingQuestion]) -> [QuestionAnswer] {
        questions.indices.compactMap { index in
            let question = questions[index]
            let picked = picks[index] ?? []
            var selected = question.options.map(\.label).filter(picked.contains)
            if !question.multiSelect { selected = Array(selected.prefix(1)) }
            let text = trimmedText(index)
            guard !selected.isEmpty || text != nil else { return nil }
            return QuestionAnswer(question: question.question, selected: selected, text: text)
        }
    }

    private func trimmedText(_ index: Int) -> String? {
        guard let text = texts[index]?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
        return String(text.prefix(Self.maxTextLength))
    }
}

extension String {
    fileprivate var nilIfBlank: String? {
        trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : self
    }
}
