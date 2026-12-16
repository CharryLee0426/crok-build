import AppKit
import SwiftUI

/// The harness's own record of a finished subagent's final answer: `subagents/<id>/output.json` in
/// the parent session's directory, written the moment the subagent completes.
///
/// Reading it takes no round trip to the harness, and it is still there after the harness has
/// restarted and no longer remembers the subagent.
enum SubagentAnswerRecord {
    /// The record's `schema_version` this app reads.
    static let schemaVersion = 1

    /// The answer in a record's bytes; nil for another schema, or a record with nothing in it.
    static func answer(in data: Data) -> String? {
        guard let file = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              (file["schema_version"] as? Int) == schemaVersion,
              let output = file["output"] as? String,
              !output.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        return output
    }

    /// Where a subagent's record is, once its session has a directory. An id is one path component:
    /// anything else names no record.
    static func url(cwd: String, sessionID: String, subagentID: String, home: URL = GrokPaths.home) -> URL? {
        guard !subagentID.isEmpty, subagentID != ".", subagentID != "..",
              !subagentID.contains("/"), !subagentID.contains("\\"),
              let directory = GrokPaths.sessionDirectory(cwd: cwd, sessionID: sessionID, home: home) else { return nil }
        return directory.appendingPathComponent("subagents", isDirectory: true)
            .appendingPathComponent(subagentID, isDirectory: true)
            .appendingPathComponent("output.json")
    }

    /// Reads a subagent's recorded answer; nil when the harness has written none.
    static func read(cwd: String, sessionID: String, subagentID: String, home: URL = GrokPaths.home) -> String? {
        guard let url = url(cwd: cwd, sessionID: sessionID, subagentID: subagentID, home: home),
              let data = try? Data(contentsOf: url) else { return nil }
        return answer(in: data)
    }
}

extension MarkdownStyle {
    /// A subagent's answer in the Overview card, which is a narrow column beside the conversation.
    static let subagentCard = MarkdownStyle(fontSize: 12.5, blockSpacing: 9)
}

/// A subagent's final answer, drawn by the renderer the conversation's replies use: headings,
/// lists, tables, callouts, math, and code cards with a Copy button, in one selectable text view.
///
/// It is as tall as the answer up to `maxHeight`, then scrolls. Only the start of a very long answer
/// is measured, so opening one costs the same however long it is.
struct SubagentAnswerView: View {
    let text: String
    var style: MarkdownStyle = .subagentCard
    var maxHeight: CGFloat = 300

    var body: some View {
        ReadOnlyTextView(text: text, style: .reply(style), sizing: .fitContent(maxHeight: maxHeight))
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("subagent-answer")
    }
}

/// A subagent's final answer at the conversation's own size, for reading in full.
struct SubagentAnswerSheet: View {
    @EnvironmentObject var store: AppStore
    let subagentID: String
    @State private var copied = false

    private var agent: SubagentState? { store.run.subagents.first { $0.id == subagentID } }

    var body: some View {
        let agent = self.agent
        DesktopPanel(title: agent?.title ?? "Subagent", subtitle: subtitle(agent), width: 820, height: 680, onClose: close) {
            ScrollView {
                Group {
                    if let answer = agent?.finalAnswer {
                        MarkdownReply(text: answer)
                    } else if let reason = agent?.failureReason {
                        Text(reason).font(.system(size: 14)).textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } else {
                        Text("This subagent has no final answer yet.").font(.system(size: 14)).foregroundStyle(Theme.muted)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(24)
            }
        } footer: {
            if let agent { Text(agent.metricsSummary).font(.system(size: 12)).foregroundStyle(Theme.muted) }
            Spacer(minLength: 0)
            Button(copied ? "Copied" : "Copy answer") {
                guard let answer = agent?.finalAnswer else { return }
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(answer, forType: .string)
                copied = true
            }
            .disabled(agent?.finalAnswer == nil)
            Button("Done", action: close).keyboardShortcut(.defaultAction)
        }
    }

    private func subtitle(_ agent: SubagentState?) -> String {
        guard let agent else { return "The subagent is no longer in this task." }
        let kind = agent.agentType.isEmpty ? "Subagent" : AgentCatalog.displayName(agent.agentType)
        return "\(kind) · \(agent.status.replacingOccurrences(of: "_", with: " "))"
    }

    private func close() { store.sheet = nil }
}
