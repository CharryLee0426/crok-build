import SwiftUI

/// The agent's questions the session waits on (`ask_user_question`, relay/DESIGN.md §2 "Questions from any device"):
/// each question with its choices (one pick, or several for `multiSelect`) and a field for the person's own words, then
/// Skip and Send. Any of the person's devices may answer; the first answer counts, and the card goes once the computer
/// has it.
///
/// The questions scroll inside the card once it would be taller than about half of the space the session screen has
/// (`availableHeight`: the screen between the navigation bar and the keyboard or the home indicator), so the header,
/// Skip and Send and the composer below always stay in sight, with or without the keyboard.
struct QuestionCard: View {
    let request: PendingInteraction
    let questions: [PendingQuestion]
    let computerName: String
    /// This phone's answer is on its way: the controls are disabled and a spinner shows.
    let answering: Bool
    /// The session screen's height (0 before it is measured).
    let availableHeight: CGFloat
    @Binding var draft: QuestionDraft
    let onSkip: () -> Void
    let onSend: () -> Void
    @State private var listHeight: CGFloat = 0

    /// Space the header, the footer and the card's padding take, outside the scrolling list.
    private static let chromeHeight: CGFloat = 100
    /// The list never gets smaller than about two choices.
    private static let minListHeight: CGFloat = 110

    /// About half the screen for the whole card.
    private var maxListHeight: CGFloat {
        let screen = availableHeight > 0 ? availableHeight : 640
        return max(Self.minListHeight, screen * 0.5 - Self.chromeHeight)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(questions.indices, id: \.self) { index in
                        questionBlock(index)
                    }
                }
                .padding(.vertical, 2)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { listHeight = $0 }
            }
            // As tall as the questions, up to about half the screen; then they scroll.
            .frame(height: min(max(listHeight, 1), maxListHeight))
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicatorsFlash(onAppear: true)
            .scrollDismissesKeyboard(.interactively)
            .accessibilityIdentifier("questionList")
            footer
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.waiting.opacity(0.12), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .modifier(PendingCardGlass())
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("questionCard")
    }

    private var header: some View {
        HStack(spacing: 6) {
            Image(systemName: "questionmark.bubble.fill")
                .accessibilityHidden(true)
            Text("Crok on \(computerName) asks:")
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 4)
            if answering {
                ProgressView()
                    .controlSize(.small)
                    .accessibilityLabel(Text("Sending"))
                    .accessibilityIdentifier("questionAnswering")
            }
        }
        .font(.footnote.weight(.medium))
        .foregroundStyle(Theme.waiting)
    }

    private func questionBlock(_ index: Int) -> some View {
        let question = questions[index]
        return VStack(alignment: .leading, spacing: 6) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: question.question)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.primary)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(question.multiSelect ? "Choose any" : "Choose one")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .padding(.bottom, 2)
            ForEach(question.options.indices, id: \.self) { optionIndex in
                optionRow(question.options[optionIndex], question: question, index: index, optionIndex: optionIndex)
            }
            TextField(
                "Other answer…",
                text: Binding(get: { draft.text(index) }, set: { draft.setText($0, question: index) }),
                axis: .vertical
            )
            .lineLimit(1...4)
            .font(.subheadline)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Theme.hairline))
            .disabled(answering)
            .accessibilityHint(Text(verbatim: question.question))
            .accessibilityIdentifier("questionText-\(index)")
        }
    }

    private func optionRow(_ option: PendingQuestionOption, question: PendingQuestion, index: Int, optionIndex: Int)
        -> some View
    {
        let picked = draft.isPicked(option.label, question: index)
        let glyph =
            question.multiSelect
            ? (picked ? "checkmark.square.fill" : "square") : (picked ? "largecircle.fill.circle" : "circle")
        return Button {
            draft.toggle(option.label, question: index, multiSelect: question.multiSelect)
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Image(systemName: glyph)
                    .font(.body)
                    .foregroundStyle(picked ? Theme.accent : Color.secondary)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: option.label)
                        .font(.subheadline.weight(picked ? .semibold : .regular))
                        .foregroundStyle(.primary)
                    if let description = option.description {
                        Text(verbatim: description)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 44)
            .background(
                picked ? Theme.accent.opacity(0.10) : Theme.card,
                in: RoundedRectangle(cornerRadius: 10, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(picked ? Theme.accent : Theme.hairline, lineWidth: picked ? 1.5 : 1))
            .contentShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(answering)
        .opacity(answering ? 0.5 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: [option.label, option.description].compactMap { $0 }.joined(separator: ", ")))
        .accessibilityHint(Text(verbatim: question.question))
        .accessibilityAddTraits(picked ? [.isButton, .isSelected] : .isButton)
        .accessibilityIdentifier("questionOption-\(index)-\(optionIndex)")
    }

    private var answered: Int { draft.answeredCount(of: questions) }
    private var canSend: Bool { draft.canSend(questions) && !answering }

    /// "Send (1 of 2)" while some questions are left; just "Send" when all (or none) are answered.
    private var sendTitle: String {
        answered > 0 && answered < questions.count
            ? String(localized: "Send (\(answered) of \(questions.count))") : String(localized: "Send")
    }

    private var footer: some View {
        HStack(spacing: 8) {
            Button(action: onSkip) {
                Text("Skip")
                    .font(.subheadline)
                    .lineLimit(1)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 9)
                    .foregroundStyle(Color.primary)
                    .background(Theme.card, in: Capsule())
                    .overlay(Capsule().strokeBorder(Theme.hairline))
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .disabled(answering)
            .opacity(answering ? 0.5 : 1)
            .accessibilityIdentifier("questionSkip")
            Spacer(minLength: 0)
            Button(action: onSend) {
                Text(verbatim: sendTitle)
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 9)
                    .foregroundStyle(canSend ? Theme.onAccent : Color.secondary)
                    .background(canSend ? Theme.accent : Color.secondary.opacity(0.18), in: Capsule())
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .disabled(!canSend)
            .accessibilityIdentifier("questionSend")
        }
    }
}

/// Over a glass composer a pending request's card needs its own surface to stay legible.
struct PendingCardGlass: ViewModifier {
    func body(content: Content) -> some View {
        if hasLiquidGlass {
            content.glassSurface(in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        } else {
            content
        }
    }
}
