// Only in a build made with the video reader's networks (docs/camera-solve.md):
// scripts/build-ios-web.mjs sets CFOP_CAMERA with the camera's usage text. An
// app that names the camera's API without that text is refused by App Store
// Connect, so a normal build has neither.
#if CFOP_CAMERA
import Accelerate
import AVFoundation
import AVKit
import Capacitor
import UIKit
import VideoToolbox

/// The camera's frames for the page, and the frames of solves that could not
/// be read, on the phone only.
@objc(CameraFramesPlugin)
public class CameraFramesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CameraFramesPlugin"
    public let jsName = "CameraFrames"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "cameras", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "note", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "device", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keep", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "kept", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "forget", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "test", returnType: CAPPluginReturnPromise),
    ]

    static let schemeName = "cfop-camera"
    /// Answers `cfop-camera://next` with the next frame, waiting for it.
    let scheme = FrameScheme()
    private let files = DispatchQueue(label: "cfop.camera.files", qos: .utility)
    /// Which way a foldable's cameras look, from the web view: what iOS last said. On the main thread.
    private var directions: AnyObject?
    private var towardsUser: Set<String>?
    private var waiting: [() -> Void] = []
    /// iOS's answer in full, for the report.
    private var told: [String: Any]?
    private var lookedForDirections = false
    /// The camera asked for last, by number: what an earlier one still does is for nobody. On the main thread.
    private var opening = 0
    private var desk = CameraDesk()
    /// An opening takes well under a second. Later than this the page is told that it failed.
    private static let patience = 6.0

    /// Every camera and what it sees; the page chooses (camera-view.ts).
    @objc func cameras(_ call: CAPPluginCall) {
        #if DEBUG && targetEnvironment(simulator)
        if let list = Self.cameraList() {
            DispatchQueue.main.async {
                CameraReport.shared.screen(self.bridge?.webView, directions: self.told, looked: false)
                CameraReport.shared.cameras(offered: list, angles: [:])
                call.resolve(["cameras": list])
            }
            return
        }
        #endif
        DispatchQueue.main.async {
            self.whenDirectionsAreKnown {
                let towards = self.towardsUser
                let layer = self.bridge?.webView?.layer
                var turned: [String: Bool] = [:], angles: [String: [String: Any]] = [:]
                for camera in CameraList.devices(.front) + CameraList.devices(.back) {
                    let turning = CameraTurning(camera, shownIn: layer)
                    turned[camera.uniqueID] = turning.turns
                    angles[camera.uniqueID] = turning.told
                }
                CameraReport.shared.screen(self.bridge?.webView, directions: self.told, looked: self.lookedForDirections)
                DispatchQueue.global(qos: .userInitiated).async {
                    let all = CameraList.all(towardsUser: towards, turned: turned)
                    CameraReport.shared.cameras(offered: all, angles: angles)
                    call.resolve(["cameras": all])
                }
            }
        }
    }

    private func whenDirectionsAreKnown(_ then: @escaping () -> Void) {
        guard #available(iOS 27.1, *), let view = bridge?.webView, towardsUser == nil else { return then() }
        waiting.append(then)
        guard directions == nil else { return }
        lookedForDirections = true
        directions = AVCaptureDeviceDirectionCoordinator(view: view, deviceTypes: CameraList.types.map(\.type)) { [weak self] map in
            let about = { (all: [AVCaptureDeviceDescriptor]) in all.map { ["id": $0.uniqueID, "name": $0.localizedName, "type": $0.deviceType.rawValue] } }
            self?.told = ["forward": about(map.forwardFacingDeviceDescriptors), "backward": about(map.backwardFacingDeviceDescriptors)]
            self?.found(towardsUser: Set(map.forwardFacingDeviceDescriptors.map(\.uniqueID)))
        }
        // Its first answer comes soon; without one the page goes by the rest.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.goOn() }
    }

    private func goOn() {
        let all = waiting
        waiting = []
        all.forEach { $0() }
    }

    /// Opened or closed, a foldable has another camera towards its user: the page opens the camera again.
    private func found(towardsUser now: Set<String>) {
        let before = towardsUser
        towardsUser = now
        goOn()
        if let before, before != now { notifyListeners("moved", data: [:]) }
    }

    @objc func open(_ call: CAPPluginCall) {
        let position: AVCaptureDevice.Position = call.getString("facing") == "back" ? .back : .front
        let size = FrameMaker.Size(shortSide: call.getInt("shortSide") ?? 540, parts: call.getBool("parts") ?? false)
        let choice = call.getString("camera").flatMap { id in
            call.getInt("format").map { CameraFeed.Choice(camera: id, format: $0, shape: call.getString("shape")) }
        }
        DispatchQueue.main.async {
            self.opening += 1
            let opening = self.opening
            CameraReport.shared.screen(self.bridge?.webView, directions: self.told, looked: self.lookedForDirections)
            CameraReport.shared.asked(call.jsObjectRepresentation, opening: opening)
            #if DEBUG && targetEnvironment(simulator)
            if let path = UserDefaults.standard.string(forKey: "CFOPCameraFile") {
                self.set(up: call, opening) { step in try VideoAsCamera(path: path, size: size, opening: opening, opened: Self.madeUp(choice), step: step) }
                return
            }
            #endif
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async {
                    guard granted else {
                        call.reject("The camera is not allowed", "denied")
                        return
                    }
                    guard let camera = CameraFeed.device(position, choice) else {
                        call.reject("No camera", "none")
                        return
                    }
                    let turning = CameraTurning(camera, shownIn: self.bridge?.webView?.layer), desk = self.desk
                    self.set(up: call, opening) { step in
                        try CameraFeed(camera: camera, choice: choice, turning: turning, size: size, on: desk.queue, opening: opening, step: step)
                    }
                }
            }
        }
    }

    /// Opens a camera once the one before is closed, all on the desk's queue
    /// so that two are never set up at a time. On the main thread.
    private func set(up call: CAPPluginCall, _ opening: Int, _ make: @escaping (@escaping (String) -> Void) throws -> any CameraSupply) {
        scheme.feed?.stop()
        scheme.feed = nil
        let report = CameraReport.shared, desk = self.desk
        // Told before each step begins, so a step that never ends is the last one in the report.
        let step = { (name: String) in report.step(name, opening: opening) }
        var answered = false
        let answer = { (then: () -> Void) in
            guard !answered else { return }
            answered = true
            then()
        }
        step("wait for the one before")
        desk.wanted = opening
        desk.queue.async {
            step("close the one before")
            if let live = desk.live { desk.end(live) }
            let result = Result {
                guard desk.wanted == opening else { throw CameraDesk.Left() }
                return try make(step)
            }
            if case .success(let feed) = result { desk.live = feed }
            DispatchQueue.main.async {
                // Another was asked for since, or this one was given up.
                guard opening == self.opening, desk === self.desk else {
                    if case .success(let feed) = result { desk.queue.async { desk.end(feed) } }
                    answer { call.reject("Another camera was asked for", "left") }
                    return
                }
                switch result {
                case .success(let feed):
                    self.scheme.feed = feed
                    answer { call.resolve(feed.opened.merging(["opening": opening]) { $1 }) }
                case .failure(let error):
                    report.note(["failed": String(describing: error)], opening: opening)
                    answer { call.reject("Could not start the camera", "failed", error) }
                }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.patience) {
            guard !answered else { return }
            report.note(["failed": "not open after \(Self.patience) s"], opening: opening)
            // A queue that hangs is left behind, so the next try has one that does not.
            if desk === self.desk { self.desk = CameraDesk() }
            answer { call.reject("The camera did not open", "slow") }
        }
    }

    #if DEBUG && targetEnvironment(simulator)
    private static func cameraList() -> [[String: Any]]? {
        UserDefaults.standard.string(forKey: "CFOPCameraList").flatMap(FileManager.default.contents(atPath:))
            .flatMap { try? JSONSerialization.jsonObject(with: $0) as? [[String: Any]] }
    }

    /// What the list's camera would say of itself as chosen, upright as the phone.
    private static func madeUp(_ choice: CameraFeed.Choice?) -> [String: Any] {
        guard let choice, let camera = cameraList()?.first(where: { $0["id"] as? String == choice.camera }),
              let format = (camera["formats"] as? [[String: Any]])?.first(where: { $0["index"] as? Int == choice.format }) else { return [:] }
        let shape = (format["shapes"] as? [[String: Any]])?.first { $0["shape"] as? String == choice.shape }
        var opened: [String: Any] = ["turned": camera["turned"] as? Bool ?? (shape == nil), "straightened": camera["straightens"] as? Bool == true ? "yes" : "none"]
        for key in ["id", "name", "lens"] { opened[key] = camera[key] }
        for key in ["width", "height"] { opened[key] = format[key] }
        opened["fov"] = (shape ?? format)["fov"]
        opened["shape"] = choice.shape
        opened["format"] = choice.format
        return opened
    }
    #endif

    /// Closes the camera opened by that number, unless another took its place.
    @objc func close(_ call: CAPPluginCall) {
        let opening = call.getInt("opening")
        DispatchQueue.main.async {
            guard opening == nil || opening == self.opening else { return call.resolve() }
            self.scheme.feed?.stop()
            self.scheme.feed = nil
            let desk = self.desk
            desk.queue.async {
                if let live = desk.live { desk.end(live) }
                call.resolve()
            }
        }
    }

    /// More for the report of an opening: how the page followed the cube.
    @objc func note(_ call: CAPPluginCall) {
        if let opening = call.getInt("opening"), let name = call.getString("name"), let value = call.getObject("value") {
            CameraReport.shared.note([name: value], opening: opening)
        }
        call.resolve()
    }

    @objc func device(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIDevice.current.isBatteryMonitoringEnabled = true
            let level = UIDevice.current.batteryLevel
            let thermal = switch ProcessInfo.processInfo.thermalState {
            case .nominal: "nominal"
            case .fair: "fair"
            case .serious: "serious"
            default: "critical"
            }
            call.resolve(["battery": level < 0 ? NSNull() : Double(level), "thermal": thermal])
        }
    }

    // MARK: Solves that could not be read

    /// In the app's own storage, where `devicectl device copy from` finds it
    /// in a development build.
    private static let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("camera-solves", isDirectory: true)

    /// A solve's folder and a file in it, by names that can lead nowhere else.
    private static func names(_ call: CAPPluginCall) -> (solve: String, name: String)? {
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.")
        let isName = { (name: String) in !name.isEmpty && !name.hasPrefix(".") && name.unicodeScalars.allSatisfy(allowed.contains) }
        guard let solve = call.getString("solve"), let name = call.getString("name"), isName(solve), isName(name) else { return nil }
        return (solve, name)
    }

    @objc func keep(_ call: CAPPluginCall) {
        guard let (solve, name) = Self.names(call),
              let data = call.getString("data").flatMap({ Data(base64Encoded: $0) }) else {
            call.reject("Nothing to keep")
            return
        }
        files.async {
            do {
                var root = Self.folder
                try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
                // Never in a backup, which would take it off the phone.
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                try root.setResourceValues(values)
                let folder = root.appendingPathComponent(solve, isDirectory: true)
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                try data.write(to: folder.appendingPathComponent(name))
                call.resolve()
            } catch { call.reject("Could not keep the frames", "failed", error) }
        }
    }

    @objc func kept(_ call: CAPPluginCall) {
        files.async {
            let solves = (try? FileManager.default.contentsOfDirectory(at: Self.folder, includingPropertiesForKeys: nil)) ?? []
            var bytes = 0
            let all = FileManager.default.enumerator(at: Self.folder, includingPropertiesForKeys: [.fileSizeKey])
            while let file = all?.nextObject() as? URL { bytes += (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0 }
            // Only those kept whole: solve.json is written last.
            let whole = solves.filter { FileManager.default.fileExists(atPath: $0.appendingPathComponent("solve.json").path) }
            call.resolve(["solves": solves.count, "bytes": bytes, "names": whole.map(\.lastPathComponent).sorted(by: >)])
        }
    }

    /// One file of a solve kept, for the page to read it again.
    @objc func read(_ call: CAPPluginCall) {
        guard let (solve, name) = Self.names(call) else {
            call.reject("Nothing to read")
            return
        }
        files.async {
            do {
                let data = try Data(contentsOf: Self.folder.appendingPathComponent(solve, isDirectory: true).appendingPathComponent(name))
                call.resolve(["data": data.base64EncodedString()])
            } catch { call.reject("Could not read the frames", "failed", error) }
        }
    }

    @objc func forget(_ call: CAPPluginCall) {
        files.async {
            do {
                if FileManager.default.fileExists(atPath: Self.folder.path) { try FileManager.default.removeItem(at: Self.folder) }
                call.resolve()
            } catch { call.reject("Could not delete the frames", "failed", error) }
        }
    }

    // For checks on the simulator, which has no camera: launch arguments
    // (-CFOPCameraFile <path> -CFOPCameraScramble "R U ..."). -CFOPCameraAgain
    // <times> has the page open the camera again and again, at any moment.
    @objc func test(_ call: CAPPluginCall) {
        #if DEBUG && targetEnvironment(simulator)
        let defaults = UserDefaults.standard
        var after = 2.0
        for i in 0..<defaults.integer(forKey: "CFOPCameraAgain") {
            after += [0.02, 0.3, 0.05, 0.9, 0.15, 0.4][i % 6]
            DispatchQueue.main.asyncAfter(deadline: .now() + after) { self.notifyListeners("moved", data: [:]) }
        }
        call.resolve(["simulator": true, "scramble": defaults.string(forKey: "CFOPCameraScramble") ?? NSNull(),
                      "file": defaults.string(forKey: "CFOPCameraFile") != nil])
        #else
        call.resolve(["simulator": false])
        #endif
    }
}

