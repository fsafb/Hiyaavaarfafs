import AVFoundation
import CommonCrypto
import Foundation
import JavaScriptCore

private let sorry = "This video can't be saved."

/// A value a background block can fill in for the thread that waits for it.
private final class Box<T>: @unchecked Sendable {
    var value: T
    init(_ value: T) { self.value = value }
}

/// The JavaScript side of piece downloads (web/hls/hlscore.js plus the converter library) in a world of its own.
/// The reading of the lists and the converting live there because they can be tested without an iPhone.
/// Use one of these from one thread at a time.
final class PieceCore {
    private let ctx: JSContext
    private let core: JSValue

    init?() {
        guard let dir = Bundle.main.resourceURL?.appendingPathComponent("web/hls", isDirectory: true),
              let library = try? String(contentsOf: dir.appendingPathComponent("mux.min.js"), encoding: .utf8),
              let own = try? String(contentsOf: dir.appendingPathComponent("hlscore.js"), encoding: .utf8),
              let ctx = JSContext(virtualMachine: JSVirtualMachine()) else { return nil }
        // JavaScript outside a web page has no way to work out "this link, seen from that address"
        let resolve: @convention(block) (String, String) -> String = { link, base in
            let from = URL(string: base)
            if let url = URL(string: link, relativeTo: from) { return url.absoluteString }
            let allowed = CharacterSet.urlQueryAllowed.union(CharacterSet(charactersIn: "%#"))
            let escaped = link.addingPercentEncoding(withAllowedCharacters: allowed) ?? link
            return URL(string: escaped, relativeTo: from)?.absoluteString ?? link
        }
        ctx.setObject(unsafeBitCast(resolve, to: AnyObject.self), forKeyedSubscript: "__resolve" as NSString)
        ctx.evaluateScript("var window = this, self = this;")
        ctx.evaluateScript(library)
        ctx.evaluateScript(own)
        guard let core = ctx.objectForKeyedSubscript("HlsCore"), core.isObject else { return nil }
        self.ctx = ctx
        self.core = core
    }

    /// "look" says what a list is, "plan" lists the pieces to fetch. Empty when the script failed.
    func call(_ name: String, _ text: String, _ url: URL) -> [String: Any] {
        let made = core.invokeMethod(name, withArguments: [text, url.absoluteString])
        ctx.exception = nil
        return made?.toDictionary() as? [String: Any] ?? [:]
    }

    func muxer() -> JSValue? {
        core.objectForKeyedSubscript("Muxer")?.construct(withArguments: [])
    }

    /// Hands one piece to the converter and returns the MP4 bytes it made of it.
    func feed(_ muxer: JSValue, _ piece: Data, start: Bool, jump: Bool) throws -> Data {
        guard let bytes = array(piece), let made = muxer.invokeMethod("feed", withArguments: [bytes, start, jump]) else {
            throw PieceJob.Fail(reason: sorry)
        }
        if ctx.exception != nil {
            ctx.exception = nil
            throw PieceJob.Fail(reason: sorry)
        }
        guard let out = data(made) else { throw PieceJob.Fail(reason: sorry) }
        JSGarbageCollect(ctx.jsGlobalContextRef)             // the pieces are megabytes each; don't let them pile up
        return out
    }

    private func array(_ data: Data) -> JSValue? {
        let ref = ctx.jsGlobalContextRef
        var problem: JSValueRef?
        guard let made = JSObjectMakeTypedArray(ref, kJSTypedArrayTypeUint8Array, data.count, &problem), problem == nil else { return nil }
        if !data.isEmpty {
            guard let bytes = JSObjectGetTypedArrayBytesPtr(ref, made, &problem), problem == nil else { return nil }
            data.copyBytes(to: bytes.assumingMemoryBound(to: UInt8.self), count: data.count)
        }
        return JSValue(jsValueRef: made, in: ctx)
    }

    private func data(_ value: JSValue) -> Data? {
        let ref = ctx.jsGlobalContextRef
        var problem: JSValueRef?
        guard let object = value.jsValueRef,
              JSValueGetTypedArrayType(ref, object, &problem).rawValue == kJSTypedArrayTypeUint8Array.rawValue, problem == nil else { return nil }
        let count = JSObjectGetTypedArrayByteLength(ref, object, &problem)
        if count == 0 { return Data() }
        let offset = JSObjectGetTypedArrayByteOffset(ref, object, &problem)
        guard let bytes = JSObjectGetTypedArrayBytesPtr(ref, object, &problem), problem == nil else { return nil }
        return Data(bytes: bytes + offset, count: count)     // the pointer is the start of the whole buffer, the array may begin later
    }
}

