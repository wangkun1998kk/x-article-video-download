# X 文章视频下载器

[English](README.md)

一个可独立运行的 CLI，也可以安装为 Agent Skill。它用 Chrome/Chromium
观察 X 文章或推文加载的视频，把你有权下载的视频保存为 MP4。

想了解浏览器如何发现视频地址、各组件如何配合？见[实现原理与流程图](docs/how-it-works.zh-CN.md)。

## 安装依赖

先安装 [Node.js 22+](https://nodejs.org/en/download)，再在项目目录运行
`node scripts/x-video.mjs doctor`。缺少工具时会打印安装建议，不会自动安装。

- **macOS**：用 Homebrew 执行 `brew install --cask google-chrome` 和 `brew install yt-dlp ffmpeg`。
- **Windows**：PowerShell 中分别执行 `winget install --exact --id Google.Chrome`、`winget install --exact --id yt-dlp.yt-dlp`、`winget install --exact --id Gyan.FFmpeg`，然后重新打开终端。
- **Linux**：按发行版建议安装 Chrome 或 Chromium。Debian/Ubuntu 的 FFmpeg 可用 `sudo apt install ffmpeg`；yt-dlp 可用匹配架构的[官方发行包](https://github.com/yt-dlp/yt-dlp/releases)。请以普通用户运行，保留 Chrome 沙箱。

找不到已安装的工具时，可以传 `--chrome`、`--ytdlp`、`--ffmpeg`，
或配置环境变量 `CHROME_PATH`、`YTDLP_PATH`、`FFMPEG_PATH`。
Windows 自定义路径请指向实际 `.exe` 文件。

## 使用

准备你自己有权限使用的 X 登录会话导出文件，支持 X 域的 Netscape
`cookies.txt` 和 baoyu `cookieMap` JSON。Cookie 等同于登录凭据，请放在仓库外，
不要粘贴到聊天窗口、提交 Git 或上传，用完删除导出文件。

```sh
node scripts/x-video.mjs doctor
node scripts/x-video.mjs download "https://x.com/i/article/123456" --cookies "/path/to/x-cookies.txt" --output "./x-downloads"
```

Windows 请替换为实际路径，如 `C:\Users\you\x-cookies.txt`。也支持
`https://x.com/user/status/123456`。省略 `--output` 时默认写入当前目录下的
`x-downloads`。作为 Skill 安装时，将整个目录放入客户端的 Skills 目录，
保留 `SKILL.md` 和 `scripts/` 的相对路径。

默认无头模式不需要桌面，也不要求 Chrome 提前打开。如果桌面上无头模式
访问失败，可以打开独立的可视化窗口重试：

```sh
node scripts/x-video.mjs download "https://x.com/i/article/123456" --headed
```

两种模式都会自动滚动页面并尝试触发可见视频，无需手动播放，也不用按 Enter。
如果 X 要求登录，可传入 `--cookies FILE`。脚本不会连接你日常使用的浏览器。
没有图形界面的 Linux 服务器继续用默认模式；它需要自己能访问 X 和视频域名，
不会自动借用你电脑的 VPN。Chrome 使用自身的默认网络设置，yt-dlp 继承终端
环境；仅在日常浏览器中生效的代理不一定会传给这两个进程。

CLI 通过独立的临时 Chrome 会话观察 `video.twimg.com` 的 HLS/MP4 请求，
再用 yt-dlp 和 FFmpeg 下载并封装，不把 Cookie 文件传给下载器。
不支持的播放器控件可能漏掉，推荐内容也可能被计入，成功退出不等于抓全。

## 验证

`node --test` 不需要真实账号或额外下载工具。GitHub Actions 配置了三平台离线测试；
真站验收请用有下载权限、已知视频数量的页面核对数量和播放效果，不将凭据放入 CI。

[MIT](LICENSE)
