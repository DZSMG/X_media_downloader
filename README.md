# X Media Downloader

**English** · [简体中文](README.zh-CN.md)

A small tool I built for personal use.

[Open the app](https://dzsmg.github.io/X_media_downloader/)

Paste a public X or Twitter post link to download images and videos or turn a video into a GIF or sticker. You can also compress a GIF from your device.

GIF exports keep every frame at the selected resolution and reuse nearly unchanged pixels. MP4 is usually smaller. GIF export limits are 64 MB on mobile and 192 MB on desktop.

**Compress** accepts GIFs up to 32 MB on mobile or 64 MB on desktop, subject to memory limits. It keeps the original timing by default. Select a lower frame rate to trade motion smoothness for a larger picture at the same size target. Estimates use sample frames. The Discord 8 MB preset is an output target.

FxTwitter and VxTwitter can see the username in the link, the post ID, and your IP address. Your browser fetches media directly and keeps local files on your device. If a download fails, try opening the original file.

## Run locally

Use Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
```

On pushes to `main`, GitHub Actions runs lint, builds the app, and deploys it to GitHub Pages.

[Third-party notices](public/THIRD_PARTY_NOTICES.md)
