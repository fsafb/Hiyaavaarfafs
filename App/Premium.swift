import AVFoundation
import LocalAuthentication
import UIKit

/// The iPhone side of the pretend Premium: the real Face ID scan, the pay sound, the little buzzes, and cutting a video shorter.
/// What Premium is, when it ends and what it unlocks is decided by the pages (web/premium.js); no money is involved anywhere.
final class Premium: NSObject, AVAudioPlayerDelegate {
    static let shared = Premium()
    private var player: AVAudioPlayer?
    private var before: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?   // how the sound was set up before the pay sound

    /// The plain Face ID scan of the iPhone. Answers ["ok": true], or ["ok": false, "why": cancelled | failed | locked | none].
    func faceID(reason: String, done: @escaping ([String: Any]) -> Void) {
        let context = LAContext()
        context.localizedFallbackTitle = ""                  // Face ID only, no "Enter Passcode" button
        var problem: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &problem) else {
            let locked = LAError.Code(rawValue: problem?.code ?? 0) == .biometryLockout
            done(["ok": false, "why": locked ? "locked" : "none"])
            return
        }
        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { ok, error in
            var why = "failed"
            switch LAError.Code(rawValue: (error as NSError?)?.code ?? 0) {
            case .userCancel?, .systemCancel?, .appCancel?: why = "cancelled"
            case .biometryLockout?: why = "locked"
            default: break
            }
            DispatchQueue.main.async { done(ok ? ["ok": true] : ["ok": false, "why": why]) }
        }
    }

    /// The pay sound and the success buzz. The sound plays even when the iPhone is on silent, and over music instead of stopping it.
    func celebrate() {
        buzz("success")
        guard let file = Bundle.main.url(forResource: "pay", withExtension: "wav"), let made = try? AVAudioPlayer(contentsOf: file) else { return }
        let session = AVAudioSession.sharedInstance()
        if before == nil { before = (session.category, session.mode, session.categoryOptions) }
        try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
        try? session.setActive(true)
        made.delegate = self
        player = made
        made.prepareToPlay()
        made.play()
    }

    /// Afterwards the sound setup is put back exactly as it was. It is not switched off: the videos of the app use the same one,
    /// and switching it off behind their back left the player without sound.
    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        self.player = nil
        if let was = before { try? AVAudioSession.sharedInstance().setCategory(was.0, mode: was.1, options: was.2) }
        before = nil
    }

    func buzz(_ kind: String) {
        let maker = UINotificationFeedbackGenerator()
        maker.notificationOccurred(kind == "success" ? .success : kind == "warning" ? .warning : .error)
    }

    /// Cuts a video to the part between two times and writes it as a new MP4. Tries without re-encoding first.
    static func cut(_ source: URL, from: Double, to: Double, done: @escaping (URL?) -> Void) {
        Task.detached(priority: .userInitiated) {
            let asset = AVURLAsset(url: source, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
            let range = CMTimeRange(start: CMTime(seconds: from, preferredTimescale: 600), end: CMTime(seconds: to, preferredTimescale: 600))
            let out = FileManager.default.temporaryDirectory.appendingPathComponent("hiyaa-cut-" + UUID().uuidString + ".mp4")
            var result: URL?
            for preset in [AVAssetExportPresetPassthrough, AVAssetExportPresetHighestQuality] {
                guard let export = AVAssetExportSession(asset: asset, presetName: preset) else { continue }
                try? FileManager.default.removeItem(at: out)
                export.outputURL = out
                export.outputFileType = .mp4
                export.timeRange = range
                export.shouldOptimizeForNetworkUse = true
                await export.export()
                if export.status == .completed { result = out; break }
            }
            let made = result
            await MainActor.run { done(made) }
        }
    }
}
