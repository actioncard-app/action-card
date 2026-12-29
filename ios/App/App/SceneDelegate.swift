import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let privacyCover = UIView()

    func sceneWillResignActive(_ scene: UIScene) {
        guard let window else { return }
        privacyCover.frame = window.bounds
        privacyCover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        privacyCover.backgroundColor = .systemBackground
        window.addSubview(privacyCover)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        privacyCover.removeFromSuperview()
    }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        OpenInPlugin.enqueue(connectionOptions.urlContexts)
        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = MainViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        OpenInPlugin.enqueue(URLContexts)
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/// A delivery belongs to the native scene, not a particular WKWebView process.
/// Capacitor's lastURL can outlive the WebView, so use appUrlOpen only as a wake-up.
@objc(OpenInPlugin)
public class OpenInPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OpenInPlugin"
    public let jsName = "OpenIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pending", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "acknowledge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise)
    ]

    // Accessed exclusively on the main queue. Reopening the same URL gets a fresh token.
    private static var deliveries: [(token: String, url: URL)] = []

    static func enqueue(_ contexts: Set<UIOpenURLContext>) {
        for context in contexts where context.url.isFileURL {
            deliveries.append((UUID().uuidString, context.url))
        }
    }

    @objc func pending(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["files": Self.deliveries.map { ["token": $0.token, "url": $0.url.absoluteString] }])
        }
    }

    @objc func acknowledge(_ call: CAPPluginCall) {
        let token = call.getString("token")
        DispatchQueue.main.async {
            guard let index = Self.deliveries.firstIndex(where: { $0.token == token }) else {
                call.resolve()
                return
            }
            let url = Self.deliveries.remove(at: index).url
            let manager = FileManager.default
            if let documents = manager.urls(for: .documentDirectory, in: .userDomainMask).first {
                let inbox = documents.resolvingSymlinksInPath().appendingPathComponent("Inbox", isDirectory: true)
                // Compare actual directories, never suffixes or a path supplied by JavaScript.
                let parent = url.deletingLastPathComponent().resolvingSymlinksInPath()
                if parent.path == inbox.path, url.resolvingSymlinksInPath().deletingLastPathComponent().path == inbox.path,
                   (try? url.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true {
                    do { try manager.removeItem(at: url) }
                    catch { call.reject("Could not remove Inbox copy"); return }
                }
            }
            call.resolve()
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            Self.deliveries.removeAll()
            call.resolve()
        }
    }
}
