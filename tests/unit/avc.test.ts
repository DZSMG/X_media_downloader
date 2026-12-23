import { expect, it } from "vitest";
import init from "@enaium/openh264-kmp";
import { readFileSync } from "node:fs";
import { openAvc } from "../../src/engine/avc";

function sample(name: string) {
  return Uint8Array.from(readFileSync("tests/fixtures/" + name + ".mp4"))
    .buffer;
}

it("decodes interleaved B frames, holds duplicates and restarts for a new sticker pass", async () => {
  const source = openAvc(sample("sample"), await init());
  expect([source.w, source.h, source.duration]).toEqual([320, 180, 8]);
  const first = source.frame(0)!;
  expect(source.frame(0.05)).toBeUndefined();
  const last = source.frame(7.99)!;
  expect(Buffer.from(last).equals(Buffer.from(first))).toBe(false);
  expect(Buffer.from(source.frame(0)!).equals(Buffer.from(first))).toBe(true);
});
it("flushes delayed frames in a very short portrait stream", async () => {
  const source = openAvc(sample("short"), await init());
  expect([source.w, source.h, source.duration]).toEqual([160, 240, 0.08]);
  for (const time of [0, 0.04])
    expect(Array.from(source.frame(time)!.slice(0, 4))).toEqual([
      0, 128, 128, 255,
    ]);
});
it("rejects truncated MP4 data instead of inventing a last frame", async () => {
  const api = await init();
  expect(() =>
    openAvc(sample("sample").slice(0, 2000), api).frame(0),
  ).toThrow();
});
