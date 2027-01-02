import AVFoundation

/// "Make smaller": a saved video is written once more with the iPhone's own HEVC encoder, aimed at 60 % of its size.
/// The new file is only handed back when it is clearly smaller; otherwise the video stays as it is.
enum Shrink {
    private static var running = false

    /// progress: 0 ... 1, twice a second. done: the new file (in the temporary folder), or nil and the reason in plain words.
    static func run(_ file: URL, progress: @escaping (Double) -> Void, done: @escaping (URL?, String) -> Void) {
        guard !running else { done(nil, "another video is being made smaller right now"); return }
        let asset = AVURLAsset(url: file)
        guard let session = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHEVCHighestQuality) else {
            done(nil, "this video can't be converted on this iPhone")
            return
        }
        let before = (try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
        let mov = file.pathExtension.lowercased() == "mov"
        let out = FileManager.default.temporaryDirectory.appendingPathComponent("smaller-" + UUID().uuidString + (mov ? ".mov" : ".mp4"))
        session.outputURL = out
        session.outputFileType = mov ? .mov : .mp4
        session.shouldOptimizeForNetworkUse = true
        session.fileLengthLimit = Int64(Double(before) * 0.6)
        running = true
        let timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in progress(Double(session.progress)) }
        session.exportAsynchronously {
            DispatchQueue.main.async {
                timer.invalidate()
                running = false
                let after = (try? out.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
                if session.status == .completed, after > 0, Double(after) < Double(before) * 0.9 {
                    done(out, "")
                } else {
                    try? FileManager.default.removeItem(at: out)
                    done(nil, session.status == .completed ? "it is already about as small as it can get" : (session.error?.localizedDescription ?? "the conversion stopped"))
                }
            }
        }
    }
}
