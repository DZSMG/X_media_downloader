import { it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { parsePost } from "../../src/media/post";
import { resolve } from "../../src/media/resolve";
import { readMedia } from "../../src/media/file";
import { items } from "../../src/media/items";
import { compress } from "../../src/engine/compress";
import { inspect } from "../../src/engine/frames";
const p = { handle: "a", id: "1234567890123456789" },
  url = "https://video.twimg.com/a.mp4?sig=1",
  signal = new AbortController().signal;
afterEach(() => {
  vi.unstubAllGlobals();
});
it("preserves ID", () =>
  expect(
    parsePost("https://mobile.twitter.com/a/status/" + p.id + "/photo/2?s=2#x"),
  ).toEqual(p));
it.each([
  "https://x.com",
  "http://x.com/a/status/1",
  "https://x.com.evil/a/status/2",
  "https://u@x.com/a/status/1",
  "https://x.com:81/a/status/1",
])("rejects %s", (v) => expect(() => parsePost(v)).toThrow("invalid"));
it("filters attachments and sorts MP4 variants", () => {
  const list = items([
    {
      type: "video",
      thumbnail_url: "https://other.org",
      variants: [
        { url, bitrate: 1 },
        { url: url + "2", bitrate: 2 },
        { url: url + "3", content_type: "application/x-mpegURL" },
      ],
    },
    { type: "photo", url: "https://pbs.twimg.com@evil.com/" },
    { type: "video", url: url + "2" },
  ]);
  expect(list).toHaveLength(1);
  expect(list[0].poster).toBeUndefined();
  expect(list[0].variants.map((v) => v.url)).toEqual([url + "2", url]);
});
it.each([429, 500, 0, 200])("fallback on %i", async (code) => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ code }, { status: code || 200 }))
    .mockResolvedValueOnce(
      Response.json({ media_extended: [{ type: "gif", url }] }),
    );
  vi.stubGlobal("fetch", fetch);
  expect((await resolve(p, signal))[0].kind).toBe("gif");
  expect(fetch).toHaveBeenCalledTimes(2);
});
it.each([403, 404, 410])("terminal %i", async (code) => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ code }));
  vi.stubGlobal("fetch", fetch);
  await expect(resolve(p, signal)).rejects.toThrow("unavailable");
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("two timeouts end lookup", async () => {
  const fetch = vi
    .fn()
    .mockRejectedValue(new DOMException("timeout", "TimeoutError"));
  vi.stubGlobal("fetch", fetch);
  await expect(resolve(p, signal)).rejects.toThrow("lookup");
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("cancels oversized stream without length", async () => {
  const cancel = vi.fn();
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(15000001));
          },
          cancel,
        }),
      ),
  );
  await expect(readMedia(url, false, true, signal)).rejects.toThrow("direct");
  expect(cancel).toHaveBeenCalled();
});
const gif = new Blob([readFileSync("tests/fixtures/sample.gif")]);
it("preserves compliant bytes", async () =>
  expect(
    await (await compress(gif, true, 500000, false)).arrayBuffer(),
  ).toEqual(await gif.arrayBuffer()));
it("strict size, timing, loop, square", async () => {
  const out = await compress(gif, true, gif.size, true);
  expect(out.size).toBeLessThan(gif.size);
  const g = inspect(await out.arrayBuffer(), true);
  expect(g.w).toBe(g.h);
  expect(g.repeat).toBe(2);
  expect(g.delays.reduce((a, b) => a + b)).toBe(1000);
});
it("smallest and impossible targets", async () => {
  expect((await compress(gif, false, null, false)).size).toBeLessThan(gif.size);
  await expect(compress(gif, false, 1, false)).rejects.toThrow("cannot-fit");
});
it.each([new Blob(["GIF89a"]), new Blob([new Uint8Array(8000001)])])(
  "rejects invalid files",
  async (f) =>
    await expect(compress(f, false, null, false)).rejects.toThrow("bad-file"),
);

it("a failed backup does not hide a slow healthy primary", async () => {
  vi.useFakeTimers();
  try {
    const fetch = vi
      .fn()
      .mockImplementationOnce(async () => {
        await new Promise((r) => setTimeout(r, 900));
        return Response.json({
          tweet: { media: { all: [{ type: "video", url }] } },
        });
      })
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    const result = resolve(p, signal);
    await vi.advanceTimersByTimeAsync(599);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(300);
    expect((await result)[0].url).toBe(url);
  } finally {
    vi.useRealTimers();
  }
});
it("aborting after the backup wins prevents late updates", async () => {
  vi.useFakeTimers();
  try {
    const controller = new AbortController();
    const upgrade = vi.fn();
    const fetch = vi
      .fn()
      .mockImplementationOnce(async () => {
        await new Promise((r) => setTimeout(r, 900));
        return Response.json({
          tweet: { media: { all: [{ type: "video", url }] } },
        });
      })
      .mockResolvedValueOnce(
        Response.json({ media_extended: [{ type: "video", url }] }),
      );
    vi.stubGlobal("fetch", fetch);
    const result = resolve(p, controller.signal, upgrade);
    await vi.advanceTimersByTimeAsync(601);
    expect((await result)[0].url).toBe(url);
    controller.abort();
    await vi.advanceTimersByTimeAsync(300);
    expect(upgrade).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
