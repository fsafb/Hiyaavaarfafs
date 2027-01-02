import Foundation
import AVFoundation
import ImageIO
import UIKit

/// One video in the private list.
struct VideoItem: Codable {
    var id: String
    var name: String
    var file: String          // file name inside the videos folder
    var size: Int64
    var duration: Double
    var width: Int
    var height: Int
    var added: Double
    var trashedAt: Double?
    var hasThumb: Bool
    var source: String?       // where a download came from, to warn before saving it twice
    var folder: String?       // nil = the main list
}

/// Keeps the videos in a private folder that the Files app and the iPhone's search never see.
/// The list itself is only read and changed on the main thread.
final class VideoStore: @unchecked Sendable {
    static let shared = VideoStore()
    static let didChange = Notification.Name("HiyaaLibraryChanged")

    struct Stashed { let id: String; let dest: URL; let name: String }

    /// Pictures live in the same list as videos; what a file is, is told by its ending.
    static let pictureTypes: [String: String] = ["image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/heic": "heic"]
    static func isPicture(_ file: String) -> Bool {
        let ending = (file as NSString).pathExtension.lowercased()
        return ending == "jpeg" || pictureTypes.values.contains(ending)
    }

    let baseDir: URL            // the web view may read everything in here
    let videosDir: URL
    let thumbsDir: URL
    private let indexURL: URL
    private let shareDir: URL
    private var items: [VideoItem] = []

