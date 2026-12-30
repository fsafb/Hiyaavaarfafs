import XCTest

/// Things only real fingers can prove: that taps and scrolling reach a website through the app's own see-through layer,
/// that typing works, and that the pretend purchase goes through the iPhone's real Face ID check (the simulator plays the face).
/// Every check prints a line starting with UIRESULT; the build collects those.
final class HiyaaUITests: XCTestCase {
    private let app = XCUIApplication()
    private let site = "localhost:8777/"
    private var failed = 0

    override func setUp() {
        continueAfterFailure = true
    }

    private func result(_ name: String, _ pass: Bool, _ extra: String = "") {
        if !pass { failed += 1 }
        print("UIRESULT " + (pass ? "PASS " : "FAIL ") + name + (extra.isEmpty ? "" : " — " + extra))
    }

    private func picture(_ name: String) {
        guard let folder = ProcessInfo.processInfo.environment["HIYAA_SHOTS"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: folder).appendingPathComponent(name + ".png"))
    }

    /// The first thing on screen with this label, whatever kind of element the web view made of it.
    private func thing(_ label: String, wait: TimeInterval = 8) -> XCUIElement? {
        let found = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
        return found.waitForExistence(timeout: wait) ? found : nil
    }

    private func starts(_ prefix: String, wait: TimeInterval = 8) -> XCUIElement? {
        let found = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
        return found.waitForExistence(timeout: wait) ? found : nil
    }

    private func open(_ page: String) {
        thing("Search or type a link")?.tap()
        sleep(1)
        app.typeText(site + page + "\n")
    }

    /// Website things are tapped by position: that is exactly what a finger does, whatever lies on top.
    private func press(_ element: XCUIElement) {
        element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }

    /// The simulator's "a matching face is in front of the camera" (the build switches Face ID on for the simulator beforehand).
    private func showFace() {
        let name = CFNotificationName("com.apple.BiometricKit_Sim.pearl.match" as CFString)
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), name, nil, nil, true)
    }

    func testFingers() {
        app.launchArguments = ["-uitest", "-screen", "ui"]
        app.launch()
        result("the start page is up", thing("Search or type a link", wait: 40) != nil)

        // ---- a website under the app's own layer ----
        open("page.html")
        result("typing an address opens the website, and it shows through", thing("Test page", wait: 25) != nil)
        picture("ui-1-website")
        if let link = thing("Tap me") {
            press(link)
            result("a tap reaches the website", thing("You tapped it", wait: 15) != nil)
        } else {
            result("a tap reaches the website", false, "the link was not found")
        }
        thing("Back")?.tap()
        result("the app's own Back button works over the website", thing("Test page", wait: 15) != nil)

        let field = app.textFields.matching(NSPredicate(format: "placeholderValue == %@ OR label == %@", "type here", "type here")).firstMatch
        if field.waitForExistence(timeout: 8) {
            press(field)
            sleep(1)
            app.typeText("hello")
            // A busy simulator shows typed letters with a delay. Read the field for a few seconds:
            // letters that arrive late are fine, letters that never arrive are a failure.
            var seen: [String] = []
            for _ in 0..<10 {
                let now = (field.value as? String) ?? ""
                if seen.last != now { seen.append(now) }
                if now == "hello" { break }
                sleep(1)
            }
            picture("ui-2-typing")
            result("typing into a field on the website works", seen.last == "hello", "read back: " + seen.joined(separator: " > "))
            app.typeText("\n")                               // the test page puts the keyboard away on Return
            sleep(1)
        } else {
            result("typing into a field on the website works", false, "the field was not found")
        }

        // ---- scrolling shrinks the bar, a tap brings it back ----
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)))
        sleep(2)
        picture("ui-3-scrolled")
        let small = thing("Show the bar", wait: 3)
        let tabs = thing("Tabs", wait: 1)
        result("scrolling down the website shrinks the bar", small?.isHittable == true && tabs?.isHittable != true,
               "small bar hittable: \(String(describing: small?.isHittable)), Tabs button hittable: \(String(describing: tabs?.isHittable))")
        small?.tap()
        sleep(1)
        result("a tap on the small bar brings it back", thing("Tabs", wait: 3)?.isHittable == true)
        picture("ui-4-bar-back")

        // ---- the pretend purchase, confirmed by the real Face ID check ----
        thing("Start page")?.tap()
        thing("Premium")?.tap()
        if let get = starts("Get Premium", wait: 10) {
            get.tap()
            if let buy = starts("Buy", wait: 10) {
                picture("ui-5-pay")
                buy.tap()
                let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
                var done = false
                for _ in 0..<12 where !done {
                    for label in ["OK", "Allow"] where springboard.buttons[label].exists { springboard.buttons[label].tap() }   // "may Hiyaa use Face ID?"
                    sleep(1)
                    showFace()
                    done = thing("You're Premium!", wait: 2) != nil
                }
                result("buying with Face ID unlocks Premium", done)
                picture("ui-6-premium")
                thing("Yay")?.tap()
            } else {
                result("buying with Face ID unlocks Premium", false, "the pay sheet did not come up")
            }
        } else {
            result("buying with Face ID unlocks Premium", false, "the Premium page did not open")
        }
        XCTAssertEqual(failed, 0, "\(failed) check(s) failed, see the UIRESULT lines")
    }
}
