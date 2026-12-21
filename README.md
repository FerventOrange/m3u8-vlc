# M3U8 to VLC

A small Chrome extension. When a tab loads an `.m3u8` (HLS) stream, a small toast appears in the top-right corner of the page asking **Open in VLC?**. Click **Open** and VLC plays the stream as a network stream.

## How it stays light

- No content scripts and no persistent background page. Chrome filters requests itself and only wakes the service worker when one matches.
- **Always on, nearly free:** requests whose URL path ends in `.m3u8` (any case).
- **Only for 30 seconds after a page loads:** that tab's data requests (`xmlhttprequest`/`media`) are checked for an HLS content type, which catches streams served from URLs without `.m3u8`. The check is removed when the 30 seconds end or a stream is found, so long-running tabs cost nothing. A frame loading inside the page (such as a video player) starts a new window only if none is running, and at most 2 times per page load, so pages that keep reloading ad frames can't keep it on.
- The toast is injected only into tabs where a stream was found, and only once per page. Moving to a new page inside the same site without a reload (for example a `#S3-E4` episode link) counts as a new page. It hides itself after 20 seconds, but waits while you hover over it or it has focus.

## Install

1. **Register the VLC helper** (once, no admin needed). VLC must be installed.
   ```powershell
   powershell -ExecutionPolicy Bypass -File helper\install.ps1
   ```
   This registers `helper\com.m3u8vlc.launcher.json` as a Chrome native messaging host under `HKCU\Software\Google\Chrome\NativeMessagingHosts`. Run it again if you move this folder. It also removes the `vlc://` handler from version 1.0 if present.
2. **Load the extension:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the `extension` folder. If you loaded version 1.0, remove it and load it again: the extension now has a fixed ID (`geacfafnabkcgdpfdfbchpmgidgpkngn`) that the helper trusts.

To remove the helper: `powershell -ExecutionPolicy Bypass -File helper\install.ps1 -Uninstall`

## How it works

- `extension/background.js` listens with `webRequest.onBeforeRequest` filtered to `*://*/*.m3u8*`. For 30 seconds after a page or frame commit (`webNavigation.onCommitted`), it also adds a per-tab `webRequest.onHeadersReceived` listener that checks `Content-Type` for HLS types. On the first match in a page, it injects the toast.
- Some players (P2P engines, offline caches) fetch the playlist from the site's service worker, so Chrome ties the request to no tab. Those are matched to the active tab of the requesting site with `tabs.query`, or to the tab holding an iframe from that site (players embedded from another domain). Each stream's folder is remembered with its tab until that tab closes or loads a new page, so live playlist refreshes and quality variants cost no lookup.
- **Open** sends the stream URL, plus the origin of the frame that requested it, to the native host (`helper\vlc-host.ps1`) with `chrome.runtime.sendNativeMessage`. Only this extension's ID can start the host, and web pages can't message the extension. The host accepts only `http`/`https` URLs and starts `vlc.exe "<url>" ":http-referrer=<origin>/"`. Many stream servers refuse requests without that Referer. There's no URL length limit and no "open external app" prompt.
- If the helper isn't installed or VLC fails to start, the toast shows the error and a **Retry** button.

## Limits

- Chrome only. Edge and other Chromium browsers read native hosts from their own registry keys, which `install.ps1` doesn't write.
- A stream whose URL has no `.m3u8` is only caught in the first 30 seconds after the page (or a frame) loads. If its player starts later, reload the page and press play sooner.
- Service-worker requests don't say which tab they're for. A new stream goes to the active tab of that site; its quality variants and live refreshes stay with that tab. If two tabs of the same site play the same stream folder, only the first gets a toast.
- VLC gets the requesting site as `Referer`, but not your cookies or the `Origin` header, so streams that need those can still fail.

## Test

```powershell
powershell -ExecutionPolicy Bypass -File helper\test-host.ps1
```
