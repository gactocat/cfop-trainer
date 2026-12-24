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
        CAPPluginMethod(name: "device", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keep", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "kept", returnType: CAPPluginReturnPromise),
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

    /// Every camera and what it sees; the page chooses (camera-view.ts).
    @objc func cameras(_ call: CAPPluginCall) {
        #if DEBUG && targetEnvironment(simulator)
        if let list = Self.cameraList() {
            call.resolve(["cameras": list])
            return
        }
        #endif
        DispatchQueue.main.async {
            self.whenDirectionsAreKnown {
                let towards = self.towardsUser
                DispatchQueue.global(qos: .userInitiated).async { call.resolve(["cameras": CameraList.all(towardsUser: towards)]) }
            }
        }
    }

    private func whenDirectionsAreKnown(_ then: @escaping () -> Void) {
        guard #available(iOS 27.1, *), let view = bridge?.webView, towardsUser == nil else { return then() }
        waiting.append(then)
        guard directions == nil else { return }
        directions = AVCaptureDeviceDirectionCoordinator(view: view, deviceTypes: CameraList.types.map(\.type)) { [weak self] map in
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
        let shortSide = call.getInt("shortSide") ?? 540
        let choice = call.getString("camera").flatMap { id in
            call.getInt("format").map { CameraFeed.Choice(camera: id, format: $0, shape: call.getString("shape")) }
        }
        #if DEBUG && targetEnvironment(simulator)
        if let path = UserDefaults.standard.string(forKey: "CFOPCameraFile") {
            Task {
                do {
                    let reader = try await VideoFrameReader(url: URL(fileURLWithPath: path), fps: 15, shortSide: shortSide)
                    self.scheme.feed?.stop()
                    self.scheme.feed = VideoAsCamera(reader: reader)
                    call.resolve(Self.madeUp(choice))
                } catch { call.reject("Could not open the video", "failed", error) }
            }
            return
        }
        #endif
        AVCaptureDevice.requestAccess(for: .video) { granted in
            guard granted else {
                call.reject("The camera is not allowed", "denied")
                return
            }
            // Setting up and starting a session blocks for a while.
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    let feed = try CameraFeed(position: position, choice: choice, shortSide: Double(shortSide))
                    DispatchQueue.main.async {
                        self.scheme.feed?.stop()
                        self.scheme.feed = feed
                        call.resolve(feed.opened)
                    }
                } catch CameraFeed.Failure.noCamera {
                    call.reject("No camera", "none")
                } catch {
                    call.reject("Could not start the camera", "failed", error)
                }
            }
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
        var opened: [String: Any] = ["turned": shape == nil, "straightened": camera["straightens"] as? Bool == true ? "yes" : "none"]
        for key in ["id", "name", "lens"] { opened[key] = camera[key] }
        for key in ["width", "height"] { opened[key] = format[key] }
        opened["fov"] = (shape ?? format)["fov"]
        opened["shape"] = choice.shape
        return opened
    }
    #endif

    @objc func close(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.scheme.feed?.stop()
            self.scheme.feed = nil
            call.resolve()
        }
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

    @objc func keep(_ call: CAPPluginCall) {
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.")
        let isName = { (name: String) in !name.isEmpty && !name.hasPrefix(".") && name.unicodeScalars.allSatisfy(allowed.contains) }
        guard let solve = call.getString("solve"), let name = call.getString("name"), isName(solve), isName(name),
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
            call.resolve(["solves": solves.count, "bytes": bytes])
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
    // (-CFOPCameraFile <path> -CFOPCameraScramble "R U ...").
    @objc func test(_ call: CAPPluginCall) {
        #if DEBUG && targetEnvironment(simulator)
        let defaults = UserDefaults.standard
        call.resolve(["simulator": true, "scramble": defaults.string(forKey: "CFOPCameraScramble") ?? NSNull(),
                      "file": defaults.string(forKey: "CFOPCameraFile") != nil])
        #else
        call.resolve(["simulator": false])
        #endif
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

    static func all(towardsUser: Set<String>?) -> [[String: Any]] {
        [AVCaptureDevice.Position.front, .back].flatMap { position in
            devices(position).map { camera in
                [
                    "id": camera.uniqueID, "name": camera.localizedName, "facing": position == .front ? "front" : "back",
                    "lens": lens(camera), "joined": camera.isVirtualDevice, "straightens": camera.isGeometricDistortionCorrectionSupported,
                    "towardsUser": towardsUser.map { $0.contains(camera.uniqueID) } ?? NSNull(),
                    "formats": camera.formats.enumerated().compactMap { index, format in usable(format) ? about(format, index, of: camera) : nil },
                ]
            }
        }
    }

    /// 8-bit, in sRGB, 30 frames a second.
    static func usable(_ format: AVCaptureDevice.Format) -> Bool {
        let pixels = CMFormatDescriptionGetMediaSubType(format.formatDescription)
        return (pixels == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange || pixels == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange)
            && format.supportedColorSpaces.contains(.sRGB)
            && format.videoSupportedFrameRateRanges.contains { $0.minFrameRate <= 30 && $0.maxFrameRate >= 30 }
    }

    private static func about(_ format: AVCaptureDevice.Format, _ index: Int, of camera: AVCaptureDevice) -> [String: Any] {
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription), straight = camera.isGeometricDistortionCorrectionSupported
        var shapes: [[String: Any]] = []
        if #available(iOS 26.0, *) {
            shapes = format.supportedDynamicAspectRatios.compactMap { ratio in
                name(ratio).map { ["shape": $0, "fov": Double(format.videoFieldOfView(for: ratio, geometricDistortionCorrected: straight))] }
            }
        }
        return [
            "index": index, "width": Int(size.width), "height": Int(size.height), "shapes": shapes,
            "fov": Double(straight ? format.geometricDistortionCorrectedVideoFieldOfView : format.videoFieldOfView),
            "fps": format.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 0,
        ]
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
            fov = Double(format.videoFieldOfView(for: ratio, geometricDistortionCorrected: straight))
        }
        // Zoomed, the middle of it.
        return 2 * atan(tan(fov * .pi / 360) / camera.videoZoomFactor) * 180 / .pi
    }
}

