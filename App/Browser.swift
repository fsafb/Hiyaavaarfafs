import UIKit
import WebKit

/// One open website tab.
final class Tab {
    let id: String
    var url: URL?                       // the page it is on (kept for bringing the tab back later)
    var title: String
    let isPrivate: Bool
    var atHome: Bool                    // showing Hiyaa's start page instead of a website
    var webView: WKWebView?             // nil while the tab is asleep
    var saved: Any?                     // the back/forward list of a sleeping tab
    var lastUsed = Date()
    var videos: [[String: Any]] = []    // videos found on the page
    var touched: [String: Any] = [:]    // the picture under the finger, as the page reported it (empty: none)
    var desktop = false
    var failed: String?                 // why the page did not load
    weak var opener: Tab?               // the tab whose page opened this one as a window (a sign-in, for example)
    var vetted = true                   // false while a window that opened empty has not yet shown where it goes
    var held = false                    // opened in the background: nothing plays until it is looked at
    var watch: [NSKeyValueObservation] = []

    init(id: String = UUID().uuidString.lowercased(), url: URL?, title: String = "", isPrivate: Bool = false) {
        self.id = id
        self.url = url
        self.title = title
        self.isPrivate = isPrivate
        self.atHome = url == nil
    }

    var host: String {
        let h = url?.host ?? ""
        return h.hasPrefix("www.") ? String(h.dropFirst(4)) : h
    }
}

/// The website side of Hiyaa: tabs, their web views, history, and what the pages may do.
/// The bars and menus are drawn by the app's own pages (the "shell") on top; this class is told what to do through commands.
final class Browser: NSObject, WKNavigationDelegate, WKUIDelegate, UIScrollViewDelegate, WKScriptMessageHandler {
    private unowned let host: WebViewController
    private var menuAsked = Date.distantPast                 // when iOS last asked for the menu of a long press
    private let container: UIView
    private var tabs: [Tab] = []
    private var active: Tab?
    private var closed: [[String: String]] = []          // recently closed, newest first
    private var history: [[String: Any]] = []            // newest first
    private var privateStore: WKWebsiteDataStore?
    private var top: CGFloat = 0, bottom: CGFloat = 0, bar: CGFloat = 0
    private var scrolledDown = false, lastY: CGFloat = 0
    private var barMoved = Date.distantPast               // when the bar last changed its size (the page is resized with it)
    private var announcing = false
    private let tabsFile: URL, historyFile: URL
    private let disk = DispatchQueue(label: "hiyaa.browser.disk")
    let blocker = Blocker()

