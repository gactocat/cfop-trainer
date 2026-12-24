import { expectedFrames, FRAMES_PER_SECOND, outputSize, pickFrames, SHORT_SIDE, type FrameSource, type VideoFrameData } from './frame-source';
import { demuxVideo } from './mov-demux';

// The web's ways to a video's frames, each drawn on a canvas and read back:
// WebCodecs (the file's samples given to VideoDecoder), a <video> set to each
// time in turn, and a <video> played.

type Canvas2D = CanvasRenderingContext2D;

function canvasFor(width: number, height: number): Canvas2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // Read back every time, so the canvas is kept in memory rather than on the GPU.
  const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  if (!context) throw new Error('No canvas');
  context.imageSmoothingQuality = 'high';
  return context;
}

const read = (context: Canvas2D, time: number): VideoFrameData => {
  const { width, height } = context.canvas;
  return { time, width, height, data: context.getImageData(0, 0, width, height).data as Uint8ClampedArray };
};

export async function openWebCodecs(file: Blob, shortSide = SHORT_SIDE): Promise<FrameSource> {
  const video = await demuxVideo(file);
  const sideways = video.turns % 2 === 1;
  const sourceWidth = sideways ? video.height : video.width;
  const sourceHeight = sideways ? video.width : video.height;
  const size = outputSize(sourceWidth, sourceHeight, shortSide);
  const context = canvasFor(size.width, size.height);
  const micros = (time: number) => Math.round(time * 1e6);
  const times = video.samples.map((sample) => sample.time).sort((a, b) => a - b);
  const wanted = new Set(pickFrames(times, video.duration).map((i) => micros(times[i])));

  const ready: VideoFrame[] = [];
  let failure: unknown = null;
  let wake = () => {};
  const decoder = new VideoDecoder({
    output: (frame) => {
      if (wanted.has(frame.timestamp)) ready.push(frame);
      else frame.close();
      wake();
    },
    error: (error) => { failure = error; wake(); },
  });
  const config: VideoDecoderConfig = { codec: video.codec, description: video.description, codedWidth: video.width, codedHeight: video.height };
  if (!(await VideoDecoder.isConfigSupported(config)).supported) throw new Error(`Cannot decode ${video.codec}`);
  decoder.configure(config);

  // The file is read a piece at a time; few decoded frames are held, as the
  // decoder has only so many.
  const PIECE = 4 << 20;
  let piece = { start: 0, bytes: new Uint8Array() };
  let at = 0;
  let flushed: Promise<void> | null = null;
  let done = false;
  const feed = async () => {
    while (at < video.samples.length && ready.length < 4 && decoder.decodeQueueSize < 8) {
      const sample = video.samples[at];
      if (sample.offset < piece.start || sample.offset + sample.size > piece.start + piece.bytes.length) {
        piece = { start: sample.offset, bytes: new Uint8Array(await file.slice(sample.offset, sample.offset + Math.max(PIECE, sample.size)).arrayBuffer()) };
      }
      const from = sample.offset - piece.start;
      decoder.decode(new EncodedVideoChunk({ type: sample.key ? 'key' : 'delta', timestamp: micros(sample.time), data: piece.bytes.subarray(from, from + sample.size) }));
      at++;
    }
    if (at === video.samples.length && !flushed) flushed = decoder.flush().then(() => { done = true; wake(); }, (error) => { failure = error; wake(); });
  };

  return {
    info: { codec: video.fourcc, hdr: video.hdr, duration: video.duration, sourceWidth, sourceHeight, ...size, expected: expectedFrames(video.duration) },
    async next() {
      for (;;) {
        if (failure) throw failure;
        const frame = ready.shift();
        if (frame) {
          const { width, height } = size;
          context.save();
          context.translate(width / 2, height / 2);
          context.rotate((video.turns * Math.PI) / 2);
          const [w, h] = sideways ? [height, width] : [width, height];
          context.drawImage(frame, -w / 2, -h / 2, w, h);
          context.restore();
          const time = frame.timestamp / 1e6;
          frame.close();
          return read(context, time);
        }
        if (done) return null;
        const woken = new Promise<void>((resolve) => { wake = resolve; });
        await feed();
        if (!ready.length && !failure && !done) await Promise.race([woken, new Promise((resolve) => setTimeout(resolve, 20))]);
      }
    },
    async close() {
      ready.splice(0).forEach((frame) => frame.close());
      if (decoder.state !== 'closed') decoder.close();
    },
  };
}

async function openVideo(file: Blob, shortSide: number) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  // In the page but out of sight: iOS draws no frames of a detached video.
  video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none';
  document.body.append(video);
  const url = URL.createObjectURL(file);
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error(video.error?.message || 'Cannot play the video'));
  });
  const size = outputSize(video.videoWidth, video.videoHeight, shortSide);
  const context = canvasFor(size.width, size.height);
  return {
    video, context,
    info: { codec: '', hdr: null, duration: video.duration, sourceWidth: video.videoWidth, sourceHeight: video.videoHeight, ...size, expected: expectedFrames(video.duration) },
    draw: (time: number) => { context.drawImage(video, 0, 0, size.width, size.height); return read(context, time); },
    close: async () => { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); URL.revokeObjectURL(url); },
  };
}

/** The time of the frame the video shows next (`mediaTime`), or null if none came. */
const shownFrame = (video: HTMLVideoElement, wait: number) => new Promise<number | null>((resolve) => {
  const timer = setTimeout(() => { video.cancelVideoFrameCallback(id); resolve(null); }, wait);
  const id = video.requestVideoFrameCallback((_, frame) => { clearTimeout(timer); resolve(frame.mediaTime); });
});

export async function openSeeking(file: Blob, shortSide = SHORT_SIDE): Promise<FrameSource> {
  const { video, info, draw, close } = await openVideo(file, shortSide);
  let k = 0;
  let last = -1;
  return {
    info, close,
    async next() {
      while (k / FRAMES_PER_SECOND < info.duration) {
        const wanted = k++ / FRAMES_PER_SECOND;
        const shown = shownFrame(video, 1000);
        const sought = new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }));
        // Inside the frame rather than on its edge.
        video.currentTime = wanted + 0.004;
        await sought;
        const time = (await shown) ?? video.currentTime;
        if (time <= last) continue;
        last = time;
        return draw(time);
      }
      return null;
    },
  };
}

export async function openPlaying(file: Blob, rate = 1, shortSide = SHORT_SIDE): Promise<FrameSource> {
  const { video, info, draw, close } = await openVideo(file, shortSide);
  const ready: VideoFrameData[] = [];
  let wake = () => {};
  let ended = false;
  let wanted = 0;
  const onFrame = (_: number, frame: VideoFrameCallbackMetadata) => {
    // The first frame at or just before each 1/15 s; those passed by are lost.
    if (frame.mediaTime >= wanted - 0.5 / 30) {
      ready.push(draw(frame.mediaTime));
      wanted = (Math.round(frame.mediaTime * FRAMES_PER_SECOND) + 1) / FRAMES_PER_SECOND;
      wake();
    }
    video.requestVideoFrameCallback(onFrame);
  };
  video.requestVideoFrameCallback(onFrame);
  video.onended = () => { ended = true; wake(); };
  video.playbackRate = rate;
  await video.play();
  return {
    info, close,
    async next() {
      while (!ready.length && !ended) await new Promise<void>((resolve) => { wake = resolve; });
      return ready.shift() ?? null;
    },
  };
}
