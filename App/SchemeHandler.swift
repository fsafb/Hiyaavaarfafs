import Foundation
import WebKit

/// Serves the app's own pages and the private videos to the web view under hiyaa://app/…
///   /…        files from the bundled "web" folder
///   /v/<file> a video, in pieces (byte ranges), so big files never sit in memory
///   /t/<file> a preview picture
final class SchemeHandler: NSObject, WKURLSchemeHandler {
    private var live = Set<ObjectIdentifier>()                  // requests that may still be answered; main thread only
    private let queue = DispatchQueue(label: "hiyaa.files", attributes: .concurrent)

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let key = ObjectIdentifier(task)
        live.insert(key)
        guard let url = task.request.url, let file = fileURL(for: url),
              let size = ((try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? NSNumber)?.int64Value else {
            respond(task, key, status: 404, headers: ["Content-Length": "0"])
            finish(task, key)
            return
        }

        // which bytes were asked for
        var start: Int64 = 0
        var end: Int64 = size - 1
        var partial = false
        if let range = task.request.value(forHTTPHeaderField: "Range"), range.hasPrefix("bytes=") {
            let parts = range.dropFirst(6).split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
            if parts.count == 2 {
                if parts[0].isEmpty, let n = Int64(parts[1]) {
                    start = max(0, size - n)                    // "bytes=-500" means the last 500
                    partial = true
                } else if let s = Int64(parts[0]) {
                    start = s
                    if let e = Int64(parts[1]) { end = min(e, size - 1) }
                    partial = true
                }
            }
        }
        if size > 0 && (start < 0 || start > end) {
            respond(task, key, status: 416, headers: ["Content-Range": "bytes */\(size)", "Content-Length": "0"])
            finish(task, key)
            return
        }
        let length: Int64 = size == 0 ? 0 : end - start + 1
        var headers = ["Content-Type": mime(file), "Content-Length": String(length), "Accept-Ranges": "bytes", "Cache-Control": "no-store"]
        if partial && size > 0 { headers["Content-Range"] = "bytes \(start)-\(end)/\(size)" }
        respond(task, key, status: partial && size > 0 ? 206 : 200, headers: headers)

        queue.async {
            guard length > 0, let handle = try? FileHandle(forReadingFrom: file) else {
                DispatchQueue.main.async { self.finish(task, key) }
                return
            }
            defer { try? handle.close() }
            try? handle.seek(toOffset: UInt64(start))
            var left = length
            while left > 0 {
                let chunk = (try? handle.read(upToCount: Int(min(left, 512 * 1024)))) ?? Data()
                if chunk.isEmpty { break }
                left -= Int64(chunk.count)
                var keepGoing = true
                DispatchQueue.main.sync {
                    if self.live.contains(key) { task.didReceive(chunk) } else { keepGoing = false }   // the page stopped asking
                }
                if !keepGoing { return }
            }
            DispatchQueue.main.async { self.finish(task, key) }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        live.remove(ObjectIdentifier(task))
    }

    private func respond(_ task: WKURLSchemeTask, _ key: ObjectIdentifier, status: Int, headers: [String: String]) {
        guard live.contains(key), let url = task.request.url,
              let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
        task.didReceive(response)
    }

    private func finish(_ task: WKURLSchemeTask, _ key: ObjectIdentifier) {
        if live.remove(key) != nil { task.didFinish() }
    }

    private func fileURL(for url: URL) -> URL? {
        let path = url.path
        let base: URL?
        let rel: String
        if path.hasPrefix("/v/") {
            base = VideoStore.shared.videosDir
            rel = String(path.dropFirst(3))
        } else if path.hasPrefix("/t/") {
            base = VideoStore.shared.thumbsDir
            rel = String(path.dropFirst(3))
        } else {
            base = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true)
            rel = (path == "/" || path.isEmpty) ? "index.html" : String(path.dropFirst())
        }
        guard let root = base?.standardizedFileURL, !rel.isEmpty else { return nil }
        let file = root.appendingPathComponent(rel).standardizedFileURL
        return file.path.hasPrefix(root.path + "/") ? file : nil          // never anything outside those three folders
    }

    private func mime(_ file: URL) -> String {
        switch file.pathExtension.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "json": return "application/json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "woff2": return "font/woff2"
        case "mp4", "m4v": return "video/mp4"
        case "mov": return "video/quicktime"
        case "mp3": return "audio/mpeg"
        default: return "application/octet-stream"
        }
    }
}
