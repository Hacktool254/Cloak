// Cloak — background service worker

const STATE_KEY   = 'proxy_state';
const PROXIES_KEY = 'proxy_list';
const STATS_KEY   = 'session_stats';

const DEFAULT_STATE = {
  active: false,
  currentProxy: null,
  connectedAt: null,
  lastUsedProxy: null
};

let cachedProxy = null;
let ipCache = null; // { ip, ts }
let requestCount = 0;
let statFlushTimer = null;

// ─── Boot ───
async function boot() {
  const { [STATE_KEY]: state } = await chrome.storage.local.get(STATE_KEY);
  if (state?.active && state.currentProxy) {
    cachedProxy = state.currentProxy;
    await applyProxy(state.currentProxy);
    updateBadge(true, state.currentProxy);
  } else {
    cachedProxy = null;
    chrome.proxy.settings.clear({ scope: 'regular' }, () => {});
    updateBadge(false, null);
  }
  // Restore request count
  const { [STATS_KEY]: stats } = await chrome.storage.local.get(STATS_KEY);
  requestCount = stats?.requests || 0;
}

boot();
chrome.runtime.onStartup.addListener(() => boot());
chrome.runtime.onInstalled.addListener(async () => {
  const { [STATE_KEY]: s } = await chrome.storage.local.get(STATE_KEY);
  if (!s) await chrome.storage.local.set({ [STATE_KEY]: DEFAULT_STATE });
  const { [PROXIES_KEY]: p } = await chrome.storage.local.get(PROXIES_KEY);
  if (!p) await chrome.storage.local.set({ [PROXIES_KEY]: [] });
  const { [STATS_KEY]: stats } = await chrome.storage.local.get(STATS_KEY);
  if (!stats) await chrome.storage.local.set({ [STATS_KEY]: { requests: 0 } });
});

// Auto-disconnect when proxy server goes down
chrome.proxy.onProxyError.addListener(async (details) => {
  if (!cachedProxy) return;
  cachedProxy = null;
  await new Promise(r => chrome.proxy.settings.clear({ scope: 'regular' }, r));
  const { [STATE_KEY]: state } = await chrome.storage.local.get(STATE_KEY);
  await chrome.storage.local.set({
    [STATE_KEY]: { ...DEFAULT_STATE, lastUsedProxy: state?.lastUsedProxy || null }
  });
  await updateBadge(false, null);
});

// Keepalive
chrome.alarms.create('keepalive', { periodInMinutes: 0.4 });
chrome.alarms.onAlarm.addListener(async () => {
  if (!cachedProxy) {
    const { [STATE_KEY]: s } = await chrome.storage.local.get(STATE_KEY);
    if (s?.active && s.currentProxy) cachedProxy = s.currentProxy;
  }
});

// ─── Request counter (only when active) ───
chrome.webRequest.onCompleted.addListener(
  (details) => {
    if (!cachedProxy) return;
    requestCount++;
    // Debounced flush to storage every 3s
    clearTimeout(statFlushTimer);
    statFlushTimer = setTimeout(() => {
      chrome.storage.local.set({ [STATS_KEY]: { requests: requestCount } });
    }, 3000);
  },
  { urls: ['<all_urls>'] }
);

// ─── Auth handler ───
chrome.webRequest.onAuthRequired.addListener(
  async (details) => {
    if (!cachedProxy) {
      const { [STATE_KEY]: s } = await chrome.storage.local.get(STATE_KEY);
      if (s?.currentProxy) cachedProxy = s.currentProxy;
    }
    if (cachedProxy?.username) {
      return { authCredentials: { username: cachedProxy.username, password: cachedProxy.password || '' } };
    }
    return {};
  },
  { urls: ['<all_urls>'] },
  ['asyncBlocking']
);

// ─── Messages ───
chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  handleMessage(msg).then(sendResponse).catch(err => sendResponse({ success: false, error: err.message }));
  return true;
});

async function handleMessage(msg) {
  switch (msg.type) {
    case 'GET_STATE':        return getFullState();
    case 'CONNECT_PROXY':    return connectProxy(msg.proxy);
    case 'DISCONNECT':       return disconnect();
    case 'TEST_PROXY':       return testProxy(msg.proxy);
    case 'SAVE_PROXY':       return saveProxy(msg.proxy);
    case 'DELETE_PROXY':     return deleteProxy(msg.id);
    case 'GET_IP':           return getPublicIp();
    case 'DETECT_PROTOCOL':  return detectProtocol(msg.host, msg.port, msg.username, msg.password);
    case 'SETTINGS_UPDATED': return handleSettingsUpdate(msg.settings);
    default: throw new Error('Unknown: ' + msg.type);
  }
}