/// A camera that is open: `stop` lets go of whoever waits for a frame, `end` closes it, on the desk's queue.
protocol CameraSupply: FrameSupply {
    var opened: [String: Any] { get }
    func end()
}

/// Where cameras are opened and closed, one after the other, and the one that
/// is open. Never the queue the frames come on: closing a session waits for them.
final class CameraDesk: @unchecked Sendable {
    struct Left: Error {}
    let queue = DispatchQueue(label: "cfop.camera.desk", qos: .userInitiated)
    var live: (any CameraSupply)?

    private let lock = NSLock()
    private var last = 0
    /// The opening asked for last, from any thread: an earlier one need not be begun any more.
    var wanted: Int {
        get { lock.withLock { last } }
        set { lock.withLock { last = newValue } }
    }

    func end(_ feed: any CameraSupply) {
        guard live === feed else { return }
        feed.end()
        live = nil
    }
}

/// What cameras the phone has and how much each sees.
enum CameraList {
    /// Not the back's joined cameras, which change lenses by themselves. A
    /// foldable's front ones are found as a joined one (wide or ultra-wide)
    /// and each by itself.
    static let types: [(type: AVCaptureDevice.DeviceType, lens: String)] = {
        var types: [(type: AVCaptureDevice.DeviceType, lens: String)] = [
            (.builtInWideAngleCamera, "wide"), (.builtInUltraWideCamera, "ultra-wide"), (.builtInTelephotoCamera, "telephoto"),
        ]
        if #available(iOS 27.1, *) { types += [(.builtInOuterUltraWideCamera, "outer"), (.builtInInnerUltraWideCamera, "inner")] }
        return types
    }()

