import init from "@enaium/openh264-kmp";
import wasm from "@enaium/openh264-kmp/openh264_wasm.wasm?url";
import { openAvc } from "./avc";
let video: ReturnType<typeof openAvc>;
self.onmessage = async ({ data }: MessageEvent<Blob | number>) => {
  try {
    if (typeof data === "number") {
      const pixels = video.frame(data);
      self.postMessage({ pixels }, { transfer: pixels ? [pixels.buffer] : [] });
    } else {
      video = openAvc(await data.arrayBuffer(), await init(wasm));
      const { w, h, duration } = video;
      self.postMessage({ w, h, duration });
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