/// Saves a video that a website delivers in many small pieces (HLS) as one normal MP4:
/// fetch the list, fetch every piece (a few at a time), unscramble it if it has a key, convert, join,
/// and let iOS write the result as a plain MP4 (together with the sound, if that comes as a list of its own).
final class PieceJob {
    struct Fail: Error { let reason: String }
    private enum Outcome { case done, keep, unreadable }

    let id: String
    private let video: URL, audio: URL?
    private let headers: [String: String]
    private let name: String, source: String?
    private let report: ([String: Any]) -> Void          // always called on the main thread
    private let queue = DispatchQueue(label: "hiyaa.pieces", qos: .utility)
    private let session: URLSession
    private let lock = NSLock()
    private var stopped = false, held = false
    private var keys: [String: Data] = [:]
    private var received: Int64 = 0, part = 0, parts = 0
    var trust = false                                    // self-test only: believe what the pieces claim about their length

    init(id: String, video: URL, audio: URL?, headers: [String: String], cookies: [HTTPCookie], name: String, source: String?,
         report: @escaping ([String: Any]) -> Void) {
        self.id = id
        self.video = video
        self.audio = audio
        self.headers = headers
        self.name = name
        self.source = source
        self.report = report
        let config = URLSessionConfiguration.ephemeral       // its cookie jar lives in memory and belongs to this download alone
        config.httpCookieAcceptPolicy = .always
        config.timeoutIntervalForRequest = 30
        cookies.forEach { config.httpCookieStorage?.setCookie($0) }
        session = URLSession(configuration: config)
    }

    func start() {
        queue.async { self.run() }
    }

    func cancel() {
        lock.lock(); stopped = true; lock.unlock()
        session.getAllTasks { $0.forEach { $0.cancel() } }   // the session itself stays usable until the job has wound down
    }

    private var isStopped: Bool {
        lock.lock(); defer { lock.unlock() }
        return stopped
    }

    /// Paused: the pieces on their way still arrive, the next ones wait.
    func hold(_ on: Bool) {
        lock.lock(); held = on; lock.unlock()
    }

    private var isHeld: Bool {
        lock.lock(); defer { lock.unlock() }
        return held
    }

    /// For the quality question: the choices and the length, or why this video can't be saved.
    static func info(_ url: URL, headers: [String: String], cookies: [HTTPCookie], done: @escaping ([String: Any]) -> Void) {
        let job = PieceJob(id: "", video: url, audio: nil, headers: headers, cookies: cookies, name: "", source: nil, report: { _ in })
        job.queue.async {
            let result = job.lookUp()
            job.session.finishTasksAndInvalidate()
            DispatchQueue.main.async { done(result) }
        }
    }

    private func lookUp() -> [String: Any] {
        do {
            guard let core = PieceCore() else { return ["error": sorry] }
            let (data, from) = try fetch(video)
            let seen = core.call("look", String(decoding: data, as: UTF8.self), from)
            var inner = seen
            var variants: [[String: Any]] = []
            if seen["kind"] as? String == "master" {
                variants = seen["variants"] as? [[String: Any]] ?? []
                guard let first = URL(string: variants.first?["url"] as? String ?? "") else { return ["error": sorry] }
                let (list, base) = try fetch(first)          // one quality is read for the length, and to see early whether it can be saved at all
                inner = core.call("look", String(decoding: list, as: UTF8.self), base)
            }
            if let problem = inner["problem"] as? String, !problem.isEmpty { return ["error": problem] }
            guard inner["kind"] as? String == "media" else { return ["error": sorry] }
            return ["duration": inner["duration"] as? Double ?? 0, "variants": variants]
        } catch let fail as Fail {
            return ["error": "Couldn't read this video (" + fail.reason + ")."]
        } catch {
            return ["error": sorry]
        }
    }