    static func devices(_ position: AVCaptureDevice.Position) -> [AVCaptureDevice] {
        AVCaptureDevice.DiscoverySession(deviceTypes: types.map(\.type), mediaType: .video, position: position).devices
    }

    static func lens(_ camera: AVCaptureDevice) -> String { types.first { $0.type == camera.deviceType }?.lens ?? "other" }

    static func all(towardsUser: Set<String>?, turned: [String: Bool]) -> [[String: Any]] {
        [AVCaptureDevice.Position.front, .back].flatMap { position in
            devices(position).map { camera in
                [
                    "id": camera.uniqueID, "name": camera.localizedName, "facing": position == .front ? "front" : "back",
                    "lens": lens(camera), "joined": camera.isVirtualDevice, "straightens": camera.isGeometricDistortionCorrectionSupported,
                    "towardsUser": towardsUser.map { $0.contains(camera.uniqueID) } ?? NSNull(),
                    "turned": turned[camera.uniqueID] ?? NSNull(),
                    "formats": camera.formats.enumerated().compactMap { index, format in
                        let missing = missing(in: format)
                        return missing.allSatisfy { $0 == tenBit } ? about(format, index, of: camera, tenBit: !missing.isEmpty) : nil
                    },
                ]
            }
        }
    }

    static let tenBit = "10-bit"

    /// Why a format cannot be read from: it must be 8-bit, in sRGB, with 30
    /// frames a second. One that is only 10-bit is asked for 8-bit frames.
    static func missing(in format: AVCaptureDevice.Format) -> [String] {
        let pixels = CMFormatDescriptionGetMediaSubType(format.formatDescription)
        var missing: [String] = []
        switch pixels {
        case kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange: break
        case kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange, kCVPixelFormatType_420YpCbCr10BiPlanarFullRange: missing.append(tenBit)
        default: missing.append("pixels")
        }
        if !format.supportedColorSpaces.contains(.sRGB) { missing.append("sRGB") }
        if !format.videoSupportedFrameRateRanges.contains(where: { $0.minFrameRate <= 30 && $0.maxFrameRate >= 30 }) { missing.append("30 fps") }
        return missing
    }

