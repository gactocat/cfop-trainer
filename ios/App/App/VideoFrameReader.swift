import Accelerate
import AVFoundation
import VideoToolbox

/// Frames of a video at an even rate, upright, scaled and in 8-bit SDR (sRGB
/// order R, G, B, A). A spike: see docs/video-frames.md.
///
/// AVAssetReader decodes every frame in the video's own format; only the
/// frames that are kept (the nearest to each 1/fps) are converted, so a 60 or
/// 240 fps video costs little more than its decoding. Not thread safe: use it
/// from one queue.
final class VideoFrameReader {
    struct Info {
        var codec = ""
        var hdr = false
        var sourceFps = 0.0
        var duration = 0.0
        /// The upright picture's size in the file, and as the frames come out.
        var sourceWidth = 0, sourceHeight = 0
        var width = 0, height = 0
        var expected = 0
        /// When it was filmed, as the file says; nil when it does not.
        var filmed: Date?
    }

    struct Frame {
        let time: Double
        let width: Int
        let height: Int
        /// width * height * 4 bytes, no padding.
        let rgba: Data
        /// Of a larger picture this is a small copy (the camera's only): its own size, and a part of it as it is.
        var whole: (width: Int, height: Int)?
        var part: Part?
        /// Between two of the 15 a second (the camera's only).
        var extra = false
        var bytes: Int { rgba.count + (part?.rgba.count ?? 0) }
    }

    /// A square of a larger picture: its corner there, and how many of the picture's pixels one of its own is wide.
    struct Part {
        let x: Int
        let y: Int
        let scale: Double
        let side: Int
        let rgba: Data
    }

    enum Failure: Error { case noVideo, start(Error?), read(Error?), convert(Int32) }

    let info: Info
    private let asset: AVURLAsset
    private let track: AVAssetTrack
    private let fps: Double
    private let quarterTurns: Int
    private var reader: AVAssetReader?
    private var output: AVAssetReaderTrackOutput?
    private var transfer: VTPixelTransferSession?
    private var scaled: CVPixelBuffer?
    private var previous: (time: Double, image: CVPixelBuffer)?
    private var ahead: (time: Double, image: CVPixelBuffer)?
    private var ended = false
    private var target = 0
    private var lastTime = -1.0
    /// Frames decoded so far, kept or not.
    private(set) var decoded = 0

    /// `shortSide` nil keeps the video's own size.
    init(url: URL, fps: Double, shortSide: Int?) async throws {
        self.fps = fps
        asset = AVURLAsset(url: url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
        guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw Failure.noVideo }
        self.track = track
        let (size, turn, rate, formats) = try await track.load(.naturalSize, .preferredTransform, .nominalFrameRate, .formatDescriptions)
        let range = try await track.load(.timeRange)
        quarterTurns = ((Int((atan2(turn.b, turn.a) / (.pi / 2)).rounded()) % 4) + 4) % 4
        var info = Info()
        if let format = formats.first {
            let code = CMFormatDescriptionGetMediaSubType(format)
            info.codec = String(bytes: [24, 16, 8, 0].map { UInt8((code >> $0) & 0xff) }, encoding: .ascii) ?? ""
            let curve = CMFormatDescriptionGetExtension(format, extensionKey: kCMFormatDescriptionExtension_TransferFunction) as? String
            info.hdr = curve == kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG as String
                || curve == kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ as String
        }
        info.sourceFps = Double(rate)
        info.filmed = try? await asset.load(.creationDate)?.load(.dateValue)
        info.duration = range.duration.seconds
        let upright = quarterTurns % 2 == 1 ? CGSize(width: size.height, height: size.width) : size
        info.sourceWidth = Int(upright.width.rounded())
        info.sourceHeight = Int(upright.height.rounded())
        let scale = shortSide.map { min(1, Double($0) / Double(min(info.sourceWidth, info.sourceHeight))) } ?? 1
        info.width = Int((Double(info.sourceWidth) * scale / 2).rounded()) * 2
        info.height = Int((Double(info.sourceHeight) * scale / 2).rounded()) * 2
        // Every k / fps before the end.
        info.expected = Int((info.duration * fps - 1e-5).rounded(.up))
        self.info = info
        try start(from: nil)
    }

    /// Starts again after the last frame given, as after the app was in the
    /// background: iOS takes the decoder away there and the reader fails.
    func resume() throws { try start(from: lastTime < 0 ? nil : lastTime) }

