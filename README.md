# M3U8 to VLC

A small Chrome extension. When a tab loads an `.m3u8` (HLS) stream, a small toast appears in the corner of the page asking **Open in VLC?**. Click **Open** and VLC plays the stream as a network stream.

## How it stays light

- It has no content scripts and no persistent background page. The service worker only wakes when Chrome sees a request whose URL contains `.m3u8`. Chrome filters requests itself.
- The toast is injected only into tabs where a stream was found, and only once per page load. It hides itself after 20 seconds, but waits while you hover over it or it has focus.

## Install

1. **Register the `vlc://` link handler** (once, no admin needed). VLC must be installed.
   ```powershell
   powershell -ExecutionPolicy Bypass -File helper\install.ps1
   ```
   This writes `HKCU\Software\Classes\vlc` and points it at `helper\vlc-launch.ps1`. Run it again if you move this folder or reinstall VLC.
2. **Load the extension:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the `extension` folder.
3. The first time you click **Open** on a site, Chrome asks whether to open the link with an external app. **Always allow** applies only to that site, so you'll be asked once per site. A site you allow can open `vlc://` links by itself without asking. The launcher still only passes VLC a single http(s) URL.

To remove the handler: `powershell -ExecutionPolicy Bypass -File helper\install.ps1 -Uninstall`

## How it works

- `extension/background.js` listens with `webRequest.onBeforeRequest` filtered to `*://*/*.m3u8*`. On the first match in a page, it injects the toast.
- **Open** follows `vlc://play/?<url-encoded stream URL>`. Windows runs `vlc-launch.ps1` through `conhost --headless`, so no window flashes. The script decodes the URL, accepts only `http`/`https`, and starts `vlc.exe "<url>"`.

## Limits

- Chrome won't launch an external-app link longer than about 2,000 characters. For very long signed stream URLs, the toast says the URL is too long instead of opening VLC.
- It only detects streams whose URL contains `.m3u8`. Streams served from URLs without that extension are not seen.
- Some sites check the `Referer` header or cookies. VLC doesn't send the browser's, so those streams can fail to play in VLC.

## Test

```powershell
powershell -ExecutionPolicy Bypass -File helper\test-launch.ps1
```
