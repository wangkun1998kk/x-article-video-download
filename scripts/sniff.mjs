import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export function articleUrl(input) {
  let url;
  try { url = new URL(input); } catch {}
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port ||
      !/^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/.test(url.hostname) ||
      !/^\/(?:i\/article\/\d+|i\/web\/status\/\d+|[a-zA-Z0-9_]+\/status\/\d+)\/?$/.test(url.pathname)) {
    throw new Error("Expected an HTTPS X/Twitter article or status URL.");
  }
  return `https://x.com${url.pathname.replace(/\/$/, "")}`;
}

export function parseCookies(raw) {
  const cookies = [];
  if (raw.trimStart().startsWith("{")) {
    let parsed;
    try { parsed = JSON.parse(raw); } catch { throw new Error("Invalid cookie JSON."); }
    for (const [name, value] of Object.entries(parsed.cookieMap ?? parsed.cookies ?? parsed)) {
      if (typeof value === "string" && name && value) {
        cookies.push({ name, value, domain: ".x.com", path: "/", secure: true, httpOnly: name === "auth_token" });
      }
    }
  } else {
    for (const row of raw.split(/\r?\n/)) {
      const httpOnly = row.startsWith("#HttpOnly_");
      const line = row.replace(/^#HttpOnly_/, "");
      if (!line || line.startsWith("#")) continue;
      const [domain, , cookiePath, , expiry, name, value] = line.split("\t");
      if (!/^\.?x\.com$/.test(domain) || !name || !value || !cookiePath?.startsWith("/") ||
          !/^\d+$/.test(expiry) || (Number(expiry) > 0 && Number(expiry) * 1000 <= Date.now())) continue;
      cookies.push({ domain, path: cookiePath, name, value, secure: true, httpOnly });
    }
  }
  if (!cookies.some(({ name }) => name === "auth_token")) {
    throw new Error("No usable X auth_token found. Use an authorized X-only cookie export.");
  }
  return cookies;
}

export function mediaUrl(input) {
  try {
    const url = new URL(input);
    if (url.origin === "https://video.twimg.com" && !url.username && !url.password &&
        /\.(?:m3u8|mp4)$/i.test(url.pathname)) return url;
  } catch {}
  return null;
}

export function selectMedia(hits) {
  const groups = new Map();
  for (const hit of hits) {
    const url = mediaUrl(hit);
    if (!url) continue;
    const key = url.pathname.match(/^\/(?:ext_tw_video|amplify_video|tweet_video)\/[^/]+(?=\/)/)?.[0] ?? url.pathname;
    const variants = groups.get(key) ?? [];
    if (!variants.some((other) => other.pathname === url.pathname &&
        other.searchParams.get("variant_version") === url.searchParams.get("variant_version"))) variants.push(url);
    groups.set(key, variants);
  }
  return [...groups.values()].flatMap((variants) => {
    const master = variants.find((url) => url.searchParams.get("variant_version") === "1");
    if (master) return [master.href];
    const direct = variants.filter((url) => /\.mp4$/i.test(url.pathname));
    if (direct.length) {
      const pixels = (url) => {
        const parts = url.pathname.match(/\/(\d+)x(\d+)\//);
        return parts ? Number(parts[1]) * Number(parts[2]) : 0;
      };
      return [direct.sort((a, b) => pixels(b) - pixels(a))[0].href];
    }
    // Keep a potential HLS master; otherwise yt-dlp can try one observed video playlist.
    const playlist = variants.find((url) => !/\/(?:avc1|hvc1|mp4a)\//i.test(url.pathname)) ??
      variants.find((url) => !/\/mp4a\//i.test(url.pathname));
    return playlist ? [playlist.href] : [];
  });
}

async function tabEndpoint(profile, child, signal, didSpawnFail) {
  for (let attempt = 0; attempt < 60; attempt++) {
    signal?.throwIfAborted();
    if (didSpawnFail() || child.exitCode !== null || child.signalCode !== null) break;
    try {
      const [port] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/);
      if (/^\d{1,5}$/.test(port)) {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) });
        const [tab] = (await response.json()).filter((target) => target.type === "page");
        if (tab?.webSocketDebuggerUrl?.startsWith(`ws://127.0.0.1:${port}/devtools/page/`)) return tab.webSocketDebuggerUrl;
      }
    } catch {}
    await sleep(200, undefined, { signal });
  }
  throw new Error("Chrome did not start its local debugging endpoint. Check that it can run headless.");
}

