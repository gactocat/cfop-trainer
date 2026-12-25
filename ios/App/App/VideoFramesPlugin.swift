import AVFoundation
import Capacitor
import PhotosUI
import UniformTypeIdentifiers
import WebKit

/// Picks a video and hands its frames to the page. A spike for developer
/// mode's Video frames screen: see docs/video-frames.md.
///
/// The frames are read ahead on a queue of their own (`FrameFeed`) and fetched
/// one by one from `cfop-frames://`, which carries bytes as they are; the
/// bridge's messages are JSON, where they would have to be base64.
@objc(VideoFramesPlugin)
public class VideoFramesPlugin: CAPPlugin, CAPBridgedPlugin, PHPickerViewControllerDelegate {
    public let identifier = "VideoFramesPlugin"
    public let jsName = "VideoFrames"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "next", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "discard", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startMemory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "peakMemory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "test", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "dump", returnType: CAPPluginReturnPromise),
    ]

    let scheme = FrameScheme()
    private let memory = MemoryWatch()
    private var pickCall: CAPPluginCall?
    /// The picked video's copy, in the temporary folder until `discard`.
    private static let folder = FileManager.default.temporaryDirectory.appendingPathComponent("video-frames", isDirectory: true)

    // The system's picker runs outside the app and gives only what is picked,
    // so it needs no photo permission. `current` gives the file as it is in
    // the library; the default may convert HEVC to H.264 first.
    @objc func pick(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController, self.pickCall == nil else {
                call.reject("Picker unavailable")
                return
            }
            var configuration = PHPickerConfiguration()
            configuration.filter = .videos
            configuration.selectionLimit = 1
            configuration.preferredAssetRepresentationMode = call.getBool("compatible") == true ? .compatible : .current
            let picker = PHPickerViewController(configuration: configuration)
            picker.delegate = self
            self.pickCall = call
            host.present(picker, animated: true)
        }
    }

    // Also called, with nothing picked, for Cancel and for a swipe down.
    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let call = pickCall else { return }
        pickCall = nil
        guard let provider = results.first?.itemProvider else {
            call.resolve(["canceled": true])
            return
        }
        let started = Date()
        // Downloads from iCloud first when the video is only there.
        let progress = provider.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, error in
            guard let url else {
                call.reject(error?.localizedDescription ?? "Could not read the video", "unreadable", error)
                return
            }
            do {
                // The file is gone when this returns: a copy (a clone, which
                // takes no room or time on the same volume) is kept.
                try? FileManager.default.removeItem(at: Self.folder)
                try FileManager.default.createDirectory(at: Self.folder, withIntermediateDirectories: true)
                let copy = Self.folder.appendingPathComponent("video").appendingPathExtension(url.pathExtension)
                let loaded = Date()
                try FileManager.default.copyItem(at: url, to: copy)
                let size = try copy.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                call.resolve(["path": copy.path, "bytes": size, "loadMs": loaded.timeIntervalSince(started) * 1000,
                              "copyMs": Date().timeIntervalSince(loaded) * 1000])
            } catch {
                call.reject("Could not keep the video", "unreadable", error)
            }
        }
        watch(progress)
    }

    private func watch(_ progress: Progress) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
            guard let self, !progress.isFinished, !progress.isCancelled else { return }
            self.notifyListeners("progress", data: ["fraction": progress.fractionCompleted])
            self.watch(progress)
        }
    }

    // Starts reading the picked video. `shortSide` 0 keeps its own size.
    @objc func open(_ call: CAPPluginCall) {
        guard let path = call.getString("path") else { call.reject("Missing path"); return }
        let shortSide = call.getInt("shortSide") ?? 540
        let fps = call.getDouble("fps") ?? 15
        Task {
            do {
                let reader = try await VideoFrameReader(url: URL(fileURLWithPath: path), fps: fps, shortSide: shortSide > 0 ? shortSide : nil)
                self.scheme.feed?.stop()
                self.scheme.feed = FrameFeed(reader: reader)
                let info = reader.info
                call.resolve(["codec": info.codec, "hdr": info.hdr, "sourceFps": info.sourceFps, "duration": info.duration,
                              "sourceWidth": info.sourceWidth, "sourceHeight": info.sourceHeight,
                              "width": info.width, "height": info.height, "expected": info.expected,
                              "filmed": info.filmed.map { $0.timeIntervalSince1970 * 1000 } ?? NSNull()])
            } catch {
                call.reject("Could not open the video", "unreadable", error)
            }
        }
    }

    // The next frame over the bridge, as base64: only to compare its cost.
    @objc func next(_ call: CAPPluginCall) {
        guard let feed = scheme.feed else { call.reject("No video"); return }
        DispatchQueue.global(qos: .userInitiated).async {
            switch feed.take() {
            case .frame(let frame):
                call.resolve(["time": frame.time, "width": frame.width, "height": frame.height, "data": frame.rgba.base64EncodedString()])
            case .end: call.resolve(["end": true])
            case .failed(let error): call.reject("Could not read the video", "unreadable", error)
            }
        }
    }

    @objc func close(_ call: CAPPluginCall) {
        scheme.feed?.stop()
        scheme.feed = nil
        call.resolve()
    }

    @objc func discard(_ call: CAPPluginCall) {
        scheme.feed?.stop()
        scheme.feed = nil
        try? FileManager.default.removeItem(at: Self.folder)
        call.resolve()
    }

    @objc func startMemory(_ call: CAPPluginCall) {
        memory.start(goingOn: call.getBool("goingOn") ?? false)
        call.resolve()
    }

    @objc func peakMemory(_ call: CAPPluginCall) {
        call.resolve(memory.stop())
    }

    // For checks on the simulator, without a tap: launch arguments
    // (-CFOPVideoFile <path> -CFOPVideoWays native,webcodecs -CFOPVideoDump YES).
    @objc func test(_ call: CAPPluginCall) {
        #if DEBUG && targetEnvironment(simulator)
        let defaults = UserDefaults.standard
        call.resolve(["simulator": true, "file": defaults.string(forKey: "CFOPVideoFile") ?? NSNull(),
                      "ways": defaults.string(forKey: "CFOPVideoWays") ?? NSNull(), "dump": defaults.bool(forKey: "CFOPVideoDump")])
        #else
        call.resolve(["simulator": false])
        #endif
    }

    // Writes what the page got to the simulator app's temporary folder, to
    // compare it with the reference on the Mac.
    @objc func dump(_ call: CAPPluginCall) {
        #if DEBUG && targetEnvironment(simulator)
        guard let name = call.getString("name"), let data = call.getString("data").flatMap({ Data(base64Encoded: $0) }) else {
            call.reject("Nothing to write")
            return
        }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        if call.getBool("first") == true { FileManager.default.createFile(atPath: file.path, contents: nil) }
        if let handle = try? FileHandle(forWritingTo: file) {
            handle.seekToEndOfFile()
            handle.write(data)
            try? handle.close()
        }
        #endif
        call.resolve()
    }
}

