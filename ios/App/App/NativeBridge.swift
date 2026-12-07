import AuthenticationServices
import Capacitor
import CryptoKit
import Security
import UIKit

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
        CAPPluginMethod(name: "signInWithApple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInWithGoogle", returnType: CAPPluginReturnPromise)
    ]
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

    static func style(of theme: String?) -> UIUserInterfaceStyle {
        theme == "dark" ? .dark : theme == "light" ? .light : .unspecified
    }

    override func router() -> Router { StaticExportRouter() }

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
        bridge?.registerPluginInstance(NativeBridgePlugin())
        guard let webView else { return }
        // Edge swipe back and forward, as in Safari, on every screen (a timer
        // left this way is dropped, not recorded: useNativeTimer).
        webView.allowsBackForwardNavigationGestures = true
        // No white behind the page while it loads or bounces.
        webView.isOpaque = false
        webView.backgroundColor = Self.background
        webView.scrollView.backgroundColor = Self.background
        addCover(to: webView)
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
