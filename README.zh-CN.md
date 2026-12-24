# X Media Downloader

[English](README.md) · **简体中文**

一个自用的小工具。

[在线使用](https://dzsmg.github.io/X_media_downloader/)

粘贴公开的 X 或 Twitter 帖子链接，即可下载图片和视频，或将视频转成 GIF 和贴纸。也可以直接压缩本地 GIF。

GIF 按所选清晰度保留全部帧和原分辨率。若超过导出上限（移动端 64 MB，桌面端 192 MB），可选择 MP4 保存原文件，或选择 Sticker 制作较小的方形贴纸。

解析服务 FxTwitter 和 VxTwitter 可见用户名、帖子 ID 和 IP 地址。浏览器直接获取媒体，本地文件不会上传。读取失败时可尝试打开原件。

## 本地运行

使用 Node.js 22.12+ 和 npm。

```sh
npm ci
npm run dev
```

推送至 `main` 后，GitHub Actions 执行静态检查、构建并部署到 GitHub Pages。

[第三方依赖与许可](public/THIRD_PARTY_NOTICES.md)
