import { chromium } from "playwright";
import { preview } from "vite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import gifenc from "gifenc";

const rounds = Number(process.argv[2] ?? 1000);
const seconds = Number(process.argv[3] ?? 300);
const large = process.argv.includes("--large");
function noisyGif() {
  const gif = gifenc.GIFEncoder(),
    palette = Array.from({ length: 256 }, (_, i) => [i, i, i]);
  let seed = 77;
  for (let i = 0; i < 12; i++) {
    const pixels = new Uint8Array(480 * 320);
    for (let j = 0; j < pixels.length; j++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      pixels[j] = seed >>> 24;
    }
    gif.writeFrame(pixels, 480, 320, { palette, delay: 80, repeat: 0 });
  }
  gif.finish();
  return Buffer.from(gif.bytes()).toString("base64");
}
assert(Number.isInteger(rounds) && rounds >= 25 && seconds >= 0);
const base = readFileSync("dist/index.html", "utf8").match(
  /src="([^"]*\/)assets\//,
)[1];
const server = await preview({
  configFile: false,
  base,
  preview: { host: "127.0.0.1", port: large ? 4187 : 4186, strictPort: true },
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage(
    large ? { viewport: { width: 390, height: 844 }, hasTouch: true } : {},
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.enable");
  await page.goto(server.resolvedUrls.local[0]);
  await page.evaluate(
    ({ data, large }) => {
      const file = new File(
        [Uint8Array.from(atob(data), (c) => c.charCodeAt(0))],
        "sample.gif",
        { type: "image/gif" },
      );
      const urls = new Map(),
        workers = new Set();
      const create = URL.createObjectURL.bind(URL),
        revoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = (b) => {
        const u = create(b);
        urls.set(u, b.size);
        return u;
      };
      URL.revokeObjectURL = (u) => {
        urls.delete(u);
        revoke(u);
      };
      const Native = window.Worker;
      window.Worker = class extends Native {
        constructor(...args) {
          super(...args);
          workers.add(this);
        }
        terminate() {
          workers.delete(this);
          super.terminate();
        }
      };
      const wait = async (selector) => {
        const start = performance.now();
        while (!document.querySelector(selector)) {
          if (
            document.querySelector("[role=alert]") ||
            performance.now() - start > 15000
          )
            throw Error(selector);
          await new Promise((r) => setTimeout(r, 5));
        }
        return document.querySelector(selector);
      };
      async function chooseFile() {
        document.querySelectorAll("nav button")[1].click();
        const input = await wait("input[type=file]");
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        await wait(".controls");
      }
      window.batch = async (start, count) => {
        for (let i = start; i < start + count; i++) {
          if (large) {
            if (i === 0) {
              await chooseFile();
              document.querySelectorAll("input[type=radio]")[1].click();
              await wait("input[type=checkbox]");
            }
            const target = document.querySelectorAll(
              "fieldset:last-of-type input",
            )[i % 2];
            if (!target.checked) target.click();
            const button = await wait(".controls button");
            button.click();
            const link = await wait("a[download]");
            const size = urls.get(link.href);
            if (
              !size ||
              size >= (i % 2 ? 512000 : 256000) ||
              workers.size ||
              urls.size !== 2
            )
              throw Error("bad output or retained resources");
            continue;
          }
          await chooseFile();
          const smallest = i % 5 === 4;
          document
            .querySelectorAll("input[type=radio]")
            [smallest ? 5 : 1].click();
          await wait(
            smallest
              ? "fieldset:last-of-type input:checked"
              : "input[type=checkbox]",
          );
          document.querySelector(".controls button").click();
          const link = await wait("a[download]");
          const size = urls.get(link.href);
          if (!size || size >= (smallest ? file.size : 256000))
            throw Error("invalid output");
          document.querySelector("nav button").click();
          await wait("#link");
          if (workers.size || urls.size) throw Error("resource retained");
        }
      };
      window.release = async () => {
        document.querySelector("nav button").click();
        await wait("#link");
        if (workers.size || urls.size) throw Error("resource retained");
      };
    },
    {
      large,
      data: large
        ? noisyGif()
        : readFileSync("tests/fixtures/sample.gif", "base64"),
    },
  );
  const start = Date.now(),
    rows = [];
  for (let i = 0; ; i += 25) {
    if (i) await page.evaluate((n) => window.batch(n - 25, 25), i);
    const before = await cdp.send("Runtime.getHeapUsage");
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = await cdp.send("Runtime.getHeapUsage");
    const dom = await cdp.send("Memory.getDOMCounters");
    const row = {
      i,
      sec: Math.round((Date.now() - start) / 1000),
      before: before.usedSize,
      heap: heap.usedSize,
      backing: heap.backingStorageSize,
      ...dom,
      workers: page.workers().length,
    };
    console.log(JSON.stringify(row));
    rows.push(row);
    if (i >= rounds && Date.now() - start >= seconds * 1000) break;
  }
  const last = rows.at(-1),
    mid = rows[Math.floor(rows.length / 2)];
  await page.evaluate(() => window.release());
  assert.equal(last.workers, 0);
  assert(
    last.heap - mid.heap < 2 * 1024 ** 2 &&
      last.nodes - mid.nodes < 100 &&
      last.jsEventListeners - mid.jsEventListeners < 50,
    "Investigate retained resources",
  );
} finally {
  await browser.close();
  await server.close();
}
