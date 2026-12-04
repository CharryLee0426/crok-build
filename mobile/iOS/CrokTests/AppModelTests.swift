import Security
import XCTest

@testable import Crok

/// A scripted device-auth service.
final class FakeAuthService: DeviceAuthService, @unchecked Sendable {
    private let lock = NSLock()
    private var polls: [DeviceAuthPoll]
    private(set) var startCalls = 0
    private(set) var logoutTokens: [String] = []
    var startError: RelayError?
    var expiresIn: Double = 600_000
    /// Runs while the relay handles a logout, before the call returns.
    var onLogout: (@Sendable () async -> Void)?

    init(polls: [DeviceAuthPoll] = []) {
        self.polls = polls
    }

    func start(kind: DeviceKind, name: String, platform: String, client: String) async throws -> DeviceAuthStart {
        lock.withLock { startCalls += 1 }
        if let startError { throw startError }
        return DeviceAuthStart(
            deviceCode: "crd_secret", userCode: "BCDF-GHJK", verificationUrl: "http://web/link",
            verificationUrlComplete: "http://web/link?code=BCDF-GHJK", expiresAt: Date().milliseconds + expiresIn,
            interval: 3600)
    }

    func poll(deviceCode: String) async throws -> DeviceAuthPoll {
        lock.withLock { polls.isEmpty ? .pending : polls.removeFirst() }
    }

    func logout(refreshToken: String) async throws {
        lock.withLock { logoutTokens.append(refreshToken) }
        await onLogout?()
    }
}

@MainActor
final class TestEnvironment: AppEnvironment {
    let isDemo = true
    let store = AuthStore(secure: MemorySecureStore())
    let drafts: DraftStore
    let sessionCache: SessionListCache? = nil
    var relayURL = "http://relay.test"
    let opensBrowserAutomatically = true
    let auth: FakeAuthService
    /// Its own folders, so a sign-out here leaves the app's attachment store alone.
    let attachmentStore: AttachmentStore
    /// The relay each sign-in call went to.
    private(set) var authServers: [String] = []
    /// What each backend made here calls when the relay says `REVOKED`, in the order they were made.
    private(set) var revokedHandlers: [@Sendable () -> Void] = []

    init(auth: FakeAuthService) {
        self.auth = auth
        let defaults = UserDefaults(suiteName: "crok.tests.\(UUID().uuidString)")!
        drafts = DraftStore(defaults: defaults)
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("crok.tests.\(UUID().uuidString)", isDirectory: true)
        attachmentStore = AttachmentStore(
            folder: folder.appendingPathComponent("files", isDirectory: true),
            copies: folder.appendingPathComponent("copies", isDirectory: true))
    }

    func authService(serverURL: String) -> any DeviceAuthService {
        authServers.append(serverURL)
        return auth
    }

    func makeBackend(serverURL: String, credentials: StoredCredentials, initialToken: DeviceAccessToken?,
                     onRevoked: @escaping @Sendable () -> Void) -> any RelayBackend
    {
        revokedHandlers.append(onRevoked)
        return DemoRelay()
    }
}

@MainActor
final class AppModelTests: XCTestCase {
    var defaults: UserDefaults!

    override func setUp() async throws {
        defaults = UserDefaults(suiteName: "crok.appmodel.\(UUID().uuidString)")
    }

    func makeModel(_ environment: TestEnvironment, now: @escaping () -> Date = Date.init) -> AppModel {
        AppModel(environment: environment, defaults: defaults, now: now, defaultDeviceName: "Test iPhone", platform: "iOS 26.0", client: "Crok iOS test")
    }

    static let approval = DeviceApproval(
        deviceId: "dev1", refreshToken: "crr_refresh", accessToken: "a.b.c",
        accessTokenExpiresAt: Date().milliseconds + 3_600_000, user: AccountUser(name: "Ada", email: "ada@example.com", imageUrl: nil))

    func testStartsAtWelcomeWithNothingStored() {
        let model = makeModel(TestEnvironment(auth: FakeAuthService()))
        model.restore()
        XCTAssertEqual(model.phase, .welcome)
    }