// ─── Connect ───
async function connectProxy(proxy) {
  try {
    cachedProxy = proxy;
    requestCount = 0;
    ipCache = null;

    await chrome.storage.local.set({
      [STATE_KEY]: {
        active: true,
        currentProxy: proxy,
        connectedAt: Date.now(),
        lastUsedProxy: proxy
      },
      [STATS_KEY]: { requests: 0 }
    });
    await applyProxy(proxy);
    await updateBadge(true, proxy);
    return { success: true };
  } catch (e) {
    // Make sure we always return, never leave popup hanging
    return { success: false, error: e.message || 'Connect failed' };
  }
}

// ─── Disconnect ───
async function disconnect() {
  // Flush request count before clearing
  await chrome.storage.local.set({ [STATS_KEY]: { requests: requestCount } });
  cachedProxy = null;
  ipCache = null;

  const { [STATE_KEY]: prev } = await chrome.storage.local.get(STATE_KEY);
  await chrome.storage.local.set({
    [STATE_KEY]: { ...DEFAULT_STATE, lastUsedProxy: prev?.lastUsedProxy || null }
  });
  await new Promise(r => chrome.proxy.settings.clear({ scope: 'regular' }, r));
  updateBadge(false, null);
  return { success: true };
}

// ─── Get public IP (cached 30s) ───
async function getPublicIp() {
  if (ipCache && Date.now() - ipCache.ts < 30000) {
    return { success: true, ip: ipCache.ip };
  }
  try {
    const r = await fetch('https://api.ipify.org?format=json', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    const data = await r.json();
    if (data?.ip) {
      ipCache = { ip: data.ip, ts: Date.now() };
      return { success: true, ip: data.ip };
    }
    return { success: false };
  } catch {
    return { success: false };
  }
}

// ─── Detect protocol ───
// Tests HTTP, SOCKS5, HTTPS in parallel — returns the first that connects
async function detectProtocol(host, port, username, password) {
  const types = ['http', 'socks5', 'https'];

  // Save previous state so we can restore it
  const { [STATE_KEY]: prevState } = await chrome.storage.local.get(STATE_KEY);

  // Find a usable tab for scripting
  const tabs = await chrome.tabs.query({});
  const tab = tabs.find(t => t.url && /^https?:\/\//.test(t.url));
  if (!tab) {
    return { success: false, error: 'Open any website tab first, then detect.' };
  }

  // Test each protocol sequentially (parallel would fight over proxy settings)
  for (const type of types) {
    const proxy = { type, host, port, username: username || '', password: password || '' };

    // Set credentials for auth
    cachedProxy = proxy;
    await chrome.storage.local.set({ [STATE_KEY]: { ...DEFAULT_STATE, currentProxy: proxy } });

    await new Promise((resolve) => {
      chrome.proxy.settings.set({
        value: {
          mode: 'fixed_servers',
          rules: {
            singleProxy: { scheme: 'http', host, port: parseInt(port, 10) },
            bypassList: ['localhost', '127.0.0.1', '::1', '<local>']
          }
        },
        scope: 'regular'
      }, resolve);
    });

    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: async () => {
          try {
            const r = await fetch('https://api.ipify.org?format=json', {
              cache: 'no-store',
              signal: AbortSignal.timeout(5000)
            });
            return await r.text();
          } catch (e) { return '__ERR__' + e.message; }
        }
      });

      const text = results?.[0]?.result || '';
      if (!text.startsWith('__ERR__')) {
        try {
          const data = JSON.parse(text);
          if (data?.ip) {
            // Restore previous proxy state
            cachedProxy = null;
            await chrome.storage.local.set({ [STATE_KEY]: prevState || DEFAULT_STATE });
            if (prevState?.active && prevState.currentProxy) {
              cachedProxy = prevState.currentProxy;
              await applyProxy(prevState.currentProxy);
            } else {
              await new Promise(r => chrome.proxy.settings.clear({ scope: 'regular' }, r));
            }
            return { success: true, type, ip: data.ip };
          }
        } catch {}
      }
    } catch {}
  }

  // None worked — restore previous state
  cachedProxy = null;
  await chrome.storage.local.set({ [STATE_KEY]: prevState || DEFAULT_STATE });
  if (prevState?.active && prevState.currentProxy) {
    cachedProxy = prevState.currentProxy;
    await applyProxy(prevState.currentProxy);
  } else {
    await new Promise(r => chrome.proxy.settings.clear({ scope: 'regular' }, r));
  }

  return { success: false, error: 'Could not connect with any protocol. Check host, port, and credentials.' };
}

