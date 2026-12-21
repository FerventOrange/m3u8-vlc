// Stays light: Chrome filters requests before this worker sees them.
//  - Always: wakes only for URLs whose path ends in ".m3u8" (any case).
//  - For 30s after a page or frame loads in a tab: also checks that tab's data
//    requests for an HLS content type (streams served from URLs without ".m3u8").
//    The check is removed when the window ends or a stream is found. Frames loading
//    inside the page can start at most 2 extra windows per page load.

const HOST = "com.m3u8vlc.launcher"; // native messaging host registered by helper/install.ps1
const WATCH_MS = 30000;
const HLS_TYPE = /^\s*(application|audio)\/(vnd\.apple\.mpegurl|x-mpegurl|mpegurl)\b/i;

const prompted = new Set(); // documents already prompted (lost on worker suspend; the page guard covers that)
const watchers = new Map(); // tabId -> { listener, timer }
const frameWindows = new Map(); // tabId -> windows started by frame loads since the last page load
const MAX_FRAME_WINDOWS = 2;

function found(details) {
  if (details.tabId < 0) return; // not from a tab (extension, service worker, prefetch)
  stopWatching(details.tabId);
  const key = details.documentId || `${details.tabId}:${details.frameId}`;
  if (prompted.has(key)) return;
  if (prompted.size > 200) prompted.clear();
  prompted.add(key);

  // The origin that requested the stream; some servers refuse requests without it as Referer.
  const referrer = /^https?:\/\//i.test(details.initiator || "") ? details.initiator + "/" : "";
  chrome.scripting
    .executeScript({
      target: { tabId: details.tabId, frameIds: [0] },
      func: showToast,
      args: [details.url, referrer],
    })
    .catch(() => {}); // restricted pages (chrome://, Web Store) cannot be scripted
}

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    try {
      if (/\.m3u8$/i.test(new URL(details.url).pathname)) found(details); // skip ".m3u8" only in the query
    } catch {}
  },
  { urls: ["*://*/*.m3u8*", "*://*/*.M3U8*", "*://*/*.M3u8*", "*://*/*.m3U8*"], types: ["xmlhttprequest", "media", "other"] }
);

function stopWatching(tabId) {
  const w = watchers.get(tabId);
  if (!w) return;
  chrome.webRequest.onHeadersReceived.removeListener(w.listener);
  clearTimeout(w.timer);
  watchers.delete(tabId);
}

chrome.webNavigation.onCommitted.addListener(
  ({ tabId, frameId }) => {
    if (tabId < 0) return;
    if (frameId === 0) {
      frameWindows.set(tabId, 0);
    } else {
      if (watchers.has(tabId)) return; // a frame loading doesn't extend the window
      const n = frameWindows.get(tabId) ?? 0;
      if (n >= MAX_FRAME_WINDOWS) return; // pages that keep reloading frames (ads) can't keep it on
      if (frameWindows.size > 200) frameWindows.clear();
      frameWindows.set(tabId, n + 1);
    }
    stopWatching(tabId);
    const listener = (details) => {
      const type = details.responseHeaders?.find((h) => h.name.toLowerCase() === "content-type");
      if (type && HLS_TYPE.test(type.value || "")) found(details);
    };
    chrome.webRequest.onHeadersReceived.addListener(
      listener,
      { urls: ["<all_urls>"], types: ["xmlhttprequest", "media"], tabId },
      ["responseHeaders"]
    );
    watchers.set(tabId, { listener, timer: setTimeout(() => stopWatching(tabId), WATCH_MS) });
  },
  { url: [{ schemes: ["http", "https"] }] }
);

// Open requests come only from the injected toast (pages can't message this extension).
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || typeof msg?.open !== "string") return;
  const referrer = typeof msg.referrer === "string" ? msg.referrer : "";
  if (!/^https?:\/\//i.test(msg.open)) return reply({ ok: false, error: "Not an http(s) URL" });
  chrome.runtime.sendNativeMessage(HOST, { url: msg.open, referrer }, (res) => {
    if (chrome.runtime.lastError) {
      const m = chrome.runtime.lastError.message || "";
      const error = /not found/i.test(m)
        ? "VLC helper not installed. Run helper\\install.ps1"
        : /forbidden/i.test(m)
          ? "VLC helper doesn't trust this extension ID. Remove and re-load the extension"
          : "VLC helper failed: " + m;
      reply({ ok: false, error });
    } else {
      reply(res?.ok ? { ok: true } : { ok: false, error: res?.error || "VLC failed to start" });
    }
  });
  return true; // reply asynchronously
});

// Runs in the page's isolated world. Must be self-contained.
function showToast(streamUrl, referrer) {
  if (window.__m3u8vlcShown) return; // once per page load
  window.__m3u8vlcShown = true;

  // Custom tag + !important so page CSS can't hide or move the toast.
  const host = document.createElement("m3u8-vlc-toast");
  host.setAttribute(
    "style",
    "all:initial!important;display:block!important;position:fixed!important;" +
      "top:16px!important;right:16px!important;z-index:2147483647!important"
  );
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      .t{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:8px;
        background:#44474d;color:#fff;font:13px/1.2 system-ui,sans-serif;
        box-shadow:0 2px 10px rgba(0,0,0,.4)}
      button{font:inherit;border:0;border-radius:5px;cursor:pointer;padding:4px 10px}
      .o{background:#1a66d1;color:#fff}
      .o:hover{background:#1557b3}
      .o[aria-disabled=true]{opacity:.6;cursor:default}
      .x{background:transparent;color:#c8cbd0;padding:4px 6px}
      button:focus-visible{outline:2px solid #fff;outline-offset:1px}
    </style>
    <div class="t" role="status" aria-label="Stream detected">
      <span class="m">Open in VLC?</span>
      <button class="o" type="button">Open</button>
      <button class="x" type="button" aria-label="Dismiss">&#x2715;</button>
    </div>`;

  root.querySelector(".t").title = streamUrl;
  const close = () => host.remove();
  const msg = root.querySelector(".m");
  const openBtn = root.querySelector(".o");
  let busy = false; // aria-disabled instead of disabled keeps keyboard focus in the toast
  const reloaded = { ok: false, error: "Extension was reloaded. Refresh the page" };
  const done = (res) => {
    if (res?.ok) return close();
    msg.textContent = res?.error || "Could not open VLC";
    busy = false;
    openBtn.removeAttribute("aria-disabled");
    openBtn.textContent = "Retry";
  };
  openBtn.addEventListener("click", () => {
    if (busy) return;
    busy = true;
    openBtn.setAttribute("aria-disabled", "true");
    msg.textContent = "Opening\u2026";
    try {
      chrome.runtime.sendMessage({ open: streamUrl, referrer }, (res) => done(chrome.runtime.lastError ? reloaded : res));
    } catch {
      done(reloaded); // throws "Extension context invalidated" after a reload
    }
  });
  root.querySelector(".x").addEventListener("click", close);

  // Auto-hide after 20s, paused while hovered or focused.
  let timer = setTimeout(close, 20000);
  const pause = () => clearTimeout(timer);
  const resume = () => {
    clearTimeout(timer);
    timer = setTimeout(close, 20000);
  };
  host.addEventListener("pointerenter", pause);
  host.addEventListener("pointerleave", resume);
  host.addEventListener("focusin", pause);
  host.addEventListener("focusout", resume);

  (document.body || document.documentElement).append(host);
}