    private static func about(_ format: AVCaptureDevice.Format, _ index: Int, of camera: AVCaptureDevice, tenBit: Bool) -> [String: Any] {
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription), straight = camera.isGeometricDistortionCorrectionSupported
        var shapes: [[String: Any]] = []
        if #available(iOS 26.0, *) {
            shapes = format.supportedDynamicAspectRatios.compactMap { ratio in
                name(ratio).map { ["shape": $0, "fov": fov(of: format, for: ratio, straight: straight)] }
            }
        }
        return [
            "index": index, "width": Int(size.width), "height": Int(size.height), "shapes": shapes, "tenBit": tenBit,
            "fov": Double(straight ? format.geometricDistortionCorrectedVideoFieldOfView : format.videoFieldOfView),
            "fps": format.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 0,
        ]
    }

    /// 0 straightened, where iOS does not say it: then as the lens gives it.
    @available(iOS 26.0, *)
    static func fov(of format: AVCaptureDevice.Format, for ratio: AVCaptureDevice.AspectRatio, straight: Bool) -> Double {
        let fov = Double(format.videoFieldOfView(for: ratio, geometricDistortionCorrected: straight))
        return fov > 0 || !straight ? fov : Double(format.videoFieldOfView(for: ratio, geometricDistortionCorrected: false))
    }

    @available(iOS 26.0, *)
    static let ratios: [(name: String, ratio: AVCaptureDevice.AspectRatio)] = [
        ("1:1", .ratio1x1), ("4:3", .ratio4x3), ("3:4", .ratio3x4), ("16:9", .ratio16x9), ("9:16", .ratio9x16),
    ]
    @available(iOS 26.0, *)
    static func name(_ ratio: AVCaptureDevice.AspectRatio) -> String? { ratios.first { $0.ratio == ratio }?.name }

    /// Degrees seen across the width of the camera's picture as it is set now,
    /// in the shape asked for: `dynamicAspectRatio` says that only a while later.
    static func seen(by camera: AVCaptureDevice, shape: String?) -> Double {
        let format = camera.activeFormat, straight = camera.isGeometricDistortionCorrectionSupported && camera.isGeometricDistortionCorrectionEnabled
        var fov = Double(straight ? format.geometricDistortionCorrectedVideoFieldOfView : format.videoFieldOfView)
        if #available(iOS 26.0, *), let ratio = ratios.first(where: { $0.name == shape })?.ratio ?? camera.dynamicAspectRatio {
            fov = Self.fov(of: format, for: ratio, straight: straight)
        }
        // Zoomed, the middle of it.
        return 2 * atan(tan(fov * .pi / 360) / camera.videoZoomFactor) * 180 / .pi
    }
}

/// By how much a camera's picture has to be turned to stand upright on the
/// screen: sensors are mounted lying or upright. On the main thread.
struct CameraTurning {
    let angle: CGFloat
    /// What iOS says, for the report.
    let told: [String: Any]
    private let coordinator: AVCaptureDevice.RotationCoordinator
    /// The upright picture's side is the sensor's width.
    var turns: Bool { Int(angle) % 180 != 0 }

    init(_ camera: AVCaptureDevice, shownIn layer: CALayer?) {
        let shown = (layer?.delegate as? UIView)?.window != nil
        coordinator = AVCaptureDevice.RotationCoordinator(device: camera, previewLayer: shown ? layer : nil)
        let preview = coordinator.videoRotationAngleForHorizonLevelPreview, capture = coordinator.videoRotationAngleForHorizonLevelCapture
        // As the screen stands, not by gravity, which says little of a phone leaning back.
        angle = shown ? preview : capture
        var told: [String: Any] = ["used": Double(angle), "preview": shown ? Double(preview) : NSNull(), "capture": Double(capture)]
        if #available(iOS 27.0, *) {
            let ways: [(String, AVCaptureVideoOrientation)] = [("portrait", .portrait), ("upsideDown", .portraitUpsideDown), ("landscapeRight", .landscapeRight), ("landscapeLeft", .landscapeLeft)]
            for (name, way) in ways { told[name] = Double(coordinator.videoRotationAngleRelative(toDeviceOrientation: way)) }
        }
        self.told = told
    }
}

/// What the phone said of its cameras and what was made of it, in one file of
/// the app's own storage, for whoever builds the app: never a picture, never
/// in a backup. Everything as it was at the last look, and the last openings.
final class CameraReport: @unchecked Sendable {
    static let shared = CameraReport()
    static let file = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("camera-report.json")
    private static let kept = 12
    private let queue = DispatchQueue(label: "cfop.camera.report", qos: .utility)
    private var all: [String: Any] = [:]
    private var openings: [[String: Any]] = []

    private static var now: String { ISO8601DateFormatter().string(from: Date()) }

    /// How the screen stands and which cameras look at its user. On the main thread.
    func screen(_ view: UIView?, directions: [String: Any]?, looked: Bool) {
        var screen: [String: Any] = ["device": UIDevice.current.orientation.rawValue, "system": UIDevice.current.systemVersion]
        if let view { screen["size"] = "\(Int(view.bounds.width)) x \(Int(view.bounds.height))" }
        if let scene = view?.window?.windowScene { screen["interface"] = scene.effectiveGeometry.interfaceOrientation.rawValue }
        queue.async {
            self.all["screen"] = screen
            self.all["directions"] = directions ?? (looked ? "no answer" : "not asked")
        }
    }

    func cameras(offered: [[String: Any]], angles: [String: [String: Any]]) {
        let found = (CameraList.devices(.front) + CameraList.devices(.back)).map { camera -> [String: Any] in
            [
                "id": camera.uniqueID, "name": camera.localizedName, "type": camera.deviceType.rawValue, "front": camera.position == .front,
                "joins": camera.constituentDevices.map(\.uniqueID), "straightens": camera.isGeometricDistortionCorrectionSupported,
                "angles": angles[camera.uniqueID] ?? [:], "formats": camera.formats.enumerated().map(Self.about),
            ]
        }
        queue.async {
            self.all["cameras"] = found
            self.all["offered"] = offered
            self.save()
        }
    }

