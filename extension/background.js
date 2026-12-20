// The URL filter is applied inside the browser, so this worker only wakes
// for requests whose URL contains ".m3u8". It holds no other listeners.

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

// Runs in the page's isolated world. Must be self-contained.
function showToast(streamUrl) {
  if (window.__m3u8vlcShown) return; // once per page load
  window.__m3u8vlcShown = true;

  // Custom tag + !important so page CSS can't hide or move the toast.
  const host = document.createElement("m3u8-vlc-toast");
  host.setAttribute(
    "style",
    "all:initial!important;display:block!important;position:fixed!important;" +
      "right:16px!important;bottom:16px!important;z-index:2147483647!important"
  );
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      .t{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:8px;
        background:#222;color:#fff;font:13px/1.2 system-ui,sans-serif;
        box-shadow:0 2px 10px rgba(0,0,0,.4)}
      button{font:inherit;border:0;border-radius:5px;cursor:pointer;padding:4px 10px}
      .o{background:#f80;color:#000}
      .x{background:transparent;color:#aaa;padding:4px 6px}
      button:focus-visible{outline:2px solid #fff;outline-offset:1px}
    </style>
    <div class="t" role="status" aria-label="Stream detected">
      <span class="m">Open in VLC?</span>
      <button class="o" type="button">Open</button>
      <button class="x" type="button" aria-label="Dismiss">&#x2715;</button>
    </div>`;

  root.querySelector(".t").title = streamUrl;
  const close = () => host.remove();
  root.querySelector(".o").addEventListener("click", (e) => {
    const link = "vlc://play/?" + encodeURIComponent(streamUrl);
    if (link.length > 2000) {
      // Chrome silently drops external-protocol links over 2048 chars.
      root.querySelector(".m").textContent = "Stream URL too long for VLC link";
      root.querySelector(".x").focus(); // keep focus in the toast so focusout still resumes the timer
      e.currentTarget.remove();
      return;
    }
    const a = document.createElement("a");
    a.href = link;
    a.click();
    close();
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
