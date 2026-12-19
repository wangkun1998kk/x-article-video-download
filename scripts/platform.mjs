import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";

const names = { chrome: "Chrome/Chromium", ytdlp: "yt-dlp", ffmpeg: "FFmpeg" };
export const tools = Object.keys(names);

async function executable(file) {
  try {
    if (process.platform === "win32" && !/\.exe$/i.test(file)) return false;
    if (!(await stat(file)).isFile()) return false;
    await access(file, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function browserCandidates(platform, env, home) {
  if (platform === "darwin") {
    return ["/Applications", path.join(home, "Applications")].flatMap((dir) =>
      ["Google Chrome", "Chromium"].map((app) =>
        path.join(dir, `${app}.app`, "Contents", "MacOS", app)));
  }
  if (platform === "win32") {
    return [env.ProgramW6432, env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]
      .filter(Boolean)
      .flatMap((dir) => [
        path.join(dir, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(dir, "Chromium", "Application", "chrome.exe"),
      ]);
  }
  return [];
}

export async function findTool(tool, override, { env = process.env, home = homedir() } = {}) {
  const windows = process.platform === "win32";
  if (override) {
    const file = path.resolve(override);
    return (await executable(file)) ? file : null;
  }
  const commands = tool === "chrome"
    ? (windows ? ["chrome", "chromium"] : ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"])
    : [tool === "ytdlp" ? "yt-dlp" : "ffmpeg"];
  const directories = (env.PATH ?? env.Path ?? "").split(path.delimiter)
    .map((dir) => dir.replace(/^"(.*)"$/, "$1")).filter(Boolean);
  const candidates = [...directories.flatMap((dir) =>
    commands.map((command) => path.resolve(dir, windows ? `${command}.exe` : command))),
    ...(tool === "chrome" ? browserCandidates(process.platform, env, home) : []),
    ...(!windows && tool !== "chrome" ? commands.map((command) => path.join(home, ".local", "bin", command)) : [])];
  for (const file of candidates) if (await executable(file)) return file;
  return null;
}

export function installHint(tool, platform = process.platform) {
  const url = {
    chrome: "https://www.google.com/chrome/",
    ytdlp: "https://github.com/yt-dlp/yt-dlp/releases",
    ffmpeg: "https://ffmpeg.org/download.html",
  }[tool];
  const examples = {
    darwin: { chrome: "brew install --cask google-chrome", ytdlp: "brew install yt-dlp", ffmpeg: "brew install ffmpeg" },
    win32: { chrome: "winget install --exact --id Google.Chrome", ytdlp: "winget install --exact --id yt-dlp.yt-dlp", ffmpeg: "winget install --exact --id Gyan.FFmpeg" },
    linux: { chrome: "install Chrome or Chromium using your distribution's supported method", ytdlp: "use the upstream release matching your CPU/OS", ffmpeg: "install ffmpeg with your distribution's package manager (e.g. sudo apt install ffmpeg on Debian/Ubuntu)" },
  };
  return `${examples[platform]?.[tool] ?? "see upstream installation instructions"}; ${url}`;
}

export async function doctor(options, print = console.log, run = runTool) {
  const found = {};
  for (const tool of tools) {
    const override = options[tool] ?? process.env[{ chrome: "CHROME_PATH", ytdlp: "YTDLP_PATH", ffmpeg: "FFMPEG_PATH" }[tool]];
    const file = await findTool(tool, override);
    if (!file) {
      print(`Missing or unusable ${names[tool]}${override ? ` (check override: ${override})` : ""}. ${installHint(tool)}`);
      continue;
    }
    if (tool !== "chrome") {
      // Standalone yt-dlp builds can take several seconds to start on a cold run.
      const timeout = tool === "ytdlp" ? 20000 : 5000;
      const { code, timedOut } = await run(file, [tool === "ffmpeg" ? "-version" : "--version"], { timeout });
      if (timedOut) {
        print(`Found ${names[tool]}: ${file}, but its version check timed out after ${timeout / 1000}s. Try running it directly or retry doctor.`);
        continue;
      }
      if (code !== 0) {
        print(`Found ${names[tool]}: ${file}, but its version check failed (exit: ${code ?? "unavailable"}). Check that this executable runs directly.`);
        continue;
      }
    }
    found[tool] = file;
    print(`OK ${names[tool]}: ${file}${tool === "chrome" ? " (found; launch checked during download)" : ""}`);
  }
  return found;
}

export function runTool(file, args, { timeout, signal } = {}) {
  return new Promise((resolve) => {
    const child = spawn(file, args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"], signal });
    let output = "";
    let timedOut = false;
    child.stdout.on("data", (data) => { output = (output + data.toString()).slice(-32768); });
    child.on("error", () => {}); // "close" also fires after a spawn error.
    const timer = timeout && setTimeout(() => { timedOut = child.kill("SIGKILL"); }, timeout);
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve({ code, output, timedOut });
    });
  });
}