    private static func about(_ index: Int, _ format: AVCaptureDevice.Format) -> [String: Any] {
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription), pixels = CMFormatDescriptionGetMediaSubType(format.formatDescription)
        var about: [String: Any] = [
            "index": index, "size": "\(size.width) x \(size.height)", "dropped": CameraList.missing(in: format),
            "pixels": String(bytes: [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: pixels >> UInt32($0)) }, encoding: .ascii) ?? String(pixels),
            "fps": format.videoSupportedFrameRateRanges.map { "\($0.minFrameRate)-\($0.maxFrameRate)" },
            "colours": format.supportedColorSpaces.map(\.rawValue), "binned": format.isVideoBinned,
            "fov": Double(format.videoFieldOfView), "straightFov": Double(format.geometricDistortionCorrectedVideoFieldOfView),
        ]
        if #available(iOS 26.0, *), !format.supportedDynamicAspectRatios.isEmpty {
            about["shapes"] = format.supportedDynamicAspectRatios.map { ratio in
                ["shape": ratio.rawValue, "fov": Double(format.videoFieldOfView(for: ratio, geometricDistortionCorrected: false)),
                 "straightFov": Double(format.videoFieldOfView(for: ratio, geometricDistortionCorrected: true))] as [String: Any]
            }
        }
        return about
    }

    /// Another opening, as the page asked for it.
    func asked(_ options: [AnyHashable: Any], opening: Int) {
        let asked = Dictionary(uniqueKeysWithValues: options.map { (String(describing: $0.key), $0.value) }), since = ProcessInfo.processInfo.systemUptime
        queue.async {
            self.openings = self.openings.suffix(Self.kept - 1) + [["number": opening, "since": since, "at": Self.now, "asked": asked, "screen": self.all["screen"] ?? [:]]]
            self.save()
        }
    }

    /// More of an opening, each by itself or as one of a list.
    func note(_ more: [String: Any], opening: Int, among list: String? = nil) {
        queue.async {
            guard let at = self.openings.lastIndex(where: { $0["number"] as? Int == opening }) else { return }
            if let list { self.openings[at][list] = (self.openings[at][list] as? [Any] ?? []) + [more] }
            else { self.openings[at].merge(more) { $1 } }
            self.save()
        }
    }

    /// What is about to be done, with the ms since the opening was asked for.
    func step(_ name: String, opening: Int) {
        let now = ProcessInfo.processInfo.systemUptime
        queue.async {
            guard let at = self.openings.lastIndex(where: { $0["number"] as? Int == opening }), let since = self.openings[at]["since"] as? Double else { return }
            self.openings[at]["steps"] = (self.openings[at]["steps"] as? [String] ?? []) + ["\(Int((now - since) * 1000)) \(name)"]
            self.save()
        }
    }

    /// The camera as it is set now.
    func camera(_ camera: AVCaptureDevice, opening: Int) {
        var now: [String: Any] = [
            "camera": camera.uniqueID, "format": camera.formats.firstIndex(of: camera.activeFormat) ?? -1, "zoom": Double(camera.videoZoomFactor),
            "straight": camera.isGeometricDistortionCorrectionEnabled, "colours": camera.activeColorSpace.rawValue, "centerStage": camera.isCenterStageActive,
        ]
        if #available(iOS 26.0, *) {
            let size = camera.dynamicDimensions
            now["shape"] = camera.dynamicAspectRatio?.rawValue ?? "none"
            now["size"] = "\(size.width) x \(size.height)"
        }
        note(["is": now], opening: opening)
    }

    private func save() {
        all["at"] = Self.now
        all["openings"] = openings
        guard JSONSerialization.isValidJSONObject(all), let data = try? JSONSerialization.data(withJSONObject: all, options: [.prettyPrinted, .sortedKeys]) else { return }
        var file = Self.file
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard (try? data.write(to: file, options: .atomic)) != nil else { return }
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? file.setResourceValues(values)
    }
}

/// Makes the page's frames of a camera's pictures: all of one as small as is
/// asked for, and of a larger one the part round the cube with its own
/// pixels, or fewer of them where the cube is large in it. The two
/// are less than the picture was, so a cube far away can be read.
final class FrameMaker {
    struct Size { let shortSide: Int, parts: Bool }

    /// The part's side over the square the cube is looked for in (it moves on while a frame is on its way), and its pixels.
    private static let room = 2.6
    private static let least = 480
    private static let most = 640
    /// A picture not much larger than the copy comes whole.
    private static let larger = 1.2

    private let size: Size
    private let whole = Copy(crops: false), part = Copy(crops: true)
    init(_ size: Size) { self.size = size }

    /// `partOnly`: no copy of all of a larger picture, and nothing when it is not known where the cube is.
    func make(_ image: CVPixelBuffer, time: Double, near square: FrameSquare?, partOnly: Bool = false) -> VideoFrameReader.Frame? {
        let width = CVPixelBufferGetWidth(image), height = CVPixelBufferGetHeight(image), short = min(width, height)
        let parts = size.parts && Double(short) > Double(size.shortSide) * Self.larger
        let scale = min(1, Double(size.shortSide) / Double(short))
        let even = { (length: Int) in Int((Double(length) * scale / 2).rounded()) * 2 }
        var frame = VideoFrameReader.Frame(time: time, width: 0, height: 0, rgba: Data())
        if !(partOnly && parts) {
            guard let rgba = whole.of(image, width: even(width), height: even(height)) else { return nil }
            frame = VideoFrameReader.Frame(time: time, width: even(width), height: even(height), rgba: rgba)
        }
        guard parts else { return frame }
        frame.whole = (width, height)
        guard let square else { return partOnly ? nil : frame }
        let side = min(short, max(Self.least, Int(square.side * Self.room))) / 2 * 2, out = min(side, Self.most)
        let corner = { (middle: Double, length: Int) in Int(max(0, min(Double(length - side), middle - Double(side) / 2))) / 2 * 2 }
        let x = corner(square.x, width), y = corner(square.y, height)
        // Seen by the transfer as the picture's clean aperture, its place from the middle.
        let before = CVBufferCopyAttachment(image, kCVImageBufferCleanApertureKey, nil)
        CVBufferSetAttachment(image, kCVImageBufferCleanApertureKey, [
            kCVImageBufferCleanApertureWidthKey: side, kCVImageBufferCleanApertureHeightKey: side,
            kCVImageBufferCleanApertureHorizontalOffsetKey: x + side / 2 - width / 2, kCVImageBufferCleanApertureVerticalOffsetKey: y + side / 2 - height / 2,
        ] as CFDictionary, .shouldPropagate)
        defer {
            if let before { CVBufferSetAttachment(image, kCVImageBufferCleanApertureKey, before, .shouldPropagate) }
            else { CVBufferRemoveAttachment(image, kCVImageBufferCleanApertureKey) }
        }
        frame.part = part.of(image, width: out, height: out).map { .init(x: x, y: y, scale: Double(side) / Double(out), side: out, rgba: $0) }
        return partOnly && frame.part == nil ? nil : frame
    }

    /// One size of copies: 8-bit RGBA without padding.
    private final class Copy {
        private let crops: Bool
        private var transfer: VTPixelTransferSession?
        private var scaled: CVPixelBuffer?
        init(crops: Bool) { self.crops = crops }

