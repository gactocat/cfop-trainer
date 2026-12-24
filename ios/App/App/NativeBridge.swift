import AuthenticationServices
import Capacitor
import CryptoKit
import Security
import StoreKit
import UIKit
import WebKit

@objc(NativeBridgePlugin)
public class NativeBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeBridgePlugin"
    public let jsName = "NativeBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setAppearance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ready", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sideStrip", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInWithApple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInWithGoogle", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAppStore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "debugLog", returnType: CAPPluginReturnPromise)
    ]
    /// The app's page on the App Store (docs/app-store/README.md).
    static let appStoreUrl = "https://apps.apple.com/app/id6814041928"
    private let signIn = NativeSignIn()

    private func query(_ call: CAPPluginCall) -> [String: Any]? {
        guard let key = call.getString("key"), key.hasPrefix("sb-"), key.count < 256 else {
            call.reject("Invalid session key")
            return nil
        }
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "com.gactocat.cfoptrainer.auth",
            kSecAttrAccount as String: key
        ]
    }

    @objc func get(_ call: CAPPluginCall) {
        guard var request = query(call) else { return }
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        if status == errSecItemNotFound {
            call.resolve(["value": NSNull()])
        } else if status == errSecSuccess, let data = result as? Data,
                  let value = String(data: data, encoding: .utf8) {
            call.resolve(["value": value])
        } else {
            call.reject("Could not read session", String(status))
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let request = query(call) else { return }
        guard let value = call.getString("value") else {
            call.reject("Missing session value")
            return
        }
        let attributes: [String: Any] = [
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        var status = SecItemUpdate(request as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(request.merging(attributes) { _, new in new } as CFDictionary, nil)
        }
        if status == errSecSuccess { call.resolve() }
        else { call.reject("Could not save session", String(status)) }
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let request = query(call) else { return }
        let status = SecItemDelete(request as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound { call.resolve() }
        else { call.reject("Could not remove session", String(status)) }
    }

    @objc func keepAwake(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = enabled
            call.resolve()
        }
    }

    @objc func setAppearance(_ call: CAPPluginCall) {
        let theme = call.getString("theme") ?? "system"
        DispatchQueue.main.async {
            // Kept for the next launch, so the cover and the web view's
            // background are in this theme before the page can say so.
            UserDefaults.standard.set(theme, forKey: TrainerViewController.themeKey)
            let style = TrainerViewController.style(of: theme)
            self.bridge?.viewController?.view.window?.overrideUserInterfaceStyle = style
            self.bridge?.viewController?.overrideUserInterfaceStyle = style
            self.bridge?.viewController?.setNeedsStatusBarAppearanceUpdate()
            call.resolve()
        }
    }

    // Sign in with Apple: the system's sheet, its ID token for Supabase.
    @objc func signInWithApple(_ call: CAPPluginCall) {
        guard let nonce = call.getString("nonce"), nonce.count == 64 else {
            call.reject("Invalid sign-in request")
            return
        }
        DispatchQueue.main.async { self.signIn.apple(nonce: nonce, window: self.bridge?.viewController?.view.window, call: call) }
    }

    // Google: its sign-in page in the system's authentication session, for
    // the app's OAuth client, then its ID token for Supabase.
    @objc func signInWithGoogle(_ call: CAPPluginCall) {
        guard let clientId = call.getString("clientId"), clientId.hasSuffix(".apps.googleusercontent.com"), clientId.count < 200,
              let nonce = call.getString("nonce"), nonce.count == 64 else {
            call.reject("Invalid sign-in request")
            return
        }
        DispatchQueue.main.async { self.signIn.google(clientId: clientId, nonce: nonce, window: self.bridge?.viewController?.view.window, call: call) }
    }

    // The side strip as it is now (iPhone Duo); later changes come as
    // "sideStrip" events (TrainerViewController.updateSideStrip).
    @objc func sideStrip(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let strip = (self.bridge?.viewController as? TrainerViewController)?.sideStrip
            call.resolve(["strip": strip ?? NSNull()])
        }
    }

    func sendSideStrip(_ strip: [String: Any]?) {
        notifyListeners("sideStrip", data: ["strip": strip ?? NSNull()])
    }

    // The app's version and build, the iOS version and the device's model,
    // for the update check, the review request and error reports
    // (lib/app-info.ts). A debug build can be told it is another version,
    // where to read the update config, to throw a test error and how many results
    // the review request counts to start from, through
    // launch arguments (-CFOPVersion 1.1); a release build never.
    @objc func appInfo(_ call: CAPPluginCall) {
        let bundle = Bundle.main
        var version = bundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        var info: [String: Any] = [
            "build": bundle.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "",
            "osVersion": UIDevice.current.systemVersion,
            "model": NativeBridgePlugin.model(),
            "debug": false
        ]
        #if DEBUG
        let defaults = UserDefaults.standard
        if let override = defaults.string(forKey: "CFOPVersion"), !override.isEmpty { version = override }
        info["debug"] = true
        info["configUrl"] = defaults.string(forKey: "CFOPConfigURL") ?? NSNull()
        info["testError"] = defaults.string(forKey: "CFOPTestError") ?? NSNull()
        info["reviewSeed"] = defaults.object(forKey: "CFOPReviewSeed").map { "\($0)" } ?? NSNull()
        #endif
        info["version"] = version
        call.resolve(info)
    }

    // The hardware model (iPhone17,1), the simulated one in the simulator.
    private static func model() -> String {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated }
        var system = utsname()
        uname(&system)
        return withUnsafeBytes(of: &system.machine) { raw in
            String(decoding: raw.prefix { $0 != 0 }, as: UTF8.self)
        }
    }

    // StoreKit's review request. The system decides whether it shows (at most
    // three times a year) and never says; the page decides when to ask
    // (lib/review-prompt.ts).
    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let scene = self.bridge?.viewController?.view.window?.windowScene else {
                call.resolve()
                return
            }
            AppStore.requestReview(in: scene)
            call.resolve()
        }
    }

    // The app's App Store page, or its page for writing a review.
    @objc func openAppStore(_ call: CAPPluginCall) {
        let review = call.getBool("review") ?? false
        guard let url = URL(string: NativeBridgePlugin.appStoreUrl + (review ? "?action=write-review" : "")) else {
            call.reject("Invalid App Store URL")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url)
            call.resolve()
        }
    }

    // A debug build's log line, for checks run on the simulator; nothing in a release build.
    @objc func debugLog(_ call: CAPPluginCall) {
        #if DEBUG
        NSLog("[cfop] %@", call.getString("message") ?? "")
        #endif
        call.resolve()
    }

    // The page has drawn its first screen: the launch cover goes.
    @objc func ready(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            (self.bridge?.viewController as? TrainerViewController)?.removeCover()
            call.resolve()
        }
    }
}

