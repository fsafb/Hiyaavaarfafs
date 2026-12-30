import UIKit
import AVFoundation

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // video sound also plays when the phone is on silent
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        VideoStore.shared.purgeOldTrash()
        if CommandLine.arguments.contains("-uitest") { VideoStore.shared.seedSamples() }
        return true
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let web = WebViewController()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: windowScene)
        w.backgroundColor = WebViewController.background
        w.rootViewController = web
        w.makeKeyAndVisible()
        window = w
        open(connectionOptions.urlContexts)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        open(URLContexts)
    }

    /// A video shared or opened into Hiyaa from another app.
    private func open(_ contexts: Set<UIOpenURLContext>) {
        for context in contexts {
            let url = context.url
            guard url.isFileURL else { continue }
            DispatchQueue.global(qos: .userInitiated).async {
                let scoped = url.startAccessingSecurityScopedResource()
                // files handed over by iOS land in an Inbox folder; those are moved so no second copy stays behind
                let stashed = VideoStore.shared.stash(url, move: url.path.contains("/Inbox/"), name: nil)
                if scoped { url.stopAccessingSecurityScopedResource() }
                DispatchQueue.main.async {
                    if let s = stashed { VideoStore.shared.register(s) }
                }
            }
        }
    }
}