        func of(_ image: CVPixelBuffer, width: Int, height: Int) -> Data? {
            if transfer == nil {
                VTPixelTransferSessionCreate(allocator: nil, pixelTransferSessionOut: &transfer)
                guard let transfer else { return nil }
                VTSessionSetProperty(transfer, key: kVTPixelTransferPropertyKey_ScalingMode, value: crops ? kVTScalingMode_CropSourceToCleanAperture : kVTScalingMode_Normal)
            }
            if scaled == nil || CVPixelBufferGetWidth(scaled!) != width || CVPixelBufferGetHeight(scaled!) != height {
                scaled = nil
                CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary, &scaled)
            }
            guard let transfer, let scaled, VTPixelTransferSessionTransferImage(transfer, from: image, to: scaled) == noErr else { return nil }
            CVPixelBufferLockBaseAddress(scaled, .readOnly)
            defer { CVPixelBufferUnlockBaseAddress(scaled, .readOnly) }
            var source = vImage_Buffer(data: CVPixelBufferGetBaseAddress(scaled), height: vImagePixelCount(height), width: vImagePixelCount(width),
                                       rowBytes: CVPixelBufferGetBytesPerRow(scaled))
            var rgba = Data(count: width * height * 4)
            rgba.withUnsafeMutableBytes { raw in
                var out = vImage_Buffer(data: raw.baseAddress, height: vImagePixelCount(height), width: vImagePixelCount(width), rowBytes: width * 4)
                vImagePermuteChannels_ARGB8888(&source, &out, [2, 1, 0, 3], vImage_Flags(kvImageNoFlags))
            }
            return rgba
        }
    }
}

