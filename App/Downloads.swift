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
        let ext: String
        var lastUpdate = 0.0
        var problem: String?
        var saved = false
    }

    private lazy var session = URLSession(configuration: .default, delegate: self, delegateQueue: .main)
    private var jobs: [Int: Job] = [:]                       // by the session's task number
    private var tasks: [String: URLSessionDownloadTask] = [:]

    func start(id: String, url: URL, name: String, source: String?) {
        let known = ["mp4", "mov", "m4v"]
        let ext = known.contains(url.pathExtension.lowercased()) ? url.pathExtension.lowercased() : "mp4"
        let task = session.downloadTask(with: url)
        jobs[task.taskIdentifier] = Job(id: id, name: name, source: source, ext: ext)
        tasks[id] = task
        task.resume()
    }

    func cancel(_ id: String) {
        tasks[id]?.cancel()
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
        let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 200
        if !(200..<300).contains(status) {
            job.problem = "the server said no (\(status))"   // an error page, not a video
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
            if let code = (error as? URLError)?.code {
                let offline: [URLError.Code] = [.notConnectedToInternet, .networkConnectionLost, .timedOut, .cannotFindHost, .cannotConnectToHost, .dataNotAllowed]
                reason = offline.contains(code) ? "no internet" : "connection problem"
            }
            onEvent?(["id": job.id, "state": "failed", "reason": reason])
        }
    }
}
