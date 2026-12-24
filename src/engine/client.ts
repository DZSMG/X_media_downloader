import type { Job } from "./gif.worker";
import type { Info } from "./plan";
import { Failure } from "../media/failure";
type FrameProgress = { done: number; total: number; attempt: number };
type Reply = {
  info?: Info;
  blob?: Blob;
  retry?: boolean;
  error?: string;
  progress?: FrameProgress;
};
export async function withWorker<T>(
  signal: AbortSignal,
  run: (send: (job: Job) => Promise<Reply>) => Promise<T>,
  report?: (progress: FrameProgress) => void,
) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./gif.worker.ts", import.meta.url), {
    type: "module",
  });
  try {
    return await run(
      (job) =>
        new Promise<Reply>((resolve, reject) => {
          signal.throwIfAborted();
          function done() {
            clearTimeout(timer);
            signal.removeEventListener("abort", fail);
          }
          function fail() {
            done();
            reject(Error("encode"));
          }
          function timeout() {
            done();
            reject(
              new Failure(
                "encode",
                "GIF processing timed out. Try a smaller file or lower quality.",
              ),
            );
          }
          let timer = setTimeout(timeout, 120000);
          signal.addEventListener("abort", fail);
          worker.onerror = fail;
          worker.onmessage = ({ data }: MessageEvent<Reply>) => {
            if (data.progress) {
              clearTimeout(timer);
              timer = setTimeout(timeout, 120000);
              report?.(data.progress);
              return;
            }
            done();
            if (data.error) reject(Error(data.error));
            else resolve(data);
          };
          worker.postMessage(
            job,
            job.type === "frame" ? [job.pixels.buffer] : [],
          );
        }),
    );
  } finally {
    worker.terminate();
  }
}
export function analyzeGif(file: Blob, small: boolean, signal: AbortSignal) {
  return withWorker(
    signal,
    async (send) => (await send({ type: "analyze", file, small })).info!,
  );
}
export function processGif(
  file: Blob,
  small: boolean,
  signal: AbortSignal,
  max: number | null = null,
  square = false,
  fps = 0,
  report?: (progress: FrameProgress) => void,
) {
  return withWorker(
    signal,
    async (send) =>
      (await send({ type: "compress", file, small, max, square, fps })).blob!,
    report,
  );
}