async function connect(endpoint, onRequest, signal) {
  const ws = new WebSocket(endpoint);
  const pending = new Map();
  let id = 0;
  const close = () => ws.close();
  try {
    await new Promise((resolve, reject) => {
      const timeout = AbortSignal.timeout(5000);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const fail = () => reject(new Error("Could not connect to Chrome."));
      if (combined.aborted) return fail();
      combined.addEventListener("abort", fail, { once: true });
      ws.addEventListener("open", () => { combined.removeEventListener("abort", fail); resolve(); }, { once: true });
      ws.addEventListener("error", fail, { once: true });
    });
  } catch (error) {
    close();
    throw error;
  }
  signal?.addEventListener("abort", close, { once: true });
  ws.addEventListener("close", () => {
    signal?.removeEventListener("abort", close);
    for (const finish of pending.values()) finish(new Error("Chrome disconnected."));
  });
  ws.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (pending.has(message.id)) {
      pending.get(message.id)(message.error ? new Error("Chrome rejected a browser command.") : null, message.result);
    } else if (message.method === "Network.requestWillBeSent") {
      onRequest(message.params.request.url);
    }
  });
  return {
    close,
    send(method, params = {}) {
      signal?.throwIfAborted();
      return new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) return reject(new Error("Chrome disconnected."));
        const commandId = ++id;
        const timer = setTimeout(() => finish(new Error(`Chrome did not respond to ${method}.`)), 5000);
        function finish(error, result) {
          clearTimeout(timer);
          pending.delete(commandId);
          if (error) reject(error);
          else resolve(result);
        }
        pending.set(commandId, finish);
        try { ws.send(JSON.stringify({ id: commandId, method, params })); }
        catch { finish(new Error("Could not send a browser command.")); }
      });
    },
  };
}

export function navigationError(errorText) {
  const code = /^net::(ERR_[A-Z0-9_]+)$/.exec(errorText)?.[1];
  if (code && /TIMED_OUT|TIMEOUT/.test(code)) {
    return new Error(`Chrome timed out reaching X (${code}). Check that this environment can reach X through its network or VPN.`);
  }
  if (code && /PROXY|TUNNEL/.test(code)) {
    return new Error(`Chrome could not reach X through its configured proxy (${code}). Check your system network or VPN.`);
  }
  return new Error(`Chrome could not open the X page${code ? ` (${code})` : ""}. This does not establish that the X session is invalid.`);
}

export function activateVisiblePlayers() {
  const area = document.querySelector("main");
  if (!area) return 0;
  const attempted = globalThis.__xVideoAttempted ??= new WeakSet();
  const visible = (node) => {
    const { top, bottom, left, right, width, height } = node.getBoundingClientRect();
    return width > 0 && height > 0 && bottom > 0 && top < innerHeight && right > 0 && left < innerWidth &&
      getComputedStyle(node).visibility === "visible";
  };
  let activated = 0;
  // Restrict clicks to controls explicitly marked as video playback.
  for (const button of area.querySelectorAll('[data-testid="playButton"]')) {
    if (!visible(button) || attempted.has(button) || button.matches(":disabled")) continue;
    attempted.add(button);
    button.click();
    activated++;
  }
  for (const video of area.querySelectorAll("video")) {
    if (!visible(video) || attempted.has(video) || !video.paused) continue;
    attempted.add(video);
    video.muted = true;
    Promise.resolve(video.play()).catch(() => attempted.delete(video));
    activated++;
  }
  return activated;
}

