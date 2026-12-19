---
name: x-article-video-downloader
description: Download authorized videos from X (Twitter) articles and posts on macOS, Windows, or Linux. Use when a user provides an x.com or twitter.com article/status URL and asks to save its videos, including HLS/m3u8 (e.g. “把这篇 X 文章里的视频下载下来” or “download the videos from this X post”).
---

# X Article / Post Video Downloader

Use the bundled Node.js CLI. The examples assume the current directory is this
Skill's root; otherwise use the full quoted path to `scripts/x-video.mjs`.
For platform-specific setup, see [README.md](README.md) or [中文说明](README.zh-CN.md).

1. Check that Node.js 22+ is available, then run:

   ```text
   node scripts/x-video.mjs doctor
   ```

   Reuse existing dependencies, including a standalone `yt-dlp` in `~/.local/bin`
   on macOS or Linux. If `doctor` finds an executable but its version check
   times out or fails, report that separately from a missing dependency and
   suggest running the existing executable directly. Provide installation
   instructions for missing tools; do not install without the user's permission.

2. For unattended/headless use, ask for the path to a user-provided, X-only
   cookie file if none was given.
   The CLI supports Netscape `cookies.txt` and baoyu `cookieMap` JSON. Ask for
   the path only; do not read, print, upload, or commit credentials. Keep the
   file outside the repository. Use only content the user is authorized to download.

3. Download with:

   ```text
   node scripts/x-video.mjs download "https://x.com/i/article/123456" --cookies "/path/to/x-cookies.txt" --output "./x-downloads"
   ```

   Substitute the actual URL and cookie path (use e.g. `C:\path\to\x-cookies.txt`
   on Windows). The output defaults to `./x-downloads` relative to the command's
   working directory. Set `--output` explicitly if running from the Skill directory
   but the user wants results elsewhere.

4. If the headless attempt cannot reach the page, needs sign-in, or cannot
   trigger playback, offer desktop users a visible-browser retry:

   ```text
   node scripts/x-video.mjs download "https://x.com/i/article/123456" --headed
   ```

   Playback discovery is automatic in both modes. Do not ask the user to
   click videos or press Enter. `--cookies FILE` is optional with `--headed`,
   but needed if X requires an authenticated session. This does not attach
   to the user's everyday browser. On a
   server with no desktop, keep using headless mode and diagnose the server's
   own network path. Do not ask nontechnical users to find a proxy address.

5. Report the output directory, how many MP4s are ready, and any failures.
   Discovery is best effort: unsupported player controls may be missed, and
   other media loaded by the page may be included. Do not claim full coverage
   based on a successful exit. Report login/permission and network failures
   separately. Remind the user to delete any exported cookie file when finished.

The CLI creates an isolated temporary Chrome profile, observes supported X media
requests, and passes the selected URLs to yt-dlp and FFmpeg. It does not read
an existing browser profile or install dependencies.