/// Where the page's next frame comes from: a video, or the camera
/// (CameraFramesPlugin.swift).
protocol FrameSupply: AnyObject, Sendable {
    /// The next frame, waiting for it. Never on the main thread.
    func take() -> FrameFeed.Next
    func stop()
    /// Where the page looks for the cube next: from now on frames come with more of the picture's pixels there.
    func follow(_ square: FrameSquare?, more: MoreFrames?)
}
extension FrameSupply { func follow(_ square: FrameSquare?, more: MoreFrames?) {} }

/// The frames between the 15 a second too: only the part round the cube, or all of each.
enum MoreFrames: String {
    case part, whole

    init?(_ url: URL) {
        guard let asked = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "more" })?.value else { return nil }
        self.init(rawValue: asked)
    }
}

/// A square of the picture, by its centre and side in the picture's pixels.
struct FrameSquare {
    let x: Double
    let y: Double
    let side: Double

    init?(_ url: URL) {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let number = { (name: String) in items.first { $0.name == name }?.value.flatMap(Double.init).flatMap { $0.isFinite ? $0 : nil } }
        guard let x = number("x"), let y = number("y"), let side = number("side"), side > 0 else { return nil }
        (self.x, self.y, self.side) = (x, y, side)
    }
}

/// Reads frames a few ahead of the page, and waits while it is behind.
final class FrameFeed: FrameSupply, @unchecked Sendable {
    enum Next { case frame(VideoFrameReader.Frame), end, failed(Error) }

    private let reader: VideoFrameReader
    private let lock = NSCondition()
    private var ready: [Next] = []
    private var stopped = false
    private static let ahead = 3

    init(reader: VideoFrameReader) {
        self.reader = reader
        DispatchQueue(label: "cfop.video-frames", qos: .userInitiated).async { self.run() }
    }

    private func run() {
        while !isStopped {
            let next: Next = autoreleasepool {
                do {
                    guard let frame = try reader.next() else { return .end }
                    return .frame(frame)
                } catch {
                    return .failed(error)
                }
            }
            if case .failed(let error) = next, Self.interrupted(error) {
                // The app went to the background, which takes the decoder
                // away. Go on from the last frame when it is back.
                waitUntilActive()
                do { try reader.resume(); continue } catch { put(.failed(error)); break }
            }
            put(next)
            if case .frame = next { continue }
            break
        }
        reader.stop()
    }

    private var isStopped: Bool { lock.withLock { stopped } }

    private static func interrupted(_ error: Error) -> Bool {
        guard case VideoFrameReader.Failure.read(let cause) = error, let cause = cause as NSError?, cause.domain == AVFoundationErrorDomain else { return false }
        return cause.code == AVError.operationInterrupted.rawValue
    }

