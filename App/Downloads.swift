import Foundation

/// Downloads video files while the app is open and puts them into the private list.
/// Everything here runs on the main thread (the session calls back there).
final class Downloads: NSObject, URLSessionDownloadDelegate {
    static let shared = Downloads()

    var onEvent: (([String: Any]) -> Void)?

    private struct Job {
        let id: String
        let name: String
        let source: String?
        var ext: String
        let request: URLRequest
        let cookies: [HTTPCookie]
        var lastUpdate = 0.0
        var problem: String?
        var saved = false
    }

    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.ephemeral       // cookies a website handed over stay in memory only
        config.httpCookieAcceptPolicy = .always
        return URLSession(configuration: config, delegate: self, delegateQueue: .main)
    }()
    private var jobs: [Int: Job] = [:]                       // by the session's task number
    private var tasks: [String: URLSessionDownloadTask] = [:]
    private var pieces: [String: PieceJob] = [:]             // videos that come as many small pieces
    private var waiting: Set<String> = []                    // asked for, but the cookies of the tab are still being fetched
    private var dropped: Set<String> = []                    // stopped by the user in that short moment
    private var heldEarly: Set<String> = []                  // paused by the user in that short moment
    private var paused: [String: (job: Job, rest: Data?)] = [:]   // file downloads on hold, with what iOS needs to carry on (if the website allows that)

    /// A download is on its way; "start" follows as soon as the tab's cookies are known.
    func announce(_ id: String) {
        waiting.insert(id)
    }

    private func mayStart(_ id: String) -> Bool {
        waiting.remove(id)
        guard dropped.remove(id) != nil else { return true }
        heldEarly.remove(id)
        onEvent?(["id": id, "state": "cancelled"])
        return false
    }

    /// A video that is one file. "headers" and "cookies" make the request look like the page that showed the video.
    func start(id: String, url: URL, name: String, source: String?, headers: [String: String] = [:], cookies: [HTTPCookie] = []) {
        guard mayStart(id) else { return }
        let known = ["mp4", "mov", "m4v", "jpeg"] + VideoStore.pictureTypes.values
        let ext = known.contains(url.pathExtension.lowercased()) ? url.pathExtension.lowercased() : "mp4"
        var request = URLRequest(url: url)
        headers.forEach { request.setValue($0.value, forHTTPHeaderField: $0.key) }
        let job = Job(id: id, name: name, source: source, ext: ext, request: request, cookies: cookies)
        if heldEarly.remove(id) != nil {
            paused[id] = (job, nil)
            onEvent?(["id": id, "state": "paused", "fromStart": false])      // nothing was loaded yet, so nothing starts "again"
            return
        }
        launch(job, from: nil)
    }

    private func launch(_ job: Job, from rest: Data?) {
        if !job.cookies.isEmpty, let jar = session.configuration.httpCookieStorage {
            jar.removeCookies(since: .distantPast)           // only the cookies of the tab this download came from
            job.cookies.forEach { jar.setCookie($0) }
        }
        let task = rest.map { session.downloadTask(withResumeData: $0) } ?? session.downloadTask(with: job.request)
        jobs[task.taskIdentifier] = job
        tasks[job.id] = task
        task.resume()
    }

    /// Pieces keep what they have and wait. A file is let go of; iOS hands back what it needs to carry on later,
    /// or nothing when the website can't send the rest alone - then "resume" starts the file again ("fromStart").
    func pause(_ id: String) {
        if waiting.contains(id) { heldEarly.insert(id); return }
        if let job = pieces[id] {
            job.hold(true)
            onEvent?(["id": id, "state": "paused", "fromStart": false])
            return
        }
        guard let task = tasks.removeValue(forKey: id), let job = jobs.removeValue(forKey: task.taskIdentifier) else { return }
        task.cancel(byProducingResumeData: { rest in
            DispatchQueue.main.async {
                self.paused[id] = (job, rest)
                self.onEvent?(["id": id, "state": "paused", "fromStart": rest == nil])
            }
        })
    }

    func resume(_ id: String) {
        if let job = pieces[id] { job.hold(false); return }
        guard let kept = paused.removeValue(forKey: id) else { return }
        launch(kept.job, from: kept.rest)
    }

    /// A video that comes in pieces (HLS), with the sound as a second list if the website keeps it apart.
    /// "trust" is for the self-test only: it joins the pieces the old way, believing what they claim about their length.
    func startPieces(id: String, video: URL, audio: URL?, name: String, source: String?, headers: [String: String], cookies: [HTTPCookie],
                     trust: Bool = false) {
        guard mayStart(id) else { return }
        let job = PieceJob(id: id, video: video, audio: audio, headers: headers, cookies: cookies, name: name, source: source) { [weak self] event in
            if event["state"] as? String != "loading" { self?.pieces[id] = nil }
            self?.onEvent?(event)
        }
        job.trust = trust
        if heldEarly.remove(id) != nil {
            job.hold(true)
            onEvent?(["id": id, "state": "paused", "fromStart": false])
        }
        pieces[id] = job
        job.start()
    }

    func cancel(_ id: String) {
        if waiting.contains(id) { dropped.insert(id) }
        if paused.removeValue(forKey: id) != nil { onEvent?(["id": id, "state": "cancelled"]) }
        tasks[id]?.cancel()
        pieces[id]?.cancel()
    }

    static func reason(for code: URLError.Code) -> String {
        let offline: [URLError.Code] = [.notConnectedToInternet, .networkConnectionLost, .timedOut, .cannotFindHost, .cannotConnectToHost, .dataNotAllowed]
        return offline.contains(code) ? "no internet" : "connection problem"
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64,
                    totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        guard var job = jobs[downloadTask.taskIdentifier] else { return }
        let now = Date().timeIntervalSince1970
        guard now - job.lastUpdate > 0.25 else { return }    // four updates a second are plenty
        job.lastUpdate = now
        jobs[downloadTask.taskIdentifier] = job
        onEvent?(["id": job.id, "state": "loading", "received": totalBytesWritten, "total": max(totalBytesExpectedToWrite, 0)])
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard var job = jobs[downloadTask.taskIdentifier] else { return }
        if let ending = VideoStore.pictureTypes[downloadTask.response?.mimeType?.lowercased() ?? ""] { job.ext = ending }     // X's picture links carry no ending
        let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 200
        if !(200..<300).contains(status) {
            job.problem = "the server said no (\(status))"   // an error page, not a video
        } else if downloadTask.response?.mimeType?.hasPrefix("text/") == true {
            job.problem = "the website sent a page instead of the video"
        } else if let kind = downloadTask.response?.mimeType?.lowercased(), kind.hasPrefix("image/"), VideoStore.pictureTypes[kind] == nil {
            job.problem = "this kind of picture can't be saved"
        } else if let stashed = VideoStore.shared.stash(location, move: true, name: job.name, ext: job.ext) {
            // the temporary file is gone when this method returns, so it was taken over right here
            VideoStore.shared.register(stashed, source: job.source)
            job.saved = true
        } else {
            job.problem = "couldn't save the file"
        }
        jobs[downloadTask.taskIdentifier] = job
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let job = jobs.removeValue(forKey: task.taskIdentifier) else { return }
        if tasks[job.id] === task { tasks[job.id] = nil }
        if job.saved {
            onEvent?(["id": job.id, "state": "done"])
        } else if (error as? URLError)?.code == .cancelled {
            onEvent?(["id": job.id, "state": "cancelled"])
        } else {
            var reason = job.problem ?? "something went wrong"
            if let code = (error as? URLError)?.code { reason = Downloads.reason(for: code) }
            onEvent?(["id": job.id, "state": "failed", "reason": reason])
        }
    }
}
