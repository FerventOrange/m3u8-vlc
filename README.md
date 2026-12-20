# M3U8 to VLC

A small Chrome extension. When a tab loads an `.m3u8` (HLS) stream, a small toast appears in the top-right corner of the page asking **Open in VLC?**. Click **Open** and VLC plays the stream as a network stream.

## How it stays light

- It has no content scripts and no persistent background page. The service worker only wakes when Chrome sees a request whose URL contains `.m3u8`, or when you click **Open**. Chrome filters requests itself.
- The toast is injected only into tabs where a stream was found, and only once per page load. It hides itself after 20 seconds, but waits while you hover over it or it has focus.

## Install

1. **Register the VLC helper** (once, no admin needed). VLC must be installed.
   ```powershell
   powershell -ExecutionPolicy Bypass -File helper\install.ps1
   ```
   This registers `helper\com.m3u8vlc.launcher.json` as a Chrome native messaging host under `HKCU\Software\Google\Chrome\NativeMessagingHosts`. Run it again if you move this folder. It also removes the `vlc://` handler from version 1.0 if present.
2. **Load the extension:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the `extension` folder. If you loaded version 1.0, remove it and load it again: the extension now has a fixed ID (`geacfafnabkcgdpfdfbchpmgidgpkngn`) that the helper trusts.

To remove the helper: `powershell -ExecutionPolicy Bypass -File helper\install.ps1 -Uninstall`

## How it works

- `extension/background.js` listens with `webRequest.onBeforeRequest` filtered to `*://*/*.m3u8*`. On the first match in a page, it injects the toast.
- **Open** sends the stream URL to the native host (`helper\vlc-host.ps1`) with `chrome.runtime.sendNativeMessage`. Only this extension's ID can start the host, and web pages can't message the extension. The host accepts only `http`/`https` URLs and starts `vlc.exe "<url>"`. There's no URL length limit and no "open external app" prompt.
- If the helper isn't installed or VLC fails to start, the toast shows the error and a **Retry** button.

## Limits

- Chrome only. Edge and other Chromium browsers read native hosts from their own registry keys, which `install.ps1` doesn't write.
- It only detects streams whose URL contains `.m3u8`. Streams served from URLs without that extension are not seen.
- Some sites check the `Referer` header or cookies. VLC doesn't send the browser's, so those streams can fail to play in VLC.

## Test

```powershell
powershell -ExecutionPolicy Bypass -File helper\test-host.ps1
```