class TrainerViewController: CAPBridgeViewController {
    static let themeKey = "cfop.theme"
    // Written by the page through Preferences (lib/last-screen.ts).
    static let lastScreenKey = "CapacitorStorage.cfop:last-screen:v1"
    // The page's own background (globals.css), for behind the page.
    private static let background = UIColor(named: "PageBackground") ?? .systemBackground
    private var cover: UIView?
    private let bridgePlugin = NativeBridgePlugin()
    // A spike, for developer mode's Video frames screen (docs/video-frames.md).
    private let videoFrames = VideoFramesPlugin()
    #if CFOP_CAMERA
    private let cameraFrames = CameraFramesPlugin()
    #endif
    /// The side strip last sent to the page, nil where there is none.
    private(set) var sideStrip: [String: Any]?
    private var sideStripTimer: Timer?
    /// The bar's layout guide for each edge, made once (iOS 27.1 and later).
    private var barGuides: [UInt: UILayoutGuide] = [:]

    static func style(of theme: String?) -> UIUserInterfaceStyle {
        theme == "dark" ? .dark : theme == "light" ? .light : .unspecified
    }

    override func router() -> Router { StaticExportRouter() }

    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        configuration.setURLSchemeHandler(videoFrames.scheme, forURLScheme: FrameScheme.name)
        #if CFOP_CAMERA
        configuration.setURLSchemeHandler(cameraFrames.scheme, forURLScheme: CameraFramesPlugin.schemeName)
        #endif
        return configuration
    }

    // Open where the app was left, when that page is still in this build.
    override func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        if let path = UserDefaults.standard.string(forKey: Self.lastScreenKey),
           let start = Self.startPath(path, in: descriptor.appLocation) {
            descriptor.appStartPath = start
        }
        return descriptor
    }

    static func startPath(_ path: String, in root: URL) -> String? {
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-_")
        let relative = path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !relative.isEmpty, relative.count < 200, relative.unicodeScalars.allSatisfy(allowed.contains),
              !relative.split(separator: "/").contains(where: { $0.hasPrefix(".") }) else { return nil }
        let document = root.appendingPathComponent(relative).appendingPathComponent("index.html")
        return FileManager.default.fileExists(atPath: document.path) ? relative : nil
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(bridgePlugin)
        bridge?.registerPluginInstance(videoFrames)
        #if CFOP_CAMERA
        bridge?.registerPluginInstance(cameraFrames)
        #endif
        guard let webView else { return }
        // Edge swipe back and forward, as in Safari, on every screen (a timer
        // left this way is dropped, not recorded: useNativeTimer).
        webView.allowsBackForwardNavigationGestures = true
        // No white behind the page while it loads or bounces.
        webView.isOpaque = false
        webView.backgroundColor = Self.background
        webView.scrollView.backgroundColor = Self.background
        addCover(to: webView)
        if #available(iOS 27.1, *) {
            registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { (controller: Self, _: UITraitCollection) in
                controller.updateSideStrip()
            }
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        updateSideStrip()
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        updateSideStrip()
    }

    // iPhone Duo's vertical status bar: the strip down one side of the
    // screen that holds the clock and the Dynamic Island. The page sets its
    // header's icons down it (SideStrip.tsx): the bar's place, and the room
    // left beside the clock and the island (their reserved regions, which
    // grow with a Live Activity), at either end of the bar. Nil, and nothing changes,
    // everywhere else.
    func updateSideStrip() {
        guard #available(iOS 27.1, *), let webView else { return }
        let strip = sideStrip(in: webView)
        if (strip as NSDictionary?) != (sideStrip as NSDictionary?) {
            sideStrip = strip
            bridgePlugin.sendSideStrip(strip)
        }
        // A Live Activity grows the island without a layout pass: look
        // again now and then while there is a strip.
        if strip == nil {
            sideStripTimer?.invalidate()
            sideStripTimer = nil
        } else if sideStripTimer == nil {
            sideStripTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.updateSideStrip() }
            }
        }
    }

    @available(iOS 27.1, *)
    private func sideStrip(in view: UIView) -> [String: Any]? {
        let leading = view.traitCollection.verticalBarEdge
        guard leading != .unspecified else { return nil }
        let rtl = view.effectiveUserInterfaceLayoutDirection == .rightToLeft
        let left = (leading == .leading) != rtl
        let edge: NSDirectionalRectEdge = leading == .leading ? .leading : .trailing
        let inset = left ? view.safeAreaInsets.left : view.safeAreaInsets.right
        guard inset > 0 else { return nil }
        // The bar's place: as wide as the system's own vertical bars, from
        // under the clock and the island to above the home indicator.
        let guide = barGuides[edge.rawValue] ?? {
            let region: UIView.LayoutRegion
            if #available(iOS 27.2, *) { region = .bar(onEdge: edge) } else { region = .bar(onEdge: edge, extent: 48) }
            let guide = view.layoutGuide(for: region)
            barGuides[edge.rawValue] = guide
            return guide
        }()
        let bar = guide.layoutFrame
        guard bar.width > 0, bar.height > 0 else { return nil }
        // What is reserved over the strip (the clock, the island and a Live
        // Activity in it, with their margins): at the strip's top end the
        // buttons start below it, at its foot (the outer screen on one side)
        // they end above it.
        let column = CGRect(x: left ? 0 : view.bounds.width - inset, y: 0, width: inset, height: view.bounds.height)
        var top = bar.minY
        var bottom = bar.maxY
        for region in view.reservedRegions(kind: .occlusion) where region.isActive && region.frame.intersects(column) {
            if region.frame.midY < view.bounds.midY {
                top = max(top, region.frame.maxY)
            } else {
                bottom = min(bottom, region.frame.minY)
            }
        }
        return ["side": left ? "left" : "right", "x": bar.minX, "width": bar.width, "top": top, "bottom": bottom]
    }

    // The launch screen again, held over the web view until the page is drawn.
    private func addCover(to view: UIView) {
        let cover = UIView(frame: view.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        // As the launch screen (named colours do not resolve there in dark mode).
        cover.backgroundColor = .systemBackground
        let icon = UIImageView(image: UIImage(named: "LaunchIcon"))
        icon.contentMode = .scaleAspectFit
        icon.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(icon)
        NSLayoutConstraint.activate([
            icon.widthAnchor.constraint(equalToConstant: 96),
            icon.heightAnchor.constraint(equalToConstant: 96),
            icon.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            icon.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
        ])
        view.addSubview(cover)
        self.cover = cover
        // Never left up if the page cannot say it is ready.
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [weak self] in self?.removeCover() }
    }

    func removeCover() {
        guard let cover else { return }
        self.cover = nil
        UIView.animate(withDuration: 0.15, animations: { cover.alpha = 0 }, completion: { _ in cover.removeFromSuperview() })
    }
}

