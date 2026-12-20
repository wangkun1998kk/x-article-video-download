# X Article Video Downloader

[简体中文](README.zh-CN.md)

An Agent Skill and standalone CLI for saving authorized videos from X articles
and posts as MP4. Runs on macOS, Windows, and Linux with a supported
Chrome/Chromium build. No npm packages or automatic installations.

See [how it works (Chinese)](docs/how-it-works.zh-CN.md) for a workflow diagram and component breakdown.

## Setup

1. Install [Node.js 22+](https://nodejs.org/en/download).
2. Install [Chrome/Chromium](https://www.google.com/chrome/),
   [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation), and
   [FFmpeg](https://ffmpeg.org/download.html) if missing.
3. From the repository directory, run `node scripts/x-video.mjs doctor`.

| Platform | Examples |
| --- | --- |
| macOS | `brew install --cask google-chrome` and `brew install yt-dlp ffmpeg` |
| Windows (PowerShell) | `winget install --exact --id Google.Chrome`, `winget install --exact --id yt-dlp.yt-dlp`, `winget install --exact --id Gyan.FFmpeg`. Reopen the terminal afterward. |
| Linux | Install Chrome or Chromium using your distribution's supported method. On Debian/Ubuntu, use `sudo apt install ffmpeg`; for yt-dlp use an [upstream release](https://github.com/yt-dlp/yt-dlp/releases) for your architecture if the distro package is outdated. Run Chrome as a regular user with its sandbox enabled. |

If these examples do not fit your OS or CPU, use the upstream installation docs.
The CLI checks `PATH`, common Chrome install paths, and `~/.local/bin` for
yt-dlp/FFmpeg on Unix. On Windows point to the actual `.exe` if an alias is
unavailable. Set `CHROME_PATH`, `YTDLP_PATH`, or `FFMPEG_PATH`, or pass
`--chrome`, `--ytdlp`, or `--ffmpeg` to either command.

## Use

Supply your own X-only [Netscape-format cookie file](https://curl.se/docs/http-cookies.html#cookie-file-format)
or baoyu `cookieMap` JSON from an authorized session. Cookie files can grant
account access: keep them outside the repo, never paste them into chat or upload
them, and delete exported copies once done.

```sh
node scripts/x-video.mjs doctor
node scripts/x-video.mjs download "https://x.com/i/article/123456" --cookies "/path/to/x-cookies.txt" --output "./x-downloads"
```

On Windows substitute e.g. `C:\Users\you\x-cookies.txt` for the cookie path.
Post URLs such as `https://x.com/user/status/123456` also work. Output defaults
to `./x-downloads` relative to the current directory. For an Agent Skill, install
the whole directory in your client's skills directory, keeping `SKILL.md` and
`scripts/` together.

Headless mode does not require a desktop or an already running browser. If
headless access fails on a desktop, you can retry with a visible window:

```sh
node scripts/x-video.mjs download "https://x.com/i/article/123456" --headed
```

Both modes automatically scroll and activate visible video players. No manual
clicks or terminal input are needed. Pass `--cookies FILE` if X requires a session. The tool does not
attach to your existing browser profile. Neither mode shares a desktop VPN
connection with a remote server; the machine running the CLI must be able
to reach X and its video CDN itself. Chrome uses its normal network settings,
and yt-dlp inherits the terminal environment; browser-only proxies might
not apply to either subprocess.

An isolated headless Chrome session observes HLS and MP4 requests from
`video.twimg.com`; yt-dlp selects available streams and invokes FFmpeg as needed.
The downloader does not receive the X cookie file. Discovery is best effort:
unsupported player controls may be missed, recommendations may be included, and X can
change its page or media URLs. Use only for content you are authorized to
download. This project is not affiliated with X.

## Testing

`node --test` runs offline tests without installing Chrome, yt-dlp or FFmpeg.
GitHub Actions is configured for macOS, Windows and Linux. Live-site validation
is manual: use an authorized test page with a known video count and verify both
the number and playback of files. Never put X credentials in CI.

[MIT](LICENSE)
