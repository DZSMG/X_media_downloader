import { it, expect, vi, afterEach } from "vitest";
import { readMedia } from "../../src/media/file";
import { requestFailure } from "../../src/media/failure";
import { compress } from "../../src/engine/compress";
import { readFileSync } from "node:fs";
const url = "https://video.twimg.com/sample.mp4";
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])(
  "reports only observed bytes with length header %s",
  async (known) => {
    const chunks = [new Uint8Array(4), new TextEncoder().encode("ftypisom")];
    const response = new Response(
      new ReadableStream({
        start(c) {
          chunks.forEach((part) => c.enqueue(part));
          c.close();
        },
      }),
      { headers: known ? { "content-length": "12" } : {} },
    );
    vi.stubGlobal("fetch", async () => response);
    const progress = vi.fn();
    const result = await readMedia(
      url,
      false,
      false,
      new AbortController().signal,
      progress,
    );
    expect(result.blob.size).toBe(12);
    expect(progress.mock.calls).toEqual(
      [0, 4, 12].map((n) => [n, known ? 12 : undefined]),
    );
  },
);
it.each([
  [
    new Response("bad", { headers: { "content-type": "text/html" } }),
    "web page",
  ],
  [new Response("bad", { headers: { "content-length": "40000001" } }), "40 MB"],
  [new Response("bad", { headers: { "content-length": "25" } }), "size"],
  [new Response("bad"), "MP4"],
] as const)("explains rejected files", async (response, reason) => {
  vi.stubGlobal("fetch", async () => response);
  await expect(
    readMedia(url, false, false, new AbortController().signal),
  ).rejects.toMatchObject({
    message: "direct",
    detail: expect.stringContaining(reason),
  });
});
it("explains timeouts without leaking raw exceptions", () => {
  expect(
    requestFailure(new DOMException("hidden", "TimeoutError"), false).detail,
  ).toContain("timed out");
  expect(requestFailure(new TypeError("hidden"), true).detail).not.toContain(
    "hidden",
  );
});
it("reports real pass numbers when searching for the smallest GIF", async () => {
  const progress = vi.fn();
  await compress(
    new Blob([readFileSync("tests/fixtures/sample.gif")]),
    false,
    null,
    false,
    false,
    progress,
  );
  expect(
    progress.mock.calls
      .filter(([done]) => done === 0)
      .map(([, total, pass]) => [total, pass]),
  ).toEqual(Array.from({ length: 7 }, (_, i) => [10, i + 1]));
});