    init(host: WebViewController, container: UIView) {
        self.host = host
        self.container = container
        let base = VideoStore.shared.baseDir
        tabsFile = base.appendingPathComponent("tabs.json")
        historyFile = base.appendingPathComponent("history.json")
        super.init()
        if let data = try? Data(contentsOf: historyFile), let list = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] {
            history = list
        }
        if setting("restore", "on") == "on", let data = try? Data(contentsOf: tabsFile),
           let saved = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let list = saved["tabs"] as? [[String: String]] {
            for entry in list {
                let url = URL(string: entry["url"] ?? "")
                tabs.append(Tab(id: entry["id"] ?? UUID().uuidString.lowercased(), url: url, title: entry["title"] ?? ""))
            }
            active = tabs.first { $0.id == saved["active"] as? String }
            closed = saved["closed"] as? [[String: String]] ?? []
        }
        if tabs.isEmpty { tabs.append(Tab(url: nil)) }
        if active == nil { active = tabs.first }
        active?.atHome = true                              // a fresh start always opens on the start page; the page is one tap on Back away
        blocker.onReady = { [weak self] in self?.applyRules() }
        blocker.load()
        NotificationCenter.default.addObserver(forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main) { [weak self] _ in
            self?.rest(keep: 0)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) {      // the icons of the three search engines, for the button in the address pill
            for site in ["google.com", "duckduckgo.com", "yandex.com"] {
                if let page = URL(string: "https://" + site + "/") { Icons.shared.fetch(host: site, from: Icons.usual(page)) }
            }
        }
    }

    // MARK: settings (the pages keep them in AppState)

    private func setting(_ key: String, _ fallback: String) -> String {
        AppState.shared.get(key) as? String ?? fallback
    }

    private func adsOff(_ host: String) -> Bool {
        (AppState.shared.get("adsOff") as? [String] ?? []).contains(host)
    }

    private func applyRules(_ only: Tab? = nil) {
        for t in tabs where only == nil || t === only {
            guard let wv = t.webView else { continue }
            blocker.apply(to: wv.configuration.userContentController,
                          ads: setting("adblock", "on") == "on" && !adsOff(t.host), cookies: setting("cookies", "on") == "on")
        }
    }

    // MARK: commands from the shell. Returns false when the command is not one of the browser's.

    func handle(_ cmd: String, _ args: [String: Any], reply: @escaping (Any) -> Void) -> Bool {
        let ok: [String: Any] = ["ok": true]
        switch cmd {
        case "chrome":                                       // how much room the shell's bars take, and whether the website can be touched
            let before = bar
            top = CGFloat(args["top"] as? Double ?? 0)
            bottom = CGFloat(args["mini"] as? Double ?? 0)
            bar = CGFloat(args["bar"] as? Double ?? 0)
            let solids = (args["solid"] as? [[String: Double]] ?? []).map { CGRect(x: $0["x"] ?? 0, y: $0["y"] ?? 0, width: $0["w"] ?? 0, height: $0["h"] ?? 0) }
            host.setHole(args["pass"] as? Bool == true ? CGRect(x: 0, y: top, width: container.bounds.width, height: max(0, container.bounds.height - top - bar)) : nil,
                         solids: solids)
            if bar != before { barMoved = Date() }
            layout(animated: bar != before && before > 0)
            if args["quiet"] as? Bool == true { active?.webView?.pauseAllMediaPlayback(completionHandler: nil) }   // the videos list or the player is up
            reply(ok)
        case "tabState":
            reply(active.map(stateOf) ?? [:])
        case "go":
            go(args["text"] as? String ?? "")
            reply(ok)
        case "nav":
            nav(args["a"] as? String ?? "")
            reply(ok)
        case "tabs":                                         // "home": the pages say the start page is what they show right now
            snapshot(active, startPageShown: args["home"] as? Bool == true) { [weak self] in reply(self?.tabList() ?? []) }
        case "tabOpen":
            let url = resolve(args["url"] as? String ?? "")
            if args["background"] as? Bool == true, let url = url {      // loads behind the current tab and stays silent until it is looked at
                let t = Tab(url: url)
                t.atHome = false
                t.held = true
                if let i = tabs.firstIndex(where: { $0 === active }) { tabs.insert(t, at: i + 1) } else { tabs.append(t) }
                let wv = wake(t)
                wv.setAllMediaPlaybackSuspended(true, completionHandler: nil)
                wv.load(URLRequest(url: url))
                save()
                announce()
                reply(["id": t.id])
                break
            }
            let t = open(url, isPrivate: args["private"] as? Bool == true)
            reply(["id": t.id])
        case "tabSelect":
            if let t = tabs.first(where: { $0.id == args["id"] as? String }) { select(t) }
            reply(ok)
        case "tabClose":
            if let t = tabs.first(where: { $0.id == args["id"] as? String }) { close(t) }
            reply(tabList())
        case "tabsCloseAll":
            let isPrivate = args["private"] as? Bool == true
            let going = tabs.filter { $0.isPrivate == isPrivate }
            going.forEach { close($0, quiet: true) }
            ensureTab()
            save()
            announce()
            reply(["closed": going.filter { $0.url != nil }.count])
        case "closedList":
            reply(closed)
        case "closedOpen":                                   // "count" reopens the newest ones (undo of Close all), "index" one of them
            if let n = args["count"] as? Int {
                for _ in 0..<min(n, closed.count) { reopen(0) }
            } else {
                reopen(args["index"] as? Int ?? 0)
            }
            reply(ok)
        case "page":
            page(args["a"] as? String ?? "")
            reply(ok)
        case "history":
            let q = (args["q"] as? String ?? "").lowercased()
            let hits = q.isEmpty ? history : history.filter { (($0["title"] as? String ?? "") + " " + ($0["url"] as? String ?? "")).lowercased().contains(q) }
            reply(Array(hits.prefix(args["limit"] as? Int ?? 300)))
        case "historyDelete":                                // one entry, told apart by its address and its time
            let url = args["url"] as? String ?? "", time = args["time"] as? Double ?? 0
            history.removeAll { $0["url"] as? String == url && abs(($0["time"] as? Double ?? 0) - time) < 0.001 }
            saveHistory()
            reply(ok)
        case "shareLink":
            if let url = URL(string: args["url"] as? String ?? ""), ["http", "https"].contains((url.scheme ?? "").lowercased()) {
                let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = host.view
                host.present(sheet, animated: true)
            }
            reply(ok)
        case "icon":                                         // for the automatic tests: is the icon of this site there?
            reply(["has": Icons.shared.has(args["host"] as? String ?? "")])
        case "historyClear":
            history = []
            closed = []
            saveHistory()
            save()
            reply(ok)
        case "siteDataClear":
            let store = WKWebsiteDataStore.default()
            store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { reply(ok) }
        case "rulesChanged":                                 // a blocking switch was flipped
            applyRules()
            active?.webView?.reload()
            reply(ok)
        case "pageProbe":                                    // only for the automatic tests: ask the page in the current tab something
            guard CommandLine.arguments.contains("-uitest"), let wv = active?.webView else { reply(["value": NSNull()]); break }
            wv.evaluateJavaScript(args["js"] as? String ?? "") { value, _ in
                var plain: Any = NSNull()
                if let value = value, value is String || value is NSNumber { plain = value }
                reply(["value": plain])
            }
        case "rulesStatus":
            reply(["lists": blocker.report, "ready": blocker.ready])
        default:
            return false
        }
        return true
    }

    // MARK: tabs

    private func ensureTab() {
        if !tabs.contains(where: { !$0.isPrivate }) { tabs.append(Tab(url: nil)) }
        if active == nil || !tabs.contains(where: { $0 === active }) { active = tabs.first { !$0.isPrivate } ?? tabs.first }
        if let t = active { select(t) }                      // also wakes it if it was asleep
    }

    @discardableResult
    private func open(_ url: URL?, isPrivate: Bool) -> Tab {
        let t = Tab(url: url, isPrivate: isPrivate)
        if let i = tabs.firstIndex(where: { $0 === active }) { tabs.insert(t, at: i + 1) } else { tabs.append(t) }
        select(t)
        return t
    }

    private func select(_ t: Tab) {
        if let old = active, old !== t, !old.atHome, let wv = old.webView, !wv.isHidden {
            // the tab that is left gets a fresh picture for its little window in the overview
            let options = WKSnapshotConfiguration()
            options.afterScreenUpdates = false               // as it looks right now; a moment later it is out of sight
            let file = shotFile(old)
            wv.takeSnapshot(with: options) { image, _ in
                if let data = image?.jpegData(compressionQuality: 0.7) { try? data.write(to: file, options: .atomic) }
            }
        }
        active = t
        t.lastUsed = Date()
        if !t.atHome, let url = t.url {
            let fresh = t.webView == nil && t.saved == nil
            let wv = wake(t)
            if fresh { wv.load(URLRequest(url: url)) }
        }
        show(t)
        rest(keep: 4)
        save()
    }

    private func close(_ t: Tab, quiet: Bool = false) {
        if !t.isPrivate, t.opener == nil, let url = t.url {
            closed.insert(["url": url.absoluteString, "title": t.title], at: 0)
            closed = Array(closed.prefix(15))
        }
        putToSleep(t)
        t.saved = nil
        try? FileManager.default.removeItem(at: shotFile(t))
        let i = tabs.firstIndex { $0 === t } ?? 0
        tabs.removeAll { $0 === t }
        if !tabs.contains(where: { $0.isPrivate }) { privateStore = nil }       // the last private tab takes its cookies with it
        if quiet { return }
        if active === t {
            let same = tabs.filter { $0.isPrivate == t.isPrivate }
            if let back = t.opener, tabs.contains(where: { $0 === back }) {
                active = back                                // a window that closes leads back to the page that opened it
            } else {
                active = same.isEmpty ? nil : tabs[min(i, tabs.count - 1)]
                if let next = active, next.isPrivate != t.isPrivate { active = same.first }
            }
        }
        ensureTab()
        save()
        announce()
    }

    private func reopen(_ index: Int) {
        guard closed.indices.contains(index) else { return }
        let entry = closed.remove(at: index)
        let t = open(URL(string: entry["url"] ?? ""), isPrivate: false)
        t.title = entry["title"] ?? ""
    }

    /// Makes the tab's web view (again) if it was asleep. "given": the settings iOS hands over for a window that a page opens;
    /// only a web view made from exactly those can talk to the page that opened it.
    private func wake(_ t: Tab, given: WKWebViewConfiguration? = nil) -> WKWebView {
        if let wv = t.webView { return wv }
        let config = given ?? WKWebViewConfiguration()
        if given != nil {
            config.userContentController = WKUserContentController()     // its own scripts and blocking, not shared with the page that opened it
        } else if t.isPrivate {
            if privateStore == nil { privateStore = .nonPersistent() }
            config.websiteDataStore = privateStore!
        }
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = false
        config.mediaTypesRequiringUserActionForPlayback = setting("autoplay", "off") == "on" ? .all : []
        config.applicationNameForUserAgent = "Version/18.0 Mobile/15E148 Safari/604.1"     // websites then treat Hiyaa like Safari
        let scripts = config.userContentController
        scripts.addUserScript(WKUserScript(source: Browser.pageScript("finder"), injectionTime: .atDocumentEnd, forMainFrameOnly: false, in: .defaultClient))
        if setting("cookies", "on") == "on" {
            scripts.addUserScript(WKUserScript(source: Browser.pageScript("cookies"), injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))
        }
        if setting("webmix", "off") == "on" {
            scripts.addUserScript(WKUserScript(source: "try { navigator.audioSession.type = 'ambient'; } catch (e) {}", injectionTime: .atDocumentStart, forMainFrameOnly: false))
        }
        scripts.add(self, contentWorld: .defaultClient, name: "hiyaaPage")

        let wv = WKWebView(frame: pageFrame(), configuration: config)
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.scrollView.delegate = self
        wv.allowsBackForwardNavigationGestures = true
        wv.isFindInteractionEnabled = true
        wv.isOpaque = false
        wv.backgroundColor = .white
        wv.isHidden = true
        if t.desktop { wv.customUserAgent = Browser.desktopAgent }
        container.addSubview(wv)
        t.webView = wv
        t.watch = [
            wv.observe(\.title) { [weak self, weak t] wv, _ in
                if let title = wv.title, !title.isEmpty { t?.title = title; self?.nameInHistory(wv.url, title) }
                self?.announce()
            },
            wv.observe(\.url) { [weak self, weak t] wv, _ in if let url = wv.url, url.scheme != "about" { t?.url = url }; self?.announce() },
            wv.observe(\.isLoading) { [weak self] _, _ in self?.announce() },
            wv.observe(\.estimatedProgress) { [weak self] _, _ in self?.announce() },
            wv.observe(\.canGoBack) { [weak self] _, _ in self?.announce() }
        ]
        blocker.apply(to: scripts, ads: setting("adblock", "on") == "on" && !adsOff(t.host), cookies: setting("cookies", "on") == "on")
        if let saved = t.saved {
            wv.interactionState = saved                      // brings back the page and its back/forward list
            t.saved = nil
        }
        return wv
    }

    private func putToSleep(_ t: Tab) {
        guard let wv = t.webView else { return }
        t.saved = wv.interactionState
        t.watch = []
        wv.configuration.userContentController.removeScriptMessageHandler(forName: "hiyaaPage", contentWorld: .defaultClient)
        wv.stopLoading()
        wv.removeFromSuperview()
        t.webView = nil
    }

    /// Puts tabs to sleep so only the current one and the few used last keep a live web view.
    private func rest(keep: Int) {
        let live = tabs.filter { $0.webView != nil && $0 !== active }.sorted { $0.lastUsed > $1.lastUsed }
        for t in live.dropFirst(keep) { putToSleep(t) }
    }

    private func show(_ t: Tab) {
        for other in tabs {
            let hide = !(other === t && !t.atHome)
            if hide, let wv = other.webView, !wv.isHidden { wv.pauseAllMediaPlayback(completionHandler: nil) }   // a page that goes out of sight goes quiet
            other.webView?.isHidden = hide
        }
        if let wv = t.webView, !t.atHome {
            container.bringSubviewToFront(wv)
            if t.held { t.held = false; wv.setAllMediaPlaybackSuspended(false, completionHandler: nil) }
        }
        scrolledDown = false
        layout()
        announce()
    }

    private func pageFrame() -> CGRect {
        CGRect(x: 0, y: top, width: container.bounds.width, height: max(0, container.bounds.height - top - (bar > 0 ? bar : bottom)))
    }

    /// The website fits exactly between the status bar and the bottom bar, in both sizes of the bar: nothing of it lies under the bar.
    /// When the bar changes its size, the page follows at the same pace.
    func layout(animated: Bool = false) {
        guard let wv = active?.webView else { return }
        let frame = pageFrame()
        if wv.frame == frame { return }
        if animated, !wv.isHidden, wv.frame.width == frame.width {
            UIView.animate(withDuration: 0.34, delay: 0, options: [.curveEaseOut, .beginFromCurrentState, .allowUserInteraction]) { wv.frame = frame }
        } else {
            wv.frame = frame
        }
    }

    private func shotFile(_ t: Tab) -> URL {
        VideoStore.shared.thumbsDir.appendingPathComponent("tab-" + t.id + ".jpg")
    }

    /// A picture of what the tab shows right now, in full sharpness: the tab overview starts from it at full size.
    private func snapshot(_ t: Tab?, startPageShown: Bool, done: @escaping () -> Void) {
        guard let t = t else { done(); return }
        let file = shotFile(t)
        let keep: (UIImage?) -> Void = { image in
            if let data = image?.jpegData(compressionQuality: 0.7) { try? data.write(to: file, options: .atomic) }
            done()
        }
        if t.atHome {                                        // the start page is drawn by the app's own pages
            guard startPageShown else { done(); return }     // they have not drawn it yet: no picture is better than an empty one
            host.snapshotShell(CGRect(x: 0, y: top, width: container.bounds.width, height: max(1, container.bounds.height - top - bar)), done: keep)
        } else if let wv = t.webView, !wv.isHidden {
            wv.takeSnapshot(with: nil) { image, _ in keep(image) }
        } else {
            done()
        }
    }

    private func tabList() -> [[String: Any]] {
        tabs.map { t -> [String: Any] in
            let file = shotFile(t)
            let made = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date     // nil: no picture yet
            return ["id": t.id, "title": t.title, "host": t.host, "url": t.url?.absoluteString ?? "", "home": t.atHome, "private": t.isPrivate,
                    "active": t === active, "thumb": made.map { file.absoluteString + "?t=" + String(Int($0.timeIntervalSince1970 * 10)) } ?? ""]
        }
    }

    private func stateOf(_ t: Tab) -> [String: Any] {
        let wv = t.webView
        return ["id": t.id, "url": t.atHome ? "" : (t.url?.absoluteString ?? ""), "host": t.atHome ? "" : t.host, "title": t.atHome ? "" : t.title,
                "home": t.atHome, "hasPage": t.url != nil, "loading": !t.atHome && (wv?.isLoading ?? false), "progress": wv?.estimatedProgress ?? 0,
                "back": !t.atHome, "private": t.isPrivate, "videos": t.atHome ? [] : t.videos, "desktop": t.desktop, "failed": t.atHome ? "" : (t.failed ?? ""),
                "adsOff": adsOff(t.host), "count": tabs.filter { !$0.isPrivate }.count, "privateCount": tabs.filter { $0.isPrivate }.count]
    }

    /// Tells the shell what the current tab looks like. Many changes in a row are sent as one.
    private func announce() {
        guard !announcing else { return }
        announcing = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            guard let self = self else { return }
            self.announcing = false
            if let t = self.active { self.host.send("tab", self.stateOf(t)) }
        }
    }

    private func save() {
        let list = tabs.filter { !$0.isPrivate }.map { ["id": $0.id, "url": $0.url?.absoluteString ?? "", "title": $0.title] }
        let all: [String: Any] = ["tabs": list, "active": active?.id ?? "", "closed": closed]
        let file = tabsFile
        disk.async { if let data = try? JSONSerialization.data(withJSONObject: all) { try? data.write(to: file, options: .atomic) } }
    }

    /// Some pages only get their title after they count as loaded; the history entry made by then takes it over.
    private func nameInHistory(_ url: URL?, _ title: String) {
        guard let first = history.first, first["url"] as? String == url?.absoluteString, first["title"] as? String != title else { return }
        history[0]["title"] = title
        saveHistory()
    }

    private func saveHistory() {
        let list = history, file = historyFile
        disk.async { if let data = try? JSONSerialization.data(withJSONObject: list) { try? data.write(to: file, options: .atomic) } }
    }

    // MARK: moving around

    /// What was typed becomes an address or a search.
    private func resolve(_ text: String) -> URL? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { return nil }
        if t.lowercased().hasPrefix("http://") || t.lowercased().hasPrefix("https://") { return URL(string: t) }
        let looksLikeAddress = !t.contains(" ") && (t.contains(".") || t.hasPrefix("localhost")) && !t.hasSuffix(".")
        if looksLikeAddress, let url = URL(string: (t.hasPrefix("localhost") ? "http://" : "https://") + t), url.host != nil { return url }
        let engines = ["google": "https://www.google.com/search?q=", "duckduckgo": "https://duckduckgo.com/?q=", "yandex": "https://yandex.com/search/?text="]
        let q = t.addingPercentEncoding(withAllowedCharacters: CharacterSet.urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&+=?#"))) ?? ""
        return URL(string: (engines[setting("engine", "google")] ?? engines["google"]!) + q)
    }

    private func go(_ text: String) {
        guard let t = active, let url = resolve(text) else { return }
        if t.atHome { try? FileManager.default.removeItem(at: shotFile(t)) }     // its picture showed the start page
        t.atHome = false
        t.failed = nil
        t.url = url
        wake(t).load(URLRequest(url: url))
        show(t)
        save()
    }

    private func nav(_ action: String) {
        guard let t = active else { return }
        switch action {
        case "back":
            if let wv = t.webView, wv.canGoBack, !t.atHome { wv.goBack() } else { home(t) }
        case "forward":
            t.webView?.goForward()
        case "reload":
            t.failed = nil
            if let wv = t.webView, wv.url != nil { wv.reload() } else if let url = t.url { wake(t).load(URLRequest(url: url)) }
            announce()
        case "stop":
            t.webView?.stopLoading()
        case "home":
            home(t)
        case "page":                                         // from the start page back to the website this tab was on
            guard let url = t.url else { return }
            try? FileManager.default.removeItem(at: shotFile(t))
            t.atHome = false
            let fresh = t.webView == nil && t.saved == nil
            let wv = wake(t)
            if fresh || wv.url == nil { wv.load(URLRequest(url: url)) }
            show(t)
        default:
            break
        }
    }

    private func home(_ t: Tab) {
        t.webView?.stopLoading()
        try? FileManager.default.removeItem(at: shotFile(t))             // its picture showed the website
        t.atHome = true
        show(t)
        save()
    }

    private func page(_ action: String) {
        guard let t = active, let wv = t.webView, !t.atHome else { return }
        switch action {
        case "desktop":
            t.desktop.toggle()
            wv.customUserAgent = t.desktop ? Browser.desktopAgent : nil      // nil = the usual iPhone one
            wv.reloadFromOrigin()
        case "fullscreen":                                   // the page's own video (the one that plays, else the biggest) in the iPhone's player
            wv.evaluateJavaScript("""
                (function () {
                  var all = [].slice.call(document.querySelectorAll('video')).sort(function (a, b) { return b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight; });
                  var v = all.filter(function (x) { return !x.paused; })[0] || all[0];
                  if (v && v.webkitEnterFullscreen) { try { v.play(); } catch (e) {} v.webkitEnterFullscreen(); }
                })()
                """)
        case "find":
            wv.findInteraction?.presentFindNavigator(showingReplace: false)
        case "share":
            guard let url = t.url else { return }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = host.view
            host.present(sheet, animated: true)
        case "pdf":
            wv.createPDF { [weak self] result in
                guard let self = self, case .success(let data) = result else { return }
                let clean = t.title.components(separatedBy: CharacterSet(charactersIn: "/\\:?%*|\"<>")).joined(separator: " ")
                let file = FileManager.default.temporaryDirectory.appendingPathComponent((clean.isEmpty ? "page" : String(clean.prefix(60))) + ".pdf")
                guard (try? data.write(to: file, options: .atomic)) != nil else { return }
                let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = self.host.view
                self.host.present(sheet, animated: true)
            }
        default:
            break
        }
    }

    private func tab(for webView: WKWebView?) -> Tab? {
        tabs.first { $0.webView === webView }
    }

    /// What a download of a video found on a page has to send along so the server treats it like that page: where it comes from,
    /// which browser asks, and the cookies of the current tab. Empty for links that were pasted (no page behind them).
    func downloadContext(referer: String, done: @escaping ([String: String], [HTTPCookie]) -> Void) {
        guard !referer.isEmpty else { done([:], []); return }
        let system = UIDevice.current.systemVersion.replacingOccurrences(of: ".", with: "_")
        let agent = "Mozilla/5.0 (iPhone; CPU iPhone OS \(system) like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
        let store = active?.webView?.configuration.websiteDataStore ?? WKWebsiteDataStore.default()
        store.httpCookieStore.getAllCookies { cookies in
            done(["Referer": referer, "User-Agent": agent], cookies)
        }
    }

    // MARK: what websites may do

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, preferences: WKWebpagePreferences,
                 decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void) {
        guard let t = tab(for: webView), let url = navigationAction.request.url else { decisionHandler(.cancel, preferences); return }
        let scheme = (url.scheme ?? "").lowercased()
        if !["http", "https", "about", "blob", "data"].contains(scheme) {
            // a link that wants to leave for another app (phone, mail, App Store, some app's own links)
            if setting("appjumps", "on") == "off" && navigationAction.navigationType == .linkActivated {
                UIApplication.shared.open(url)
            } else if navigationAction.targetFrame?.isMainFrame != false {
                host.send("note", ["text": "Blocked a jump into another app"])
            }
            decisionHandler(.cancel, preferences)
            return
        }
        if !t.vetted, navigationAction.targetFrame?.isMainFrame != false, scheme == "http" || scheme == "https" {
            if blocker.isAdWindow(url.host ?? "") {          // a window that opened empty turns out to go to an advertising network
                decisionHandler(.cancel, preferences)
                host.send("note", ["text": "Blocked a pop-up"])
                DispatchQueue.main.async { [weak self, weak t] in if let t = t { self?.close(t) } }
                return
            }
            t.vetted = true
        }
        if navigationAction.targetFrame?.isMainFrame == true {
            blocker.apply(to: webView.configuration.userContentController,
                          ads: setting("adblock", "on") == "on" && !adsOff((url.host ?? "").replacingOccurrences(of: "www.", with: "", options: .anchored)),
                          cookies: setting("cookies", "on") == "on")
            preferences.preferredContentMode = t.desktop ? .desktop : .mobile
        }
        // "allow, but don't hand the link to an installed app" is the allow value plus two
        let stayHere = WKNavigationActionPolicy(rawValue: WKNavigationActionPolicy.allow.rawValue + 2) ?? .allow
        decisionHandler(setting("appjumps", "on") == "on" ? stayHere : .allow, preferences)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if navigationResponse.isForMainFrame && !navigationResponse.canShowMIMEType {
            host.send("note", ["text": "Hiyaa can't open or save this kind of file yet"])
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    /// A page opens a window. After a tap this is how sign-ins ("Continue with Google"), share boxes and links that ask for a new tab work,
    /// so it becomes a tab that can still talk to the page it came from. Addresses of known advertising networks stay blocked.
    /// (A window a page tries to open by itself, without a tap, never gets here: iOS refuses those on its own.)
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let from = tab(for: webView) else { return nil }
        let target = navigationAction.request.url.flatMap { ["http", "https"].contains(($0.scheme ?? "").lowercased()) ? $0 : nil }
        let blocking = setting("popups", "on") == "on"
        if blocking, let name = target?.host, blocker.isAdWindow(name) {
            host.send("note", ["text": "Blocked a pop-up"])
            return nil
        }
        let t = Tab(url: target, isPrivate: from.isPrivate)
        t.atHome = false
        t.opener = from
        t.vetted = target != nil || !blocking
        if let i = tabs.firstIndex(where: { $0 === from }) { tabs.insert(t, at: i + 1) } else { tabs.append(t) }
        let wv = wake(t, given: configuration)
        // shown a moment later: the page that opened it may still be handing it its address
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self, weak t] in
            guard let self = self, let t = t, self.tabs.contains(where: { $0 === t }) else { return }
            self.select(t)
        }
        return wv
    }

    func webViewDidClose(_ webView: WKWebView) {             // the window closed itself: a sign-in that is through
        if let t = tab(for: webView) { close(t) }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard let t = tab(for: webView) else { return }
        t.videos = []
        t.failed = nil
        if t === active, scrolledDown {                      // a new page starts with the full bar
            scrolledDown = false
            host.send("scroll", ["down": false])
        }
        announce()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let t = tab(for: webView), let url = webView.url, url.scheme == "http" || url.scheme == "https" else { return }
        if webView.isHidden { webView.pauseAllMediaPlayback(completionHandler: nil) }
        if !t.isPrivate { Icons.shared.learn(from: webView, host: t.host) }
        if !t.isPrivate && t.opener == nil && history.first?["url"] as? String != url.absoluteString {     // a sign-in window is no place to go back to
            history.insert(["url": url.absoluteString, "title": webView.title ?? "", "time": Date().timeIntervalSince1970], at: 0)
            if history.count > 1500 { history.removeLast(history.count - 1500) }
            saveHistory()
        }
        save()
        announce()
    }

    private func failed(_ webView: WKWebView, _ error: Error) {
        let e = error as NSError
        if e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }     // stopped on purpose, or handed to a download
        tab(for: webView)?.failed = e.localizedDescription
        announce()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(webView, error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(webView, error) }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()                                     // iOS stopped the page to free memory: bring it back instead of losing the tab
    }

    // The little boxes websites pop up (message, yes/no, a question).
    /// A long press on a picture: iOS's own menu, with "Save picture" (into Hiyaa's private list) on top.
    func webView(_ webView: WKWebView, contextMenuConfigurationForElement elementInfo: WKContextMenuElementInfo,
                 completionHandler: @escaping (UIContextMenuConfiguration?) -> Void) {
        menuAsked = Date()
        if CommandLine.arguments.contains("-uitest") { host.send("note", ["text": "iOS asked for a menu"]) }      // the finger tests read this
        guard let picture = tab(for: webView)?.touched, !picture.isEmpty else { completionHandler(nil); return }
        completionHandler(UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] suggested in
            let save = UIAction(title: "Save picture", image: UIImage(systemName: "square.and.arrow.down")) { _ in
                self?.host.send("savePicture", picture)
            }
            return UIMenu(title: "", children: [save] + suggested)
        })
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let box = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        box.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        show(box, orElse: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let box = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        box.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        box.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        show(box) { completionHandler(false) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        let box = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        box.addTextField { $0.text = defaultText }
        box.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        box.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(box.textFields?.first?.text) })
        show(box) { completionHandler(nil) }
    }

    private func show(_ box: UIAlertController, orElse: @escaping () -> Void) {
        if host.presentedViewController != nil { orElse(); return }      // something is already up: answer the page right away
        host.present(box, animated: true)
    }

    // The bottom bar shrinks while reading down and comes back when scrolling up.
    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        guard let wv = active?.webView, scrollView === wv.scrollView else { return }
        let y = scrollView.contentOffset.y
        guard scrollView.isTracking || scrollView.isDecelerating else { lastY = y; return }
        if Date().timeIntervalSince(barMoved) < 0.5 { lastY = y; return }        // the page is being resized with the bar right now; that is no scrolling
        if abs(y - lastY) < 14 { return }
        let down = y > lastY && y > 60
        lastY = y
        if down != scrolledDown {
            scrolledDown = down
            host.send("scroll", ["down": down])
        }
    }

    // Videos the page reports through the small finder script.
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let t = tab(for: message.webView), let body = message.body as? [String: Any] else { return }
        if let picture = body["touch"] as? String {          // a finger went down: on this picture, or (empty) on none
            t.touched = picture.hasPrefix("http") ? ["src": picture, "post": body["post"] as? String ?? "", "page": body["page"] as? String ?? "",
                                                     "title": body["title"] as? String ?? "", "about": body["about"] as? [String: Any] ?? [:]] : [:]
            // the finger rested on it and iOS brought no menu of its own: the app shows its small sheet
            if body["hold"] as? Bool == true, !t.touched.isEmpty, t === active, Date().timeIntervalSince(menuAsked) > 1.5 { host.send("holdPicture", t.touched) }
            return
        }
        if let part = body["drop"] as? String {              // that address turned out to be one quality of a video already in the list
            t.videos.removeAll { $0["src"] as? String == part }
            announce()
            return
        }
        guard let src = body["src"] as? String, src.hasPrefix("http") else { return }
        let entry: [String: Any] = ["src": src, "w": body["w"] as? Int ?? 0, "h": body["h"] as? Int ?? 0, "d": body["d"] as? Double ?? 0,
                                    "page": body["page"] as? String ?? "", "title": body["title"] as? String ?? "",
                                    "poster": body["poster"] as? String ?? "", "post": body["post"] as? String ?? "",
                                    "about": body["about"] as? [String: Any] ?? [:]]
        if let i = t.videos.firstIndex(where: { $0["src"] as? String == src }) {
            guard body["h"] as? Int ?? 0 > 0 else { return }         // the second report of a video carries its size and length
            t.videos[i] = entry
        } else if t.videos.count < 12 {
            t.videos.append(entry)
        } else {
            return
        }
        announce()
    }

    /// What "Desktop site" tells websites: Safari on a Mac, without the word "Mobile" that many sites go by.
    static let desktopAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"

    /// The small scripts that run inside website pages, away from the page's own scripts (web/page/*.js).
    /// "finder" reports the videos of a page, "cookies" gives scrolling back after a cookie banner was hidden.
    /// They are plain files so they can be tested in a desktop browser.
    static func pageScript(_ name: String) -> String {
        guard let file = Bundle.main.resourceURL?.appendingPathComponent("web/page/" + name + ".js") else { return "" }
        return (try? String(contentsOf: file, encoding: .utf8)) ?? ""
    }
}