    private func waitUntilActive() {
        while !isStopped {
            if DispatchQueue.main.sync(execute: { UIApplication.shared.applicationState == .active }) { return }
            Thread.sleep(forTimeInterval: 0.2)
        }
    }

    private func put(_ next: Next) {
        lock.lock()
        while ready.count >= Self.ahead, !stopped { lock.wait() }
        ready.append(next)
        lock.broadcast()
        lock.unlock()
    }

    /// The next frame, waiting for it. Never on the main thread.
    func take() -> Next {
        lock.lock()
        defer { lock.unlock() }
        while ready.isEmpty, !stopped { lock.wait() }
        guard !stopped, let first = ready.first else { return .end }
        // The end stays, for a page that asks again.
        if case .frame = first { ready.removeFirst() }
        lock.broadcast()
        return first
    }

    func stop() {
        lock.lock()
        stopped = true
        ready = []
        lock.broadcast()
        lock.unlock()
    }
}

/// Answers `cfop-frames://next` with the next frame's bytes (RGBA), its time
/// and size in headers; 204 after the last.
final class FrameScheme: NSObject, WKURLSchemeHandler {
    static let name = "cfop-frames"
    var feed: (any FrameSupply)?
    /// Tasks not yet answered; touched on the main thread only. A task the
    /// page has given up must not be answered.
    private var waiting: Set<ObjectIdentifier> = []

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let id = ObjectIdentifier(task)
        waiting.insert(id)
        let feed = self.feed
        feed?.follow(FrameSquare(url), more: MoreFrames(url))
        DispatchQueue.global(qos: .userInitiated).async {
            var headers = ["Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "X-Time, X-Width, X-Height, X-Whole, X-Part, X-Extra", "Cache-Control": "no-store"]
            var status = 204
            var body: Data?
            switch feed?.take() ?? .end {
            case .frame(let frame):
                status = 200
                headers["Content-Type"] = "application/octet-stream"
                headers["X-Time"] = String(frame.time)
                headers["X-Width"] = String(frame.width)
                headers["X-Height"] = String(frame.height)
                if frame.extra { headers["X-Extra"] = "1" }
                var bytes = frame.rgba
                if let whole = frame.whole { headers["X-Whole"] = "\(whole.width),\(whole.height)" }
                if let part = frame.part {
                    headers["X-Part"] = "\(part.x),\(part.y),\(part.scale),\(part.side),\(part.side)"
                    bytes.append(part.rgba)
                }
                headers["Content-Length"] = String(bytes.count)
                body = bytes
            case .end: break
            case .failed(let error):
                status = 500
                body = Data("\(error)".utf8)
            }
            DispatchQueue.main.async {
                guard self.waiting.remove(id) != nil,
                      let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
                task.didReceive(response)
                if let body { task.didReceive(body) }
                task.didFinish()
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        waiting.remove(ObjectIdentifier(task))
    }
}

/// The app's own memory at its highest, and how far the device's free memory
/// fell: the web view's work is done in other processes, which the app cannot
/// read.
final class MemoryWatch {
    private var timer: DispatchSourceTimer?
    private let queue = DispatchQueue(label: "cfop.video-frames.memory")
    private var peak: UInt64 = 0
    private var freeAtStart: UInt64 = 0
    private var leastFree = UInt64.max

    /// `goingOn`: the highest from here on, but still against what was free at the last start.
    func start(goingOn: Bool = false) {
        queue.sync {
            timer?.cancel()
            peak = Self.footprint()
            leastFree = Self.free()
            if !goingOn { freeAtStart = leastFree }
            let timer = DispatchSource.makeTimerSource(queue: queue)
            timer.schedule(deadline: .now(), repeating: .milliseconds(50))
            timer.setEventHandler { [weak self] in
                guard let self else { return }
                self.peak = max(self.peak, Self.footprint())
                self.leastFree = min(self.leastFree, Self.free())
            }
            timer.resume()
            self.timer = timer
        }
    }

    func stop() -> [String: Any] {
        queue.sync {
            timer?.cancel()
            timer = nil
            return ["appBytes": Double(peak), "deviceDropBytes": Double(freeAtStart - min(leastFree, freeAtStart))]
        }
    }

    private static func footprint() -> UInt64 {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
        }
        return result == KERN_SUCCESS ? info.phys_footprint : 0
    }

    /// Free and quickly reclaimable memory of the whole device.
    private static func free() -> UInt64 {
        var stats = vm_statistics64_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<vm_statistics64_data_t>.size / MemoryLayout<integer_t>.size)
        let result = withUnsafeMutablePointer(to: &stats) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &count) }
        }
        guard result == KERN_SUCCESS else { return 0 }
        return (UInt64(stats.free_count) + UInt64(stats.inactive_count) + UInt64(stats.purgeable_count)) * UInt64(vm_kernel_page_size)
    }
}