    private func start(from time: Double?) throws {
        reader?.cancelReading()
        let reader = try AVAssetReader(asset: asset)
        // The decoder's own format, so that nothing is converted here.
        let format = info.hdr ? kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange : kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: format,
            kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
        ])
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { throw Failure.start(nil) }
        reader.add(output)
        if let time {
            reader.timeRange = CMTimeRange(start: CMTime(seconds: time, preferredTimescale: 90000), duration: .positiveInfinity)
        }
        guard reader.startReading() else { throw Failure.start(reader.error) }
        self.reader = reader
        self.output = output
        previous = nil
        ahead = nil
        ended = false
    }

    private func decode() throws -> (time: Double, image: CVPixelBuffer)? {
        while let sample = output?.copyNextSampleBuffer() {
            guard let image = CMSampleBufferGetImageBuffer(sample) else { continue }
            decoded += 1
            return (CMSampleBufferGetPresentationTimeStamp(sample).seconds, image)
        }
        if reader?.status == .failed { throw Failure.read(reader?.error) }
        return nil
    }

    /// How far a frame is from the wanted time, and a little from an even step
    /// after the last one: with 30 fps video the wanted time drifts past the
    /// middle of two frames, where the file's jitter alone would pick now one,
    /// now the other (steps of 33 and 100 ms).
    private func distance(_ time: Double, _ wanted: Double) -> Double {
        abs(time - wanted) + (lastTime < 0 ? 0 : 0.5 * abs(time - lastTime - 1 / fps))
    }

    /// The next frame, nil after the last. A source frame is never given
    /// twice: a video slower than `fps` gives fewer frames.
    func next() throws -> Frame? {
        while true {
            let wanted = Double(target) / fps
            while !ended, ahead == nil || ahead!.time < wanted {
                let next = try decode()
                if let next {
                    previous = ahead
                    ahead = next
                } else {
                    ended = true
                }
            }
            guard let last = ahead else { return nil }
            var pick = last
            if let previous, distance(previous.time, wanted) <= distance(last.time, wanted) { pick = previous }
            if ended, wanted > info.duration - 1e-6 { return nil }
            target += 1
            if pick.time <= lastTime { continue }
            let frame = try convert(pick.image, time: pick.time)
            lastTime = pick.time
            return frame
        }
    }

    func stop() { reader?.cancelReading() }

    /// HDR to SDR, colours and size in one pass by VideoToolbox, then turned upright.
    private func convert(_ image: CVPixelBuffer, time: Double) throws -> Frame {
        if transfer == nil {
            var session: VTPixelTransferSession?
            let status = VTPixelTransferSessionCreate(allocator: nil, pixelTransferSessionOut: &session)
            guard let session, status == noErr else { throw Failure.convert(status) }
            let settings: [(CFString, CFTypeRef)] = [
                (kVTPixelTransferPropertyKey_ScalingMode, kVTScalingMode_Normal),
                (kVTPixelTransferPropertyKey_DestinationColorPrimaries, kCVImageBufferColorPrimaries_ITU_R_709_2),
                (kVTPixelTransferPropertyKey_DestinationTransferFunction, kCVImageBufferTransferFunction_ITU_R_709_2),
                (kVTPixelTransferPropertyKey_DestinationYCbCrMatrix, kCVImageBufferYCbCrMatrix_ITU_R_709_2),
            ]
            for (key, value) in settings { VTSessionSetProperty(session, key: key, value: value) }
            transfer = session
            let sideways = quarterTurns % 2 == 1
            CVPixelBufferCreate(nil, sideways ? info.height : info.width, sideways ? info.width : info.height, kCVPixelFormatType_32BGRA,
                                [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary, &scaled)
        }
        guard let transfer, let scaled else { throw Failure.convert(-1) }
        let status = VTPixelTransferSessionTransferImage(transfer, from: image, to: scaled)
        guard status == noErr else { throw Failure.convert(status) }

        CVPixelBufferLockBaseAddress(scaled, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(scaled, .readOnly) }
        var source = vImage_Buffer(data: CVPixelBufferGetBaseAddress(scaled), height: vImagePixelCount(CVPixelBufferGetHeight(scaled)),
                                   width: vImagePixelCount(CVPixelBufferGetWidth(scaled)), rowBytes: CVPixelBufferGetBytesPerRow(scaled))
        var rgba = Data(count: info.width * info.height * 4)
        rgba.withUnsafeMutableBytes { raw in
            var upright = vImage_Buffer(data: raw.baseAddress, height: vImagePixelCount(info.height), width: vImagePixelCount(info.width), rowBytes: info.width * 4)
            // vImage counts quarter turns the other way round.
            vImageRotate90_ARGB8888(&source, &upright, UInt8((4 - quarterTurns) % 4), [0, 0, 0, 0], vImage_Flags(kvImageNoFlags))
            vImagePermuteChannels_ARGB8888(&upright, &upright, [2, 1, 0, 3], vImage_Flags(kvImageNoFlags))
        }
        return Frame(time: time, width: info.width, height: info.height, rgba: rgba)
    }
}
