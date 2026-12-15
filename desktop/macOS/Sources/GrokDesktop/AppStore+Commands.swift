import AppKit
import Foundation

extension AppStore {
    /// The desktop catalog with the harness's commands and skills merged in, ranked lazily by
    /// `commandIndex`. The merge is rebuilt only when the harness list, the tools, or the
    /// announcements change; the store publishes many times a second while output streams.
    var availableCommands: [SlashCommand] { commandIndex.commands }

    var commandIndex: CommandIndex {
        let key = CommandIndexKey(commands: run.commands, tools: run.availableTools, hasAnnouncements: features.account.hasSessionAnnouncements)
        if let cache = commandIndexCache, cache.key == key { return cache.index }
        let index = CommandIndex(Self.mergeCommands(harness: key.commands, tools: key.tools, hasAnnouncements: key.hasAnnouncements))
        commandIndexCache = (key, index)
        return index
    }

    static func mergeCommands(harness: [SlashCommand], tools: [String]?, hasAnnouncements: Bool) -> [SlashCommand] {
        var commands = DesktopCommands.catalog.filter { command in
            guard !command.isHidden else { return false }
            // As in the terminal: /announcements only while there are some.
            if command.name == "announcements" && !hasAnnouncements { return false }
            guard let tool = MediaCommand.requiredTool(command.name) else { return true }
            return tools?.contains(tool) == true
        }
        var indices = Dictionary(commands.enumerated().map { ($1.name, $0) }, uniquingKeysWith: { first, _ in first })
        for command in harness {
            if let index = indices[command.name] {
                // Keep native panels, but show the runtime's argument contract.
                if commands[index].argumentHint == nil, command.name != "plugins" { commands[index].argumentHint = command.argumentHint }
            } else {
                indices[command.name] = commands.count
                commands.append(command)
            }
        }
        return commands
    }

    /// Sends a command the harness implements, bypassing native handling of the same name.
    func forwardToHarness(_ name: String, arguments: String) {
        guard !run.isRunning, !run.isConfiguring else { banner = "Wait for the current turn to finish or stop it before running /\(name)."; return }
        let previousDraft = draft
        let previousProjectID = state.selectedProjectID
        draft = "/\(name)" + (arguments.isEmpty ? "" : " \(arguments)")
        send(bypassDesktopCommands: true)
        if !previousDraft.isEmpty, SlashCommand.split(previousDraft) == nil,
           state.selectedProjectID == previousProjectID, draft.isEmpty {
            draft = previousDraft; drafts[draftLocation] = previousDraft
        }
    }

    /// Sends text as an ordinary prompt even though it starts with a slash.
    func sendLiteralPrompt(_ text: String) {
        guard !run.isRunning, !run.isConfiguring else { return }
        send(displayText: text, promptText: text)
    }

    func open(_ window: DesktopWindow) { windowRequest = window }

    func pendingFeature(_ command: String) {
        banner = "\(command) is not available in this build of Crok Desktop yet."
    }

    func executeCommand(name: String, arguments: String = "") {
        if run.isRunning {
            switch DesktopCommands.turnPolicy(name, arguments: arguments) {
            case .waitForIdle:
                banner = "Wait for the current turn to finish or stop it before running /\(name)."; return
            case .queue:
                let text = "/\(name)" + (arguments.isEmpty ? "" : " \(arguments)")
                if let id = state.selectedConversationID, features.composer.enqueue(text, conversationID: id) { return }
            case .runNow: break
            }
        }
        if handleDesktopCommand(name, arguments: arguments) { return }
        if name == "goal", ["status", "pause", "resume", "clear"].contains(arguments), run.isRunning {
            goalAction(arguments); return
        }
        guard !run.isRunning, !run.isConfiguring else { banner = "Wait for the current turn to finish or stop it before running /\(name)."; return }
        let previousDraft = draft
        let previousProjectID = state.selectedProjectID
        draft = "/\(name)" + (arguments.isEmpty ? "" : " \(arguments)")
        send()
        if !previousDraft.isEmpty, SlashCommand.split(previousDraft) == nil,
           state.selectedProjectID == previousProjectID, draft.isEmpty {
            draft = previousDraft; drafts[draftLocation] = previousDraft
        }
    }

