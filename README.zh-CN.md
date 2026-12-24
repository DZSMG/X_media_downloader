# X Media Downloader

[English](README.md) · **简体中文**

一个自用的小工具。

[在线使用](https://dzsmg.github.io/X_media_downloader/)

粘贴公开的 X 或 Twitter 帖子链接，即可下载图片和视频，或将视频转成 GIF 和贴纸。也可以直接压缩本地 GIF。

GIF 按所选清晰度保留全部帧和原分辨率，复用变化很小的像素。MP4 通常更小。GIF 导出上限为移动端 64 MB、桌面端 192 MB。

**Compress** 接受移动端 32 MB、桌面端 64 MB 以内的 GIF，另受内存预算限制。默认保留原始帧数和时序。降低帧率可在相同体积目标下保留更大画面，但动作可能不如原来流畅。体积预估来自样帧试编码。Discord 的 8 MB 是输出目标。

解析服务 FxTwitter 和 VxTwitter 可见用户名、帖子 ID 和 IP 地址。浏览器直接获取媒体，本地文件不会上传。读取失败时可尝试打开原件。

## 本地运行

使用 Node.js 22.12+ 和 npm。

```sh
npm ci
npm run dev
```

推送至 `main` 后，GitHub Actions 执行静态检查、构建并部署到 GitHub Pages。

[第三方依赖与许可](public/THIRD_PARTY_NOTICES.md)
