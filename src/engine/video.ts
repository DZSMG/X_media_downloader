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
    // loadeddata can precede the first frame being available to drawImage.
    let frameId: number | undefined;
    const presented = new Promise<void>((resolve) => {
      frameId = video.requestVideoFrameCallback?.(() => resolve());
      if (frameId === undefined) resolve();
    });
    await wait(video, "loadeddata", signal, () => {
      video.src = url;
      video.load();
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      presented,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 250);
      }),
    ]);
    clearTimeout(timer);
    if (frameId !== undefined) video.cancelVideoFrameCallback(frameId);
    signal.throwIfAborted();
    return {
      native: true,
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
  const native = "native" in source;
  let frozen = false;
  const output = await encode(source).catch(async (error) => {
    signal.throwIfAborted();
    if (!native || !(error instanceof Error) || error.message !== "decode")
      throw error;
    frozen = false;
    const fallback = await softwareVideo(blob, signal).catch(() => {
      throw error;
    });
    return encode(fallback);
  });
  if (!native || !frozen) return output;

  // Some decoders report successful seeks but return a single frozen frame.
  // Recheck with the local H.264 decoder. Other codecs can be genuinely still.
  signal.throwIfAborted();
  const alternate = await softwareVideo(blob, signal).catch(() => {
    signal.throwIfAborted();
    return null;
  });
  return alternate ? encode(alternate) : output;

  async function encode(source: Awaited<ReturnType<typeof openVideo>>) {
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
          let firstFrame: Uint8ClampedArray | undefined;
          frozen = "native" in source && n > 1;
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
            const cropW = seconds ? side : w,
              cropH = seconds ? side : h;
            function draw() {
              ctx.drawImage(
                video,
                (w - cropW) / 2,
                (h - cropH) / 2,
                cropW,
                cropH,
                0,
                0,
                width,
                height,
              );
              return ctx.getImageData(0, 0, width, height).data;
            }
            let pixels = draw();
            if (i === 0 && "native" in source && pixels[3] === 0) {
              await new Promise((resolve) => setTimeout(resolve, 50));
              signal.throwIfAborted();
              pixels = draw();
              if (pixels[3] === 0) throw Error("decode");
            }
            if (frozen) {
              if (!firstFrame) firstFrame = pixels.slice();
              else if (
                !pixels.every((value, index) => value === firstFrame![index])
              ) {
                frozen = false;
                firstFrame = undefined;
              }
            }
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
}