    func loadCommands(_ client: ACPClient, id: UUID, project: Project) async throws {
        var params: [String: Any] = ["cwd": project.path]
        if let session = task(id)?.sessionID { params["sessionId"] = session }
        let response = try ExtensionResponse.unwrap(try await client.request("_x.ai/commands/list", params: params))
        guard clients[id] === client else { throw CancellationError() }
        let commands = SlashCommand.parse(response["commands"] as? [[String: Any]] ?? [])
        let tools = response["tools"] as? [String] ?? runs[id]?.availableTools
        // One publish, and none when nothing changed: every publish redraws the whole window.
        var run = runs[id, default: RunState()]
        guard run.commands != commands || !run.commandsLoaded || run.availableTools != tools else { return }
        run.commands = commands
        run.commandsLoaded = true
        run.availableTools = tools
        runs[id] = run
    }

    /// How long a catalog fetched by a harness of its own is trusted before the next `/` or
    /// palette open fetches it again. Fetching means starting a harness process.
    static let commandCatalogLifetime: TimeInterval = 30

    func refreshCommands() async {
        guard let project else { return }
        do {
            if let id = state.selectedConversationID, let client = clients[id], loaded.contains(id) {
                try await loadCommands(client, id: id, project: project)
            } else {
                if commandCatalogProjectID == project.id, catalogRun.commandsLoaded,
                   let refreshed = commandCatalogRefreshedAt[project.id], Date().timeIntervalSince(refreshed) < Self.commandCatalogLifetime { return }
                let client = ACPClient()
                let clientID = UUID(); auxiliaryClients[clientID] = client
                defer { client.stop(); auxiliaryClients.removeValue(forKey: clientID) }
                try client.start(executable: binaryPath, cwd: project.path, environment: ACPClient.helperEnvironment)
                let initial = try await initialize(client)
                try await authenticate(client, initial: initial)
                let response = try ExtensionResponse.unwrap(try await client.request("_x.ai/commands/list", params: ["cwd": project.path]))
                guard self.project?.id == project.id else { return }
                commandCatalogRefreshedAt[project.id] = Date()
                let commands = SlashCommand.parse(response["commands"] as? [[String: Any]] ?? [])
                let tools = response["tools"] as? [String]
                let unchanged = commandCatalogProjectID == project.id && catalogRun.commandsLoaded
                    && catalogRun.commands == commands && catalogRun.availableTools == tools
                commandCatalogProjectID = project.id
                guard !unchanged else { return }
                var catalog = catalogRun
                catalog.commands = commands
                catalog.commandsLoaded = true
                catalog.availableTools = tools
                catalogRun = catalog
            }
        } catch { banner = "Could not load commands: \(error.localizedDescription)" }
    }

    @discardableResult
    func ensureConversation(title: String) -> UUID? {
        if let id = state.selectedConversationID { return id }
        // A new task on another computer starts there with its first prompt, not as a session here.
        guard let project, project.id != RemoteSessions.projectID else { return nil }
        let item = Conversation(projectID: project.id, title: title, modelID: state.selectedModelID, reasoningID: state.selectedReasoningID)
        state.conversations.insert(item, at: 0)
        state.selectedConversationID = item.id
        save()
        return item.id
    }

    func featureSession() async throws -> (ACPClient, UUID, String) {
        guard project != nil, let id = ensureConversation(title: "New task") else { throw DesktopError.message("Open a project first.") }
        let (client, session) = try await session(for: id)
        return (client, id, session)
    }

