import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
const api = "https://api.fxtwitter.com/**";
const link = "https://x.com/demo/status/123";
test("unknown total shows bytes only and a new paste cancels the download", async ({
  page,
}) => {
  await page.route(api, (r) =>
    r.fulfill({
      json: r.request().url().endsWith("/2")
        ? { tweet: { text: "empty" } }
        : media,
    }),
  );
  await page.route(video, (r) =>
    r.fulfill({ path: "tests/fixtures/sample.mp4" }),
  );
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (input, options) => {
      if (!String(input).startsWith("https://video.twimg.com/"))
        return original(input, options);
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(1234));
            options?.signal?.addEventListener("abort", () => {
              Object.assign(window, { cancelled: true });
              controller.error(new DOMException("Cancelled", "AbortError"));
            });
          },
        }),
      );
    };
  });
  await page.goto("./");
  await paste(page, link);
  await page.getByText("Download MP4").click();
  await expect(page.getByRole("status")).toContainText("1.2 KB");
  await expect(page.getByRole("status")).not.toContainText("%");
  await expect(page.getByRole("progressbar")).not.toHaveAttribute(
    "value",
    /.+/,
  );
  await paste(page, "https://x.com/demo/status/2");
  await expect(page.getByRole("alert")).toHaveText("No media in this post.");
  expect(await page.evaluate(() => Reflect.get(window, "cancelled"))).toBe(
    true,
  );
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});
const video = "https://video.twimg.com/sample.mp4";
const media = { tweet: { media: { all: [{ type: "video", url: video }] } } };
async function paste(page: Page, value: string) {
  await page.locator("#link").evaluate((input, text) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { getData: () => text },
    });
    input.dispatchEvent(event);
  }, value);
}
test("paste immediately resolves once, rejects invalid hosts and supersedes slow responses", async ({
  page,
}) => {
  const requests: string[] = [];
  let resume!: () => void;
  const slow = new Promise<void>((r) => (resume = r));
  await page.route(api, async (r) => {
    const id = new URL(r.request().url()).pathname.split("/").at(-1)!;
    requests.push(id);
    if (id === "1") await slow;
    await r.fulfill({
      json: {
        tweet: {
          media: {
            all: [
              { type: "photo", url: "https://pbs.twimg.com/" + id + ".png" },
            ],
          },
        },
      },
    });
  });
  await page.route("https://pbs.twimg.com/**", (r) =>
    r.fulfill({ path: "tests/fixtures/photo.png" }),
  );
  await page.goto("./");
  await paste(page, "https://x.com.evil/demo/status/1");
  await expect(page.getByRole("alert")).toContainText("Paste a public");
  expect(requests).toHaveLength(0);
  await paste(page, "https://x.com/demo/status/1");
  await expect.poll(() => requests.length).toBe(1);
  await paste(page, "  " + link + "?s=20  ");
  await expect(page.locator("img.preview")).toHaveAttribute(
    "src",
    "https://pbs.twimg.com/123.png",
  );
  resume();
  await paste(page, link + "?s=20");
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { readText: async () => "https://x.com/demo/status/7" },
    }),
  );
  await page.getByLabel("Paste link").click();
  await expect(page.locator("img.preview")).toHaveAttribute(
    "src",
    "https://pbs.twimg.com/7.png",
  );
  expect(requests).toEqual(["1", "123", "7"]);
});
test("download meter, conversion frames and selected source reuse", async ({
  page,
}, info) => {
  await page.route(api, (r) => r.fulfill({ json: media }));
  await page.route(video, (r) =>
    r.fulfill({
      path: "tests/fixtures/sample.mp4",
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    let count = 0;
    Object.defineProperty(window, "reads", { get: () => count });
    window.fetch = async (input, options) => {
      const r = await original(input, options);
      if (!String(input).startsWith("https://video.twimg.com/")) return r;
      count++;
      const bytes = new Uint8Array(await r.arrayBuffer());
      return new Response(
        new ReadableStream({
          start(controller) {
            const half = Math.floor(bytes.length / 2);
            controller.enqueue(bytes.slice(0, half));
            Object.assign(window, {
              releaseChunk: () => {
                controller.enqueue(bytes.slice(half));
                controller.close();
              },
            });
          },
        }),
        {
          headers: {
            "content-type": "video/mp4",
            "content-length": String(bytes.length),
          },
        },
      );
    };
  });
  await page.goto("./");
  await paste(page, link);
  const dl = page.waitForEvent("download");
  await page.getByText("Download MP4").click();
  const bar = page.getByRole("progressbar");
  await expect(page.getByRole("status")).toContainText("50%");
  await expect(bar).toHaveAttribute(
    "value",
    String(readFileSync("tests/fixtures/sample.mp4").length / 2),
  );
  await page.screenshot({
    path: info.outputPath("download.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.evaluate(() => Reflect.get(window, "releaseChunk")());
  expect(
    readFileSync(await (await dl).path()).equals(
      readFileSync("tests/fixtures/sample.mp4"),
    ),
  ).toBe(true);
  await page.getByText("Sticker", { exact: true }).click();
  const result = page.waitForEvent("download");
  await page.getByText("Download Sticker").click();
  await expect(bar).toHaveAttribute("max", "30");
  await expect(page.getByRole("status")).toContainText("frames");
  await page.screenshot({
    path: info.outputPath("transcode.png"),
    fullPage: true,
    animations: "disabled",
  });
  expect(readFileSync(await (await result).path()).length).toBeLessThan(500000);
  expect(await page.evaluate(() => Reflect.get(window, "reads"))).toBe(1);
  await expect(bar).toHaveCount(0);
});
test("reports rate limits and media status without exposing response HTML", async ({
  page,
}) => {
  await page.route("https://api.*twitter.com/**", (r) =>
    r.fulfill({ status: 429 }),
  );
  await page.goto("./");
  await paste(page, link);
  await expect(page.getByRole("alert")).toContainText("429");
  await page.route(api, (r) => r.fulfill({ json: media }));
  await page.route(video, (r) =>
    r.fulfill({
      status: 403,
      body: "not a safe user message",
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.getByText("Find media").click();
  await page.getByText("Download MP4").click();
  await expect(page.getByRole("alert")).toContainText("HTTP 403");
  await expect(page.getByRole("alert")).not.toContainText("not a safe");
  await expect(page.getByText("Open original")).toHaveAttribute("href", video);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});

test("a slow lookup offers the backup first and preserves the selected format when qualities arrive", async ({
  page,
}) => {
  let release!: () => void;
  const hold = new Promise<void>((r) => (release = r));
  await page.route(api, async (r) => {
    await hold;
    await r.fulfill({
      json: {
        tweet: {
          media: {
            all: [
              {
                type: "video",
                variants: [
                  { url: video + "?primary", bitrate: 2000 },
                  { url: "https://video.twimg.com/low.mp4", bitrate: 1000 },
                ],
              },
            ],
          },
        },
      },
    });
  });
  await page.route("https://api.vxtwitter.com/**", (r) =>
    r.fulfill({ json: { media_extended: [{ type: "video", url: video }] } }),
  );
  await page.route(video, (r) =>
    r.fulfill({ path: "tests/fixtures/sample.mp4" }),
  );
  await page.goto("./");
  await paste(page, link);
  await expect(page.getByText("Download MP4")).toBeEnabled();
  await page.getByLabel("GIF", { exact: true }).check();
  release();
  await expect(page.locator("select option")).toHaveCount(2);
  await expect(page.getByText("Download GIF")).toBeEnabled();
  await expect(page.locator("video")).toHaveAttribute("src", video);
});

test("paste reuses normalized metadata but manual refresh, expiration and unmount invalidate it", async ({
  page,
}) => {
  let calls = 0;
  await page.route(api, (r) => {
    calls++;
    return r.fulfill({ json: media });
  });
  await page.route(video, (r) =>
    r.fulfill({ path: "tests/fixtures/sample.mp4" }),
  );
  await page.goto("./");
  const button = page.getByText("Download MP4");
  await paste(page, link);
  await expect(button).toBeEnabled();
  await paste(page, link + "?test");
  await expect(button).toBeEnabled();
  expect(calls).toBe(1);
  await page.getByText("Find media").click();
  await expect.poll(() => calls).toBe(2);
  await expect(button).toBeEnabled();
  await page.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 61000;
  });
  await paste(page, link);
  await expect.poll(() => calls).toBe(3);
  await expect(button).toBeEnabled();
  await page.getByRole("button", { name: "Compress", exact: true }).click();
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await paste(page, link);
  await expect.poll(() => calls).toBe(4);
});
