# X Media Downloader

**English** · [简体中文](README.zh-CN.md)

A small tool I built for personal use.

[Open the app](https://dzsmg.github.io/X_media_downloader/)

Paste a public X or Twitter post link to download images and videos or turn a video into a GIF or sticker. You can also compress a GIF from your device.

FxTwitter and VxTwitter can see the username in the link, the post ID, and your IP address. Your browser fetches media directly and keeps local files on your device. If a download fails, try opening the original file.

## Run locally

Use Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
```

Run `npm test` for unit tests. On pushes to `main`, GitHub Actions checks the build and deploys it to GitHub Pages.

[Chromium and WebKit test results](tests/RESULTS.md) · [Third-party notices](public/THIRD_PARTY_NOTICES.md)