    func testStartingPersistsThePendingSignInAndARelaunchResumesWaiting() async {
        let environment = TestEnvironment(auth: FakeAuthService())
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        XCTAssertEqual(model.phase, .waiting)
        XCTAssertEqual(model.pending?.userCode, "BCDF-GHJK")
        XCTAssertEqual(environment.store.pending?.deviceCode, "crd_secret")
        XCTAssertEqual(environment.store.pending?.deviceName, "Test iPhone")
        XCTAssertEqual(model.browserRequest?.url.absoluteString, "http://web/link?code=BCDF-GHJK&app=1")
        let first = model.browserRequest?.id
        model.openBrowserAgain()
        XCTAssertNotEqual(model.browserRequest?.id, first, "Open again is a new request for the same link")

        // The app is killed and launched again.
        let relaunched = makeModel(environment)
        relaunched.restore()
        XCTAssertEqual(relaunched.phase, .waiting)
        XCTAssertEqual(relaunched.pending, model.pending)
        XCTAssertNil(relaunched.browserRequest, "a resumed sign-in does not reopen the browser by itself")
        model.cancelSignIn()
    }

    func testApprovalStoresCredentialsAndSignsIn() async {
        let environment = TestEnvironment(auth: FakeAuthService(polls: [.pending, .approved(Self.approval)]))
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        let keepPolling = await model.pollOnce()
        XCTAssertTrue(keepPolling)
        XCTAssertEqual(model.phase, .waiting)
        let stillPolling = await model.pollOnce()
        XCTAssertFalse(stillPolling)
        XCTAssertEqual(model.phase, .signedIn)
        XCTAssertNotNil(model.engine)
        XCTAssertEqual(environment.store.credentials?.refreshToken, "crr_refresh")
        XCTAssertEqual(environment.store.credentials?.deviceId, "dev1")
        XCTAssertEqual(environment.store.credentials?.user.name, "Ada")
        XCTAssertNil(environment.store.pending, "the device code is gone once used")

        let relaunched = makeModel(environment)
        relaunched.restore()
        XCTAssertEqual(relaunched.phase, .signedIn)
        await relaunched.signOutLocally(notice: nil)
        await model.engine?.shutdown()
    }

    func testDeniedGoesBackToWelcomeWithANotice() async {
        let environment = TestEnvironment(auth: FakeAuthService(polls: [.denied]))
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        await model.pollOnce()
        XCTAssertEqual(model.phase, .welcome)
        XCTAssertNotNil(model.notice)
        XCTAssertNil(environment.store.pending)
        XCTAssertNil(environment.store.credentials)
    }

    func testExpiredCodeFromTheRelayEndsTheSignIn() async {
        let environment = TestEnvironment(auth: FakeAuthService(polls: [.expired]))
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        await model.pollOnce()
        XCTAssertEqual(model.phase, .welcome)
        XCTAssertNil(environment.store.pending)
    }

    func testAPendingSignInThatExpiredWhileTheAppWasKilled() async {
        let environment = TestEnvironment(auth: FakeAuthService())
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        model.cancelSignIn()
        XCTAssertNil(environment.store.pending, "Cancel forgets the pending sign-in")

        await model.startSignIn()
        let later = makeModel(environment, now: { Date().addingTimeInterval(11 * 60) })
        later.restore()
        XCTAssertEqual(later.phase, .welcome)
        XCTAssertNotNil(later.notice)
        XCTAssertNil(environment.store.pending)
        model.cancelSignIn()
    }

    func testAStartErrorStaysOnWelcome() async {
        let auth = FakeAuthService()
        auth.startError = RelayError(.network, "Can't reach the relay.")
        let model = makeModel(TestEnvironment(auth: auth))
        model.restore()
        await model.startSignIn()
        XCTAssertEqual(model.phase, .welcome)
        XCTAssertEqual(model.notice, "Can't reach the relay.")
    }

