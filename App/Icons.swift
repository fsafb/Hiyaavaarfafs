import ImageIO
import UIKit
import WebKit

/// The small pictures of websites ("favicons"), for the history list and the search engine button.
/// One PNG per site in Application Support/Hiyaa/icons/<host>.png; the app's pages show them straight from there.
final class Icons {
    static let shared = Icons()
    let dir: URL
    private var busy = Set<String>()                      // sites being fetched right now (main thread only)
    private let session: URLSession

    private init() {
        dir = VideoStore.shared.baseDir.appendingPathComponent("icons", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 12
        config.httpAdditionalHeaders = ["User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"]
        session = URLSession(configuration: config)
    }

    private func file(_ host: String) -> URL { dir.appendingPathComponent(host + ".png") }

    /// Only plain site names become file names.
    private func usable(_ host: String) -> Bool {
        !host.isEmpty && host.count < 120 && !host.hasPrefix(".") && host.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "." || $0 == "-") }
    }

    func has(_ host: String) -> Bool { usable(host) && FileManager.default.fileExists(atPath: file(host).path) }

    private func fresh(_ host: String) -> Bool {
        guard let made = (try? FileManager.default.attributesOfItem(atPath: file(host).path))?[.modificationDate] as? Date else { return false }
        return Date().timeIntervalSince(made) < 30 * 86400
    }

    /// Where almost every website keeps an icon, even when its page names none.
    static func usual(_ page: URL) -> [URL] {
        guard let scheme = page.scheme, let host = page.host else { return [] }
        let root = scheme + "://" + host + (page.port.map { ":\($0)" } ?? "")
        return ["/apple-touch-icon.png", "/favicon.ico"].compactMap { URL(string: root + $0) }
    }

    /// Asks the page which icons it names (biggest first) and fetches one, unless a fresh one is already there.
    func learn(from webView: WKWebView, host: String) {
        guard usable(host), !fresh(host), !busy.contains(host), let page = webView.url else { return }
        let js = #"""
        (function () {
          var links = [].slice.call(document.querySelectorAll('link[rel~="apple-touch-icon"],link[rel~="apple-touch-icon-precomposed"],link[rel~="icon"]'));
          function weight(e) { var s = parseInt((e.getAttribute('sizes') || '').split(/[x\u00d7]/i)[0], 10) || 0; return (/apple/i.test(e.rel) ? 1000 : 0) + s; }
          return links.filter(function (e) { return e.href && e.type !== 'image/svg+xml' && !/\.svg([?#]|$)/i.test(e.href); })
            .sort(function (a, b) { return weight(b) - weight(a); }).slice(0, 3).map(function (e) { return e.href; });
        })()
        """#
        webView.evaluateJavaScript(js, in: nil, in: .defaultClient) { [weak self] result in
            var named: [URL] = []
            if case .success(let value) = result, let list = value as? [String] { named = list.compactMap { URL(string: $0) } }
            self?.fetch(host: host, from: named + Icons.usual(page))
        }
    }

    /// Tries the addresses in order and keeps the first that really is a picture.
    func fetch(host: String, from candidates: [URL]) {
        guard usable(host), !busy.contains(host), !fresh(host) else { return }
        let list = Array(candidates.filter { $0.scheme == "https" || $0.scheme == "http" }.prefix(5))
        guard !list.isEmpty else { return }
        busy.insert(host)
        attempt(host, list)
    }

    private func attempt(_ host: String, _ rest: [URL]) {
        guard let url = rest.first else { busy.remove(host); return }
        let target = file(host)
        session.dataTask(with: url) { [weak self] data, response, _ in
            var png: Data?
            if let data = data, data.count < 2_000_000, ((response as? HTTPURLResponse)?.statusCode ?? 200) < 400 { png = Icons.tidy(data) }
            let saved = png.map { (try? $0.write(to: target, options: .atomic)) != nil } ?? false
            DispatchQueue.main.async {
                guard let self = self else { return }
                if saved { self.busy.remove(host) } else { self.attempt(host, Array(rest.dropFirst())) }
            }
        }.resume()
    }

    /// Whatever came (PNG, JPEG, an .ico with several sizes): the biggest picture in it, drawn fresh as a 96-point PNG. Nil if it is no picture.
    private static func tidy(_ data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        var best: CGImage?
        for i in 0..<min(CGImageSourceGetCount(source), 12) {
            if let one = CGImageSourceCreateImageAtIndex(source, i, nil), one.width > (best?.width ?? 0) { best = one }
        }
        guard let picture = best, picture.width >= 8, picture.height >= 8 else { return nil }
        let side: CGFloat = 96
        let fit = min(side / CGFloat(picture.width), side / CGFloat(picture.height))
        let w = CGFloat(picture.width) * fit, h = CGFloat(picture.height) * fit
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = false
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).pngData { _ in
            UIImage(cgImage: picture).draw(in: CGRect(x: (side - w) / 2, y: (side - h) / 2, width: w, height: h))
        }
    }
}