    private func run() {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("hiyaa-pieces-" + UUID().uuidString, isDirectory: true)
        defer {
            try? FileManager.default.removeItem(at: dir)
            session.finishTasksAndInvalidate()
        }
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            guard let core = PieceCore() else { throw Fail(reason: sorry) }
            // both lists first, so the progress can count every piece
            var lists: [(items: [[String: Any]], file: URL)] = []
            let items = try plan(core, video)
            lists.append((items, dir.appendingPathComponent("picture.mp4")))
            if let audio = audio {
                let sound = try plan(core, audio)
                lists.append((sound, dir.appendingPathComponent("sound.mp4")))
            }
            parts = lists.reduce(0) { $0 + $1.items.count }
            for list in lists { try save(core, list.items, to: list.file) }

            let files = lists.map { $0.file }
            let out = dir.appendingPathComponent("out.mp4")
            let believe = trust
            let outcome = Box((Outcome.unreadable, ""))
            let done = DispatchSemaphore(value: 0)
            Task.detached {
                outcome.value = await PieceJob.combine(files, believe: believe, into: out)
                done.signal()
            }
            done.wait()
            let how = outcome.value.1
            var result = out
            switch outcome.value.0 {
            case .done:
                break
            case .keep where files.count == 1:
                result = files[0]                            // iOS didn't rewrite it; the joined file itself still plays
            default:
                throw Fail(reason: (files.count == 1 ? sorry : "couldn't join picture and sound") + " (" + how + ")")
            }
            if isStopped { throw Fail(reason: "") }
            let rewritten = result == out
            guard let stashed = VideoStore.shared.stash(result, move: true, name: name, ext: "mp4") else { throw Fail(reason: "couldn't save the file") }
            DispatchQueue.main.async {
                VideoStore.shared.register(stashed, source: self.source)
                self.report(["id": self.id, "state": "done", "rewritten": rewritten, "how": how])
            }
        } catch {
            let cancelled = isStopped
            let reason = (error as? Fail)?.reason ?? "something went wrong"
            DispatchQueue.main.async {
                self.report(cancelled ? ["id": self.id, "state": "cancelled"] : ["id": self.id, "state": "failed", "reason": reason])
            }
        }
    }

    private func plan(_ core: PieceCore, _ url: URL) throws -> [[String: Any]] {
        let (data, from) = try fetch(url)
        let made = core.call("plan", String(decoding: data, as: UTF8.self), from)
        if let problem = made["problem"] as? String, !problem.isEmpty { throw Fail(reason: problem) }
        guard let items = made["items"] as? [[String: Any]], !items.isEmpty else { throw Fail(reason: sorry) }
        return items
    }

    /// Fetches the pieces of one list in order and writes what the converter makes of them into one file.
    private func save(_ core: PieceCore, _ items: [[String: Any]], to file: URL) throws {
        guard let muxer = core.muxer(), FileManager.default.createFile(atPath: file.path, contents: nil),
              let handle = try? FileHandle(forWritingTo: file) else { throw Fail(reason: "couldn't save the file") }
        defer { try? handle.close() }
        var wrote = 0
        var at = 0
        while at < items.count {
            while isHeld && !isStopped { Thread.sleep(forTimeInterval: 0.2) }     // shortcut: looks five times a second; fine for one waiting download thread each
            if isStopped { throw Fail(reason: "") }
            let batch = Array(items[at..<min(at + 4, items.count)])
            at += batch.count
            let fetched = try fetchAll(batch)
            for (item, raw) in zip(batch, fetched) {
                try autoreleasepool {
                    var piece = raw
                    if let key = item["key"] as? String, !key.isEmpty {
                        piece = try unscramble(raw, key: try self.key(key), iv: bytes(hex: item["iv"] as? String ?? ""))
                    }
                    let made = try core.feed(muxer, piece, start: item["init"] as? Bool == true, jump: item["jump"] as? Bool == true)
                    do { try handle.write(contentsOf: made) } catch { throw Fail(reason: "couldn't save the file (is the iPhone full?)") }
                    wrote += made.count
                }
                part += 1
                received += Int64(raw.count)
            }
            if isStopped { throw Fail(reason: "") }
            let update: [String: Any] = ["id": id, "state": "loading", "received": received, "total": 0, "parts": parts, "part": part]
            DispatchQueue.main.async { self.report(update) }
        }
        if wrote == 0 { throw Fail(reason: sorry) }
    }

    /// A few pieces at the same time; the answers come back in the order of the list.
    private func fetchAll(_ items: [[String: Any]]) throws -> [Data] {
        let results = Box([Result<Data, Error>?](repeating: nil, count: items.count))
        let group = DispatchGroup()
        let guardian = NSLock()
        for (i, item) in items.enumerated() {
            group.enter()
            DispatchQueue.global(qos: .utility).async {
                let result = Result<Data, Error>(catching: {
                    guard let url = URL(string: item["url"] as? String ?? "") else { throw Fail(reason: sorry) }
                    return try self.fetch(url, range: item["range"] as? [Int]).0
                })
                guardian.lock(); results.value[i] = result; guardian.unlock()
                group.leave()
            }
        }
        group.wait()
        return try results.value.map { try $0?.get() ?? Data() }
    }

    /// One request, tried up to three times. Also returns the address the answer really came from (after redirects).
    private func fetch(_ url: URL, range: [Int]? = nil) throws -> (Data, URL) {
        var request = URLRequest(url: url)
        headers.forEach { request.setValue($0.value, forHTTPHeaderField: $0.key) }
        if let r = range, r.count == 2 { request.setValue("bytes=\(r[0])-\(r[0] + r[1] - 1)", forHTTPHeaderField: "Range") }
        var last = Fail(reason: "connection problem")
        for attempt in 0..<3 {
            if isStopped { throw Fail(reason: "") }
            let answer = Box<Result<(Data, URL), Fail>?>(nil)
            let done = DispatchSemaphore(value: 0)
            session.dataTask(with: request) { data, response, error in
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                if let data = data, error == nil, (200..<300).contains(status) {
                    var body = data
                    if let r = range, r.count == 2, status == 200, data.count >= r[0] + r[1] {      // the server sent the whole file instead of the part
                        body = data.subdata(in: r[0]..<(r[0] + r[1]))
                    }
                    answer.value = .success((body, response?.url ?? url))
                } else if let code = (error as? URLError)?.code {
                    answer.value = .failure(Fail(reason: Downloads.reason(for: code)))
                } else {
                    answer.value = .failure(Fail(reason: "the server said no (\(status))"))
                }
                done.signal()
            }.resume()
            done.wait()
            switch answer.value {
            case .success(let got)?: return got
            case .failure(let why)?: last = why
            case nil: break
            }
            if attempt < 2 { Thread.sleep(forTimeInterval: 0.7 * Double(attempt + 1)) }
        }
        throw last
    }

    private func key(_ link: String) throws -> Data {
        if let known = keys[link] { return known }
        guard let url = URL(string: link) else { throw Fail(reason: sorry) }
        let data = try fetch(url).0
        keys[link] = data
        return data
    }

    private func bytes(hex: String) -> Data {
        var out = Data()
        var rest = Substring(hex)
        while rest.count >= 2 {
            out.append(UInt8(rest.prefix(2), radix: 16) ?? 0)
            rest = rest.dropFirst(2)
        }
        return out
    }

    /// AES-128 (CBC), the one scrambling of HLS that only needs a key file.
    private func unscramble(_ data: Data, key: Data, iv: Data) throws -> Data {
        guard key.count == kCCKeySizeAES128, iv.count == kCCBlockSizeAES128 else { throw Fail(reason: sorry) }
        let room = data.count + kCCBlockSizeAES128
        var out = Data(count: room)
        var moved = 0
        let status = out.withUnsafeMutableBytes { o in
            data.withUnsafeBytes { d in
                key.withUnsafeBytes { k in
                    iv.withUnsafeBytes { v in
                        CCCrypt(CCOperation(kCCDecrypt), CCAlgorithm(kCCAlgorithmAES), CCOptions(kCCOptionPKCS7Padding),
                                k.baseAddress, kCCKeySizeAES128, v.baseAddress, d.baseAddress, data.count, o.baseAddress, room, &moved)
                    }
                }
            }
        }
        guard Int(status) == kCCSuccess else { throw Fail(reason: sorry) }
        return out.subdata(in: 0..<moved)
    }

    private static func describe(_ error: Error?) -> String {
        guard let e = error as NSError? else { return "no reason given" }
        let under = (e.userInfo[NSUnderlyingErrorKey] as? NSError).map { " / \($0.domain) \($0.code)" } ?? ""
        return "\(e.localizedDescription) [\(e.domain) \(e.code)\(under)]"
    }

    /// Where a track's pictures or sound really end, found by walking through everything that is stored.
    /// The last one counts with a normal length: a last picture that claims to stay for seconds is the same false claim.
    private static func storedEnd(_ track: AVAssetTrack, of asset: AVAsset) -> Double? {
        guard let reader = try? AVAssetReader(asset: asset) else { return nil }
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: nil)
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { return nil }
        reader.add(output)
        guard reader.startReading() else { return nil }
        var end = -Double.infinity, tail = 0.0, usual = Double.infinity      // tail: how long the very last sample claims to last
        var more = true
        while more {
            autoreleasepool {
                guard let sample = output.copyNextSampleBuffer() else { more = false; return }
                let at = CMSampleBufferGetPresentationTimeStamp(sample).seconds, count = CMSampleBufferGetNumSamples(sample)
                let length = CMSampleBufferGetDuration(sample).seconds
                guard at.isFinite, count > 0, length.isFinite, length > 0 else { return }
                // one handed-out bundle holds one picture or many bits of sound; each sample's own length is in its timing list
                var listed: CMItemCount = 0
                _ = CMSampleBufferGetSampleTimingInfoArray(sample, entryCount: 0, arrayToFill: nil, entriesNeededOut: &listed)
                var timing = [CMSampleTimingInfo](repeating: CMSampleTimingInfo(), count: max(listed, 0))
                if listed > 0 { _ = CMSampleBufferGetSampleTimingInfoArray(sample, entryCount: listed, arrayToFill: &timing, entriesNeededOut: nil) }
                let each = timing.map { $0.duration.seconds }.filter { $0.isFinite && $0 > 0 }
                usual = min(usual, each.min() ?? length / Double(count))
                if at + length > end {
                    end = at + length
                    tail = each.last ?? length / Double(count)
                }
            }
        }
        guard reader.status == .completed, end.isFinite, usual.isFinite else { return nil }
        return end - max(0, tail - max(3 * usual, 0.1))
    }

    /// The last step: one normal MP4 out of the picture file and, if there is one, the sound file. Nothing is re-encoded.
    /// The text says what happened, with iOS's error numbers if it failed.
    ///
    /// Where a track ends is not taken from what the pieces claim about themselves: X's pieces claim a longer video than
    /// they hold, and the saved video then ended in a frozen picture without sound. ("believe" is the old way, for the self-test.)
    private static func combine(_ files: [URL], believe: Bool, into out: URL) async -> (Outcome, String) {
        // a track only knows its file loosely: the opened files have to stay alive while their tracks are used
        var picked: [(asset: AVURLAsset, track: AVAssetTrack, range: CMTimeRange)] = []
        var said: [String] = []
        for file in files {
            let asset = AVURLAsset(url: file, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
            guard let tracks = try? await asset.load(.tracks) else { continue }
            for track in tracks where track.mediaType == .video || track.mediaType == .audio {
                if picked.contains(where: { $0.track.mediaType == track.mediaType }) { continue }     // one picture and one sound track
                guard var range = try? await track.load(.timeRange), range.duration.seconds > 0 else { continue }
                var text = track.mediaType == .video ? "picture " : "sound "
                // only a clear difference counts (a quarter second): everything below is rounding, and nobody sees it
                if !believe, let end = storedEnd(track, of: asset), end > range.start.seconds, range.end.seconds - end > 0.25 {
                    text += String(format: "%.2f s (the pieces claimed %.2f s)", end - range.start.seconds, range.duration.seconds)
                    range = CMTimeRange(start: range.start, end: CMTime(seconds: end, preferredTimescale: 90000))
                } else {
                    text += String(format: "%.2f s", range.duration.seconds)
                }
                said.append(text)
                picked.append((asset, track, range))
            }
        }
        guard !picked.isEmpty, let earliest = picked.map({ $0.range.start }).min() else { return (.unreadable, "iOS found no picture or sound in the joined file") }
        var notes = [said.joined(separator: ", ")]

        // Picture and sound from one file keep their distance to each other. When they came as two lists they start
        // together: their own clocks say nothing about each other.
        // (That the first picture is due right at the start is seen to earlier, where the pieces are converted.)
        let whole = AVMutableComposition()
        var built = true
        for (_, track, range) in picked {
            let at = files.count == 1 ? range.start - earliest : CMTime.zero
            guard let copy = whole.addMutableTrack(withMediaType: track.mediaType, preferredTrackID: kCMPersistentTrackID_Invalid) else { built = false; break }
            do { try copy.insertTimeRange(range, of: track, at: at) } catch { notes.append("insert: " + describe(error)); built = false; break }
            if track.mediaType == .video, let turn = try? await track.load(.preferredTransform) { copy.preferredTransform = turn }
        }
        if built, let export = AVAssetExportSession(asset: whole, presetName: AVAssetExportPresetPassthrough) {
            export.outputURL = out
            export.outputFileType = .mp4
            export.shouldOptimizeForNetworkUse = true
            await export.export()
            withExtendedLifetime(picked) {}                  // the opened files stay until the export is through
            if export.status == .completed { return (.done, notes[0] + "; export") }
            notes.append("export: " + describe(export.error))
        }
        return (.keep, notes.joined(separator: "; "))
    }
}
