import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
test("stale lookup, fallback, empty, and retry", async ({ page }, t) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls: string[] = [];
  await page.route("https://api.*twitter.com/**", async (r) => {
    const u = new URL(r.request().url());
    calls.push(u.hostname + u.pathname);
    if (u.pathname.endsWith("/1")) await held;
    if (u.pathname.endsWith("/3"))
      return r.fulfill({ json: { tweet: { text: "only text" } } });
    if (u.hostname === "api.fxtwitter.com") return r.fulfill({ status: 429 });
    return r.fulfill({
      json: {
        media_extended: [
          {
            type: "image",
            url: "https://pbs.twimg.com/" + u.pathname.slice(-1) + ".png",
          },
        ],
      },
    });
  });
  await page.route("https://pbs.twimg.com/**", (r) =>
    r.fulfill({ path: "tests/fixtures/photo.png" }),
  );
  await page.goto("./");
  const input = page.getByLabel("Public post link");
  async function submit(i: number) {
    await input.fill("https://x.com/a/status/" + i);
    await input.press("Enter");
  }
  await submit(1);
  await expect(page.getByRole("status")).toHaveText("Finding media…");
  await page.screenshot({ path: t.outputPath("lookup.png") });
  const original = page.viewportSize()!;
  for (const width of [320, 768]) {
    await page.setViewportSize({ width, height: 850 });
    await page.screenshot({ path: t.outputPath("lookup-" + width + ".png") });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.setViewportSize(original);
  await submit(2);
  await expect(page.locator(".preview")).toHaveAttribute(
    "src",
    "https://pbs.twimg.com/2.png",
  );
  release();
  await submit(3);
  await expect(page.getByRole("alert")).toHaveText("No media in this post.");
  expect(calls).toHaveLength(4);
  await expect(page.locator(".preview")).toHaveCount(0);
});
test("reject multi-file drop and clear workers on panel changes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const active = new Set<Worker>();
    const urls = new Set<string>();
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (source) => {
      const url = create(source);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revoke(url);
    };
    window.Worker = class extends Worker {
      constructor(url: URL | string, opts?: WorkerOptions) {
        super(url, opts);
        active.add(this);
      }
      terminate() {
        active.delete(this);
        super.terminate();
      }
    };
    Object.defineProperty(window, "activeResources", {
      get: () => [active.size, urls.size],
    });
  });
  await page.goto("./");
  const open = page.getByRole("button", { name: "Compress", exact: true });
  await open.click();
  await page.locator(".drop").evaluate((el) => {
    const dt = new DataTransfer();
    for (const name of ["a", "b"])
      dt.items.add(new File(["GIF89a"], name + ".gif"));
    el.dispatchEvent(
      new DragEvent("drop", { bubbles: true, dataTransfer: dt }),
    );
  });
  await expect(page.getByRole("alert")).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await page
      .locator("input[type=file]")
      .setInputFiles("tests/fixtures/sample.gif");
    if (i % 2 === 0) {
      await page.getByText("As small as possible").click();
      await page.getByText("Compress GIF").click();
    }
    await page.getByRole("button", { name: "Download", exact: true }).click();
    await open.click();
    await expect(page.locator('[role="status"]')).toBeEmpty();
    await expect(page.locator("section")).toHaveAttribute("aria-busy", "false");
    await expect(page.locator(".preview")).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, "activeResources")))
      .toEqual([0, 0]);
  }
});
test("all size presets, downloads under target", async ({ page }) => {
  await page.goto("./");
  await page.getByText("Compress", { exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/sample.gif");
  for (const [i, max] of [
    1000000, 500000, 200000, 43903, 256000, 512000, 1000000, 8000000,
  ].entries()) {
    if (i === 4) await page.getByText("Discord").click();
    await page
      .getByRole("group", { name: "Target size" })
      .getByRole("radio")
      .nth(i % 4)
      .check();
    await page.getByText("Compress GIF").click();
    const event = page.waitForEvent("download");
    await page.getByText("Download GIF").click();
    const bytes = readFileSync(await (await event).path());
    expect(bytes.length).toBeLessThan(max);
    expect(bytes.subarray(0, 3).toString()).toBe("GIF");
  }
});
test("contrast, reduced motion, narrow states", async ({ page }, t) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await page.route("https://api.fxtwitter.com/**", (r) =>
    r.fulfill({
      json: {
        tweet: {
          media: {
            all: [{ type: "photo", url: "https://pbs.twimg.com/test.png" }],
          },
        },
      },
    }),
  );
  await page.route("https://pbs.twimg.com/**", (r) => r.abort());
  for (const width of [320, 768]) {
    await page.setViewportSize({ width, height: 800 });
    const input = page.getByLabel("Public post link");
    await input.fill("bad");
    await input.press("Enter");
    await expect(page.getByRole("alert")).toBeVisible();
    await page.screenshot({ path: t.outputPath("error-" + width + ".png") });
    await input.fill("https://x.com/user/status/1");
    await input.press("Enter");
    await page.getByText("Download image").click();
    await expect(page.getByText("Open original")).toBeVisible();
    await page.screenshot({ path: t.outputPath("direct-" + width + ".png") });
    await page.getByText("Compress", { exact: true }).click();
    await page
      .locator("input[type=file]")
      .setInputFiles("tests/fixtures/sample.gif");
    await page.getByText("Compress GIF").click();
    await expect(page.getByText("Download GIF")).toBeVisible();
    await page.screenshot({
      path: t.outputPath("compressed-" + width + ".png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.getByText("Download", { exact: true }).click();
  }
  await expect(page.getByLabel("Paste link")).toHaveCSS(
    "transition-duration",
    /^(0s)(, 0s)?$/,
  );
  const ratios = await page.evaluate(() => {
    function lum(key: string) {
      const hex = getComputedStyle(document.documentElement)
        .getPropertyValue("--" + key)
        .trim();
      return [0.2126, 0.7152, 0.0722].reduce((l, k, i) => {
        const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
        return (
          l + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
    }
    return ["ink", "sub", "green", "error"].map(
      (k) => (lum("bg") + 0.05) / (lum(k) + 0.05),
    );
  });
  expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
});
