# Cloak

> Cloak your connection. Seamless proxy switching for Chrome with one click.

A Chrome extension (Manifest V3) for switching HTTP/SOCKS5 proxies with automatic credential injection, anti-detect fingerprint hardening, and a live session dashboard.

## Features

- [x] **One-click connect/disconnect** — connect to any saved proxy instantly from the popup
- [x] **Automatic credential injection** — no browser auth prompts; credentials are injected via `onAuthRequired`
- [x] **Home dashboard** — live session timer, proxied IP with copy button, request counter, session stats
- [x] **Quick connect** — reconnect to last used proxy in one tap
- [x] **Protocol auto-detect** — tests HTTP, SOCKS5, HTTPS automatically and picks the one that works
- [x] **Save unlimited proxies** — label, tag, duplicate, and delete proxy profiles
- [x] **Anti-detect: WebRTC leak protection** — blocks STUN requests that bypass the proxy and expose real IP
- [x] **Anti-detect: Canvas fingerprint noise** — adds imperceptible ±1px noise to canvas reads
- [x] **Anti-detect: WebGL GPU masking** — replaces real GPU vendor/renderer strings
- [x] **Anti-detect: Audio context noise** — sub-perceptible noise breaks audio fingerprinting
- [x] **Anti-detect: Navigator hardening** — hides `webdriver` flag, normalises plugin count
- [x] **Anti-detect: Timezone spoofing** — override reported timezone to match proxy location
- [x] **Dark / Light / System theme** — full theme support across popup and settings page
- [x] **6 accent colors** — Indigo, Blue, Purple, Green, Orange, Pink
- [x] **Icon badge customisation** — show ON, protocol name, or nothing
- [x] **Browser startup behaviour** — restore last proxy or stay direct
- [x] **Auto-disconnect on proxy failure** — clears proxy settings when server goes offline
- [x] **State persists across restarts** — proxy and credentials restored on browser/SW restart
- [x] **Keepalive alarm** — prevents service worker from sleeping while proxy is active
- [x] **Full options page** — General, Proxies, Anti-Detect, Security, About sections
- [x] **Reset all data** — wipe all proxies and settings cleanly

## Installation

### From source (developer mode)

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions/`
3. Enable **Developer mode** (top right toggle)
4. Click **Load unpacked**
5. Select the `Proxy-extension` folder
6. The Cloak icon will appear in your toolbar

### Keyboard shortcut

`Alt + Shift + C` — opens the popup (configurable at `chrome://extensions/shortcuts`)

## Usage

1. Click the Cloak icon in your toolbar
2. Go to **+ Add** tab and enter your proxy details
3. Click **Test** to verify the connection works
4. Click **Save**, then **Connect** from the Proxies or Home tab
5. The badge turns green with **ON** when active
6. Open **Settings** (gear icon) → **Anti-Detect** to enable fingerprint hardening

## Supported Proxy Types

| Type | Auth | Notes |
|------|------|-------|
| HTTP | Yes | Most compatible with Chrome credential injection |
| HTTPS | Yes | For proxies that require TLS to the proxy server |
| SOCKS5 | Yes | Auto-detected and routed via HTTP scheme for auth |

## Anti-Detect Protections

All protections inject into the page context at `document_start` — before any page scripts run.

| Protection | What it prevents |
|------------|-----------------|
| WebRTC leak | Real IP exposure via STUN bypass |
| Canvas noise | Canvas fingerprint tracking |
| WebGL masking | GPU-based fingerprinting |
| Audio noise | AudioContext fingerprinting |
| Navigator hardening | Automation detection via `webdriver` flag |
| Timezone spoofing | Timezone-based geolocation mismatch detection |

## Publishing to Chrome Web Store

1. Create a developer account at [chromewebstore.google.com/devconsole](https://chromewebstore.google.com/devconsole) (one-time $5 fee)
2. Zip the extension folder contents (not the folder itself)
3. Upload the zip and fill in name, description, category (Productivity), and screenshots
4. Add a privacy policy URL (required — the extension handles proxy credentials)
5. Submit for review (1–3 business days)

## License

MIT
