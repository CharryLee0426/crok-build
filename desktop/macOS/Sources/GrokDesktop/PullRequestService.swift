import Foundation

/// A GitHub repository identified from a local Git remote.
struct GitHubRepository: Equatable, Sendable {
    let owner: String
    let name: String

    var fullName: String { "\(owner)/\(name)" }
    var webURL: String { "https://github.com/\(owner)/\(name)" }
    var pullsURL: String { "\(webURL)/pulls" }
}

enum PullRequestState: String, Equatable, Sendable {
    case open, draft, merged, closed
}

enum PullRequestCheckState: String, Equatable, Sendable {
    case passing, failing, pending, none
}

enum PullRequestReviewState: String, Equatable, Sendable {
    case approved, changesRequested, reviewRequired, none
}

/// Summary of a GitHub pull request shown in the side panel's Overview tab.
struct PullRequestInfo: Identifiable, Equatable, Sendable {
    var id: Int { number }
    let number: Int
    let title: String
    let url: String
    let state: PullRequestState
    let headBranch: String
    let baseBranch: String
    let author: String
    let reviewState: PullRequestReviewState
    let checkState: PullRequestCheckState
    let additions: Int?
    let deletions: Int?
    let changedFiles: Int?
    let updatedAt: Date?
    let isCurrentBranch: Bool
}

/// Pull request lookup result for a project folder.
struct PullRequestSnapshot: Equatable, Sendable {
    enum Source: Equatable, Sendable {
        case ghCLI
        case githubAPI
        case unavailable
    }

    enum Note: Equatable, Sendable {
        case authRequired
        case loadFailed

        var message: String {
            switch self {
            case .authRequired:
                return L10n.t("overview_pr_auth_hint", "Sign in with GitHub CLI (gh auth login) to view pull requests for this repository.")
            case .loadFailed:
                return L10n.t("overview_pr_load_failed", "Could not load pull requests right now.")
            }
        }
    }

    let repository: GitHubRepository?
    let pullRequests: [PullRequestInfo]
    let source: Source
    let note: Note?
    let fetchedAt: Date

    init(repository: GitHubRepository?, pullRequests: [PullRequestInfo], source: Source, note: Note? = nil, fetchedAt: Date = Date()) {
        self.repository = repository
        self.pullRequests = pullRequests
        self.source = source
        self.note = note
        self.fetchedAt = fetchedAt
    }
}

/// Fetches GitHub pull requests for the active project off the main actor.
/// Prefers the local `gh` CLI (which handles private repos, checks, and review status),
/// and falls back to the public GitHub REST API when `gh` is unavailable or signed out.
struct PullRequestService: Sendable {
    private static let ghFields = "number,title,url,state,isDraft,headRefName,baseRefName,author,reviewDecision,statusCheckRollup,additions,deletions,changedFiles,updatedAt"

    func fetch(path: String, branch: String) async -> PullRequestSnapshot {
        let repo = await Task.detached(priority: .utility) {
            Self.detectRepository(at: path)
        }.value
        guard let repo else {
            return PullRequestSnapshot(repository: nil, pullRequests: [], source: .unavailable)
        }
        let normalizedBranch = Self.cleanBranchName(branch)

        if let ghPath = Self.findGitHubCLI() {
            if let snapshot = await Self.fetchViaGH(ghPath: ghPath, path: path, repo: repo, currentBranch: normalizedBranch) {
                return snapshot
            }
        }

        return await Self.fetchViaGitHubAPI(repo: repo, currentBranch: normalizedBranch)
    }

    /// Detects the project's GitHub remote, preferring `origin`, then `upstream`, then the first remote.
    static func detectRepository(at path: String) -> GitHubRepository? {
        for remote in ["origin", "upstream"] {
            let result = WorkspaceService.git(["remote", "get-url", remote], at: path, includeErrors: false)
            if result.code == 0, let parsed = parseGitHubRemote(result.text) {
                return parsed
            }
        }
        let list = WorkspaceService.git(["remote"], at: path, includeErrors: false)
        guard list.code == 0 else { return nil }
        for line in list.text.split(whereSeparator: \.isNewline) {
            let remote = String(line).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !remote.isEmpty, remote != "origin", remote != "upstream" else { continue }
            let result = WorkspaceService.git(["remote", "get-url", remote], at: path, includeErrors: false)
            if result.code == 0, let parsed = parseGitHubRemote(result.text) {
                return parsed
            }
        }
        return nil
    }

    /// Parses HTTPS and SSH `github.com` remote URLs into `owner/name`.
    static func parseGitHubRemote(_ raw: String) -> GitHubRepository? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        let pathPart: String
        if trimmed.hasPrefix("git@github.com:") {
            pathPart = String(trimmed.dropFirst("git@github.com:".count))
        } else if let url = URL(string: trimmed), let host = url.host?.lowercased(), host == "github.com" || host == "www.github.com" {
            pathPart = url.path
        } else {
            return nil
        }