/// Ad and cookie-banner blocking: rule lists that iOS applies inside the web views.
final class Blocker {
    private var lists: [String: WKContentRuleList] = [:]
    private(set) var report: [String] = []               // one line per list, for the self-test
    private(set) var ready = false
    var onReady: (() -> Void)?
    private var waiting: [(URL, String)] = []            // lists that still have to be looked up or made ready

    /// Compiles the bundled lists once per app version; later starts only look them up.
    func load() {
        guard let store = WKContentRuleListStore.default() else { ready = true; return }
        let build = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0"
        let files = (Bundle.main.urls(forResourcesWithExtension: "json", subdirectory: nil) ?? [])
            .filter { $0.lastPathComponent.hasPrefix("rules-") }.sorted { $0.lastPathComponent < $1.lastPathComponent }
        let wanted = files.map { $0.deletingPathExtension().lastPathComponent + "-" + build }
        store.getAvailableContentRuleListIdentifiers { old in
            for id in old ?? [] where !wanted.contains(id) { store.removeContentRuleList(forIdentifier: id) { _ in } }
        }
        waiting = Array(zip(files, wanted))
        if waiting.isEmpty { ready = true; return }
        // One list after the other, and only once the app is up: making a big list ready takes a few seconds of hard
        // work the first time after an install, and that should not get in the way of the app starting.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.next(store) }
    }

