// inject.js — runs in PAGE context (not extension context)
// Injected before any page scripts so overrides happen first.
// Settings are passed via the script's dataset attribute.

(function () {
  const cfg = (() => {
    try {
      const el = document.currentScript || document.querySelector('script[data-cloak]');
      return JSON.parse(el?.dataset?.cloak || '{}');
    } catch { return {}; }
  })();

  // ── 1. WebRTC IP Leak Prevention ──────────────────────────────────────────
  // This is the #1 way proxies get exposed. WebRTC STUN requests bypass the
  // proxy and reveal the real IP. We override RTCPeerConnection to block it.
  if (cfg.webrtc !== false) {
    const noop = function () {};
    const FakeRTC = function (config) {
      // Allow WebRTC to work but strip any ICE servers that would reveal real IP
      const safeConfig = config ? {
        ...config,
        iceServers: [],           // remove STUN/TURN servers
        iceTransportPolicy: 'relay' // relay only — no host/srflx candidates
      } : { iceServers: [], iceTransportPolicy: 'relay' };

      const pc = new _OrigRTC(safeConfig);

      // Intercept createOffer/createAnswer to filter ICE candidates
      const origCreateOffer = pc.createOffer.bind(pc);
      const origCreateAnswer = pc.createAnswer.bind(pc);

      pc.createOffer = function (opts) {
        return origCreateOffer(opts).then(offer => {
          offer.sdp = filterSDP(offer.sdp);
          return offer;
        });
      };
      pc.createAnswer = function (opts) {
        return origCreateAnswer(opts).then(answer => {
          answer.sdp = filterSDP(answer.sdp);
          return answer;
        });
      };

      return pc;
    };

    function filterSDP(sdp) {
      if (!sdp) return sdp;
      // Remove host and srflx candidates (real IP leakers), keep only relay
      return sdp.split('\n')
        .filter(line => {
          if (!line.includes('a=candidate:')) return true;
          return line.includes('relay');
        })
        .join('\n');
    }

    if (typeof RTCPeerConnection !== 'undefined') {
      const _OrigRTC = RTCPeerConnection;
      FakeRTC.prototype = RTCPeerConnection.prototype;
      Object.defineProperty(FakeRTC, 'prototype', { value: RTCPeerConnection.prototype });

      // Copy static methods
      Object.getOwnPropertyNames(RTCPeerConnection).forEach(key => {
        try { FakeRTC[key] = RTCPeerConnection[key]; } catch {}
      });

      window.RTCPeerConnection = FakeRTC;
      if (window.webkitRTCPeerConnection) window.webkitRTCPeerConnection = FakeRTC;
      if (window.mozRTCPeerConnection) window.mozRTCPeerConnection = FakeRTC;
    }
  }

  // ── 2. Canvas Fingerprint Noise ───────────────────────────────────────────
  // Adds imperceptible ±1 noise to canvas pixel data so each site gets a
  // slightly different fingerprint. Visually identical, mathematically unique.
  if (cfg.canvas !== false) {
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    const origToBlob    = HTMLCanvasElement.prototype.toBlob;
    const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;

    const noisePixel = () => (Math.random() > 0.5 ? 1 : -1);

    function addNoise(canvas) {
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const w = canvas.width, h = canvas.height;
        if (!w || !h || w * h > 1000000) return; // skip huge canvases
        const imageData = ctx.getImageData(0, 0, w, h);
        const d = imageData.data;
        // Modify only a few random pixels — imperceptible but measurable
        for (let i = 0; i < 8; i++) {
          const idx = Math.floor(Math.random() * (d.length / 4)) * 4;
          d[idx]   = Math.max(0, Math.min(255, d[idx]   + noisePixel()));
          d[idx+1] = Math.max(0, Math.min(255, d[idx+1] + noisePixel()));
          d[idx+2] = Math.max(0, Math.min(255, d[idx+2] + noisePixel()));
        }
        ctx.putImageData(imageData, 0, 0);
      } catch {}
    }

    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      addNoise(this);
      return origToDataURL.apply(this, args);
    };

    HTMLCanvasElement.prototype.toBlob = function (cb, ...args) {
      addNoise(this);
      return origToBlob.call(this, cb, ...args);
    };
  }

  // ── 3. WebGL Fingerprint Masking ──────────────────────────────────────────
  // Masks GPU vendor/renderer strings — the most identifying WebGL values.
  if (cfg.webgl !== false) {
    const maskWebGL = (ctx) => {
      if (!ctx) return;
      const origGetParameter = ctx.getParameter.bind(ctx);
      const origGetExtension = ctx.getExtension.bind(ctx);

      ctx.getParameter = function (param) {
        const UNMASKED_VENDOR   = 0x9245;
        const UNMASKED_RENDERER = 0x9246;
        if (param === UNMASKED_VENDOR)   return 'Intel Inc.';
        if (param === UNMASKED_RENDERER) return 'Intel Iris OpenGL Engine';
        return origGetParameter(param);
      };

      // Block WEBGL_debug_renderer_info extension
      ctx.getExtension = function (name) {
        if (name === 'WEBGL_debug_renderer_info') return null;
        return origGetExtension(name);
      };
    };

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      const ctx = origGetContext.apply(this, [type, ...args]);
      if (ctx && (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')) {
        maskWebGL(ctx);
      }
      return ctx;
    };
  }

  // ── 4. Navigator Hardening ────────────────────────────────────────────────
  // Normalizes navigator properties that vary between real users and proxies.
  if (cfg.navigator !== false) {
    // Conceal that automation/extension is involved
    try {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => undefined, configurable: true
      });
    } catch {}

    // Normalize plugin count (0 plugins is an automation tell)
    if (navigator.plugins.length === 0) {
      try {
        Object.defineProperty(navigator, 'plugins', {
          get: () => ({ length: 3, item: () => null, namedItem: () => null }),
          configurable: true
        });
      } catch {}
    }
  }

  // ── 5. Audio Fingerprint Noise ────────────────────────────────────────────
  // AudioContext fingerprinting reads oscillator output. Add tiny noise.
  if (cfg.audio !== false) {
    try {
      const origGetChannelData = AudioBuffer.prototype.getChannelData;
      AudioBuffer.prototype.getChannelData = function (...args) {
        const data = origGetChannelData.apply(this, args);
        // Add imperceptible noise to 1% of samples
        for (let i = 0; i < data.length; i += 100) {
          data[i] += (Math.random() * 0.0001) - 0.00005;
        }
        return data;
      };
    } catch {}
  }

  // ── 6. Timezone Spoofing ──────────────────────────────────────────────────
  if (cfg.timezone) {
    try {
      const tz = cfg.timezone;
      const origDateTimeFormat = Intl.DateTimeFormat;
      window.Intl.DateTimeFormat = function (locale, options = {}) {
        options.timeZone = options.timeZone || tz;
        return new origDateTimeFormat(locale, options);
      };
      Object.setPrototypeOf(window.Intl.DateTimeFormat, origDateTimeFormat);
      window.Intl.DateTimeFormat.prototype = origDateTimeFormat.prototype;
    } catch {}
  }

})();