    /// Nobody types a server: sign-in goes to the relay built into the app, and an address typed into an earlier build
    /// is forgotten.
    func testSignInUsesTheBuiltInRelayWithoutAServerField() async {
        defaults.set("https://typed-by-hand.convex.cloud", forKey: AppModel.legacyServerKey)
        let environment = TestEnvironment(auth: FakeAuthService(polls: [.approved(Self.approval)]))
        let model = makeModel(environment)
        XCTAssertNil(defaults.string(forKey: AppModel.legacyServerKey), "the old Server field's value is dropped")
        model.restore()
        XCTAssertEqual(model.serverURL, "http://relay.test")
        await model.startSignIn()
        XCTAssertEqual(environment.auth.startCalls, 1)
        XCTAssertEqual(model.pending?.serverURL, "http://relay.test")
        await model.pollOnce()
        XCTAssertEqual(model.phase, .signedIn)
        XCTAssertEqual(environment.store.credentials?.serverURL, "http://relay.test")
        XCTAssertEqual(Set(environment.authServers), ["http://relay.test"])
        await model.signOutLocally(notice: nil)
    }

    func testABuildWithoutARelayCannotStartASignIn() async {
        let environment = TestEnvironment(auth: FakeAuthService())
        environment.relayURL = ""
        let model = makeModel(environment)
        model.restore()
        XCTAssertNil(model.serverURL)
        await model.startSignIn()
        XCTAssertEqual(environment.auth.startCalls, 0)
        XCTAssertEqual(model.phase, .welcome)
        XCTAssertNotNil(model.notice)
    }

    /// The built-in relay comes from Config/Debug.xcconfig or Config/Release.xcconfig through the Info.plist (with the
    /// `$()` trick for `//`).
    func testTheAppHasARelayBuiltIn() {
        let url = AppInfo.bundledRelayURL
        XCTAssertNotNil(ServerURL.normalize(url), url)
        XCTAssertTrue(url.hasPrefix("https://") || url.hasPrefix("http://"), url)
        XCTAssertFalse(url.contains("$("), url)
    }

    /// A developer points a build at another relay with `-CrokServer` or `CROK_RELAY_URL`; nothing in the app's UI.
    func testADeveloperOverrideOfTheRelay() {
        let suite = "crok.launch.\(UUID().uuidString)"
        let launchDefaults = UserDefaults(suiteName: suite)!
        XCTAssertNil(LaunchOptions.current(launchDefaults, environment: [:]).server)
        XCTAssertEqual(
            LaunchOptions.current(launchDefaults, environment: ["CROK_RELAY_URL": " http://127.0.0.1:3210 "]).server,
            "http://127.0.0.1:3210")
        launchDefaults.set("http://192.168.1.20:3210", forKey: "CrokServer")
        XCTAssertEqual(
            LaunchOptions.current(launchDefaults, environment: ["CROK_RELAY_URL": "http://127.0.0.1:3210"]).server,
            "http://192.168.1.20:3210", "the launch argument wins")
        launchDefaults.removePersistentDomain(forName: suite)

        XCTAssertEqual(LiveEnvironment(relayOverride: "http://127.0.0.1:3210/").relayURL, "http://127.0.0.1:3210")
        XCTAssertEqual(LiveEnvironment(relayOverride: nil).relayURL, AppInfo.bundledRelayURL)
        XCTAssertEqual(LiveEnvironment(relayOverride: "not a url").relayURL, AppInfo.bundledRelayURL)
    }