    private func next(_ store: WKContentRuleListStore) {
        guard !waiting.isEmpty else { ready = true; onReady?(); return }
        let (file, id) = waiting.removeFirst()
        store.lookUpContentRuleList(forIdentifier: id) { [weak self] found, _ in
            guard let self = self else { return }
            if let found = found {
                self.lists[id] = found
                self.report.append(id + ": ready")
                self.next(store)
                return
            }
            DispatchQueue.global(qos: .utility).async {
                let text = (try? String(contentsOf: file, encoding: .utf8)) ?? "[]"
                DispatchQueue.main.async {
                    store.compileContentRuleList(forIdentifier: id, encodedContentRuleList: text) { made, error in
                        if let made = made { self.lists[id] = made }
                        self.report.append(id + ": " + (made != nil ? "compiled" : "failed: " + (error?.localizedDescription ?? "unknown")))
                        self.next(store)
                    }
                }
            }
        }
    }

    /// Addresses of advertising networks (bundle files popups-*.txt, one per line), read when the first window asks.
    private lazy var adWindows: Set<String> = {
        var all = Set<String>()
        for file in Bundle.main.urls(forResourcesWithExtension: "txt", subdirectory: nil) ?? [] where file.lastPathComponent.hasPrefix("popups-") {
            guard let text = try? String(contentsOf: file, encoding: .utf8) else { continue }
            for line in text.split(whereSeparator: { $0.isNewline }) { all.insert(String(line)) }
        }
        return all
    }()

    /// Does a window want to open a known advertising network? "ads.example.com" also counts when "example.com" is on the list.
    func isAdWindow(_ host: String) -> Bool {
        var name = Substring(host.lowercased())
        while name.contains(".") {                           // never judged by the ending alone (".com")
            if adWindows.contains(String(name)) { return true }
            guard let dot = name.firstIndex(of: ".") else { break }
            name = name[name.index(after: dot)...]
        }
        return false
    }

    func apply(to scripts: WKUserContentController, ads: Bool, cookies: Bool) {
        scripts.removeAllContentRuleLists()
        for (id, list) in lists where (id.hasPrefix("rules-ads") && ads) || (id.hasPrefix("rules-cookies") && cookies) {
            scripts.add(list)
        }
    }
}
