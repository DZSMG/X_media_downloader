import type { AnimationJob } from "./avc.worker";
import { Failure } from "../media/failure";
type Info = { w: number; h: number; duration: number };
type Frame = { pixels?: Uint8ClampedArray<ArrayBuffer> };
function decoder(signal: AbortSignal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./avc.worker.ts", import.meta.url), {
    type: "module",
  });
  const close = () => worker.terminate();
  function request<T>(
    input: Blob | number | AnimationJob,
    report?: (done: number, total: number) => void,
  ) {
    return new Promise<T>((resolve, reject) => {
      signal.throwIfAborted();
      let timer = setTimeout(fail, 30000);
      function finish() {
        clearTimeout(timer);
        signal.removeEventListener("abort", fail);
      }
      function fail() {
        finish();
        reject(Error("encode"));
      }
      signal.addEventListener("abort", fail);
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({
        data,
      }: MessageEvent<
        T & { error?: string; done?: number; total?: number }
      >) => {
        if (data.done !== undefined && data.total !== undefined) {
          clearTimeout(timer);
          timer = setTimeout(fail, 30000);
          report?.(data.done, data.total);
          return;
        }
        finish();
        if (data.error) reject(Error(data.error));
        else resolve(data);
      };
      worker.postMessage(input);
    });
  }
  return { request, close };
}

export async function fullAnimation(
  file: Blob,
  small: boolean,
  signal: AbortSignal,
  report: (done: number, total: number) => void,
) {
  const { request, close } = decoder(signal);
  try {
    return (await request<{ blob: Blob }>({ file, small }, report)).blob;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error && error.message === "memory")
      throw new Failure(
        "memory",
        "This animation is too large to export at full resolution. Download the MP4 instead.",
      );
    throw new Failure(
      "decode",
      "Couldn’t convert every frame to GIF. Download the original MP4 instead.",
    );
  } finally {
    close();
  }
}

export async function softwareVideo(blob: Blob, signal: AbortSignal) {
  const { request, close } = decoder(signal);
  try {
    const { w, h, duration } = await request<Info>(blob);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    return {
      w,
      h,
      duration,
      close,
      async at(time: number) {
        const { pixels } = await request<Frame>(time);
        if (pixels) ctx.putImageData(new ImageData(pixels, w, h), 0, 0);
        return canvas;
      },
    };
  } catch (e) {
    close();
    throw e;
  }
}