    /// A live harness session for a task, which need not be the selected one. A running turn
    /// keeps its connection, so side lanes such as `/btw` reach it without interrupting.
    func session(for id: UUID) async throws -> (ACPClient, String) {
        guard let task = task(id), let project = projectRecord(task.projectID) else {
            throw DesktopError.message("This task is no longer available.")
        }
        if let client = clients[id], loaded.contains(id), let session = self.task(id)?.sessionID { return (client, session) }
        guard clients[id] == nil else { throw DesktopError.message("The task is still connecting. Try again when it is ready.") }
        guard runs[id]?.isRunning != true else { throw DesktopError.message("The task is still connecting. Try again when it is ready.") }
        let operationID = beginOperation(id, phase: "Connecting")
        runs[id]?.isConfiguring = true
        defer { finishOperation(id, operationID: operationID) }
        do {
            let client = try await connect(id: id, project: project, operationID: operationID)
            try checkOperation(id, operationID: operationID)
            guard let session = self.task(id)?.sessionID else { throw DesktopError.message("The runtime did not create a session.") }
            runs[id]?.phase = "Ready"
            return (client, session)
        } catch {
            if operationIDs[id] == operationID { discardConnection(id); runs[id]?.phase = "Needs attention" }
            throw error
        }
    }

    func enterPlanMode(description: String = "") {
        guard !run.isRunning, !run.isConfiguring, let id = ensureConversation(title: description.isEmpty ? "Plan" : String(description.prefix(64))) else { return }
        if description.isEmpty {
            if let command = SlashCommand.split(draft), command.name == "plan", command.arguments.isEmpty { draft = "" }
            setSessionOption(key: "mode", value: "plan")
        }
        else {
            pendingModes[id] = "plan"
            draft = description; send()
        }
    }

    func createGoal(objective: String, tokenBudget: Int? = nil) {
        let text = objective.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { featureError = "Enter a goal objective."; return }
        guard tokenBudget == nil || tokenBudget! > 0 else { featureError = "The token budget must be positive."; return }
        executeCommand(name: "goal", arguments: text + (tokenBudget.map { " --budget \($0)" } ?? ""))
    }

    func goalAction(_ action: String) {
        guard ["status", "pause", "resume", "clear"].contains(action) else { return }
        guard run.isRunning else { executeCommand(name: "goal", arguments: action); return }
        if action == "status" { featureRows = goalRows(); return }
        if action == "resume" { featureError = "The goal is already running."; return }
        guard let id = state.selectedConversationID, let project, run.goal != nil else { featureError = "This task does not have an active goal."; return }
        // The harness queues prompt requests behind a running turn. Cancel is its
        // immediate control path and durably pauses the active goal.
        let previousOperation = operations[id]
        cancel()
        guard action == "clear" else { return }
        Task {
            await previousOperation?.value
            guard task(id) != nil, runs[id]?.isRunning != true else { return }
            let operationID = beginOperation(id, phase: "Clearing goal")
            defer { finishOperation(id, operationID: operationID) }
            do {
                let client = try await connect(id: id, project: project, operationID: operationID)
                guard let session = task(id)?.sessionID else { return }
                _ = try await client.request("session/prompt", params: ["sessionId": session, "prompt": [["type": "text", "text": "/goal clear"]]], timeout: 60)
                try checkOperation(id, operationID: operationID)
                runs[id]?.phase = "Ready"
            } catch {
                if operationIDs[id] == operationID { runs[id]?.phase = "Needs attention"; featureError = "Could not clear goal: \(error.localizedDescription)" }
            }
        }
    }

    func updateSubagent(_ value: [String: Any], id: UUID) {
        guard let agentID = value["subagent_id"] as? String ?? value["subagentId"] as? String else { return }
        var agents = runs[id]?.subagents ?? []
        if let index = agents.firstIndex(where: { $0.id == agentID }) {
            let incomingAttempt = value["attempt_id"] as? String ?? value["attemptId"] as? String
            if value["sessionUpdate"] as? String == "subagent_spawned" {
                if incomingAttempt != agents[index].attemptID { agents[index] = SubagentState(id: agentID) }
                agents[index].status = "running"
                // Running again, it has no final answer yet: the last run's is not this one's.
                agents[index].clearOutcome()
            } else if let incomingAttempt, let currentAttempt = agents[index].attemptID, incomingAttempt != currentAttempt { return }
            agents[index].update(value)
        }
        else { var agent = SubagentState(id: agentID); agent.update(value); agents.append(agent) }
        runs[id, default: RunState()].subagents = agents
    }

