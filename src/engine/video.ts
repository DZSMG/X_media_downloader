import { withWorker } from "./client";
import { softwareVideo } from "./software";
import { Failure } from "../media/failure";
function wait(
  video: HTMLVideoElement,
  event: string,
  signal: AbortSignal,
  action: () => void,
) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      finish();
      reject(
        new Failure(
          "decode",
          "Waiting for a video frame timed out. Try a lower quality.",
        ),
      );
    }, 12000);
    function finish() {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener("error", fail);
      signal.removeEventListener("abort", fail);
    }
    function ready() {
      finish();
      resolve();
    }
    function fail() {
      finish();
      reject(Error("decode"));
    }
    video.addEventListener(event, ready);
    video.addEventListener("error", fail);
    signal.addEventListener("abort", fail);
    try {
      action();
    } catch {
      fail();
    }
  });
}
async function openVideo(blob: Blob, signal: AbortSignal) {
  const video = document.createElement("video"),
    url = URL.createObjectURL(blob);
  function close() {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    await wait(video, "loadeddata", signal, () => {
      video.src = url;
      video.load();
    });
    return {
      duration: video.duration,
      w: video.videoWidth,
      h: video.videoHeight,
      close,
      async at(time: number) {
        if (video.currentTime !== time)
          await wait(video, "seeked", signal, () => {
            video.currentTime = time;
          });
        return video;
      },
    };
  } catch (e) {
    const code = video.error?.code;
    close();
    if (signal.aborted || (code !== 3 && code !== 4)) throw e;
    return softwareVideo(blob, signal).catch((e) => {
      if (e instanceof Error && e.message === "memory") throw e;
      throw Error("decode");
    });
  }
}
export async function convert(
  blob: Blob,
  small: boolean,
  seconds: number,
  signal: AbortSignal,
  encoding: (done: number, total: number, attempt: number) => void,
) {
  signal.throwIfAborted();
  const source = await openVideo(blob, signal);
  try {
    const { duration, w, h } = source;
    if (!Number.isFinite(duration) || duration <= 0 || !w || !h)
      throw Error("decode");
    const d = Math.min(duration, seconds || (small ? 4 : 5)),
      side = Math.min(w, h);
    const canvas = document.createElement("canvas");
    const width = seconds ? 512 : Math.min(w, small ? 360 : 480);
    const height = seconds ? 512 : Math.max(1, Math.round((h * width) / w));
    if (width * height > 4_000_000 || height > 65535) throw Error("memory");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    return await withWorker(signal, async (send) => {
      let attempt = 0;
      for (const [fps, colors] of seconds
        ? [
            [10, 128],
            [8, 64],
            [6, 48],
            [4, 32],
            [3, 16],
          ]
        : [[10, 256]]) {
        const n = Math.min(
          seconds ? Infinity : small ? 16 : 24,
          Math.ceil(d * fps),
        );
        attempt++;
        encoding(0, n, attempt);
        for (let i = 0; i < n; i++) {
          signal.throwIfAborted();
          const time = (i * d) / n;
          const video = await source.at(time).catch((e) => {
            if (
              e instanceof Failure ||
              (e instanceof Error && e.message === "memory")
            )
              throw e;
            throw Error("decode");
          });
          if (seconds)
            ctx.drawImage(
              video,
              (w - side) / 2,
              (h - side) / 2,
              side,
              side,
              0,
              0,
              width,
              height,
            );
          else ctx.drawImage(video, 0, 0, width, height);
          const pixels = ctx.getImageData(0, 0, width, height).data;
          const delay =
            10 *
            (Math.round(((i + 1) * d * 100) / n) -
              Math.round((i * d * 100) / n));
          const reply = await send({
            type: "frame",
            pixels,
            w: width,
            h: height,
            delay,
            colors,
            first: !i,
            last: i === n - 1,
            sticker: !!seconds,
          });
          if (reply.retry) break;
          encoding(i + 1, n, attempt);
          if (reply.blob && (!seconds || reply.blob.size < 500000))
            return reply.blob;
        }
      }
      throw Error("cannot-fit");
    });
  } finally {
    source.close();
  }
}
