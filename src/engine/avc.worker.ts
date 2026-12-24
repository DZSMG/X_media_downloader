import init from "@enaium/openh264-kmp";
import wasm from "@enaium/openh264-kmp/openh264_wasm.wasm?url";
import { openAvc } from "./avc";
import { encoder } from "./encode";
let video: ReturnType<typeof openAvc>;
export type AnimationJob = { file: Blob; small: boolean };

async function animation({ file, small }: AnimationJob) {
  const source = openAvc(await file.arrayBuffer(), await init(wasm));
  const { w, h, count } = source;
  const writer = encoder(true);
  const parts: Blob[] = [];
  let size = 0;
  const limit = small ? 64000000 : 192000000;
  self.postMessage({ done: 0, total: count });
  for (let i = 0; i < count; i++) {
    const buffered = writer.frame(source.decode(i), w, h, 256, source.delay(i));
    if (size + buffered + 1 > limit) throw Error("memory");
    if (buffered >= 1048576) {
      parts.push(writer.takeChunk());
      size += buffered;
    }
    self.postMessage({ done: i + 1, total: count });
  }
  parts.push(writer.finish());
  return new Blob(parts, { type: "image/gif" });
}
self.onmessage = async ({
  data,
}: MessageEvent<Blob | number | AnimationJob>) => {
  try {
    if (typeof data === "number") {
      const pixels = video.frame(data);
      self.postMessage({ pixels }, { transfer: pixels ? [pixels.buffer] : [] });
    } else if (data instanceof Blob) {
      video = openAvc(await data.arrayBuffer(), await init(wasm));
      const { w, h, duration } = video;
      self.postMessage({ w, h, duration });
    } else {
      self.postMessage({ blob: await animation(data) });
    }
  } catch (e) {
    self.postMessage({
      error:
        e instanceof RangeError ||
        (e instanceof Error && e.message === "memory")
          ? "memory"
          : "encode",
    });
  }
};