        let parts = pathPart.split(separator: "/", omittingEmptySubsequences: true).map(String.init)
        guard parts.count >= 2 else { return nil }
        let owner = parts[0]
        var name = parts[1]
        if name.hasSuffix(".git") { name = String(name.dropLast(4)) }
        guard !owner.isEmpty, !name.isEmpty, !owner.contains(".."), !name.contains("..") else { return nil }
        return GitHubRepository(owner: owner, name: name)
    }

    static func findGitHubCLI() -> String? {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser.path
        var candidates = [
            "/opt/homebrew/bin/gh",
            "/usr/local/bin/gh",
            "/usr/bin/gh",
            "\(home)/.local/bin/gh",
        ]
        if let path = ProcessInfo.processInfo.environment["PATH"] {
            candidates += path.split(separator: ":").map { "\($0)/gh" }
        }
        return candidates.first { fm.isExecutableFile(atPath: $0) }
    }

    private static func cleanBranchName(_ branch: String) -> String {
        let trimmed = branch.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || trimmed == GitWorkspaceSnapshot.noRepository || trimmed == "HEAD" || trimmed.hasPrefix("Detached ") {
            return ""
        }
        return trimmed
    }

    private static func fetchViaGH(ghPath: String, path: String, repo: GitHubRepository, currentBranch: String) async -> PullRequestSnapshot? {
        let env = ["GH_PROMPT_DISABLED": "1", "NO_COLOR": "1", "GH_PAGER": "cat"]
        do {
            let listOutput = try await GrokCLI.run(
                ghPath,
                arguments: ["pr", "list", "--state", "open", "--limit", "12", "--json", ghFields],
                cwd: path,
                environment: env,
                timeout: 10
            )
            guard !listOutput.timedOut, listOutput.status == 0 else { return nil }
            var prs = parseGHJSON(listOutput.stdout, currentBranch: currentBranch)

            // If the checked-out branch has a PR that isn't in the open list (e.g. merged or older),
            // look it up so the overview surfaces the current branch's PR too.
            if !currentBranch.isEmpty, !prs.contains(where: \.isCurrentBranch) {
                if let viewOutput = try? await GrokCLI.run(
                    ghPath,
                    arguments: ["pr", "view", currentBranch, "--json", ghFields],
                    cwd: path,
                    environment: env,
                    timeout: 8
                ), !viewOutput.timedOut, viewOutput.status == 0,
                   let branchPR = parseGHViewJSON(viewOutput.stdout, currentBranch: currentBranch),
                   !prs.contains(where: { $0.number == branchPR.number }) {
                    prs.append(branchPR)
                }
            }

            return PullRequestSnapshot(repository: repo, pullRequests: sortPullRequests(prs), source: .ghCLI)
        } catch {
            return nil
        }
    }

    private static func fetchViaGitHubAPI(repo: GitHubRepository, currentBranch: String) async -> PullRequestSnapshot {
        guard let url = URL(string: "https://api.github.com/repos/\(repo.owner)/\(repo.name)/pulls?state=open&per_page=10") else {
            return PullRequestSnapshot(repository: repo, pullRequests: [], source: .unavailable)
        }
        var request = URLRequest(url: url, timeoutInterval: 8)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        request.setValue("Crok-Desktop", forHTTPHeaderField: "User-Agent")

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse else {
                return PullRequestSnapshot(repository: repo, pullRequests: [], source: .unavailable)
            }
            if (200..<300).contains(http.statusCode) {
                let prs = parseGitHubAPIJSON(data, currentBranch: currentBranch)
                return PullRequestSnapshot(repository: repo, pullRequests: sortPullRequests(prs), source: .githubAPI)
            }
            let note: PullRequestSnapshot.Note = (http.statusCode == 401 || http.statusCode == 403 || http.statusCode == 404)
                ? .authRequired
                : .loadFailed
            return PullRequestSnapshot(repository: repo, pullRequests: [], source: .unavailable, note: note)
        } catch {
            let note: PullRequestSnapshot.Note = findGitHubCLI() == nil ? .authRequired : .loadFailed
            return PullRequestSnapshot(repository: repo, pullRequests: [], source: .unavailable, note: note)
        }
    }

    // MARK: - Parsing

    static func parseGHJSON(_ data: Data, currentBranch: String) -> [PullRequestInfo] {
        guard let list = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else { return [] }
        return sortPullRequests(list.compactMap { parseGHObject($0, currentBranch: currentBranch) })
    }

    static func parseGHViewJSON(_ data: Data, currentBranch: String) -> PullRequestInfo? {
        guard let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
        return parseGHObject(object, currentBranch: currentBranch)
    }

    private static func parseGHObject(_ item: [String: Any], currentBranch: String) -> PullRequestInfo? {
        guard let number = item["number"] as? Int, let title = item["title"] as? String else { return nil }
        let url = item["url"] as? String ?? ""
        let rawState = (item["state"] as? String ?? "OPEN").uppercased()
        let isDraft = item["isDraft"] as? Bool ?? false
        let state: PullRequestState
        switch rawState {
        case "MERGED": state = .merged
        case "CLOSED": state = .closed
        default: state = isDraft ? .draft : .open
        }

        let headBranch = item["headRefName"] as? String ?? ""
        let baseBranch = item["baseRefName"] as? String ?? ""
        let author = (item["author"] as? [String: Any])?["login"] as? String ?? ""

        let reviewState: PullRequestReviewState
        switch (item["reviewDecision"] as? String ?? "").uppercased() {
        case "APPROVED": reviewState = .approved
        case "CHANGES_REQUESTED": reviewState = .changesRequested
        case "REVIEW_REQUIRED": reviewState = .reviewRequired
        default: reviewState = .none
        }

        let checks = item["statusCheckRollup"] as? [[String: Any]] ?? []
        let checkState = summarizeChecks(checks)

        let updatedAt = (item["updatedAt"] as? String).flatMap(parseISO8601)
        let isCurrent = !currentBranch.isEmpty && headBranch == currentBranch

        return PullRequestInfo(
            number: number,
            title: title,
            url: url,
            state: state,
            headBranch: headBranch,
            baseBranch: baseBranch,
            author: author,
            reviewState: reviewState,
            checkState: checkState,
            additions: item["additions"] as? Int,
            deletions: item["deletions"] as? Int,
            changedFiles: item["changedFiles"] as? Int,
            updatedAt: updatedAt,
            isCurrentBranch: isCurrent
        )
    }

    static func parseGitHubAPIJSON(_ data: Data, currentBranch: String) -> [PullRequestInfo] {
        guard let list = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else { return [] }
        let parsed: [PullRequestInfo] = list.compactMap { item in
            guard let number = item["number"] as? Int, let title = item["title"] as? String else { return nil }
            let url = item["html_url"] as? String ?? ""
            let isDraft = item["draft"] as? Bool ?? false
            let merged = item["merged_at"] != nil && !(item["merged_at"] is NSNull)
            let rawState = (item["state"] as? String ?? "open").lowercased()
            let state: PullRequestState
            if merged { state = .merged }
            else if rawState == "closed" { state = .closed }
            else { state = isDraft ? .draft : .open }

            let headBranch = (item["head"] as? [String: Any])?["ref"] as? String ?? ""
            let baseBranch = (item["base"] as? [String: Any])?["ref"] as? String ?? ""
            let author = (item["user"] as? [String: Any])?["login"] as? String ?? ""
            let updatedAt = (item["updated_at"] as? String).flatMap(parseISO8601)
            let isCurrent = !currentBranch.isEmpty && headBranch == currentBranch

            return PullRequestInfo(
                number: number,
                title: title,
                url: url,
                state: state,
                headBranch: headBranch,
                baseBranch: baseBranch,
                author: author,
                reviewState: .none,
                checkState: .none,
                additions: item["additions"] as? Int,
                deletions: item["deletions"] as? Int,
                changedFiles: item["changed_files"] as? Int,
                updatedAt: updatedAt,
                isCurrentBranch: isCurrent
            )
        }
        return sortPullRequests(parsed)
    }

    static func summarizeChecks(_ items: [[String: Any]]) -> PullRequestCheckState {
        guard !items.isEmpty else { return .none }
        var hasPending = false
        var hasPass = false
        for item in items {
            let conclusion = (item["conclusion"] as? String ?? "").uppercased()
            let state = (item["state"] as? String ?? "").uppercased()
            let status = (item["status"] as? String ?? "").uppercased()

            if ["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "ERROR"].contains(conclusion)
                || ["FAILURE", "ERROR"].contains(state) {
                return .failing
            }
            if ["QUEUED", "IN_PROGRESS", "PENDING", "WAITING", "REQUESTED"].contains(status)
                || ["PENDING", "EXPECTED"].contains(state)
                || (conclusion.isEmpty && state.isEmpty && status != "COMPLETED") {
                hasPending = true
            } else if ["SUCCESS", "NEUTRAL", "SKIPPED"].contains(conclusion) || state == "SUCCESS" {
                hasPass = true
            }
        }
        if hasPending { return .pending }
        return hasPass ? .passing : .none
    }

    static func sortPullRequests(_ items: [PullRequestInfo]) -> [PullRequestInfo] {
        items.sorted { lhs, rhs in
            if lhs.isCurrentBranch != rhs.isCurrentBranch { return lhs.isCurrentBranch }
            if let lDate = lhs.updatedAt, let rDate = rhs.updatedAt, lDate != rDate { return lDate > rDate }
            return lhs.number > rhs.number
        }
    }

    private static func parseISO8601(_ value: String) -> Date? {
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = fractional.date(from: value) { return date }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: value)
    }
}
