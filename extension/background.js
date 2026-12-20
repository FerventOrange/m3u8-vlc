// The URL filter is applied inside the browser, so this worker only wakes
// for requests whose URL contains ".m3u8", or when the toast's Open is clicked.

const HOST = "com.m3u8vlc.launcher"; // native messaging host registered by helper/install.ps1

const prompted = new Set(); // documents already prompted (lost on worker suspend; the page guard covers that)

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) return; // not from a tab (extension, prefetch, etc.)

    const key = details.documentId || `${details.tabId}:${details.frameId}`;
    if (prompted.has(key)) return;
    if (prompted.size > 200) prompted.clear();
    prompted.add(key);

    chrome.scripting
      .executeScript({
        target: { tabId: details.tabId, frameIds: [0] },
        func: showToast,
        args: [details.url],
      })
      .catch(() => {}); // restricted pages (chrome://, Web Store) cannot be scripted
  },
  { urls: ["*://*/*.m3u8*"], types: ["xmlhttprequest", "media", "other"] }
);

// Open requests come only from the injected toast (pages can't message this extension).
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || typeof msg?.open !== "string") return;
  if (!/^https?:\/\//i.test(msg.open)) return reply({ ok: false, error: "Not an http(s) URL" });
  chrome.runtime.sendNativeMessage(HOST, { url: msg.open }, (res) => {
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
function showToast(streamUrl) {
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
      chrome.runtime.sendMessage({ open: streamUrl }, (res) => done(chrome.runtime.lastError ? reloaded : res));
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
