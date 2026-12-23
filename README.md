# X Media Downloader

[在线使用](https://dzsmg.github.io/X_media_downloader/) · [自动化检查与发布](https://github.com/DZSMG/X_media_downloader/actions/workflows/pages.yml)

[KNOWN] 本地静态工具，操作界面使用英文。Download 解析单条公开 X / Twitter 帖子，支持媒体选择、图片和 MP4 原文件下载、视频转循环 GIF 和方形贴纸。Compress 处理单个本地 GIF，支持 Standard 和 Discord 预设。无后端、广告、追踪或远程脚本。

## 本地运行

[KNOWN] 使用 Node.js 22.12+ 的 22.x 与 npm。在项目目录运行以下命令，打开终端打印的本机网址。

```powershell
npm ci
npm run dev -- --host 127.0.0.1
```

[KNOWN] 在 Download 中粘贴公开帖子链接即自动解析，也可以使用粘贴按钮。手动输入时按 Enter 或点击 Find media，再选择附件和格式。图片直接下载。原视频可选现有清晰度。浏览器阻止自动下载时，再点结果按钮保存。Compress 可选择或拖入一个不超过 8,000,000 字节的 GIF。选择目标后点 Compress GIF，再点 Download GIF。

| [KNOWN] 输出 | 条件 |
|---|---|
| 普通 GIF | 桌面最多 5 秒、24 帧、宽 480 px。粗指针或窄屏最多 4 秒、16 帧、宽 360 px |
| Sticker | 居中 512 × 512，取开头 3 或 6 秒，短片保留原长，严格小于 500,000 字节 |
| Standard | 严格小于 1 MB、500 KB、200 KB，或比较所有候选取最小值 |
| Discord | Emoji 256 KB、Sticker 512 KB、Avatar / Nitro 1 MB、Free upload 8 MB，默认居中方裁，可关闭。预设不保证平台接受 |

## 进度与重复下载

[KNOWN] 下载进度显示页面收到的字节数。文件总长已知时显示百分比。转码按完成的帧显示，贴纸与压缩重新尝试时标出轮次。进度不跟踪浏览器接管后的磁盘写入。切换输出格式或贴纸时长会复用当前已读视频，切换附件、清晰度或工作区时释放。

[KNOWN] 错误提示会显示可确认的原因。浏览器无法区分网络中断和跨域阻止时会列出两种可能。剪贴板读取被拒绝时直接粘贴即可。查询失败可重新提交，媒体读取失败可打开原件。

## 数据流与失败处理

[KNOWN] 首次粘贴有效链接或手动提交时将用户名和字符串帖子 ID 发送给 FxTwitter。如果 600 毫秒内尚无结果或出现可恢复错误，浏览器也会向 VxTwitter 发送同一查询。备用源先返回时即可下载，匹配到同一视频后再补齐清晰度。当前下载面板在内存中最多复用 8 条成功解析结果，有效期 60 秒。点击 Find media 可立即重新查询，切换工作区清空缓存。服务可见这些路径信息、IP 地址和常规请求头。查询参数和片段不转发。浏览器直接向 pbs.twimg.com 或 video.twimg.com 请求媒体。读取原文件限制为桌面 40 MB、移动端 15 MB。超限或跨域不可读时只提供 Open original。

[KNOWN] 源视频通过本地 Blob 和 Canvas 取帧。浏览器加载失败并报告媒体错误码 3 或 4 时，自动从本站加载 mp4box 和 OpenH264 的 WebAssembly 解码器，在独立 Worker 里处理同一份文件。备用路径仅支持 H.264 视频轨，无须再向媒体站请求原文件。模块 Worker 使用 gifuct-js 逐帧合成，用 gifenc 编码。用户选择的 GIF 不上传。已达标且无需裁剪时复用原文件。压缩会按候选缩小尺寸、减少颜色或抽帧。超出内存预算、文件损坏或无法满足大小时会报错。浏览器无法解码视频时可选择 MP4 保存原件。

## 验证与静态构建

```powershell
npm run lint
npm test
$env:PAGES_BASE='/X_media_downloader/'
npm run build
npx playwright install chromium webkit
npm run e2e
npm run preview -- --host 127.0.0.1
```

[KNOWN] 浏览器测试自行启动 4173 端口的预览，运行前先关闭同一项目已启动的 preview。测试使用自制媒体和模拟接口。真实联网结果单列于 [验证记录](tests/RESULTS.md)。

[COMPUTED] Windows Chromium 的桌面及手机视口完成了真实动图下载、转换和压缩。Windows Playwright WebKit 已通过本地 H.264 解码、普通 GIF、贴纸、原文件下载与压缩测试。未测试真机和线上站点。

[KNOWN] 生产文件位于 dist，需用 HTTP 服务打开。根路径构建前清除 PAGES_BASE，项目站点设为实际子路径。在仓库 Settings → Pages 选择 GitHub Actions。推送到 main 时，.github/workflows/pages.yml 使用仓库名作为子路径，运行检查并将通过浏览器测试的同一份 dist 发布到 Pages。拉取请求只执行验证。依赖许可见 [第三方声明](public/THIRD_PARTY_NOTICES.md)。项目暂未添加许可证。

## 连续压缩压力测试

[KNOWN] 构建后在项目根目录运行。测试只使用本机预览和合成数据。小样本模式每五轮做一次最小体积搜索，其余执行方裁，每轮离开工作区。大样本模式在 390 px 触控视口保持同一个文件，交替执行 256 KB、512 KB 方裁目标。两种模式都检查输出大小与资源回收。

```powershell
npm run stress
npm run stress -- 250 0 --large
```

[KNOWN] 前两个参数是最少轮数和最少秒数，默认 1000 轮且至少 300 秒，每 25 轮采样。生产页面由测试自动启动和关闭。脚本记录 Chromium 页面堆、底层存储、文档、节点、事件监听器与 Worker 数。逐轮检查创建及释放的对象 URL。后半程堆增长 2 MiB、节点增长 100 或监听器增长 50 会触发回归检查。这些是项目告警线，不能作为浏览器总内存或真机内存结论。