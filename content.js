// content.js — bridge between extension storage and page context
// Reads anti-detect settings, injects inject.js with config before page loads

(async function () {
  // Only run when proxy is active
  const { proxy_state, user_settings, antidetect_settings } = await chrome.storage.local.get([
    'proxy_state', 'user_settings', 'antidetect_settings'
  ]);

  if (!proxy_state?.active) return;

  const ad = antidetect_settings || {
    webrtc: true,
    canvas: true,
    webgl: true,
    navigator: true,
    audio: true,
    timezone: ''
  };

  // Build config to pass to inject.js
  const cfg = {
    webrtc:    ad.webrtc !== false,
    canvas:    ad.canvas !== false,
    webgl:     ad.webgl  !== false,
    navigator: ad.navigator !== false,
    audio:     ad.audio  !== false,
    timezone:  ad.timezone || ''
  };

  // Inject the script into page context with config embedded
  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('inject.js');
  script.dataset.cloak = JSON.stringify(cfg);
  script.setAttribute('data-cloak', JSON.stringify(cfg));

  // Must be added to <html> before <head> and <body> exist
  const target = document.documentElement || document.head || document.body;
  target.insertBefore(script, target.firstChild);

  // Clean up after execution
  script.addEventListener('load', () => script.remove(), { once: true });
})();