// Next exports an HTML document per route rather than a single SPA fallback.
struct StaticExportRouter: Router {
    var basePath = ""

    func route(for path: String) -> String {
        let root = URL(fileURLWithPath: basePath).standardizedFileURL
        let relative = path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let requested = root.appendingPathComponent(relative).standardizedFileURL
        guard requested.path == root.path || requested.path.hasPrefix(root.path + "/") else {
            return root.appendingPathComponent("404.html").path
        }
        if requested.pathExtension.isEmpty {
            let document = requested.appendingPathComponent("index.html")
            if FileManager.default.fileExists(atPath: document.path) { return document.path }
            return root.appendingPathComponent("404.html").path
        }
        return requested.path
    }
}

// Google and Apple sign-in. Tokens go back to the page only; nothing is
// logged or kept here.
final class NativeSignIn: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    private var appleCall: CAPPluginCall?
    private var appleController: ASAuthorizationController?
    private var googleSession: ASWebAuthenticationSession?
    private weak var window: UIWindow?

    func apple(nonce: String, window: UIWindow?, call: CAPPluginCall) {
        appleCall?.reject("Sign-in replaced", "canceled")
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.email]
        request.nonce = nonce
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        self.window = window
        appleCall = call
        appleController = controller
        controller.performRequests()
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        defer { appleCall = nil; appleController = nil }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let data = credential.identityToken, let token = String(data: data, encoding: .utf8) else {
            appleCall?.reject("Apple returned no identity token")
            return
        }
        var result: [String: Any] = ["idToken": token]
        if let code = credential.authorizationCode.flatMap({ String(data: $0, encoding: .utf8) }) { result["authorizationCode"] = code }
        appleCall?.resolve(result)
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        defer { appleCall = nil; appleController = nil }
        let canceled = (error as? ASAuthorizationError)?.code == .canceled
        appleCall?.reject(canceled ? "Sign-in canceled" : "Sign in with Apple failed", canceled ? "canceled" : String((error as NSError).code))
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { anchor() }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { anchor() }
    private func anchor() -> ASPresentationAnchor {
        window ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
    }

    private static func random() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return base64url(Data(bytes))
    }
    private static func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    func google(clientId: String, nonce: String, window: UIWindow?, call: CAPPluginCall) {
        googleSession?.cancel()
        // The iOS client's redirect: its ID reversed, as Google gives it.
        let scheme = "com.googleusercontent.apps." + clientId.replacingOccurrences(of: ".apps.googleusercontent.com", with: "")
        let redirect = scheme + ":/oauth2redirect"
        let verifier = Self.random()
        let challenge = Self.base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
        let state = Self.random()
        var components = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        components.queryItems = [
            URLQueryItem(name: "client_id", value: clientId),
            URLQueryItem(name: "redirect_uri", value: redirect),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: "openid email"),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "nonce", value: nonce),
            URLQueryItem(name: "prompt", value: "select_account"),
        ]
        self.window = window
        let session = ASWebAuthenticationSession(url: components.url!, callback: .customScheme(scheme)) { [weak self] url, error in
            self?.googleSession = nil
            if let error {
                let canceled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                call.reject(canceled ? "Sign-in canceled" : "Google sign-in failed", canceled ? "canceled" : String((error as NSError).code))
                return
            }
            let items = url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems } ?? []
            let value = { (name: String) in items.first { $0.name == name }?.value }
            guard value("state") == state, let code = value("code") else {
                call.reject(value("error") == "access_denied" ? "Sign-in canceled" : "Google sign-in failed", value("error") == "access_denied" ? "canceled" : nil)
                return
            }
            Self.exchange(code: code, clientId: clientId, verifier: verifier, redirect: redirect, call: call)
        }
        session.presentationContextProvider = self
        googleSession = session
        if !session.start() { googleSession = nil; call.reject("Google sign-in failed") }
    }

    // The code for tokens at Google's token endpoint (PKCE, no client secret).
    private static func exchange(code: String, clientId: String, verifier: String, redirect: String, call: CAPPluginCall) {
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var form = URLComponents()
        form.queryItems = [
            URLQueryItem(name: "code", value: code),
            URLQueryItem(name: "client_id", value: clientId),
            URLQueryItem(name: "code_verifier", value: verifier),
            URLQueryItem(name: "redirect_uri", value: redirect),
            URLQueryItem(name: "grant_type", value: "authorization_code"),
        ]
        request.httpBody = form.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B").data(using: .utf8)
        URLSession.shared.dataTask(with: request) { data, response, _ in
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let token = json["id_token"] as? String else {
                call.reject("Google sign-in failed")
                return
            }
            call.resolve(["idToken": token])
        }.resume()
    }
}