/// The camera: 15 frames a second of its 30, upright, of the short side asked
/// for, not mirrored, 8-bit SDR, each with the time it was taken. A few wait
/// here while the page is busy.
final class CameraFeed: NSObject, FrameSupply, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    enum Failure: Error { case noCamera, setUp }

    private static let fps = 15.0
    /// 60 MB of them: 30 of 540 x 960.
    private static let mostWaiting = 60_000_000

    /// A view the page chose: `cameras`' own words.
    struct Choice {
        let camera: String
        let format: Int
        let shape: String?
    }
    /// The camera as it was set, for the page.
    private(set) var opened: [String: Any] = [:]
    private let shortSide: Double

    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "cfop.camera", qos: .userInteractive)
    private let lock = NSCondition()
    private var ready: [VideoFrameReader.Frame] = []
    private var stopped = false
    private var due = -Double.infinity
    /// Width to height of the shape asked for, and until when frames of another are passed over: it comes a few frames late.
    private var proportion: Double?
    private var patience: Double?
    private var transfer: VTPixelTransferSession?
    private var scaled: CVPixelBuffer?
    private var rotation: AVCaptureDevice.RotationCoordinator?

    /// Without a choice, the wide camera at 1280 x 720.
    init(position: AVCaptureDevice.Position, choice: Choice?, shortSide: Double) throws {
        self.shortSide = shortSide
        super.init()
        let chosen = choice.flatMap { choice in CameraList.devices(position).first { $0.uniqueID == choice.camera } }
        guard let camera = chosen ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position) else { throw Failure.noCamera }
        // Center Stage would crop the picture and follow a face.
        AVCaptureDevice.centerStageControlMode = .app
        AVCaptureDevice.isCenterStageEnabled = false
        session.beginConfiguration()
        session.sessionPreset = session.canSetSessionPreset(.hd1280x720) ? .hd1280x720 : .high
        session.automaticallyConfiguresCaptureDeviceForWideColor = false
        let input = try AVCaptureDeviceInput(device: camera)
        let output = AVCaptureVideoDataOutput()
        guard session.canAddInput(input), session.canAddOutput(output) else { throw Failure.setUp }
        session.addInput(input)
        session.addOutput(output)
        var shape: String?
        if chosen != nil, let choice { shape = try set(camera, to: choice) }
        output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
        output.alwaysDiscardsLateVideoFrames = false
        output.setSampleBufferDelegate(self, queue: queue)
        var turned = false
        if let connection = output.connection(with: .video) {
            connection.automaticallyAdjustsVideoMirroring = false
            connection.isVideoMirrored = false
            // It would cut the picture's edges off.
            if connection.isVideoStabilizationSupported { connection.preferredVideoStabilizationMode = .off }
            // How the phone stands now, by gravity; not followed, so the picture never turns during a solve.
            let rotation = AVCaptureDevice.RotationCoordinator(device: camera, previewLayer: nil)
            let angle = rotation.videoRotationAngleForHorizonLevelCapture
            if connection.isVideoRotationAngleSupported(angle) { connection.videoRotationAngle = angle }
            self.rotation = rotation
            turned = Int(connection.videoRotationAngle) % 180 != 0
        }
        session.commitConfiguration()
        // An even 30 a second, also in a dim room, where iOS would slow down.
        try camera.lockForConfiguration()
        if camera.activeFormat.videoSupportedFrameRateRanges.contains(where: { $0.minFrameRate <= 30 && $0.maxFrameRate >= 30 }) {
            camera.activeVideoMinFrameDuration = CMTime(value: 1, timescale: 30)
            camera.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: 30)
        }
        if camera.activeFormat.supportedColorSpaces.contains(.sRGB) { camera.activeColorSpace = .sRGB }
        let size = CMVideoFormatDescriptionGetDimensions(camera.activeFormat.formatDescription)
        opened = [
            "id": camera.uniqueID, "name": camera.localizedName, "lens": CameraList.lens(camera),
            "width": Int(size.width), "height": Int(size.height), "fov": CameraList.seen(by: camera, shape: shape), "turned": turned,
            "straightened": camera.isGeometricDistortionCorrectionSupported ? (camera.isGeometricDistortionCorrectionEnabled ? "yes" : "no") : "none",
        ]
        if #available(iOS 26.0, *), shape == nil { shape = camera.dynamicAspectRatio.flatMap(CameraList.name) }
        opened["shape"] = shape
        if chosen != nil, let sides = shape?.split(separator: ":").compactMap({ Double($0) }), sides.count == 2 {
            proportion = turned ? sides[1] / sides[0] : sides[0] / sides[1]
        }
        camera.unlockForConfiguration()
        session.startRunning()
    }

    /// The whole of what the format sees: no zoom, straight where the camera can be, a square sensor's shape as chosen.
    /// Gives back the shape set, if the format has any.
    private func set(_ camera: AVCaptureDevice, to choice: Choice) throws -> String? {
        guard camera.formats.indices.contains(choice.format), CameraList.usable(camera.formats[choice.format]) else { throw Failure.setUp }
        try camera.lockForConfiguration()
        defer { camera.unlockForConfiguration() }
        var set: String?
        camera.activeFormat = camera.formats[choice.format]
        if camera.isGeometricDistortionCorrectionSupported { camera.isGeometricDistortionCorrectionEnabled = true }
        if #available(iOS 26.0, *), let shape = choice.shape, let ratio = CameraList.ratios.first(where: { $0.name == shape })?.ratio,
           camera.activeFormat.supportedDynamicAspectRatios.contains(ratio) {
            if camera.dynamicAspectRatio != ratio { camera.setDynamicAspectRatio(ratio, completionHandler: nil) }
            set = shape
        }
        camera.videoZoomFactor = camera.minAvailableVideoZoomFactor
        return set
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        let time = CMSampleBufferGetPresentationTimeStamp(sample).seconds
        // One for each 1/15 s, as createFramePicker (camera-source.ts).
        guard time >= due - 1 / 60, let image = CMSampleBufferGetImageBuffer(sample) else { return }
        if let proportion {
            let until = patience ?? time + 2
            patience = until
            if time < until, abs(Double(CVPixelBufferGetWidth(image)) / Double(CVPixelBufferGetHeight(image)) / proportion - 1) > 0.02 { return }
            self.proportion = nil
        }
        due = max(due + 1 / Self.fps, time + 0.5 / Self.fps)
        guard let frame = convert(image, time: time) else { return }
        lock.lock()
        if !stopped, (ready.count + 1) * frame.rgba.count <= Self.mostWaiting { ready.append(frame) }
        lock.broadcast()
        lock.unlock()
    }

    /// Never on the main thread.
    func take() -> FrameFeed.Next {
        lock.lock()
        defer { lock.unlock() }
        while ready.isEmpty, !stopped { lock.wait() }
        return stopped ? .end : .frame(ready.removeFirst())
    }

    func stop() {
        lock.lock()
        let first = !stopped
        stopped = true
        ready = []
        lock.broadcast()
        lock.unlock()
        if first { queue.async { self.session.stopRunning() } }
    }

    private func convert(_ image: CVPixelBuffer, time: Double) -> VideoFrameReader.Frame? {
        let from = (width: Double(CVPixelBufferGetWidth(image)), height: Double(CVPixelBufferGetHeight(image)))
        let scale = min(1, shortSide / min(from.width, from.height))
        let width = Int((from.width * scale / 2).rounded()) * 2, height = Int((from.height * scale / 2).rounded()) * 2
        if transfer == nil {
            VTPixelTransferSessionCreate(allocator: nil, pixelTransferSessionOut: &transfer)
            guard let transfer else { return nil }
            VTSessionSetProperty(transfer, key: kVTPixelTransferPropertyKey_ScalingMode, value: kVTScalingMode_Normal)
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
        return VideoFrameReader.Frame(time: time, width: width, height: height, rgba: rgba)
    }
}

#if DEBUG && targetEnvironment(simulator)
/// A video played for the camera the simulator lacks: its frames at their own
/// times, the first and the last one held still.
final class VideoAsCamera: FrameSupply, @unchecked Sendable {
    private static let still = 8.0
    private let feed: FrameFeed
    private let started = ProcessInfo.processInfo.systemUptime
    private var given = 0
    private var coming: VideoFrameReader.Frame?
    private var last: VideoFrameReader.Frame?
    private var stopped = false

    init(reader: VideoFrameReader) { feed = FrameFeed(reader: reader) }

    func take() -> FrameFeed.Next {
        let at = Double(given) / 15
        given += 1
        if last == nil, case .frame(let first) = feed.take() { last = first }
        if at >= Self.still, case .frame(let next) = feed.take() { last = next }
        let wait = started + at - ProcessInfo.processInfo.systemUptime
        if wait > 0 { Thread.sleep(forTimeInterval: wait) }
        guard !stopped, let last else { return .end }
        return .frame(VideoFrameReader.Frame(time: started + at, width: last.width, height: last.height, rgba: last.rgba))
    }

    func stop() {
        stopped = true
        feed.stop()
    }
}
#endif
#endif