    /// Gives a finished subagent the answer read from the harness's record of it. False when the
    /// subagent is gone, already has an answer, or the record held nothing to show.
    @discardableResult
    func adoptSubagentAnswer(_ answer: String, agentID: String, id: UUID) -> Bool {
        guard let index = runs[id]?.subagents.firstIndex(where: { $0.id == agentID }),
              var agent = runs[id]?.subagents[index], agent.finalAnswer == nil else { return false }
        agent.adoptAnswer(answer)
        guard agent.finalAnswer != nil else { return false }
        runs[id]?.subagents[index] = agent
        if state.selectedConversationID == id, featurePanel == .agents { featureRows = runs[id]?.subagents.map(\.row) ?? [] }
        return true
    }

    func receiveFeatureNotification(_ method: String, params: [String: Any], id: UUID) -> Bool {
        if ["x.ai/mcp/servers_updated", "x.ai/mcp/tools_changed", "x.ai/mcp/server_status"].contains(method) {
            if state.selectedConversationID == id, featurePanel == .mcps, !featureLoading {
                featureNotificationRefresh?.cancel()
                featureNotificationRefresh = Task { [weak self] in
                    do { try await Task.sleep(nanoseconds: 200_000_000) } catch { return }
                    guard let self, self.state.selectedConversationID == id, self.featurePanel == .mcps, !self.featureLoading else { return }
                    await self.refreshFeatures(.mcps)
                }
            }
            return true
        }
        if ["x.ai/session_notification", "x.ai/session/update"].contains(method), let nested = params["params"] as? [String: Any] {
            return receiveFeatureNotification(method, params: nested, id: id)
        }
        if let session = params["sessionId"] as? String, let expected = task(id)?.sessionID, session != expected { return true }
        if features.handle(method: method, params: params, update: params["update"] as? [String: Any], conversationID: id) { return true }
        guard ["x.ai/session/update", "x.ai/session_notification", "session/update"].contains(method), let update = params["update"] as? [String: Any] else { return false }
        if consumeAdvancedUpdate(update, id: id) { return true }
        switch update["sessionUpdate"] as? String {
        case "goal_updated":
            runs[id, default: RunState()].goal = GoalState(update)
            if state.selectedConversationID == id, featurePanel == .goals { featureRows = goalRows() }
            return true
        case "subagent_spawned", "subagent_progress", "subagent_finished":
            updateSubagent(update, id: id)
            if state.selectedConversationID == id, featurePanel == .agents { featureRows = runs[id]?.subagents.map(\.row) ?? [] }
            // A subagent's spend is the session's: the cost is read again as it works and when it
            // finishes. One that finished without sending its answer has it read now, not on a click.
            let finished = update["sessionUpdate"] as? String == "subagent_finished"
            features.overview.subagentActivity(conversationID: id, finished: finished)
            if finished, let agentID = update["subagent_id"] as? String ?? update["subagentId"] as? String {
                features.overview.loadAnswerIfMissing(agentID, conversationID: id)
            }
            return true
        case "a2ui_surface":
            if var surface = A2UISurfaceSnapshot(update: update) {
                var surfaces = runs[id]?.a2uiSurfaces ?? []
                if surface.deleted {
                    surfaces.removeAll { $0.surfaceID == surface.surfaceID }
                } else if let idx = surfaces.firstIndex(where: { $0.surfaceID == surface.surfaceID }) {
                    surface.revision = surfaces[idx].revision + 1
                    surfaces[idx] = surface
                } else {
                    surfaces.append(surface)
                }
                runs[id, default: RunState()].a2uiSurfaces = surfaces
                enqueueTranscriptUpdate(update, id: id)
            }
            return true
        case "a2a_team_updated":
            if let team = A2ATeamState(update: update) {
                var teams = runs[id]?.a2aTeams ?? []
                if team.disbanded {
                    teams.removeAll { $0.id == team.id }
                } else if let idx = teams.firstIndex(where: { $0.id == team.id }) {
                    teams[idx] = team
                } else {
                    teams.append(team)
                }
                runs[id, default: RunState()].a2aTeams = teams
            }
            return true
        case "response_started":
            // Anthropic's cache diagnostics: this request differs from the one before it, so only part of the cache was read.
            guard let miss = PromptCacheMiss(update["cache_miss"]) else { return false }
            append(Message(kind: .system, text: miss.text, createdAt: Date()), to: id)
            return true
        default: return false
        }
    }

