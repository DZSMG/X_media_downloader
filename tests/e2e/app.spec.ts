import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { readFileSync } from "node:fs";
import { inspect } from "../../src/engine/frames";
const root = "tests/fixtures/",
  photo = "https://pbs.twimg.com/photo.png",
  video = "https://video.twimg.com/sample.mp4",
  link = "https://x.com/user/status/123";
const api = "https://api.fxtwitter.com/**";
async function shot(page: Page, t: TestInfo, name: string) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: t.outputPath(name + ".png"),
    fullPage: true,
    animations: "disabled",
  });
}
async function setup(page: Page) {
  await page.route(api, (r) =>
    r.fulfill({
      json: {
        code: 200,
        tweet: {
          media: {
            all: [
              { type: "photo", url: photo },
              {
                type: "video",
                thumbnail_url: photo,
                url: video,
                variants: [
                  { url: video, bitrate: 900000 },
                  { url: "https://video.twimg.com/short.mp4", bitrate: 120000 },
                ],
              },
            ],
          },
        },
      },
    }),
  );
  await page.route("https://*.twimg.com/**", (r) => {
    const path = root + new URL(r.request().url()).pathname.slice(1);
    const headers = {
      "access-control-allow-origin": "*",
      "accept-ranges": "bytes",
    };
    const range = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range ?? "");
    if (!range) return r.fulfill({ path, headers });
    const bytes = readFileSync(path),
      start = Number(range[1]),
      end = Math.min(bytes.length - 1, Number(range[2] || Infinity));
    return r.fulfill({
      status: 206,
      contentType: "video/mp4",
      headers: {
        ...headers,
        "content-range": "bytes " + start + "-" + end + "/" + bytes.length,
      },
      body: bytes.subarray(start, end + 1),
    });
  });
  await page.goto("./");
}
async function find(page: Page) {
  await page.getByLabel("Public post link").fill(link);
  await page.getByRole("button", { name: "Find media" }).click();
  await expect(page.getByText("Download image")).toBeVisible();
}
async function save(page: Page, name: string) {
  const event = page.waitForEvent("download", { timeout: 20000 });
  await page.getByText(name, { exact: true }).click();
  const download = await event;
  return readFileSync(await download.path());
}
test("layout, keyboard, invalid link, media bytes and direct fallback", async ({
  page,
  browserName,
}, t) => {
  const remote: string[] = [];
  page.on("request", (r) => {
    if (r.url().startsWith("https:")) remote.push(r.url());
  });
  await setup(page);
  await page.keyboard.press("Tab");
  if (browserName === "chromium")
    await expect(page.getByRole("button", { name: "Download" })).toBeFocused();
  await shot(page, t, "empty");
  await page
    .getByLabel("Public post link")
    .fill("https://x.com.evil/user/status/1");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Paste a public");
  await shot(page, t, "error");
  expect(remote).toEqual([]);
  await find(page);
  await expect(page.locator("img.preview")).toHaveJSProperty("complete", true);
  await shot(page, t, "media");
  expect(
    (await save(page, "Download image")).equals(
      readFileSync(root + "photo.png"),
    ),
  ).toBe(true);
  await page.getByLabel("Media 2").click();
  await expect(page.locator("select")).toHaveValue("0");
  expect(
    (await save(page, "Download MP4")).equals(
      readFileSync(root + "sample.mp4"),
    ),
  ).toBe(true);
  await page.route("https://video.twimg.com/short.mp4", (r) => r.abort());
  await page.locator("select").selectOption("1");
  await page.getByText("Download MP4").click();
  await expect(page.getByText("Open original")).toHaveAttribute(
    "href",
    "https://video.twimg.com/short.mp4",
  );
  await shot(page, t, "direct");
  expect(
    remote.every((u) =>
      ["api.fxtwitter.com", "pbs.twimg.com", "video.twimg.com"].includes(
        new URL(u).hostname,
      ),
    ),
  ).toBeTruthy();
  await t.attach("lookup-network", {
    body: JSON.stringify(remote),
    contentType: "application/json",
  });
});
test("local compression without third-party requests", async ({ page }, t) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("./");
  await page.getByText("Compress", { exact: true }).click();
  await shot(page, t, "compress-empty");
  const input = page.locator("input[type=file]");
  await input.setInputFiles(root + "sample.gif");
  await page.getByText("Discord").click();
  await page.getByText("Compress GIF").click();
  await expect(page.getByText("Download GIF")).toBeVisible();
  await shot(page, t, "compressed");
  const data = await save(page, "Download GIF"),
    gif = inspect(Uint8Array.from(data).buffer, true);
  expect(gif.w).toBe(180);
  expect(gif.h).toBe(180);
  expect(gif.repeat).toBe(2);
  await page.getByText("Standard").click();
  await expect(page.getByText("Download GIF")).toHaveCount(0);
  expect(
    requests.filter(
      (u) => /^https?:/.test(u) && !u.startsWith("http://127.0.0.1:4173/"),
    ),
  ).toEqual([]);
  await t.attach("local-network", {
    body: JSON.stringify(requests),
    contentType: "application/json",
  });
});
test("ordinary and six-second sticker", async ({ page, isMobile }, t) => {
  const wasm: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".wasm")) wasm.push(r.url());
  });
  await setup(page);
  await find(page);
  expect(wasm).toHaveLength(0);
  await page.getByLabel("Media 2").click();
  await page.getByText("GIF", { exact: true }).click();
  await shot(page, t, "video");
  const data = await save(page, "Download GIF");
  await t.attach("ordinary.gif", { body: data, contentType: "image/gif" });
  const gif = inspect(Uint8Array.from(data).buffer, isMobile);
  const distinct = new Set<string>();
  gif.compose((pixels) =>
    distinct.add(
      Buffer.from(pixels.subarray(4 * 320 * 140, 4 * 320 * 141)).toString(
        "base64",
      ),
    ),
  );
  expect(distinct.size).toBeGreaterThan(1);
  expect([
    gif.w,
    gif.h,
    gif.repeat,
    gif.delays.length,
    gif.delays.reduce((a, b) => a + b),
  ]).toEqual([320, 180, 0, isMobile ? 16 : 24, isMobile ? 4000 : 5000]);
  await page.getByText("Sticker", { exact: true }).click();
  await page.getByText("6s").click();
  const sticker = await save(page, "Download Sticker");
  await t.attach("sticker.gif", { body: sticker, contentType: "image/gif" });
  expect(sticker.length).toBeLessThan(500000);
  const g = inspect(Uint8Array.from(sticker).buffer, isMobile);
  expect([g.w, g.h, g.repeat, g.delays.reduce((a, b) => a + b)]).toEqual([
    512, 512, 0, 6000,
  ]);
  await page.locator("select").selectOption("1");
  await page.getByText("GIF", { exact: true }).click();
  const short = inspect(
    Uint8Array.from(await save(page, "Download GIF")).buffer,
    isMobile,
  );
  expect([short.w, short.h, short.delays.length]).toEqual([160, 240, 1]);
  short.compose((pixels) => {
    expect(pixels[0]).toBeLessThan(20);
    expect(pixels[1]).toBeGreaterThan(110);
    expect(pixels[2]).toBeGreaterThan(110);
    expect(pixels[3]).toBe(255);
  });
  if (process.platform === "win32" && t.project.name.startsWith("webkit"))
    expect(wasm.length).toBeGreaterThan(0);
  if (t.project.name.startsWith("chromium")) expect(wasm).toHaveLength(0);
});
test("narrow and tablet layouts", async ({ page }, t) => {
  await setup(page);
  await expect(page).toHaveTitle("X Media Downloader");
  await expect(page.locator("nav strong")).toHaveText("X Media Downloader");
  for (const width of [320, 768]) {
    await page.setViewportSize({ width, height: 850 });
    await shot(page, t, "empty-" + width);
    await find(page);
    await shot(page, t, "result-" + width);
    await page.getByLabel("Public post link").fill("");
  }
});
