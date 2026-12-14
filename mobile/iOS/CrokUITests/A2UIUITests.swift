import XCTest

/// End-to-end iOS Simulator UI tests for interactive A2UI cards in Crok iOS (`-CrokDemo YES -CrokDemoA2UI YES`).
/// Captures PNG screenshots when `TEST_RUNNER_CROK_SCREENSHOT_DIR` / `CROK_SCREENSHOT_DIR` is set.
@MainActor
final class A2UIUITests: XCTestCase {
    private func launch(appearance: String) -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = [
            "-CrokDemo", "YES",
            "-CrokDemoA2UI", "YES",
            "-CrokAppearance", appearance,
            "-crok.selectedComputer", "mbp",
            "-crok.sessionTheme", "none",
        ]
        app.launch()
        return app
    }

    private func snap(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = ProcessInfo.processInfo.environment["CROK_SCREENSHOT_DIR"], !dir.isEmpty {
            let url = URL(fileURLWithPath: dir).appendingPathComponent("\(name).png")
            try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? shot.pngRepresentation.write(to: url)
        }
    }

    func testDeployCardDarkAndLiveActionRoundTrip() {
        let app = launch(appearance: "dark")
        app.openSession("Deploy Release (A2UI)", in: "crok-build")

        let heading = app.staticTexts["Select deployment target"]
        XCTAssertTrue(heading.waitForExistence(timeout: 10), "Initial A2UI card heading should appear inline")
        let prodBtn = app.buttons["Production"]
        XCTAssertTrue(prodBtn.waitForExistence(timeout: 5))
        let deployBtn = app.buttons["Deploy"]
        XCTAssertTrue(deployBtn.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 0.4)
        snap("ios-a2ui-1-initial-dark")

        // Real interactive tap on ChoicePicker ("Production") + primary button ("Deploy")!
        prodBtn.tap()
        deployBtn.tap()

        let updatedHeading = app.staticTexts["Deployment Submitted"]
        XCTAssertTrue(updatedHeading.waitForExistence(timeout: 10), "Card must update in place after live A2UI action")
        Thread.sleep(forTimeInterval: 0.4)
        snap("ios-a2ui-2-action-updated-dark")
    }

    func testRichMultiWidgetLightAndValidation() {
        let app = launch(appearance: "light")
        app.openSession("Release Readiness (A2UI)", in: "crok-build")

        let approveBtn = app.buttons["Approve & Ship"]
        XCTAssertTrue(approveBtn.waitForExistence(timeout: 10), "Rich multi-widget A2UI card should appear")
        // Tapping Approve & Ship with invalid email must trigger inline @checks validation error!
        approveBtn.tap()
        let errLabel = app.staticTexts["Enter a valid email address before shipping."]
        XCTAssertTrue(errLabel.waitForExistence(timeout: 5), "Inline @checks validation message must appear")
        Thread.sleep(forTimeInterval: 0.4)
        snap("ios-a2ui-3-rich-validation-light")
    }

    func testRichMultiWidgetDark() {
        let app = launch(appearance: "dark")
        app.openSession("Release Readiness (A2UI)", in: "crok-build")

        let approveBtn = app.buttons["Approve & Ship"]
        XCTAssertTrue(approveBtn.waitForExistence(timeout: 10))
        approveBtn.tap()
        XCTAssertTrue(app.staticTexts["Enter a valid email address before shipping."].waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 0.4)
        snap("ios-a2ui-4-rich-validation-dark")
    }
}