    func testSignOutUnlinksAndWipesEverything() async throws {
        let environment = TestEnvironment(auth: FakeAuthService(polls: [.approved(Self.approval)]))
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        await model.pollOnce()
        environment.drafts.setDraft("half a prompt", for: "s1")
        let attachments = environment.attachmentStore
        attachments.store(Data("a photo".utf8), key: "kg1")
        let copy = try XCTUnwrap(attachments.namedCopy(key: "kg1", name: "photo.jpg"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: copy.path))
        // A session screen with a draft is still open when the account goes; it is taken down after the sign-out.
        let screen = SessionViewModel(sessionDocId: "s2", engine: try XCTUnwrap(model.engine))
        screen.draft = "another half"

        await model.signOut()
        screen.tearDown()
        XCTAssertEqual(model.phase, .welcome)
        XCTAssertNil(model.engine)
        XCTAssertNil(model.notice)
        XCTAssertNil(environment.store.credentials)
        XCTAssertEqual(environment.auth.logoutTokens, ["crr_refresh"])
        XCTAssertEqual(environment.drafts.draft(for: "s1"), "", "drafts belong to the account")
        XCTAssertEqual(environment.drafts.draft(for: "s2"), "", "a screen on its way out does not save its draft again")
        XCTAssertFalse(attachments.hasData("kg1"), "photos and files belong to the account")
        XCTAssertNil(attachments.cachedData("kg1"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: copy.path), "and so do the copies made to open them")
    }

    /// The relay answers this phone's own logout with `REVOKED` on everything it still has open. That is the person's
    /// own sign-out, not one "from another device".
    func testSigningOutHereIsNotASignOutFromAnotherDevice() async throws {
        let auth = FakeAuthService(polls: [.approved(Self.approval)])
        let environment = TestEnvironment(auth: auth)
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        await model.pollOnce()
        let engine = try XCTUnwrap(model.engine)
        auth.onLogout = {
            // The device is unlinked: an open query hears `REVOKED` before the logout call returns.
            await engine.handleRevoked()
            try? await Task.sleep(for: .milliseconds(100))
        }
        await model.signOut()
        XCTAssertEqual(model.phase, .welcome)
        XCTAssertNil(model.engine)
        XCTAssertNil(model.notice, "nothing to explain: the person signed out here")
        XCTAssertNil(environment.store.credentials)
        XCTAssertEqual(auth.logoutTokens, ["crr_refresh"])
    }

