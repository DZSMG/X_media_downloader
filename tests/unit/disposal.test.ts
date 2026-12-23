import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { compress } from "../../src/engine/compress";
import { inspect, createResizer } from "../../src/engine/frames";
const file = new Blob([readFileSync("tests/fixtures/disposal.gif")]);
it("reuses a crop buffer within a pass and fully replaces transparent pixels", () => {
  const crop = createResizer(4, 2, true, 1);
  const data = new Uint8ClampedArray(32);
  data.fill(255, 4, 12);
  const first = crop(data);
  expect(Array.from(first.pixels)).toEqual([
    ...Array(8).fill(255),
    ...Array(8).fill(0),
  ]);
  data.fill(0);
  const second = crop(data);
  expect(second.pixels).toBe(first.pixels);
  expect(second.pixels.every((v) => v === 0)).toBe(true);
  expect(createResizer(4, 2, true, 1)(data).pixels).not.toBe(first.pixels);
});
it("repeated passes preserve palette colors and start from a clean canvas", async () => {
  const source = inspect(await file.arrayBuffer(), true);
  for (let pass = 0; pass < 3; pass++) {
    const frames: number[][] = [];
    source.compose((pixels, i) => {
      const pos = 4 * (7 * 40 + 10 + i * 6);
      frames.push(Array.from(pixels.slice(pos, pos + 4)));
      if (!i) expect(pixels[4 * (7 * 40 + 28) + 3]).toBe(0);
    });
    expect(frames).toEqual([
      [255, 0, 0, 255],
      [0, 255, 0, 255],
      [0, 0, 255, 255],
      [255, 255, 0, 255],
    ]);
  }
});
it("composites partial rectangles, restore previous, clear, transparency, variable delays", async () => {
  const result = await compress(file, true, 256000, true);
  const gif = inspect(await result.arrayBuffer(), true);
  expect(gif.delays).toEqual([50, 120, 180, 230]);
  expect(gif.repeat).toBe(3);
  const samples: number[][] = [];
  gif.compose((pixels) =>
    samples.push([2, 8, 14, 20].map((x) => pixels[4 * (7 * 24 + x) + 3])),
  );
  expect(samples).toEqual([
    [255, 0, 0, 0],
    [255, 255, 0, 0],
    [255, 0, 255, 0],
    [255, 0, 0, 255],
  ]);
});
it("rejects malformed and oversized logical screens", async () => {
  const data = new Uint8Array(await file.arrayBuffer());
  data[6] = 1;
  expect(() => inspect(data.buffer, true)).toThrow("bad-file");
  data.fill(255, 6, 10);
  expect(() => inspect(data.buffer, true)).toThrow("memory");
});
it("preserves one-shot loop semantics", async () => {
  const bytes = readFileSync("tests/fixtures/disposal.gif"),
    i = bytes.indexOf("NETSCAPE2.0");
  const once = new Blob([bytes.subarray(0, i - 3), bytes.subarray(i + 16)]);
  expect(
    inspect(
      await (await compress(once, false, 512000, true)).arrayBuffer(),
      false,
    ).repeat,
  ).toBe(-1);
});
