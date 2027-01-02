import UIKit
import WebKit
import PhotosUI
import UniformTypeIdentifiers

/// The app's own pages (the "shell") are see-through where a website shows, and let touches fall through there.
final class ShellWebView: WKWebView {
    var hole: CGRect?                    // where the website underneath gets the touches
    var solids: [CGRect] = []            // buttons the shell draws inside that area keep their touches

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if let hole = hole, hole.contains(point), !solids.contains(where: { $0.contains(point) }) { return nil }
        return super.hitTest(point, with: event)
    }
}

/// The one screen of the app: the shell web view that shows the pages from the "web" folder
/// and answers their requests (list videos, add, share, delete …), with the website tabs underneath it.
/// Pages and videos are plain local files, so iOS plays a video straight from disk, however big it is.
final class WebViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate,
                               UIDocumentPickerDelegate, PHPickerViewControllerDelegate {
    static let background = UIColor(red: 0.071, green: 0.051, blue: 0.063, alpha: 1)

    private var webView: ShellWebView!
    private let pages = UIView()             // the website tabs live in here, under the shell
    private var browser: Browser!
    private var pendingPick: Int?            // the "add video" request that is waiting for the picker
    private var barsHidden = false

    private final class Collected {          // filled from the photo picker's background threads
        let lock = NSLock()
        var items: [VideoStore.Stashed] = []
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.background

        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")   // lets the volume boost work on local videos
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "hiyaa")

        pages.frame = view.bounds
        pages.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(pages)
        browser = Browser(host: self, container: pages)

        webView = ShellWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = false
        webView.scrollView.isScrollEnabled = false          // the pages scroll inside themselves
        webView.allowsLinkPreview = false
        webView.navigationDelegate = self
        view.addSubview(webView)
        plainKeyboard()

        NotificationCenter.default.addObserver(forName: VideoStore.didChange, object: nil, queue: .main) { [weak self] _ in
            self?.send("library", [:])
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.send("active", [:])                        // the pages look for a freshly copied link
        }
        Downloads.shared.onEvent = { [weak self] in self?.send("download", $0) }
        loadApp()
    }

    private func loadApp() {
        // The web view may read one folder only, so the pages are kept next to the videos.
        // They are copied once per app version, not on every start: with a full phone a copy could fail and leave nothing to show.
        let fm = FileManager.default
        let base = VideoStore.shared.baseDir
        let pages = base.appendingPathComponent("web", isDirectory: true)
        let stamp = pages.appendingPathComponent("build.txt")
        let info = Bundle.main.infoDictionary
        let build = "\(info?["CFBundleShortVersionString"] as? String ?? "") (\(info?["CFBundleVersion"] as? String ?? ""))"
        if (try? String(contentsOf: stamp, encoding: .utf8)) != build,
           let bundled = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true) {
            try? fm.removeItem(at: pages)
            if (try? fm.copyItem(at: bundled, to: pages)) != nil {
                try? build.write(to: stamp, atomically: true, encoding: .utf8)
            }
        }
        // hand the pages their saved settings, and the screen name the automatic screenshots asked for
        var start = "window.__state = \(AppState.shared.json);"
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "-screen"), i + 1 < args.count, args[i + 1].allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" }) {
            start += " window.__screen = '\(args[i + 1])';"
        }
        if let i = args.firstIndex(of: "-site"), i + 1 < args.count, URL(string: args[i + 1]) != nil, !args[i + 1].contains("'"), !args[i + 1].contains("\\") {
            start += " window.__site = '\(args[i + 1])';"       // the test website of the automatic build
        }
        let icons = Icons.shared.dir.absoluteString             // where the website icons are kept; the pages show them from there
        if !icons.contains("'") && !icons.contains("\\") { start += " window.__icons = '\(icons)';" }
        let scripts = webView.configuration.userContentController
        scripts.removeAllUserScripts()
        scripts.addUserScript(WKUserScript(source: start, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        webView.loadFileURL(pages.appendingPathComponent("index.html"), allowingReadAccessTo: base)
    }

    override var prefersStatusBarHidden: Bool { barsHidden }
    override var prefersHomeIndicatorAutoHidden: Bool { barsHidden }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    // MARK: web view

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url?.isFileURL == true ? .allow : .cancel)   // only the app's own pages
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        note("problem", "the page did not load: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        note("problem", "the page stopped loading: \(error.localizedDescription)")
    }

    /// Leaves a small text file where the automatic tests can read it.
    private func note(_ name: String, _ text: String) {
        let file = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent(name + ".txt")
        try? text.write(to: file, atomically: true, encoding: .utf8)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        note("problem", "the page's process was stopped by iOS and reloaded")
        loadApp()                                            // iOS stopped the page to free memory: bring it back
    }

    // MARK: requests from the pages

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let id = body["id"] as? Int, let cmd = body["cmd"] as? String else { return }
        let args = body["args"] as? [String: Any] ?? [:]
        let ids = args["ids"] as? [String] ?? []
        let store = VideoStore.shared

        switch cmd {
        case "list":
            reply(id, store.list())
        case "storage":
            reply(id, store.storage())
        case "trash":
            store.trash(ids)
            reply(id, ["ok": true])
        case "restore":
            store.restore(ids)
            reply(id, ["ok": true])
        case "emptyTrash":
            store.emptyTrash()
            reply(id, ["ok": true])
        case "trashList":
            reply(id, store.trashList())
        case "purge":
            store.purge(ids)
            reply(id, ["ok": true])
        case "shrink":                                       // "Make smaller": convert a saved video to HEVC; answers when it is done
            let video = args["id"] as? String ?? ""
            guard let entry = store.entry(video), !VideoStore.isPicture(entry.url.lastPathComponent) else {
                reply(id, ["ok": false, "reason": "this can't be converted"])
                break
            }
            let before = ((try? FileManager.default.attributesOfItem(atPath: entry.url.path))?[.size] as? NSNumber)?.int64Value ?? 0
            Shrink.run(entry.url, progress: { [weak self] part in self?.send("shrink", ["id": video, "progress": part]) }, done: { [weak self] out, reason in
                if let out = out, store.swap(video, with: out) {
                    let after = ((try? FileManager.default.attributesOfItem(atPath: entry.url.path))?[.size] as? NSNumber)?.int64Value ?? 0
                    self?.reply(id, ["ok": true, "before": before, "after": after])
                } else {
                    self?.reply(id, ["ok": false, "reason": reason.isEmpty ? "the new file could not be put in place" : reason])
                }
            })
        case "rename":
            store.rename(args["id"] as? String ?? "", to: (args["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines))
            reply(id, ["ok": true])
        case "move":
            store.move(ids, to: args["folder"] as? String ?? "")
            reply(id, ["ok": true])
        case "stateSet":
            if let key = args["key"] as? String { AppState.shared.set(key, args["value"]) }
            reply(id, ["ok": true])
        case "info":
            let info = Bundle.main.infoDictionary
            reply(id, ["version": info?["CFBundleShortVersionString"] as? String ?? "?", "build": info?["CFBundleVersion"] as? String ?? "?"])
        case "appIcon":                                      // the pink icon is the app's own, the black one a second icon the app carries
            let app = UIApplication.shared
            guard let name = args["name"] as? String else {  // no name: which one is on right now?
                reply(id, ["name": app.alternateIconName ?? "", "can": app.supportsAlternateIcons])
                break
            }
            guard app.supportsAlternateIcons, name.isEmpty || name == "AppIconDark" else {
                reply(id, ["error": "The icon can't be changed here."])
                break
            }
            app.setAlternateIconName(name.isEmpty ? nil : name) { [weak self] error in
                DispatchQueue.main.async {                   // iOS answers on a queue of its own
                    let answer: [String: Any] = error == nil ? ["ok": true] : ["error": "The icon couldn't be changed."]
                    self?.reply(id, answer)
                }
            }
        case "share":
            let urls = store.shareURLs(for: ids)
            if !urls.isEmpty {
                let sheet = UIActivityViewController(activityItems: urls, applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = view
                present(sheet, animated: true)
            }
            reply(id, ["ok": !urls.isEmpty])
        case "bars":                                         // the player hides the clock and the home bar
            barsHidden = args["hidden"] as? Bool ?? false
            setNeedsStatusBarAppearanceUpdate()
            setNeedsUpdateOfHomeIndicatorAutoHidden()
            reply(id, ["ok": true])
        case "pickFiles":
            startPick(id)
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.movie], asCopy: true)
            picker.allowsMultipleSelection = true
            picker.delegate = self
            present(picker, animated: true)
        case "pickPhotos":
            startPick(id)
            var options = PHPickerConfiguration()            // this picker needs no access to the whole photo library
            options.filter = .videos
            options.selectionLimit = 0
            options.preferredAssetRepresentationMode = .current   // hand over the original file, no re-encoding
            let picker = PHPickerViewController(configuration: options)
            picker.delegate = self
            present(picker, animated: true)
        case "download":
            guard let jobID = args["id"] as? String, let text = args["url"] as? String, let url = URL(string: text),
                  url.scheme == "https" || url.scheme == "http" else {
                reply(id, ["error": "not a link that can be downloaded"])
                break
            }
            let name = args["name"] as? String ?? "video"
            let source = args["source"] as? String
            let pieces = args["pieces"] as? Bool == true
            let audio = URL(string: args["audio"] as? String ?? "")
            Downloads.shared.announce(jobID)
            browser.downloadContext(referer: args["referer"] as? String ?? "") { headers, cookies in
                if pieces {
                    Downloads.shared.startPieces(id: jobID, video: url, audio: audio, name: name, source: source, headers: headers, cookies: cookies,
                                                 trust: args["trust"] as? Bool == true)
                } else {
                    Downloads.shared.start(id: jobID, url: url, name: name, source: source, headers: headers, cookies: cookies)
                }
            }
            reply(id, ["ok": true])
        case "hlsInfo":                                      // a video in pieces: which qualities are there, how long is it, can it be saved
            guard let url = URL(string: args["url"] as? String ?? ""), url.scheme == "https" || url.scheme == "http" else {
                reply(id, ["error": "This video can't be saved."])
                break
            }
            browser.downloadContext(referer: args["referer"] as? String ?? "") { [weak self] headers, cookies in
                PieceJob.info(url, headers: headers, cookies: cookies) { self?.reply(id, $0) }
            }
        case "faceID":                                       // pretend Premium: the real scan, nothing of ours on top
            Premium.shared.faceID(reason: args["reason"] as? String ?? "Confirm") { [weak self] in self?.reply(id, $0) }
        case "paySuccess":
            Premium.shared.celebrate()
            reply(id, ["ok": true])
        case "haptic":
            Premium.shared.buzz(args["kind"] as? String ?? "error")
            reply(id, ["ok": true])
        case "trim":                                         // a new, shorter clip; the original stays
            guard let from = args["start"] as? Double, let to = args["end"] as? Double, to - from >= 0.5,
                  let entry = store.entry(args["id"] as? String ?? "") else {
                reply(id, ["error": "That video can't be cut."])
                break
            }
            Premium.cut(entry.url, from: from, to: to) { [weak self] file in
                guard let file = file, let stashed = store.stash(file, move: true, name: entry.name + " (cut)", ext: "mp4") else {
                    self?.reply(id, ["error": "Cutting didn't work for this video."])
                    return
                }
                store.register(stashed)
                if let folder = entry.folder { store.move([stashed.id], to: folder) }
                self?.reply(id, ["ok": true, "id": stashed.id])
            }
        case "cancelDownload":
            Downloads.shared.cancel(args["id"] as? String ?? "")
            reply(id, ["ok": true])
        case "pauseDownload":
            Downloads.shared.pause(args["id"] as? String ?? "")
            reply(id, ["ok": true])
        case "resumeDownload":
            Downloads.shared.resume(args["id"] as? String ?? "")
            reply(id, ["ok": true])
        case "clipboardHasLink":                             // only whether a link is there; iOS shows no paste prompt for this
            let change = UIPasteboard.general.changeCount
            let patterns: Set<UIPasteboard.DetectionPattern> = [.probableWebURL]
            UIPasteboard.general.detectPatterns(for: patterns) { [weak self] result in
                let has = ((try? result.get()) ?? []).contains(.probableWebURL)
                DispatchQueue.main.async { self?.reply(id, ["has": has, "change": change]) }
            }
        case "clipboard":                                    // reading it: iOS may ask "Allow Paste"
            reply(id, ["text": UIPasteboard.general.string ?? ""])
        case "poke":                                         // self-test: pretend the list changed
            NotificationCenter.default.post(name: VideoStore.didChange, object: nil)
            reply(id, ["ok": true])
        case "log":                                          // the automatic tests leave "selftest" and "ready" notes
            let name = args["name"] as? String ?? ""
            note(["ready", "selftest-web"].contains(name) ? name : "selftest", args["text"] as? String ?? "")
            reply(id, ["ok": true])
        default:
            if !browser.handle(cmd, args, reply: { [weak self] in self?.reply(id, $0) }) {
                reply(id, ["error": "unknown command " + cmd])
            }
        }
    }

    /// The app's own text fields (address, names) get the plain keyboard, without the bar of arrows and "Done" that web pages get.
    /// The part of the web view that holds the keyboard gets a twin of its own kind that simply has no such bar.
    private func plainKeyboard() {
        guard let content = webView.scrollView.subviews.first(where: { String(describing: type(of: $0)).hasPrefix("WKContent") }),
              let base: AnyClass = object_getClass(content) else { return }
        let name = "HiyaaPlain" + NSStringFromClass(base)
        var plain: AnyClass? = NSClassFromString(name)
        if plain == nil, let made = objc_allocateClassPair(base, name, 0) {
            let none: @convention(block) (AnyObject) -> AnyObject? = { _ in nil }
            _ = class_addMethod(made, #selector(getter: UIResponder.inputAccessoryView), imp_implementationWithBlock(none), "@@:")
            objc_registerClassPair(made)
            plain = made
        }
        if let plain = plain { _ = object_setClass(content, plain) }
    }

    /// A picture of a part of the app's own page (the start page), for the tab overview.
    func snapshotShell(_ rect: CGRect, done: @escaping (UIImage?) -> Void) {
        let options = WKSnapshotConfiguration()
        options.rect = rect
        webView.takeSnapshot(with: options) { image, _ in done(image) }
    }

    func setHole(_ rect: CGRect?, solids: [CGRect]) {
        webView.hole = rect
        webView.solids = solids
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        browser?.layout()
    }

    func send(_ name: String, _ data: [String: Any]) {
        guard let raw = try? JSONSerialization.data(withJSONObject: data), let json = String(data: raw, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.__native && window.__native.event('\(name)', \(json))")
    }

    private func reply(_ id: Int, _ value: Any) {
        guard let data = try? JSONSerialization.data(withJSONObject: value), let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.__native.done(\(id), \(json))")
    }

    // MARK: adding videos

    private func startPick(_ id: Int) {
        finishPick(added: 0)                                 // answer an older request that never came back
        pendingPick = id
    }

    private func finishPick(added: Int, failed: Int = 0) {
        guard let id = pendingPick else { return }
        pendingPick = nil
        var result: [String: Any] = ["added": added]
        if added == 0 && failed > 0 { result["error"] = "That video could not be added." }
        reply(id, result)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        DispatchQueue.global(qos: .userInitiated).async {
            // "asCopy" already made temporary copies; they are moved, so no second copy stays behind
            let stashed = urls.compactMap { VideoStore.shared.stash($0, move: true, name: nil) }
            DispatchQueue.main.async {
                stashed.forEach { VideoStore.shared.register($0) }
                self.finishPick(added: stashed.count, failed: urls.count - stashed.count)
            }
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishPick(added: 0)
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard !results.isEmpty else { finishPick(added: 0); return }
        send("importing", ["count": results.count])          // copying out of Photos can take a while
        let collected = Collected()
        let group = DispatchGroup()
        for result in results {
            group.enter()
            let name = result.itemProvider.suggestedName
            result.itemProvider.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, _ in
                // the temporary file disappears when this block ends, so it is taken over right here
                if let url = url, let s = VideoStore.shared.stash(url, move: true, name: name) {
                    collected.lock.lock()
                    collected.items.append(s)
                    collected.lock.unlock()
                }
                group.leave()
            }
        }
        group.notify(queue: .main) {
            collected.items.forEach { VideoStore.shared.register($0) }
            self.finishPick(added: collected.items.count, failed: results.count - collected.items.count)
        }
    }
}
