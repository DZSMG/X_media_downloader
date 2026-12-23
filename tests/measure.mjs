import { chromium } from "playwright";
import { preview } from "vite";
import { readFileSync } from "node:fs";

const links = { gif: process.env.GIF_SAMPLE, video: process.env.VIDEO_SAMPLE };
if (!links.gif || !links.video) throw Error("Set GIF_SAMPLE and VIDEO_SAMPLE");
const outDir = process.argv[2] || "dist";
const base = readFileSync(outDir + "/index.html", "utf8").match(
  /src="([^"]*\/)assets\//,
)[1];
const server = await preview({
  configFile: false,
  base,
  build: { outDir },
  preview: { host: "127.0.0.1", port: 4188, strictPort: true },
});
async function run(sequence) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const session = await page.context().newCDPSession(page);
    await session.send("Network.enable");
    const responses = [];
    // Optional controlled comparison. Keep both real requests and payloads.
    if (process.env.FX_FLOOR_MS)
      await page.addInitScript((ms) => {
        const fetch = window.fetch.bind(window);
        window.fetch = async (...args) => {
          if (!String(args[0]).startsWith("https://api.fxtwitter.com/"))
            return fetch(...args);
          const [response] = await Promise.all([
            fetch(...args),
            new Promise((done) => setTimeout(done, ms)),
          ]);
          return response;
        };
      }, Number(process.env.FX_FLOOR_MS));
    session.on("Network.responseReceived", ({ response: r }) => {
      if (!/^https:\/\/api\.[fv]xtwitter\.com\//.test(r.url)) return;
      const t = r.timing;
      responses.push({
        api: r.url.slice(12, 14),
        status: r.status,
        connect: Math.round(t?.connectEnd - t?.connectStart),
        wait: Math.round(t?.receiveHeadersEnd - t?.sendEnd),
      });
    });
    await page.goto("http://127.0.0.1:4188" + base);
    await page.locator("#link").waitFor();
    for (const kind of sequence) {
      responses.length = 0;
      const stats = await page.evaluate(
        ({ link, kind }) =>
          new Promise((done) => {
            const input = document.querySelector("#link");
            const dt = new DataTransfer();
            dt.setData("text/plain", link);
            const stats = { kind };
            const original = Response.prototype.json;
            Response.prototype.json = async function () {
              const data = await original.call(this);
              stats.json = Math.round(performance.now() - start);
              return data;
            };
            const finish = () => {
              clearTimeout(timer);
              Response.prototype.json = original;
              document.removeEventListener("loadedmetadata", loaded, true);
              observer.disconnect();
              done(stats);
            };
            function loaded(e) {
              if (
                e.target === document.querySelector(".preview") &&
                stats.button != null
              ) {
                stats.preview = Math.round(performance.now() - start);
                finish();
              }
            }
            document.addEventListener("loadedmetadata", loaded, true);
            const observer = new MutationObserver(() => {
              if (document.querySelector('[role="alert"]')) {
                stats.failed = true;
                finish();
                return;
              }
              const button = document.querySelector(
                ".controls button.primary:enabled",
              );
              if (
                button?.textContent ===
                  "Download " + (kind === "gif" ? "GIF" : "MP4") &&
                button.offsetWidth &&
                input.value === link
              ) {
                stats.button = Math.round(performance.now() - start);
                stats.sources =
                  document.querySelectorAll(".controls option").length || 1;
                observer.disconnect();
              }
            });
            observer.observe(document.body, {
              subtree: true,
              childList: true,
              attributes: true,
            });
            const timer = setTimeout(finish, 20000);
            const start = performance.now();
            input.dispatchEvent(
              new ClipboardEvent("paste", {
                clipboardData: dt,
                bubbles: true,
                cancelable: true,
              }),
            );
          }),
        { link: links[kind], kind },
      );
      if (process.env.FX_FLOOR_MS && kind === "video" && stats.button != null) {
        await page.waitForFunction(
          () => document.querySelectorAll(".controls option").length === 4,
          null,
          { timeout: 8500 },
        );
        stats.full = true;
      }
      console.log(JSON.stringify({ ...stats, responses }));
      if (stats.button == null || responses.some((r) => r.status === 429))
        throw Error("Lookup failed or rate limited");
    }
  } finally {
    await browser.close();
  }
}
try {
  const rounds = Number(process.argv[3] || 5);
  for (let i = 0; i < rounds; i++)
    for (const kind of ["gif", "video"]) await run([kind]);
  if (!process.env.FX_FLOOR_MS) {
    console.log("same page");
    await run(
      Array.from({ length: rounds + 1 }, () => ["gif", "video"]).flat(),
    );
  }
} finally {
  await server.close();
}
