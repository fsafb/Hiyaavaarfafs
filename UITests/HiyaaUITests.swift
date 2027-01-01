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

    /// Drags like a finger: down on one spot, along, up.
    private func drag(from: XCUICoordinate, by: CGVector) {
        from.press(forDuration: 0.05, thenDragTo: from.withOffset(by))
        sleep(1)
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

        // ---- the keyboard of the address field ----
        thing("Search or type a link")?.tap()
        sleep(2)
        if app.keyboards.firstMatch.exists {
            let bar = app.toolbars.buttons["Done"].exists, space = app.keyboards.keys["space"].exists || app.keyboards.keys["Leerzeichen"].exists
            result("the address field brings the normal keyboard, without the bar of arrows and Done", !bar && space, "bar above the keyboard: \(bar), space key: \(space)")
            picture("ui-0-keyboard")
        } else {
            print("UIRESULT NOTE the on-screen keyboard does not show in this simulator, so its look could not be checked")
        }
        thing("Cancel")?.tap()
        sleep(1)

        // ---- fingers on the app's own pages: swipe right closes a page, a sheet can be pulled down ----
        thing("Settings")?.tap()
        if thing("Hide cookie banners", wait: 6) != nil {
            drag(from: app.coordinate(withNormalizedOffset: CGVector(dx: 0.12, dy: 0.5)), by: CGVector(dx: 300, dy: 0))
            result("a swipe to the right closes Settings", thing("Hide cookie banners", wait: 1) == nil)
        } else {
            result("a swipe to the right closes Settings", false, "Settings did not open")
        }
        thing("Menu")?.tap()
        if let tile = thing("History", wait: 6) {
            drag(from: tile.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)), by: CGVector(dx: 0, dy: 380))
            let menu = thing("Save as PDF", wait: 1) != nil, history = starts("Nothing here yet", wait: 1) != nil || thing("Clear", wait: 1) != nil
            result("the menu sheet can be pulled down with a finger on it", !menu && !history, "menu still there: \(menu), history opened by mistake: \(history)")
            picture("ui-0-after-pull")
        } else {
            result("the menu sheet can be pulled down with a finger on it", false, "the menu did not open")
        }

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

        // ---- a long press on a picture offers "Save picture", and the picture arrives in the app ----
        // It comes either in iOS's own menu or, where iOS brings none, in Hiyaa's small sheet; the line says which.
        if let shown = thing("Test picture") {
            let where_ = "picture at \(Int(shown.frame.midX)),\(Int(shown.frame.midY)) of \(Int(app.frame.width))x\(Int(app.frame.height))"
            shown.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(forDuration: 1.3)
            let asked = thing("iOS asked for a menu", wait: 1) != nil
            if let save = starts("Save picture", wait: 6) {                // in Hiyaa's sheet the row also reads out its second line
                let own = thing("Open picture in a new tab", wait: 1) != nil
                picture("ui-1b-picture-menu")
                save.tap()
                result("a long press on a website's picture saves it", starts("Saved:", wait: 20) != nil,
                       (own ? "offered by Hiyaa's sheet" : "offered in iOS's menu") + ", iOS asked for its menu: \(asked), " + where_)
                picture("ui-1c-picture-saved")
            } else {
                picture("ui-1b-picture-menu")
                result("a long press on a website's picture saves it", false, "nothing offered \"Save picture\", iOS asked for its menu: \(asked), " + where_)
                app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.06)).tap()      // close whatever menu did come
            }
            sleep(2)
        } else {
            result("a long press on a website's picture saves it", false, "the picture was not found on the page")
        }
        // For the record only: does iOS bring its own menu for a long press on a link here?
        if let link = thing("Tap me", wait: 5) {
            link.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(forDuration: 1.3)
            let asked = thing("iOS asked for a menu", wait: 1) != nil
            let items = app.buttons.matching(NSPredicate(format: "label IN %@", ["Copy", "Copy Link", "Share…", "Open", "Open Link", "Add to Reading List", "Hide Preview"]))
            let shownMenu = items.firstMatch.waitForExistence(timeout: 3)
            picture("ui-1d-link-press")
            result("(note) a long press on a link", true, "iOS menu shown: \(shownMenu), iOS asked the app: \(asked)")
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.06)).tap()
            sleep(1)
            if shownMenu && items.firstMatch.exists { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.06)).tap(); sleep(1) }
            if thing("You tapped it", wait: 2) != nil { thing("Back")?.tap(); _ = thing("Test page", wait: 15) }
        }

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

        // ---- a window that a website opens after a tap (how "Continue with Google" works) ----
        thing("Start page")?.tap()
        sleep(1)
        open("opener.html")
        if let button = thing("Continue with a window", wait: 25) {
            press(button)
            let came = thing("The window", wait: 6) != nil        // it is only up for three seconds; a slow simulator may miss it
            picture("ui-4-window")
            let answer = thing("The window said: hello from the window", wait: 20) != nil
            picture("ui-4-window-back")
            result("a tap on a sign-in button opens its window, the window reports back, and you are on the page again", answer, "window seen on screen: \(came), its answer arrived on the page: \(answer)")
        } else {
            result("a tap on a sign-in button opens its window, the window reports back, and you are on the page again", false, "the test page did not open")
        }

        // ---- the pretend purchase, confirmed by the real Face ID check ----
        thing("Start page")?.tap()
        thing("Premium")?.tap()
        if let get = starts("Get Premium", wait: 10) {
            get.tap()
            if let buy = starts("Buy", wait: 10) {
                sleep(2)                                     // the pay sheet takes its time coming up; a tap has to wait until it stands still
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

        // ---- the black app icon from Settings; iOS itself confirms the change, and the Home Screen shows it ----
        thing("Yay", wait: 2)?.tap()
        if thing("Premium", wait: 5) == nil { app.terminate(); app.launch(); _ = thing("Search or type a link", wait: 40) }
        thing("Settings")?.tap()
        if thing("Hide cookie banners", wait: 8) != nil {
            let middle = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.75))
            for _ in 0..<3 { middle.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2))); sleep(1) }
            if let black = thing("Black icon", wait: 5) {
                press(black)
                let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
                var said = false
                for _ in 0..<10 where !said {
                    for side in [app, springboard] where !said && side.alerts.buttons["OK"].exists { side.alerts.buttons["OK"].tap(); said = true }
                    if !said { sleep(1) }
                }
                sleep(1)
                picture("ui-7-icon-chosen")
                result("choosing the black icon in Settings changes the app icon (iOS confirms it)", said)
                XCUIDevice.shared.press(.home)
                sleep(2)
                if !springboard.icons["Hiyaa"].isHittable { springboard.swipeLeft(); sleep(2) }
                picture("ui-8-home")
            } else {
                result("choosing the black icon in Settings changes the app icon (iOS confirms it)", false, "the icon choice was not found in Settings")
            }
        } else {
            result("choosing the black icon in Settings changes the app icon (iOS confirms it)", false, "Settings did not open")
        }
        XCTAssertEqual(failed, 0, "\(failed) check(s) failed, see the UIRESULT lines")
    }
}
