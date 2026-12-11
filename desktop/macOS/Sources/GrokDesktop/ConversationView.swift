import SwiftUI
import AppKit

struct ConversationView: View {
    @EnvironmentObject var store: AppStore
    @EnvironmentObject var attachments: PromptAttachmentsModel
    @State private var showPlan = false
    @State private var dropTargeted = false

    var body: some View {
        VStack(spacing: 0) {
            Group {
                if store.conversation == nil { WelcomeView().frame(maxHeight: .infinity) }
                else { TranscriptView() }
            }
            // Files dropped anywhere on the conversation attach to the prompt.
            .onDrop(of: [.fileURL, .image], isTargeted: $dropTargeted) { providers in
                store.project != nil && attachments.add(providers: providers)
            }
            .overlay { if dropTargeted && store.project != nil { AttachmentDropOverlay(cornerRadius: 18).padding(16) } }
            VStack(spacing: 10) {
                if let goal = store.run.goal { goalStatus(goal) }
                if !store.run.subagents.isEmpty {
                    Button {
                        if store.project != nil { store.showSidePanel(.overview) } else { store.featurePanel = .agents }
                    } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "person.2")
                            Text("\(store.run.subagents.count) subagents")
                            Spacer()
                            Text("View activity").foregroundStyle(Theme.muted)
                            Image(systemName: "chevron.right").font(.system(size: 10))
                        }.font(.system(size: 12, weight: .medium)).padding(11).background(Theme.surface, in: RoundedRectangle(cornerRadius: 10))
                    }.buttonStyle(.plain)
                }
                if !store.run.a2aTeams.isEmpty {
                    Button {
                        store.showSidePanel(.overview)
                    } label: {
                        let memberCount = store.run.a2aTeams.reduce(0) { $0 + $1.members.count }
                        HStack(spacing: 8) {
                            Image(systemName: "network").foregroundStyle(Theme.accent)
                            Text("A2A Team · \(store.run.a2aTeams.count) team(s), \(memberCount) agent(s)")
                            Spacer()
                            Text("Overview").foregroundStyle(Theme.muted)
                            Image(systemName: "chevron.right").font(.system(size: 10))
                        }.font(.system(size: 12, weight: .medium)).padding(11).background(Theme.surface, in: RoundedRectangle(cornerRadius: 10))
                    }.buttonStyle(.plain)
                }
                ForEach(store.run.a2uiSurfaces) { surface in
                    A2UISurfaceCardView(
                        surface: surface,
                        onAction: { sid, name, compID, ctx, dm in
                            store.sendA2UIAction(surfaceID: sid, name: name, sourceComponentID: compID, context: ctx, dataModel: dm)
                        },
                        onDismiss: { store.dismissA2UISurface(surface.surfaceID) }
                    )
                }
                if let approval = store.run.approvals.first { ApprovalCard(approval: approval) }
                if let question = store.run.questions.first { QuestionCard(request: question).id(question.id) }
                if !store.run.plan.isEmpty {
                    FoldableSection(isExpanded: $showPlan) {
                        HStack {
                            Image(systemName: "list.bullet.clipboard")
                            Text("Plan")
                            Spacer()
                            Text("\(store.run.plan.filter { $0.status == "completed" }.count) of \(store.run.plan.count)").foregroundStyle(Theme.muted)
                        }.font(.system(size: 13, weight: .medium))
                    } content: {
                        VStack(alignment: .leading, spacing: 8) {
                            ForEach(store.run.plan) { entry in
                                HStack(alignment: .top, spacing: 8) {
                                    Image(systemName: entry.status == "completed" ? "checkmark.circle.fill" : entry.status == "in_progress" ? "circle.dotted" : "circle")
                                        .foregroundStyle(entry.status == "completed" ? Theme.green : Theme.muted)
                                    Text(entry.content)
                                }
                            }
                        }.font(.system(size: 14)).padding(.leading, 42).padding(.trailing, 14).padding(.bottom, 12)
                    }.background(Theme.surface).clipShape(RoundedRectangle(cornerRadius: 10))
                }
                ComposerView()
            }.frame(maxWidth: 860).padding(.horizontal, 32).padding(.bottom, 20).padding(.top, 12)
        }
        .task(id: "\(store.state.selectedProjectID?.uuidString ?? "")/\(store.state.selectedConversationID?.uuidString ?? "")") {
            await store.prepareSessionOptions()
        }
    }

    private func goalStatus(_ goal: GoalState) -> some View {
        HStack(spacing: 10) {
            Image(systemName: "scope").foregroundStyle(Theme.accent)
            VStack(alignment: .leading, spacing: 3) {
                Text(goal.objective).font(.system(size: 13, weight: .medium)).lineLimit(1)
                Text("\(goal.status.replacingOccurrences(of: "_", with: " ").capitalized) · \(goal.tokensUsed.formatted()) tokens")
                    .font(.system(size: 11)).foregroundStyle(Theme.muted)
            }
            Spacer()
            if goal.isActive { Button("Pause") { store.executeCommand(name: "goal", arguments: "pause") }.font(.system(size: 12)) }
            if goal.isPaused { Button("Resume") { store.executeCommand(name: "goal", arguments: "resume") }.font(.system(size: 12)) }
            Button { store.featurePanel = .goals } label: { Image(systemName: "ellipsis") }.buttonStyle(.plain).help("Manage goal")
        }.padding(12).background(Theme.surface, in: RoundedRectangle(cornerRadius: 11))
    }
}

