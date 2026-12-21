// Stays light: Chrome filters requests before this worker sees them.
//  - Always: wakes only for URLs whose path ends in ".m3u8" (any case).
//  - For 30s after a page or frame loads in a tab: also checks that tab's data
//    requests for an HLS content type (streams served from URLs without ".m3u8").
//    The check is removed when the window ends or a stream is found. Frames loading
//    inside the page can start at most 2 extra windows per page load.
// Requests a page's service worker makes (P2P players, offline caches) carry no tab;
// those are matched to the tab of the same site (or of an iframe from that site).
// All state is in memory and bounded; losing it on worker suspend only allows a repeat toast.

const HOST = "com.m3u8vlc.launcher"; // native messaging host registered by helper/install.ps1
const WATCH_MS = 30000;
const MAX_FRAME_WINDOWS = 2;
const CAP = 200;
const HLS_TYPE = /^\s*(application|audio)\/(vnd\.apple\.mpegurl|x-mpegurl|mpegurl)\b/i;

// tabId -> { page, prompted, seen, frameWindows }
//   page: origin+path+hash of the current page; prompted: a toast was shown for it;
//   seen: streams (origin+path) already handled in this tab, so variants, live refreshes and
//   the previous episode's stream never prompt; frameWindows: header checks started by frames.
const tabs = new Map();
const watchers = new Map(); // tabId -> { listener, timer }
const swOwners = new Map(); // folder (origin+dir) of a stream a service worker fetched -> tabId it belongs to
const swTabs = new Map(); // service-worker origin -> tabId (-1: none), until that tab or site loads a page
const swPending = new Set(); // service-worker origins with a tab lookup in flight
const frameOrigins = new Map(); // origin of an iframe -> tabId (players embedded from another site)

const capSet = (m, k, v) => (m.size >= CAP && m.clear(), m.set(k, v));

function parse(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null; // no initiator, or "null" (extension, sandboxed frame)
  }
}
const pageKey = (u) => u.origin + u.pathname + u.hash; // query changes (replaceState timestamps) aren't a new page

function tabState(tabId) {
  let t = tabs.get(tabId);
  if (!t) capSet(tabs, tabId, (t = { page: "", prompted: false, seen: new Set(), frameWindows: 0 }));
  return t;
}

// Drop everything that points at a tab (it closed or loaded a new page).
let dropSeq = 0;
const droppedAt = new Map(); // tabId -> dropSeq when last dropped, so a lookup that spans a drop is discarded
function dropTab(tabId) {
  capSet(droppedAt, tabId, ++dropSeq);
  tabs.delete(tabId);
  stopWatching(tabId);
  for (const m of [swOwners, swTabs, frameOrigins]) for (const [k, v] of m) if (v === tabId) m.delete(k);
}

async function tabForWorker(u) {
  if (swTabs.has(u.origin)) return swTabs.get(u.origin);
  // Host permission covers the url filter; no "tabs" permission needed. Match patterns can't carry a port.
  const found = await chrome.tabs.query({ url: `${u.protocol}//${u.hostname}/*` });
  const tab = found.find((t) => t.active) || found[0];
  const tabId = tab ? tab.id : frameOrigins.get(u.origin) ?? -1;
  capSet(swTabs, u.origin, tabId);
  return tabId;
}

// The tab owning this stream's folder or any parent folder (variants often sit in subfolders).
function ownerOf(u) {
  for (let dir = u.pathname; (dir = dir.slice(0, dir.lastIndexOf("/", dir.length - 2) + 1)); ) {
    const owner = swOwners.get(u.origin + dir);
    if (owner !== undefined) return owner;
    if (dir === "/") break;
  }
}

async function found(details) {
  const stream = parse(details.url);
  if (!stream) return;
  const streamKey = stream.origin + stream.pathname;
  let tabId = details.tabId;

  if (tabId < 0) {
    const owner = ownerOf(stream); // a live refresh or quality variant of a stream already placed
    if (owner !== undefined) {
      tabId = owner;
    } else {
      const w = parse(details.initiator);
      if (!w || swPending.has(w.origin)) return;
      swPending.add(w.origin);
      const seq = dropSeq;
      try {
        tabId = await tabForWorker(w);
      } finally {
        swPending.delete(w.origin);
      }
      if (tabId < 0) return;
      if ((droppedAt.get(tabId) || 0) > seq) return swTabs.delete(w.origin); // tab closed or moved on meanwhile
      capSet(swOwners, stream.origin + stream.pathname.slice(0, stream.pathname.lastIndexOf("/") + 1), tabId);
    }
  }

  stopWatching(tabId);
  const t = tabState(tabId);
  if (t.seen.has(streamKey)) return;
  if (t.seen.size >= CAP) t.seen.clear();
  t.seen.add(streamKey);
  if (t.prompted) return; // one toast per page
  t.prompted = true;

  // The origin that requested the stream; some servers refuse requests without it as Referer.
  const referrer = parse(details.initiator) ? details.initiator + "/" : "";
  chrome.scripting
    .executeScript({ target: { tabId, frameIds: [0] }, func: showToast, args: [details.url, referrer] })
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

const httpOnly = { url: [{ schemes: ["http", "https"] }] };

chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, url }) => {
  if (tabId < 0) return;
  const u = parse(url);
  if (u) swTabs.delete(u.origin); // a page or frame of this site loaded: look its tab up again next time
  if (frameId === 0) {
    dropTab(tabId); // a new page: forget its streams, owners and lookups
    tabState(tabId).page = u ? pageKey(u) : "";
  } else {
    const t = tabState(tabId);
    if (u) capSet(frameOrigins, u.origin, tabId);
    if (watchers.has(tabId)) return; // a frame loading doesn't extend the window
    if (t.frameWindows >= MAX_FRAME_WINDOWS) return; // pages that keep reloading frames (ads) can't keep it on
    t.frameWindows++;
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
}, httpOnly);

// In-page navigations (single-page sites, "#S3-E4" episode links) keep the same document.
// A new path or hash allows one more toast; streams already seen in the tab still don't prompt.
const onInPageNav = ({ tabId, frameId, url }) => {
  const u = frameId === 0 && parse(url);
  if (!u || !tabs.has(tabId)) return;
  const t = tabs.get(tabId);
  if (t.page === pageKey(u)) return;
  t.page = pageKey(u);
  t.prompted = false;
};
chrome.webNavigation.onReferenceFragmentUpdated.addListener(onInPageNav, httpOnly);
chrome.webNavigation.onHistoryStateUpdated.addListener(onInPageNav, httpOnly);

chrome.tabs.onRemoved.addListener(dropTab); // no "tabs" permission needed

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
  // Once per page URL (a new episode on a single-page site counts as a new page), one toast at a time.
  const old = document.querySelector("m3u8-vlc-toast");
  if (window.__m3u8vlcShown === location.href || (old && window.__m3u8vlcUrl === streamUrl)) return;
  old?.remove(); // a toast left from the previous page would open the wrong stream
  window.__m3u8vlcShown = location.href;
  window.__m3u8vlcUrl = streamUrl;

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