    func dismissA2UISurface(_ surfaceID: String, conversationID: UUID? = nil) {
        guard let id = conversationID ?? state.selectedConversationID else { return }
        runs[id]?.a2uiSurfaces.removeAll { $0.surfaceID == surfaceID }
        removeA2UISurfaceFromTranscript(surfaceID, id: id)
    }

    func sendA2UIAction(
        surfaceID: String,
        name: String,
        sourceComponentID: String,
        context: [String: Any],
        dataModel: Any?,
        conversationID: UUID? = nil
    ) {
        guard let id = conversationID ?? state.selectedConversationID,
              let conversation = task(id),
              let project = state.projects.first(where: { $0.id == conversation.projectID }) else { return }
        if runs[id]?.isRunning == true {
            banner = "Wait for the current turn to finish before triggering another card action."
            return
        }
        banner = nil
        let operationID = beginOperation(id, phase: "Connecting")
        operations[id] = Task { [weak self] in
            guard let self else { return }
            defer { self.finishOperation(id, operationID: operationID) }
            do {
                let client = try await self.connect(id: id, project: project, operationID: operationID)
                try self.checkOperation(id, operationID: operationID)
                guard let session = self.task(id)?.sessionID else {
                    throw DesktopError.message("The harness did not return a session ID.")
                }
                self.runs[id]?.phase = "Working"
                var params: [String: Any] = [
                    "sessionId": session,
                    "surfaceId": surfaceID,
                    "name": name,
                    "sourceComponentId": sourceComponentID,
                    "context": context,
                ]
                if let dataModel { params["dataModel"] = dataModel }
                let result = try await client.request("_x.ai/a2ui/action", params: params, timeout: nil)
                try self.checkOperation(id, operationID: operationID)
                self.flushTranscript(id)
                let stopped = self.cancellationRequested.contains(id) || result["stopReason"] as? String == "cancelled"
                self.runs[id]?.phase = stopped ? "Stopped" : "Ready"
                self.runs[id]?.isRunning = false
                if let i = self.state.conversations.firstIndex(where: { $0.id == id }) {
                    self.state.conversations[i].updatedAt = Date()
                }
                if self.state.selectedConversationID != id { self.unreadConversationIDs.insert(id) }
                self.save()
                await self.refreshWorkspace()
            } catch {
                guard self.operationIDs[id] == operationID else { return }
                let stopped = error is CancellationError || self.cancellationRequested.contains(id)
                self.runs[id]?.phase = stopped ? "Stopped" : "Needs attention"
                if !stopped {
                    self.banner = "A2UI action failed: \(error.localizedDescription)"
                    self.discardConnection(id)
                }
            }
        }
    }

    func refreshAfterRewind(id: UUID, conversationChanged: Bool) async {
        let projectID = task(id)?.projectID
        if conversationChanged {
            discardConnection(id)
            staleTranscripts.insert(id)
            runs[id]?.plan = []; runs[id]?.subagents = []; runs[id]?.goal = nil
            runs[id]?.a2uiSurfaces = []; runs[id]?.a2aTeams = []
            if state.selectedConversationID == id {
                savedPlanContent = nil; savedPlanError = nil
                await loadImportedConversation()
            }
        }
        if projectID == state.selectedProjectID { await refreshWorkspace() }
    }
}