struct ApprovalCard: View {
    @EnvironmentObject var store: AppStore
    @ObservedObject private var language = L10n.state
    var approval: Approval
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label(approval.shownTitle, systemImage: approval.device?.symbol ?? "hand.raised").font(.system(size: 15, weight: .semibold))
            // A browser or computer action its title says all of (a click, a screenshot) has no box under it.
            if !approval.detail.isEmpty {
                ReadOnlyTextView(text: approval.detail, style: .monospaced, sizing: .fitContent(maxHeight: 120))
            }
            HStack {
                Spacer()
                ForEach(approval.options) { option in
                    Button(option.shownName) { store.approve(approval, option: option) }.buttonStyle(SubtleButtonStyle()).font(.system(size: 13, weight: .medium))
                }
            }
        }.padding(16).background(Theme.sidebar).clipShape(RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.accent.opacity(0.4)))
    }
}

struct QuestionCard: View {
    @EnvironmentObject var store: AppStore
    @ObservedObject private var language = L10n.state
    var request: QuestionRequest
    @State private var selections: [String: Set<String>] = [:]
    @State private var notes: [String: String] = [:]
    /// The questions' own height: the list is that tall, up to `maxListHeight`, and scrolls past it. A scroll view on
    /// its own has no height of its own in this stack and was squeezed to a line, hiding every choice.
    @State private var listHeight: CGFloat = 0
    static let maxListHeight: CGFloat = 320

    private var answered: Int { request.questions.filter { QuestionRequest.isAnswered($0, selections: selections, notes: notes) }.count }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label(L10n.t("question_card_title", "A question from Crok"), systemImage: "bubble.left.and.bubble.right").font(.system(size: 15, weight: .semibold))
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    ForEach(request.questions) { question in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(question.question).font(.system(size: 14, weight: .medium)).fixedSize(horizontal: false, vertical: true)
                            if question.multiSelect {
                                Text(L10n.t("question_pick_many", "Choose any that apply")).font(.system(size: 11)).foregroundStyle(Theme.muted)
                            }
                            ForEach(question.options, id: \.self) { option in optionRow(option, of: question) }
                            DesktopTextField(L10n.t("question_other_placeholder", "Or write your own answer…"),
                                             text: Binding(get: { notes[question.question] ?? "" }, set: { notes[question.question] = $0 }), symbol: "text.bubble")
                                .padding(.top, 2)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { listHeight = $0 }
            }
            .frame(height: listHeight > 0 ? min(listHeight, Self.maxListHeight) : Self.maxListHeight)
            HStack {
                Spacer()
                Button(L10n.t("question_skip", "Skip")) { store.answer(request, answers: [:], cancelled: true) }.buttonStyle(.plain)
                Button(answered < request.questions.count && answered > 0
                       ? L10n.t("question_continue_partial", "Continue ({answered} of {total})", ["answered": "\(answered)", "total": "\(request.questions.count)"])
                       : L10n.t("question_continue", "Continue")) {
                    var answers: [String: [String]] = [:]
                    for question in request.questions {
                        answers[question.question] = question.options.filter { selections[question.question, default: []].contains($0) }
                    }
                    store.answer(request, answers: answers, notes: notes)
                }.buttonStyle(SubtleButtonStyle()).disabled(answered == 0)
            }.font(.system(size: 13))
        }
        .padding(16).background(Theme.sidebar).clipShape(RoundedRectangle(cornerRadius: 12))
        .layoutPriority(1)
    }

    private func optionRow(_ option: String, of question: AgentQuestion) -> some View {
        let picked = selections[question.question, default: []].contains(option)
        let symbol = question.multiSelect ? (picked ? "checkmark.square.fill" : "square") : (picked ? "checkmark.circle.fill" : "circle")
        return Button {
            if question.multiSelect {
                if picked { selections[question.question]?.remove(option) } else { selections[question.question, default: []].insert(option) }
            } else { selections[question.question] = picked ? [] : [option] }
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: symbol).foregroundStyle(picked ? Theme.accent : Theme.muted).font(.system(size: 13))
                VStack(alignment: .leading, spacing: 2) {
                    Text(option).font(.system(size: 13)).foregroundStyle(Theme.ink)
                    if let detail = question.descriptions[option] {
                        Text(detail).font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, 4).padding(.horizontal, 6)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(picked ? Theme.accent.opacity(0.10) : Color.clear, in: RoundedRectangle(cornerRadius: 7))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(picked ? .isSelected : [])
    }
}