    private init() {
        let fm = FileManager.default
        var base = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Hiyaa", isDirectory: true)
        videosDir = base.appendingPathComponent("videos", isDirectory: true)
        thumbsDir = base.appendingPathComponent("thumbs", isDirectory: true)
        indexURL = base.appendingPathComponent("index.json")
        shareDir = fm.temporaryDirectory.appendingPathComponent("share", isDirectory: true)
        baseDir = base
        try? fm.createDirectory(at: videosDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: thumbsDir, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true                      // big private files stay out of iCloud backups
        try? base.setResourceValues(values)
        if let data = try? Data(contentsOf: indexURL), let list = try? JSONDecoder().decode([VideoItem].self, from: data) {
            items = list
        }
    }

    private func saveIndex() {
        if let data = try? JSONEncoder().encode(items) { try? data.write(to: indexURL, options: .atomic) }
    }

    // MARK: reading

    func list() -> [[String: Any]] {
        items.filter { $0.trashedAt == nil }.map { v in
            ["id": v.id, "name": v.name, "src": videosDir.appendingPathComponent(v.file).absoluteString,
             "thumb": v.hasThumb ? thumbsDir.appendingPathComponent(v.id + ".jpg").absoluteString : "",
             "size": v.size, "duration": v.duration, "width": v.width, "height": v.height, "added": v.added, "source": v.source ?? "", "folder": v.folder ?? "",
             "kind": VideoStore.isPicture(v.file) ? "image" : "video"]
        }
    }

    func storage() -> [String: Any] {
        let used = items.filter { $0.trashedAt == nil }.reduce(Int64(0)) { $0 + $1.size }
        let free: Int64 = (try? videosDir.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?
            .volumeAvailableCapacityForImportantUsage ?? 0
        let trashed = items.filter { $0.trashedAt != nil }
        return ["used": used, "free": free, "trashCount": trashed.count, "trashBytes": trashed.reduce(Int64(0)) { $0 + $1.size }]
    }

    /// Links with readable file names for the share sheet. They point at the same data, so nothing is copied.
    func shareURLs(for ids: [String]) -> [URL] {
        let fm = FileManager.default
        try? fm.removeItem(at: shareDir)
        try? fm.createDirectory(at: shareDir, withIntermediateDirectories: true)
        var out: [URL] = []
        for v in items where ids.contains(v.id) {
            let source = videosDir.appendingPathComponent(v.file)
            let ext = source.pathExtension
            let clean = v.name.components(separatedBy: CharacterSet(charactersIn: "/\\:?%*|\"<>")).joined(separator: " ")
            var link = shareDir.appendingPathComponent((clean.isEmpty ? "video" : clean) + "." + ext)
            var n = 2
            while fm.fileExists(atPath: link.path) {
                link = shareDir.appendingPathComponent(clean + " " + String(n) + "." + ext); n += 1
            }
            if (try? fm.linkItem(at: source, to: link)) != nil { out.append(link) } else { out.append(source) }
        }
        return out
    }

    // MARK: changing

    /// What is in the trash, for the page that lets single videos be put back.
    func trashList() -> [[String: Any]] {
        items.filter { $0.trashedAt != nil }.map { v in
            ["id": v.id, "name": v.name, "size": v.size, "trashedAt": v.trashedAt ?? 0,
             "thumb": v.hasThumb ? thumbsDir.appendingPathComponent(v.id + ".jpg").absoluteString : ""]
        }
    }

    /// Where a video's file is, with its name and folder. Nil for videos in the trash.
    func entry(_ id: String) -> (url: URL, name: String, folder: String?)? {
        guard let v = items.first(where: { $0.id == id && $0.trashedAt == nil }) else { return nil }
        return (videosDir.appendingPathComponent(v.file), v.name, v.folder)
    }

    /// "Make smaller" puts a newly written file in a video's place: the same entry, name, folder and preview picture, a new size.
    func swap(_ id: String, with file: URL) -> Bool {
        guard let i = items.firstIndex(where: { $0.id == id }) else { return false }
        let dest = videosDir.appendingPathComponent(items[i].file)
        guard (try? FileManager.default.replaceItemAt(dest, withItemAt: file)) != nil else { return false }
        items[i].size = ((try? FileManager.default.attributesOfItem(atPath: dest.path))?[.size] as? NSNumber)?.int64Value ?? items[i].size
        saveIndex()
        NotificationCenter.default.post(name: VideoStore.didChange, object: nil)
        return true
    }

    func rename(_ id: String, to name: String) {
        guard let i = items.firstIndex(where: { $0.id == id }), !name.isEmpty else { return }
        items[i].name = name
        saveIndex()
    }

    func move(_ ids: [String], to folder: String) {
        for i in items.indices where ids.contains(items[i].id) { items[i].folder = folder.isEmpty ? nil : folder }
        saveIndex()
    }

    /// Removes videos that are in the trash for good. Videos that are not in the trash are never touched.
    func purge(_ ids: [String]) {
        let gone = items.filter { $0.trashedAt != nil && ids.contains($0.id) }
        for v in gone {
            try? FileManager.default.removeItem(at: videosDir.appendingPathComponent(v.file))
            try? FileManager.default.removeItem(at: thumbsDir.appendingPathComponent(v.id + ".jpg"))
        }
        items.removeAll { $0.trashedAt != nil && ids.contains($0.id) }
        saveIndex()
    }

    func trash(_ ids: [String]) {
        let now = Date().timeIntervalSince1970
        for i in items.indices where ids.contains(items[i].id) { items[i].trashedAt = now }
        saveIndex()
    }

    func restore(_ ids: [String]) {
        for i in items.indices where ids.contains(items[i].id) { items[i].trashedAt = nil }
        saveIndex()
    }

    /// Videos that sat in the trash for 30 days are removed for good.
    func purgeOldTrash() {
        removeTrashed(before: Date().timeIntervalSince1970 - 30 * 86400)
    }

    func emptyTrash() {
        removeTrashed(before: .infinity)
    }

    private func removeTrashed(before limit: Double) {
        let gone = items.filter { ($0.trashedAt ?? .infinity) < limit }
        guard !gone.isEmpty else { return }
        for v in gone {
            try? FileManager.default.removeItem(at: videosDir.appendingPathComponent(v.file))
            try? FileManager.default.removeItem(at: thumbsDir.appendingPathComponent(v.id + ".jpg"))
        }
        items.removeAll { ($0.trashedAt ?? .infinity) < limit }
        saveIndex()
    }

    /// Step 1, any thread: put the file into the private folder. Returns nil if that failed.
    func stash(_ source: URL, move: Bool, name: String?, ext: String? = nil) -> Stashed? {
        let id = UUID().uuidString.lowercased()
        let ext = ext ?? (source.pathExtension.isEmpty ? "mp4" : source.pathExtension.lowercased())
        let dest = videosDir.appendingPathComponent(id + "." + ext)
        let fm = FileManager.default
        if !(move && (try? fm.moveItem(at: source, to: dest)) != nil) {      // moving is instant; copy when it isn't allowed
            do { try fm.copyItem(at: source, to: dest) } catch { return nil }
        }
        let shown = (name?.isEmpty == false ? name! : source.deletingPathExtension().lastPathComponent)
        return Stashed(id: id, dest: dest, name: shown)
    }

    /// Step 2, main thread: add it to the list, then read its length, size and a preview picture.
    func register(_ s: Stashed, source: String? = nil) {
        let size = ((try? FileManager.default.attributesOfItem(atPath: s.dest.path))?[.size] as? NSNumber)?.int64Value ?? 0
        items.append(VideoItem(id: s.id, name: s.name, file: s.dest.lastPathComponent, size: size, duration: 0, width: 0, height: 0,
                               added: Date().timeIntervalSince1970, trashedAt: nil, hasThumb: false, source: source))
        saveIndex()
        NotificationCenter.default.post(name: VideoStore.didChange, object: nil)
        probe(id: s.id, url: s.dest)
    }

    private func probe(id: String, url: URL) {
        let thumbURL = thumbsDir.appendingPathComponent(id + ".jpg")
        Task.detached(priority: .utility) {
            if VideoStore.isPicture(url.lastPathComponent) {         // a picture: its size, and a small copy of it for the list
                var result = (0.0, 0, 0, false)
                if let source = CGImageSourceCreateWithURL(url as CFURL, nil) {
                    if let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] {
                        result.1 = (facts[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0
                        result.2 = (facts[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0
                    }
                    let small: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                                  kCGImageSourceThumbnailMaxPixelSize: 480]
                    if let made = CGImageSourceCreateThumbnailAtIndex(source, 0, small as CFDictionary),
                       let data = UIImage(cgImage: made).jpegData(compressionQuality: 0.8) {
                        result.3 = (try? data.write(to: thumbURL, options: .atomic)) != nil
                    }
                }
                let found = result
                await MainActor.run { VideoStore.shared.finishProbe(id: id, result: found) }
                return
            }
            let asset = AVURLAsset(url: url)
            var duration = 0.0
            var width = 0
            var height = 0
            if let d = try? await asset.load(.duration), d.seconds.isFinite { duration = d.seconds }
            if let track = try? await asset.loadTracks(withMediaType: .video).first,
               let (natural, transform) = try? await track.load(.naturalSize, .preferredTransform) {
                let box = CGRect(origin: .zero, size: natural).applying(transform)
                width = Int(abs(box.width).rounded())
                height = Int(abs(box.height).rounded())
            }
            var thumbOK = false
            let generator = AVAssetImageGenerator(asset: asset)
            generator.appliesPreferredTrackTransform = true
            generator.maximumSize = CGSize(width: 480, height: 480)
            let at = CMTime(seconds: min(1.0, duration / 2), preferredTimescale: 600)
            if let made = try? await generator.image(at: at), let data = UIImage(cgImage: made.image).jpegData(compressionQuality: 0.8) {
                thumbOK = (try? data.write(to: thumbURL, options: .atomic)) != nil
            }
            let result = (duration, width, height, thumbOK)
            await MainActor.run {
                VideoStore.shared.finishProbe(id: id, result: result)
            }
        }
    }

    private func finishProbe(id: String, result: (Double, Int, Int, Bool)) {
        guard let i = items.firstIndex(where: { $0.id == id }) else { return }
        items[i].duration = result.0
        items[i].width = result.1
        items[i].height = result.2
        items[i].hasThumb = result.3
        saveIndex()
        NotificationCenter.default.post(name: VideoStore.didChange, object: nil)
    }

    /// Only for the automatic screenshots: fills an empty list with the two tiny sample clips.
    func seedSamples() {
        guard items.isEmpty else { return }
        let all = Bundle.main.urls(forResourcesWithExtension: "mp4", subdirectory: nil) ?? []
        let samples = all.filter { $0.lastPathComponent.hasPrefix("sample-") }.sorted { $0.lastPathComponent < $1.lastPathComponent }
        for url in samples {
            if let s = stash(url, move: false, name: nil) { register(s) }
        }
    }
}

/// Small saved settings of the pages (sort order, folders, Premium …).
/// They live here and not in the web view, so clearing website data in the browser can never wipe them.
final class AppState {
    static let shared = AppState()

    private let file = VideoStore.shared.baseDir.appendingPathComponent("state.json")
    private var values: [String: Any] = [:]

    private init() {
        if let data = try? Data(contentsOf: file), let saved = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
            values = saved
        }
    }

    func set(_ key: String, _ value: Any?) {
        values[key] = value
        if let data = try? JSONSerialization.data(withJSONObject: values) { try? data.write(to: file, options: .atomic) }
    }

    func get(_ key: String) -> Any? { values[key] }

    var json: String {
        guard let data = try? JSONSerialization.data(withJSONObject: values), let text = String(data: data, encoding: .utf8) else { return "{}" }
        return text
    }
}