/// The camera: 15 frames a second of its 30, or all where asked for, upright, of the size asked
/// for (FrameMaker), not mirrored, 8-bit SDR, each with the time it was
/// taken. A few wait here while the page is busy.
final class CameraFeed: NSObject, CameraSupply, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    enum Failure: Error { case setUp, noFrames }
    /// Waited for a frame this long, the camera gives none: another app may have it.
    private static let patience = 5.0

    private static let fps = 15.0
    /// 100 MB of them: 27 of 720 x 720 or 18 of 720 x 1280, each with a part.
    private static let mostWaiting = 100_000_000

    /// A view the page chose: `cameras`' own words.
    struct Choice {
        let camera: String
        let format: Int
        let shape: String?
    }
    /// The camera as it was set, for the page.
    private(set) var opened: [String: Any] = [:]
    private let maker: FrameMaker
    private let desk: DispatchQueue
    private let opening: Int
    private var watching: [NSObjectProtocol] = []

    private let output = AVCaptureVideoDataOutput()
    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "cfop.camera", qos: .userInteractive)
    private let lock = NSCondition()
    private var ready: [VideoFrameReader.Frame] = []
    private var stopped = false
    private var due = -Double.infinity
    private var taken = -Double.infinity
    /// When the last frame was taken, and those dropped in a row since the page took none.
    private var previous: Double?
    private var dropped = 0
    /// Width to height of the shape asked for, and until when frames of another are passed over: it comes a few frames late.
    private var proportion: Double?
    private var patience: Double?
    /// Where the cube is looked for, and whether the frames between the 15 a second are wanted.
    private var square: FrameSquare?
    private var more: MoreFrames?
    /// Of those, how many the page was too slow for.
    private var lost = 0
    /// Before anything else is done with a frame: its size as it comes, for the report.
    private var came: (width: Int, height: Int)?
    private var started = 0.0

    /// The camera chosen, or the wide one.
    static func device(_ position: AVCaptureDevice.Position, _ choice: Choice?) -> AVCaptureDevice? {
        choice.flatMap { choice in CameraList.devices(position).first { $0.uniqueID == choice.camera } }
            ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position)
    }

    /// Without a choice, at 1280 x 720.
    init(camera: AVCaptureDevice, choice: Choice?, turning: CameraTurning, size: FrameMaker.Size, on desk: DispatchQueue, opening: Int, step: (String) -> Void) throws {
        maker = FrameMaker(size)
        self.desk = desk
        self.opening = opening
        super.init()
        step("set up a session")
        let chosen = choice?.camera == camera.uniqueID
        // Center Stage would crop the picture and follow a face.
        AVCaptureDevice.centerStageControlMode = .app
        AVCaptureDevice.isCenterStageEnabled = false
        session.beginConfiguration()
        session.sessionPreset = session.canSetSessionPreset(.hd1280x720) ? .hd1280x720 : .high
        session.automaticallyConfiguresCaptureDeviceForWideColor = false
        step("take the camera")
        let input = try AVCaptureDeviceInput(device: camera)
        guard session.canAddInput(input), session.canAddOutput(output) else { throw Failure.setUp }
        session.addInput(input)
        session.addOutput(output)
        var shape: String?
        if chosen, let choice {
            step("set the format")
            shape = try set(camera, to: choice)
        }
        step("set the frames")
        guard output.availableVideoPixelFormatTypes.contains(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange) else { throw Failure.setUp }
        output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
        output.alwaysDiscardsLateVideoFrames = false
        output.setSampleBufferDelegate(self, queue: queue)
        var turned = false
        if let connection = output.connection(with: .video) {
            connection.automaticallyAdjustsVideoMirroring = false
            connection.isVideoMirrored = false
            // It would cut the picture's edges off.
            if connection.isVideoStabilizationSupported { connection.preferredVideoStabilizationMode = .off }
            // Upright as the screen stands now; not followed, so the picture never turns during a solve.
            if connection.isVideoRotationAngleSupported(turning.angle) { connection.videoRotationAngle = turning.angle }
            turned = Int(connection.videoRotationAngle) % 180 != 0
        }
        step("commit")
        session.commitConfiguration()
        step("set the rate")
        // An even 30 a second, also in a dim room, where iOS would slow down.
        try camera.lockForConfiguration()
        if camera.activeFormat.videoSupportedFrameRateRanges.contains(where: { $0.minFrameRate <= 30 && $0.maxFrameRate >= 30 }) {
            camera.activeVideoMinFrameDuration = CMTime(value: 1, timescale: 30)
            camera.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: 30)
        }
        if camera.activeFormat.supportedColorSpaces.contains(.sRGB) { camera.activeColorSpace = .sRGB }
        if chosen, #available(iOS 26.0, *) { shapeAgain(camera, shape) }
        let size = CMVideoFormatDescriptionGetDimensions(camera.activeFormat.formatDescription)
        opened = [
            "id": camera.uniqueID, "name": camera.localizedName, "lens": CameraList.lens(camera),
            "width": Int(size.width), "height": Int(size.height), "fov": CameraList.seen(by: camera, shape: shape), "turned": turned,
            "straightened": camera.isGeometricDistortionCorrectionSupported ? (camera.isGeometricDistortionCorrectionEnabled ? "yes" : "no") : "none",
        ]
        if #available(iOS 26.0, *), shape == nil { shape = camera.dynamicAspectRatio.flatMap(CameraList.name) }
        opened["shape"] = shape
        if chosen, let choice { opened["format"] = choice.format }
        if chosen, let sides = shape?.split(separator: ":").compactMap({ Double($0) }), sides.count == 2 {
            proportion = turned ? sides[1] / sides[0] : sides[0] / sides[1]
        }
        camera.unlockForConfiguration()
        watch()
        step("start")
        started = CMClockGetTime(CMClockGetHostTimeClock()).seconds
        session.startRunning()
        step("started")
        CameraReport.shared.note(["set": opened, "angle": output.connection(with: .video).map { Double($0.videoRotationAngle) } ?? -1, "turning": turning.told], opening: opening)
        if chosen, #available(iOS 26.0, *) { hold(camera, to: shape, tries: 8) }
        else { CameraReport.shared.camera(camera, opening: opening) }
    }

    /// Why a session stops by itself, for the report.
    private func watch() {
        let opening = opening
        let tell = { (name: Notification.Name, what: String, key: String) in
            NotificationCenter.default.addObserver(forName: name, object: self.session, queue: nil) { note in
                CameraReport.shared.step(note.userInfo?[key].map { "\(what): \($0)" } ?? what, opening: opening)
            }
        }
        watching = [
            tell(AVCaptureSession.runtimeErrorNotification, "error", AVCaptureSessionErrorKey),
            tell(AVCaptureSession.wasInterruptedNotification, "interrupted", AVCaptureSessionInterruptionReasonKey),
            tell(AVCaptureSession.interruptionEndedNotification, "goes on", ""),
            NotificationCenter.default.addObserver(forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: nil) { _ in
                CameraReport.shared.step("memory is short", opening: opening)
            },
        ]
    }

    /// The camera must be locked.
    @available(iOS 26.0, *)
    private func shapeAgain(_ camera: AVCaptureDevice, _ shape: String?) {
        guard let ratio = CameraList.ratios.first(where: { $0.name == shape })?.ratio, camera.dynamicAspectRatio != ratio,
              camera.activeFormat.supportedDynamicAspectRatios.contains(ratio) else { return }
        let opening = opening
        camera.setDynamicAspectRatio(ratio) { time, error in
            CameraReport.shared.note(["shapeSet": ["at": time.seconds, "error": error.map { String(describing: $0) } ?? "none"]], opening: opening, among: "shapes")
        }
    }

    /// Setting up a session puts a format's first shape back: looked at for a while, and asked for again.
    @available(iOS 26.0, *)
    private func hold(_ camera: AVCaptureDevice, to shape: String?, tries: Int) {
        CameraReport.shared.camera(camera, opening: opening)
        guard tries > 0, shape != nil else { return }
        desk.asyncAfter(deadline: .now() + 0.25) { [weak self] in
            guard let self, !self.isStopped else { return }
            if (try? camera.lockForConfiguration()) != nil {
                self.shapeAgain(camera, shape)
                camera.unlockForConfiguration()
            }
            self.hold(camera, to: shape, tries: tries - 1)
        }
    }

    /// The whole of what the format sees: no zoom, straight where the camera can be, a square sensor's shape as chosen.
    /// Gives back the shape set, if the format has any.
    private func set(_ camera: AVCaptureDevice, to choice: Choice) throws -> String? {
        guard camera.formats.indices.contains(choice.format), CameraList.missing(in: camera.formats[choice.format]).allSatisfy({ $0 == CameraList.tenBit }) else { throw Failure.setUp }
        try camera.lockForConfiguration()
        defer { camera.unlockForConfiguration() }
        var set: String?
        camera.activeFormat = camera.formats[choice.format]
        if camera.isGeometricDistortionCorrectionSupported { camera.isGeometricDistortionCorrectionEnabled = true }
        if #available(iOS 26.0, *), let shape = choice.shape, let ratio = CameraList.ratios.first(where: { $0.name == shape })?.ratio,
           camera.activeFormat.supportedDynamicAspectRatios.contains(ratio) {
            shapeAgain(camera, shape)
            set = shape
        }
        camera.videoZoomFactor = camera.minAvailableVideoZoomFactor
        return set
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        let time = CMSampleBufferGetPresentationTimeStamp(sample).seconds
        if let image = CMSampleBufferGetImageBuffer(sample) {
            let size = (width: CVPixelBufferGetWidth(image), height: CVPixelBufferGetHeight(image))
            if came.map({ $0 != size }) ?? true {
                came = size
                CameraReport.shared.note(["size": "\(size.width) x \(size.height)", "after": time - started], opening: opening, among: "frames")
            }
        }
        if let previous, time - previous > 0.3 { CameraReport.shared.step("the camera stood still for \(Int((time - previous) * 1000)) ms", opening: opening) }
        previous = time
        // One for each 1/15 s and one between, as createFramePicker (camera-source.ts).
        let extra = time < due - 1 / 60
        let (square, more) = lock.withLock { (self.square, self.more) }
        guard !extra || (more != nil && time - taken >= 1 / 45), let image = CMSampleBufferGetImageBuffer(sample) else { return }
        if let proportion {
            let until = patience ?? time + 2
            patience = until
            if time < until, abs(Double(CVPixelBufferGetWidth(image)) / Double(CVPixelBufferGetHeight(image)) / proportion - 1) > 0.02 { return }
            self.proportion = nil
        }
        // Those between never take the room of the others, nor the time while the page is behind.
        if extra, lock.withLock({ bytesWaiting > Self.mostWaiting / 4 }) {
            lost += 1
            return
        }
        taken = time
        if !extra { due = max(due + 1 / Self.fps, time + 0.5 / Self.fps) }
        guard var frame = maker.make(image, time: time, near: square, partOnly: extra && more == .part) else { return }
        frame.extra = extra
        lock.lock()
        let room = bytesWaiting + frame.bytes <= Self.mostWaiting, before = dropped
        if !stopped, room { ready.append(frame) }
        dropped = room || stopped ? 0 : dropped + 1
        lock.broadcast()
        lock.unlock()
        if !room, before == 0 { CameraReport.shared.step("the page took no frames: from here on they are dropped", opening: opening) }
        if room, before > 0 { CameraReport.shared.step("\(before) frames dropped", opening: opening) }
    }

    /// Never on the main thread.
    func take() -> FrameFeed.Next {
        lock.lock()
        defer { lock.unlock() }
        let until = Date(timeIntervalSinceNow: Self.patience)
        while ready.isEmpty, !stopped {
            guard lock.wait(until: until) || !ready.isEmpty || stopped else {
                CameraReport.shared.step("no frame for \(Self.patience) s", opening: opening)
                return .failed(Failure.noFrames)
            }
        }
        return stopped ? .end : .frame(ready.removeFirst())
    }

    private var isStopped: Bool {
        lock.lock()
        defer { lock.unlock() }
        return stopped
    }
    /// The lock must be held.
    private var bytesWaiting: Int { ready.reduce(0) { $0 + $1.bytes } }

    func stop() {
        lock.lock()
        stopped = true
        ready = []
        lock.broadcast()
        lock.unlock()
    }

    func end() {
        stop()
        watching.forEach(NotificationCenter.default.removeObserver)
        watching = []
        output.setSampleBufferDelegate(nil, queue: nil)
        session.stopRunning()
        if lost > 0 { CameraReport.shared.step("\(lost) frames between the 15 a second dropped, the page was behind", opening: opening) }
        session.beginConfiguration()
        session.inputs.forEach(session.removeInput)
        session.outputs.forEach(session.removeOutput)
        session.commitConfiguration()
        CameraReport.shared.step("closed", opening: opening)
    }

    func follow(_ square: FrameSquare?, more: MoreFrames?) { lock.withLock { (self.square, self.more) = (square, more) } }
}

