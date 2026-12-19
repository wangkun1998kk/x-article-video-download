#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { doctor, runTool, tools } from "./platform.mjs";
import { articleUrl, mediaUrl, parseCookies, sniff } from "./sniff.mjs";

const help = `Usage:
  node scripts/x-video.mjs doctor [--chrome PATH] [--ytdlp PATH] [--ffmpeg PATH]
  node scripts/x-video.mjs download URL --cookies FILE [--output DIR] [tool overrides]
  node scripts/x-video.mjs download URL --headed [--cookies FILE] [--output DIR] [tool overrides]

Environment overrides: CHROME_PATH, YTDLP_PATH, FFMPEG_PATH
Default: headless browser, output ./x-downloads. --headed requires a desktop; playback is automatic.
Nothing is installed automatically. Use only for content you're authorized to download.`;

export function parseArgs(args) {
  const [command, ...rest] = args;
  if (!command || command === "--help" || command === "-h" || rest.includes("--help")) return { command: "help" };
  if (!["doctor", "download"].includes(command)) throw new Error("Expected doctor or download. See --help.");
  const options = {};
  const flags = new Set(command === "doctor" ? tools : [...tools, "cookies", "output"]);
  let url;
  for (let index = 0; index < rest.length; index++) {
    const item = rest[index];
    if (command === "download" && item === "--headed") {
      if (options.headed) throw new Error("Use --headed only once.");
      options.headed = true;
      continue;
    }
    if (!item.startsWith("-") && command === "download" && !url) {
      url = articleUrl(item);
      continue;
    }
    const flag = item.startsWith("--") && item.slice(2);
    if (!flags.has(flag)) throw new Error("Unknown argument. See --help.");
    const value = rest[++index];
    if (!value || value.startsWith("--") || options[flag]) throw new Error(`Expected one value for --${flag}.`);
    options[flag] = value;
  }
  if (command === "download" && (!url || (!options.cookies && !options.headed))) {
    throw new Error("Download requires an X URL and --cookies FILE in headless mode, or --headed on a desktop.");
  }
  return { command, url, options };
}

export async function downloadMedia(links, dependencies, directory, { signal, print = console.log, run = runTool } = {}) {
  if (!links.length) return { saved: 0, failed: 0 };
  await mkdir(directory, { recursive: true });
  let saved = 0;
  for (const [index, link] of links.entries()) {
    signal?.throwIfAborted();
    const label = `${index + 1}/${links.length}`;
    const parsed = mediaUrl(link);
    if (!parsed) { print(`Skipped ${label}: unexpected media URL.`); continue; }
    const hash = createHash("sha256").update(parsed.pathname).digest("hex").slice(0, 16);
    print(`Downloading ${label}…`);
    const { code } = await run(dependencies.ytdlp, [
      "--ignore-config", "--no-playlist", "--no-overwrites", "--no-simulate", "--quiet",
      "--ffmpeg-location", dependencies.ffmpeg,
      "-f", "bv*+ba/b/bv*", "--merge-output-format", "mp4", "--remux-video", "mp4",
      "-P", directory, "-o", `video_${hash}.%(ext)s`, "--", parsed.href,
    ], { signal });
    signal?.throwIfAborted();
    const name = `video_${hash}.mp4`;
    const file = code === 0 && await stat(path.join(directory, name)).catch(() => null);
    if (file && file.isFile() && file.size > 0) {
      saved++;
      print(`Ready: ${name} (${file.size} bytes)`);
    } else {
      print(`Failed ${label}: yt-dlp did not produce an MP4 (exit: ${code ?? "unavailable"}).`);
    }
  }
  return { saved, failed: links.length - saved };
}

export async function main(args, signal) {
  const { command, url, options } = parseArgs(args);
  if (command === "help") { console.log(help); return 0; }
  if (Number(process.versions.node.split(".")[0]) < 22) throw new Error("Node.js 22 or newer is required.");
  if (options.headed && process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    throw new Error("--headed needs a desktop. Use headless mode with --cookies FILE on a server.");
  }
  const dependencies = await doctor(options);
  if (Object.keys(dependencies).length !== tools.length) return 1;
  if (command === "doctor") return 0;
  let cookies = [];
  if (options.cookies) {
    let raw;
    try { raw = await readFile(options.cookies, "utf8"); }
    catch { throw new Error("Could not read the X cookies file."); }
    cookies = parseCookies(raw);
  }
  const directory = path.resolve(options.output ?? "x-downloads");
  console.log("Looking for video requests in Chrome…");
  const links = await sniff(dependencies.chrome, url, cookies, { signal, headed: options.headed });
  if (!links.length) {
    throw new Error("No supported video requests observed after automatic playback. The page may have no videos or use an unsupported player or format.");
  }
  const { saved, failed } = await downloadMedia(links, dependencies, directory, { signal });
  console.log(`${saved} MP4 ready, ${failed} failed. Output: ${directory}`);
  return failed ? 1 : 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try { process.exitCode = await main(process.argv.slice(2), controller.signal); }
  catch (error) {
    console.error(controller.signal.aborted ? "Cancelled." : error.message);
    process.exitCode = controller.signal.aborted ? 130 : 1;
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
  }
}
