import { encoder } from "./encode";
import { analyze, compress } from "./compress";
export type Job =
  | { type: "analyze"; file: Blob; small: boolean }
  | {
      type: "compress";
      file: Blob;
      small: boolean;
      max: number | null;
      square: boolean;
      fps: number;
    }
  | {
      type: "frame";
      first: boolean;
      pixels: Uint8ClampedArray;
      w: number;
      h: number;
      colors: number;
      delay: number;
      last: boolean;
    };
let writer: ReturnType<typeof encoder>;
self.onmessage = async ({ data: j }: MessageEvent<Job>) => {
  try {
    if (j.type === "analyze") {
      self.postMessage({ info: await analyze(j.file, j.small) });
    } else if (j.type === "compress") {
      self.postMessage({
        blob: await compress(
          j.file,
          j.small,
          j.max,
          j.square,
          j.fps,
          (done, total, attempt) =>
            self.postMessage({ progress: { done, total, attempt } }),
        ),
      });
    } else {
      if (j.first) writer = encoder();
      const size = writer.frame(j.pixels, j.w, j.h, j.colors, j.delay);
      if (size >= 499999) self.postMessage({ retry: true });
      else self.postMessage({ blob: j.last ? writer.finish() : undefined });
    }
  } catch (e) {
    self.postMessage({
      error:
        e instanceof DOMException &&
        ["NotReadableError", "NotFoundError", "SecurityError"].includes(e.name)
          ? "read-file"
          : e instanceof RangeError
            ? "memory"
            : e instanceof Error && ["memory", "cannot-fit"].includes(e.message)
              ? e.message
              : j.type !== "frame"
                ? "bad-file"
                : "encode",
    });
  }
};