#if DEBUG && targetEnvironment(simulator)
/// A video played for the camera the simulator lacks: its frames at their own
/// times, the first and the last one held still. -CFOPCameraSlow <seconds>
/// makes each take as long to open, and -CFOPCameraStuck <number> one never.
final class VideoAsCamera: CameraSupply, @unchecked Sendable {
    private static let still = 8.0
    let opened: [String: Any]
    private let opening: Int
    private let feed: FrameFeed
    private let started = ProcessInfo.processInfo.systemUptime
    private var given = 0
    private var last: CVPixelBuffer?
    private let maker: FrameMaker
    private var square: FrameSquare?
    private var more: MoreFrames?
    private var stopped = false
    /// How many are open: never more than one.
    private static var open = 0

    init(path: String, size: FrameMaker.Size, opening: Int, opened: [String: Any], step: (String) -> Void) throws {
        step("open the video")
        let defaults = UserDefaults.standard
        if defaults.integer(forKey: "CFOPCameraStuck") == opening { DispatchSemaphore(value: 0).wait() }
        Thread.sleep(forTimeInterval: defaults.double(forKey: "CFOPCameraSlow"))
        let ready = DispatchSemaphore(value: 0)
        let made = Made()
        Task.detached {
            made.reader = await Result { try await VideoFrameReader(url: URL(fileURLWithPath: path), fps: 30, shortSide: nil) }
            ready.signal()
        }
        ready.wait()
        feed = FrameFeed(reader: try made.reader!.get())
        self.opened = opened
        self.opening = opening
        maker = FrameMaker(size)
        Self.open += 1
        step("open: \(Self.open)")
        CameraReport.shared.note(["set": opened], opening: opening)
    }

    private final class Made: @unchecked Sendable { var reader: Result<VideoFrameReader, Error>? }

    func take() -> FrameFeed.Next {
        if last == nil, case .frame(let first) = feed.take() { last = Self.image(of: first) }
        // Those between two of the 15 a second are passed over where they are not wanted.
        var at = 0.0, extra = false
        repeat {
            at = Double(given) / 30
            extra = given % 2 != 0
            given += 1
            if at >= Self.still, case .frame(let next) = feed.take() { last = Self.image(of: next) }
        } while extra && (more == nil || square == nil)
        let wait = started + at - ProcessInfo.processInfo.systemUptime
        if wait > 0 { Thread.sleep(forTimeInterval: wait) }
        guard !stopped, let last, var frame = maker.make(last, time: started + at, near: square, partOnly: extra && more == .part) else { return .end }
        frame.extra = extra
        return .frame(frame)
    }

    func follow(_ square: FrameSquare?, more: MoreFrames?) { (self.square, self.more) = (square, more) }

    /// As a camera gives it.
    private static func image(of frame: VideoFrameReader.Frame) -> CVPixelBuffer? {
        var rgba = frame.rgba, image: CVPixelBuffer?
        CVPixelBufferCreate(nil, frame.width, frame.height, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary, &image)
        guard let image else { return nil }
        CVPixelBufferLockBaseAddress(image, [])
        defer { CVPixelBufferUnlockBaseAddress(image, []) }
        rgba.withUnsafeMutableBytes { raw in
            var from = vImage_Buffer(data: raw.baseAddress, height: vImagePixelCount(frame.height), width: vImagePixelCount(frame.width), rowBytes: frame.width * 4)
            var to = vImage_Buffer(data: CVPixelBufferGetBaseAddress(image), height: from.height, width: from.width, rowBytes: CVPixelBufferGetBytesPerRow(image))
            vImagePermuteChannels_ARGB8888(&from, &to, [2, 1, 0, 3], vImage_Flags(kvImageNoFlags))
        }
        return image
    }

    func stop() {
        stopped = true
        feed.stop()
    }

    func end() {
        stop()
        Self.open -= 1
        CameraReport.shared.step("closed", opening: opening)
    }
}

private extension Result where Failure == Error {
    init(_ make: () async throws -> Success) async {
        do { self = .success(try await make()) } catch { self = .failure(error) }
    }
}
#endif
#endif