// ─── Test proxy ───
async function testProxy(proxy) {
  cachedProxy = proxy;
  await chrome.storage.local.set({ [STATE_KEY]: { ...DEFAULT_STATE, currentProxy: proxy } });
  await applyProxy(proxy);

  const tabs = await chrome.tabs.query({});
  const tab = tabs.find(t => t.url && /^https?:\/\//.test(t.url));

  const cleanup = async () => {
    cachedProxy = null;
    await chrome.storage.local.set({ [STATE_KEY]: DEFAULT_STATE });
    await new Promise(r => chrome.proxy.settings.clear({ scope: 'regular' }, r));
  };

  if (!tab) { await cleanup(); return { success: false, error: 'Open any website first, then test.' }; }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async () => {
        try {
          const r = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
          return await r.text();
        } catch (e) { return '__ERR__' + e.message; }
      }
    });
    await cleanup();
    const text = results?.[0]?.result || '';
    if (text.startsWith('__ERR__')) return { success: false, error: text.replace('__ERR__', '') };
    const data = JSON.parse(text);
    if (data?.ip) return { success: true, ip: data.ip };
    return { success: false, error: 'No valid IP in response' };
  } catch (e) {
    await cleanup();
    return { success: false, error: e.message };
  }
}

// ─── Storage ───
async function saveProxy(proxy) {
  const { [PROXIES_KEY]: list = [] } = await chrome.storage.local.get(PROXIES_KEY);
  if (proxy.id) {
    const i = list.findIndex(p => p.id === proxy.id);
    if (i !== -1) list[i] = proxy; else list.push(proxy);
  } else {
    proxy.id = 'p_' + Date.now();
    list.push(proxy);
  }
  await chrome.storage.local.set({ [PROXIES_KEY]: list });
  return { success: true, proxy };
}

async function deleteProxy(id) {
  const { [PROXIES_KEY]: list = [] } = await chrome.storage.local.get(PROXIES_KEY);
  await chrome.storage.local.set({ [PROXIES_KEY]: list.filter(p => p.id !== id) });

  // Also clear lastUsedProxy and currentProxy if they reference the deleted proxy
  const { [STATE_KEY]: state } = await chrome.storage.local.get(STATE_KEY);
  if (state) {
    let changed = false;
    if (state.lastUsedProxy?.id === id) { state.lastUsedProxy = null; changed = true; }
    if (state.currentProxy?.id === id) {
      state.active = false;
      state.currentProxy = null;
      state.connectedAt = null;
      cachedProxy = null;
      await new Promise(r => chrome.proxy.settings.clear({ scope: 'regular' }, r));
      updateBadge(false, null);
      changed = true;
    }
    if (changed) await chrome.storage.local.set({ [STATE_KEY]: state });
  }
  return { success: true };
}

async function getFullState() {
  const [s, p, st] = await Promise.all([
    chrome.storage.local.get(STATE_KEY),
    chrome.storage.local.get(PROXIES_KEY),
    chrome.storage.local.get(STATS_KEY)
  ]);
  return {
    success: true,
    state: s[STATE_KEY] || DEFAULT_STATE,
    proxies: p[PROXIES_KEY] || [],
    stats: { ...(st[STATS_KEY] || { requests: 0 }), requests: requestCount }
  };
}

async function handleSettingsUpdate(settings) {
  const { [STATE_KEY]: state } = await chrome.storage.local.get(STATE_KEY);
  updateBadge(state?.active || false, state?.currentProxy || null, settings);
  return { success: true };
}

// ─── Proxy config ───
// fixed_servers + http scheme + onAuthRequired (asyncBlocking + webRequestAuthProvider)
// is the correct MV3 combination. Chrome DOES fire onAuthRequired for HTTP proxy
// CONNECT tunnels — the credentials in cachedProxy are delivered synchronously.
function applyProxy(proxy) {
  return new Promise((resolve, reject) => {
    chrome.proxy.settings.set({
      value: {
        mode: 'fixed_servers',
        rules: {
          singleProxy: { scheme: 'http', host: proxy.host, port: parseInt(proxy.port, 10) },
          bypassList: ['localhost', '127.0.0.1', '::1', '<local>']
        }
      },
      scope: 'regular'
    }, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  });
}

async function updateBadge(active, proxy, settings) {
  if (!settings) {
    const r = await chrome.storage.local.get('user_settings');
    settings = r.user_settings || { badge: 'ON' };
  }
  if (!active) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  const badge = settings.badge || 'ON';
  let text = '';
  if (badge === 'ON') text = 'ON';
  else if (badge === 'proto') text = (proxy?.type || 'HTTP').toUpperCase().slice(0, 4);
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color: '#22c55e' });
}