export async function sniff(chrome, url, cookies, { signal, temp = tmpdir(), headed = false } = {}) {
  const profile = await mkdtemp(path.join(temp, "x-video-"));
  let child, exited, connection, spawnFailed;
  try {
    child = spawn(chrome, [
      ...(headed ? [] : ["--headless=new"]), "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
      `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
      "--mute-audio", "--disable-background-networking", "about:blank",
    ], { stdio: "ignore", windowsHide: !headed });
    child.once("error", () => { spawnFailed = true; });
    exited = new Promise((resolve) => child.once("close", resolve));
    const endpoint = await tabEndpoint(profile, child, signal, () => spawnFailed);
    const hits = new Set();
    connection = await connect(endpoint, (request) => {
      if (mediaUrl(request)) hits.add(request);
    }, signal);
    const { send } = connection;
    const evaluate = async (expression, userGesture = false) =>
      (await send("Runtime.evaluate", { expression, returnByValue: true, userGesture }))?.result?.value;
    await send("Network.enable");
    for (const cookie of cookies) {
      if (!(await send("Network.setCookie", cookie))?.success) throw new Error("Chrome could not set an X cookie.");
    }
    const result = await send("Page.navigate", { url });
    if (result?.errorText) throw navigationError(result.errorText);
    await sleep(5000, undefined, { signal });
    const page = await evaluate("({ protocol: location.protocol, host: location.hostname, path: location.pathname })");
    if (!page || page.protocol !== "https:") {
      throw navigationError(result?.errorText);
    }
    if (page.host !== "x.com" && page.host !== "www.x.com") throw new Error("Chrome is not on X. Check the target page.");
    if (/^\/(?:i\/flow\/(?:login|challenge)|login|account\/access)(?:\/|$)/.test(page.path)) {
      throw new Error("X requires sign-in or account verification. Complete it in an authorized browser session.");
    }
    if (!/^\/(?:i\/article\/\d+|i\/web\/status\/\d+|[a-zA-Z0-9_]+\/status\/\d+)(?:\/|$)/.test(page.path)) {
      throw new Error("Chrome is not on an X article or post. Open the target page before continuing.");
    }
    const targetId = new URL(url).pathname.split("/").at(-1);
    const pageId = page.path.match(/\/(?:article|status)\/(\d+)/)?.[1];
    if (pageId !== targetId) throw new Error("Chrome is on a different X article or post. Open the requested page.");
    for (let step = 0; step < 30; step++) {
      const activated = await evaluate(`(${activateVisiblePlayers.toString()})()`, true);
      if (activated) await sleep(900, undefined, { signal });
      const state = await evaluate(`(() => {
        const root = document.scrollingElement;
        if (!root) return 'pending';
        if (location.hostname === 'x.com' && /^\\/(?:i\\/flow\\/login|login)(?:\\/|$)/.test(location.pathname)) return 'login';
        if (root.scrollTop + innerHeight >= root.scrollHeight - 4) return 'bottom';
        window.scrollBy(0, Math.floor(innerHeight * 0.8));
        return 'scrolling';
      })()`);
      if (state === "login") throw new Error("X redirected to login. Check your authorized session.");
      if (state === "bottom") break;
      await sleep(650, undefined, { signal });
    }
    await sleep(2000, undefined, { signal });
    if (await evaluate(`(${activateVisiblePlayers.toString()})()`, true)) {
      await sleep(1500, undefined, { signal });
    }
    return selectMedia(hits);
  } finally {
    if (connection && !signal?.aborted) {
      await Promise.race([Promise.resolve().then(() => connection.send("Browser.close")).catch(() => {}), sleep(1000, undefined, { ref: false })]);
      await Promise.race([exited, sleep(1000, undefined, { ref: false })]);
    }
    connection?.close();
    if (child && !spawnFailed && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
}
