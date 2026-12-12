import XCTest
@testable import GrokDesktop

@MainActor
final class OverviewPanelTests: XCTestCase {
    private var directory: URL!
    private var defaultsName: String!
    /// Its own, so a side panel tab another test left in the standard defaults does not open here.
    private var defaults: UserDefaults!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("grok-overview-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defaultsName = "GrokDesktopTests.OverviewPanel.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: defaultsName)
    }

    override func tearDownWithError() throws {
        if let defaultsName { defaults?.removePersistentDomain(forName: defaultsName) }
        if let directory { try? FileManager.default.removeItem(at: directory) }
    }

    private func makeStore() -> (AppStore, Project) {
        let store = AppStore(stateFile: directory.appendingPathComponent("state-\(UUID().uuidString).json"), defaults: defaults, binaryPath: "/usr/bin/false")
        let project = Project(path: directory.path)
        store.state = DesktopState(projects: [project], selectedProjectID: project.id)
        return (store, project)
    }

    // MARK: GitHub remote parsing

    func testParsesGitHubRemotes() {
        XCTAssertEqual(PullRequestService.parseGitHubRemote("https://github.com/CharryLee0426/crok-build.git"),
                       GitHubRepository(owner: "CharryLee0426", name: "crok-build"))
        XCTAssertEqual(PullRequestService.parseGitHubRemote("https://github.com/CharryLee0426/crok-build/"),
                       GitHubRepository(owner: "CharryLee0426", name: "crok-build"))
        XCTAssertEqual(PullRequestService.parseGitHubRemote("git@github.com:CharryLee0426/crok-build.git\n"),
                       GitHubRepository(owner: "CharryLee0426", name: "crok-build"))
        XCTAssertEqual(PullRequestService.parseGitHubRemote("ssh://git@github.com/CharryLee0426/crok-build.git"),
                       GitHubRepository(owner: "CharryLee0426", name: "crok-build"))
        XCTAssertNil(PullRequestService.parseGitHubRemote("https://gitlab.com/org/repo.git"))
        XCTAssertNil(PullRequestService.parseGitHubRemote("https://github.com/only-owner"))
        XCTAssertNil(PullRequestService.parseGitHubRemote(""))
    }

    // MARK: Pull request JSON parsing

    func testParsesGHJSONAndPrioritizesCurrentBranch() throws {
        let json = """
        [
          {
            "number": 42,
            "title": "feat: newer PR on other branch",
            "url": "https://github.com/org/repo/pull/42",
            "state": "OPEN",
            "isDraft": true,
            "headRefName": "feature/other",
            "baseRefName": "main",
            "author": { "login": "alex" },
            "reviewDecision": "REVIEW_REQUIRED",
            "statusCheckRollup": [
              { "status": "IN_PROGRESS", "conclusion": "" }
            ],
            "additions": 10,
            "deletions": 2,
            "changedFiles": 1,
            "updatedAt": "2026-12-09T04:00:00Z"
          },
          {
            "number": 38,
            "title": "chore: add cloud environment setup",
            "url": "https://github.com/org/repo/pull/38",
            "state": "OPEN",
            "isDraft": false,
            "headRefName": "charlie/dev",
            "baseRefName": "main",
            "author": { "login": "charlie" },
            "reviewDecision": "APPROVED",
            "statusCheckRollup": [
              { "status": "COMPLETED", "conclusion": "SUCCESS" },
              { "status": "COMPLETED", "conclusion": "NEUTRAL" }
            ],
            "additions": 84,
            "deletions": 12,
            "changedFiles": 3,
            "updatedAt": "2026-12-08T12:00:00Z"
          }
        ]
        """
        let prs = PullRequestService.parseGHJSON(Data(json.utf8), currentBranch: "charlie/dev")
        XCTAssertEqual(prs.count, 2)
        XCTAssertEqual(prs[0].number, 38, "the current branch's PR leads even when another PR was updated more recently")
        XCTAssertTrue(prs[0].isCurrentBranch)
        XCTAssertEqual(prs[0].state, .open)
        XCTAssertEqual(prs[0].reviewState, .approved)
        XCTAssertEqual(prs[0].checkState, .passing)
        XCTAssertEqual(prs[0].additions, 84)
        XCTAssertEqual(prs[0].deletions, 12)
        XCTAssertEqual(prs[0].changedFiles, 3)

        XCTAssertEqual(prs[1].number, 42)
        XCTAssertFalse(prs[1].isCurrentBranch)
        XCTAssertEqual(prs[1].state, .draft)
        XCTAssertEqual(prs[1].reviewState, .reviewRequired)
        XCTAssertEqual(prs[1].checkState, .pending)
    }

    func testSummarizesCheckRollupStates() {
        XCTAssertEqual(PullRequestService.summarizeChecks([]), .none)
        XCTAssertEqual(PullRequestService.summarizeChecks([["conclusion": "SUCCESS"]]), .passing)
        XCTAssertEqual(PullRequestService.summarizeChecks([["conclusion": "SUCCESS"], ["status": "QUEUED"]]), .pending)
        XCTAssertEqual(PullRequestService.summarizeChecks([["conclusion": "SUCCESS"], ["conclusion": "FAILURE"], ["status": "IN_PROGRESS"]]), .failing)
        XCTAssertEqual(PullRequestService.summarizeChecks([["state": "ERROR"]]), .failing)
    }

    func testParsesGitHubRESTFallbackJSON() {
        let json = """
        [
          {
            "number": 51,
            "title": "fix: desktop panel sizing",
            "html_url": "https://github.com/org/repo/pull/51",
            "state": "open",
            "draft": false,
            "head": { "ref": "charlie/dev" },
            "base": { "ref": "main" },
            "user": { "login": "charlie" },
            "updated_at": "2026-12-08T20:00:00Z"
          }
        ]
        """
        let prs = PullRequestService.parseGitHubAPIJSON(Data(json.utf8), currentBranch: "charlie/dev")
        XCTAssertEqual(prs.count, 1)
        XCTAssertEqual(prs[0].number, 51)
        XCTAssertEqual(prs[0].author, "charlie")
        XCTAssertEqual(prs[0].headBranch, "charlie/dev")
        XCTAssertEqual(prs[0].baseBranch, "main")
        XCTAssertTrue(prs[0].isCurrentBranch)
    }

    // MARK: Subagent ordering & Overview actions

    func testOrdersRunningSubagentsAheadOfSettledOnes() {
        let agents = [
            SubagentState(id: "done-1", title: "Done first", status: "completed"),
            SubagentState(id: "run-1", title: "Running first", status: "running"),
            SubagentState(id: "fail-1", title: "Failed", status: "failed"),
            SubagentState(id: "init-1", title: "Starting", status: "initializing"),
        ]
        XCTAssertEqual(OverviewPanelModel.orderedSubagents(agents).map(\.id), ["run-1", "init-1", "done-1", "fail-1"])
    }

    func testOverviewActionsOpenReviewUsageAndTheComposer() {
        let (store, _) = makeStore()
        defer { store.shutdown() }
        XCTAssertEqual(store.sidePanelTab, .files, "the side panel no longer has an Overview tab")
        XCTAssertFalse(store.showInspector)

        let overview = store.features.overview
        overview.openReview()
        XCTAssertTrue(store.showInspector)
        XCTAssertEqual(store.sidePanelTab, .files)
        XCTAssertEqual(store.features.files.scope, .changes)

        overview.openUsage()
        XCTAssertEqual(store.sheet, .usage(.usage))
        XCTAssertEqual(store.features.account.usageTab, .usage)

        let pr = PullRequestInfo(
            number: 38,
            title: "chore: add cloud environment setup",
            url: "https://github.com/CharryLee0426/crok-build/pull/38",
            state: .open,
            headBranch: "chore/agent-environment",
            baseBranch: "main",
            author: "charlie",
            reviewState: .none,
            checkState: .passing,
            additions: 12,
            deletions: 0,
            changedFiles: 1,
            updatedAt: nil,
            isCurrentBranch: false
        )
        overview.askToReviewPullRequest(pr)
        XCTAssertTrue(store.draft.contains("#38"))
        XCTAssertTrue(store.draft.contains("https://github.com/CharryLee0426/crok-build/pull/38"))
    }
}