    /// A backend that outlives its account (a `REVOKED` on its way when the person signed out and in again) reports
    /// to its own engine, not to the one signed in now.
    func testALateRevocationOfTheLastSignInKeepsTheNewOne() async throws {
        let environment = TestEnvironment(auth: FakeAuthService(polls: [.approved(Self.approval), .approved(Self.approval)]))
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        await model.pollOnce()
        await model.signOutLocally(notice: nil)
        await model.startSignIn()
        await model.pollOnce()
        XCTAssertEqual(model.phase, .signedIn)
        XCTAssertEqual(environment.revokedHandlers.count, 2)

        environment.revokedHandlers[0]()
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(model.phase, .signedIn)
        XCTAssertNil(model.notice)
        XCTAssertNotNil(environment.store.credentials)

        // Its own backend's still signs it out.
        environment.revokedHandlers[1]()
        for _ in 0..<50 where model.phase != .welcome { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertEqual(model.phase, .welcome)
        XCTAssertNotNil(model.notice)
    }

    func testRevokedElsewhereSignsOutLocally() async throws {
        let environment = TestEnvironment(auth: FakeAuthService(polls: [.approved(Self.approval)]))
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        await model.pollOnce()
        let engine = try XCTUnwrap(model.engine)
        engine.handleRevoked()
        for _ in 0..<50 where model.phase != .welcome { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertEqual(model.phase, .welcome)
        XCTAssertNil(environment.store.credentials)
        XCTAssertNotNil(model.notice)
        XCTAssertTrue(environment.auth.logoutTokens.isEmpty, "a revoked device has nothing to unlink")
    }

    /// A Release build (production relay) installed over a Debug one (dev relay), or the other way round: the saved
    /// sign-in belongs to the other relay, so it is forgotten instead of kept.
    func testASignInFromAnotherRelayIsForgottenAtLaunch() async {
        let environment = TestEnvironment(auth: FakeAuthService(polls: [.approved(Self.approval)]))
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        await model.pollOnce()
        XCTAssertEqual(environment.store.credentials?.serverURL, "http://relay.test")
        environment.drafts.setDraft("half a prompt", for: "s1")
        await model.engine?.shutdown()

        environment.relayURL = "https://tacit-finch-29.convex.cloud"
        let relaunched = makeModel(environment)
        relaunched.restore()
        XCTAssertEqual(relaunched.phase, .welcome)
        XCTAssertNil(relaunched.engine)
        XCTAssertEqual(relaunched.notice, "This build uses a different relay. Sign in again.")
        XCTAssertNil(environment.store.credentials)
        XCTAssertEqual(environment.drafts.draft(for: "s1"), "", "drafts belong to the account")
        XCTAssertTrue(environment.auth.logoutTokens.isEmpty, "nothing is sent to either relay")
    }

    func testASignInFromTheSameRelayStaysSignedIn() async {
        let environment = TestEnvironment(auth: FakeAuthService())
        environment.store.credentials = StoredCredentials(
            serverURL: "http://relay.test/", deviceId: "dev1", refreshToken: "crr_refresh",
            user: AccountUser(name: "Ada", email: nil, imageUrl: nil), deviceName: "Test iPhone", signedInAt: 1)
        let model = makeModel(environment)
        model.restore()
        XCTAssertEqual(model.phase, .signedIn, "the address is compared normalized")
        XCTAssertNil(model.notice)
        XCTAssertNotNil(environment.store.credentials)
        await model.signOutLocally(notice: nil)
    }

    func testAPendingSignInFromAnotherRelayIsDropped() async {
        let environment = TestEnvironment(auth: FakeAuthService())
        let model = makeModel(environment)
        model.restore()
        await model.startSignIn()
        XCTAssertEqual(environment.store.pending?.serverURL, "http://relay.test")

        environment.relayURL = "https://limitless-badger-727.convex.cloud"
        let relaunched = makeModel(environment)
        relaunched.restore()
        XCTAssertEqual(relaunched.phase, .welcome)
        XCTAssertNil(relaunched.pending)
        XCTAssertNil(environment.store.pending)
        XCTAssertEqual(relaunched.notice, "This build uses a different relay. Sign in again.")
        model.cancelSignIn()
    }
}

final class LocalStoreTests: XCTestCase {
    func testDraftsArePerSessionAndEmptyOnesAreDropped() {
        let defaults = UserDefaults(suiteName: "crok.drafts.\(UUID().uuidString)")!
        let drafts = DraftStore(defaults: defaults)
        drafts.setDraft("one", for: "a")
        drafts.setDraft("two", for: "b")
        XCTAssertEqual(drafts.draft(for: "a"), "one")
        drafts.setDraft("   ", for: "a")
        XCTAssertEqual(drafts.draft(for: "a"), "")
        XCTAssertEqual(drafts.draft(for: "b"), "two")
    }

    func testSessionListCacheRoundTripsForTheSameDeviceOnly() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let cache = SessionListCache(directory: directory)
        let row = SessionRow(
            id: "s1", sessionId: "x", title: "T", cwd: "/a/b", model: nil, status: .idle, online: true, app: .tui,
            deviceId: "d", deviceName: "Mac", deviceOnline: true, preview: nil, previewKind: nil, lastActivityAt: 1,
            pinned: false, archived: false, unread: 0, plan: nil, projectKey: "d:/a", projectPath: "/a", projectName: "a",
            historyState: .notFetched)
        let group = ProjectGroup(
            key: "d:/a", deviceId: "d", deviceName: "Mac", deviceOnline: true, path: "/a", name: "a", placed: true,
            lastActivityAt: 1, sessions: [row])
        cache.save(deviceId: "phone1", groups: [group], computers: [])
        XCTAssertEqual(cache.load(deviceId: "phone1")?.groups, [group])
        XCTAssertNil(cache.load(deviceId: "phone2"), "another account's cache is never shown")
        cache.clear()
        XCTAssertNil(cache.load(deviceId: "phone1"))
    }

    func testAFlatListCacheFromAnEarlierBuildIsIgnored() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try Data(#"{"version":1,"deviceId":"phone1","savedAt":1,"sessions":[],"computers":[]}"#.utf8)
            .write(to: directory.appendingPathComponent("sessions.json"))
        XCTAssertNil(SessionListCache(directory: directory).load(deviceId: "phone1"))
    }

    func testAuthStoreKeepsBothRecordsAndWipes() {
        let store = AuthStore(secure: MemorySecureStore())
        store.pending = PendingSignIn(
            serverURL: "s", deviceName: "n", deviceCode: "c", userCode: "BCDF-GHJK", verificationURL: nil, expiresAt: 1,
            interval: 2)
        store.credentials = StoredCredentials(
            serverURL: "s", deviceId: "d", refreshToken: "r", user: AccountUser(), deviceName: "n", signedInAt: 0)
        XCTAssertEqual(store.pending?.userCode, "BCDF-GHJK")
        XCTAssertEqual(store.credentials?.refreshToken, "r")
        store.wipe()
        XCTAssertNil(store.pending)
        XCTAssertNil(store.credentials)
    }

    /// A Keychain in memory whose `SecItemAdd` can be made to fail.
    private final class FakeKeychain: @unchecked Sendable {
        private let lock = NSLock()
        private var stored: [String: Data] = [:]
        private var addStatus = errSecSuccess
        private var added = 0

        var adds: Int { lock.withLock { added } }

        func failAdds(with status: OSStatus) {
            lock.withLock { addStatus = status }
        }

        private static func account(_ query: CFDictionary) -> String {
            (query as NSDictionary)[kSecAttrAccount as String] as? String ?? ""
        }

        private static func value(_ attributes: CFDictionary) -> Data? {
            (attributes as NSDictionary)[kSecValueData as String] as? Data
        }

        var items: KeychainItems {
            KeychainItems(
                copy: { query, out in
                    guard let data = self.lock.withLock({ self.stored[Self.account(query)] }) else {
                        return errSecItemNotFound
                    }
                    out?.pointee = data as NSData
                    return errSecSuccess
                },
                add: { query, _ in
                    self.lock.withLock {
                        self.added += 1
                        guard self.addStatus == errSecSuccess else { return self.addStatus }
                        guard self.stored[Self.account(query)] == nil else { return errSecDuplicateItem }
                        self.stored[Self.account(query)] = Self.value(query)
                        return errSecSuccess
                    }
                },
                update: { query, attributes in
                    self.lock.withLock {
                        guard self.stored[Self.account(query)] != nil else { return errSecItemNotFound }
                        self.stored[Self.account(query)] = Self.value(attributes)
                        return errSecSuccess
                    }
                },
                delete: { query in
                    self.lock.withLock {
                        self.stored.removeValue(forKey: Self.account(query)) == nil ? errSecItemNotFound : errSecSuccess
                    }
                })
        }
    }

    /// Saving over a record replaces it in place. Deleting it first and adding it again lost the record (the sign-in)
    /// whenever the add failed.
    func testAKeychainRecordIsReplacedInPlace() {
        let keychain = FakeKeychain()
        let store = KeychainStore(service: "crok.tests", items: keychain.items)
        store.set(Data("old".utf8), for: "credentials")
        XCTAssertEqual(store.data(for: "credentials"), Data("old".utf8))
        XCTAssertEqual(keychain.adds, 1, "added, since there was none")

        keychain.failAdds(with: errSecInteractionNotAllowed)
        store.set(Data("new".utf8), for: "credentials")
        XCTAssertEqual(store.data(for: "credentials"), Data("new".utf8), "replaced without deleting and adding")
        XCTAssertEqual(keychain.adds, 1)

        XCTAssertEqual(
            store.write(Data("code".utf8), for: "pending-sign-in"), errSecInteractionNotAllowed, "a failure is reported")
        XCTAssertNil(store.data(for: "pending-sign-in"))
        XCTAssertEqual(store.data(for: "credentials"), Data("new".utf8))

        store.set(nil, for: "credentials")
        XCTAssertNil(store.data(for: "credentials"))
        XCTAssertEqual(store.write(nil, for: "credentials"), errSecSuccess, "nothing to delete is not a failure")
    }
}
