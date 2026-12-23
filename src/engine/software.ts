type Info = { w: number; h: number; duration: number };
type Frame = { pixels?: Uint8ClampedArray<ArrayBuffer> };
export async function softwareVideo(blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./avc.worker.ts", import.meta.url), {
    type: "module",
  });
  const close = () => worker.terminate();
  function request<T>(input: Blob | number) {
    return new Promise<T>((resolve, reject) => {
      signal.throwIfAborted();
      const timer = setTimeout(fail, 30000);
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
      worker.onmessage = ({ data }: MessageEvent<T & { error?: string }>) => {
        finish();
        if (data.error) reject(Error(data.error));
        else resolve(data);
      };
      worker.postMessage(input);
    });
  }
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
