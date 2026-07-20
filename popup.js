// popup.js — Cloak

let state   = { active: false, currentProxy: null, connectedAt: null, lastUsedProxy: null };
let proxies = [];
let stats   = { requests: 0 };
let timerInterval = null;

document.addEventListener('DOMContentLoaded', async () => {
  await applyUserSettings();
  setupTabs();
  setupForm();
  setupButtons();
  await refresh();
});

// ─── Settings ───
async function applyUserSettings() {
  const r = await chrome.storage.local.get('user_settings');
  const s = r.user_settings || { theme: 'dark', accent: 'indigo' };
  const theme = s.theme === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : (s.theme || 'dark');
  document.body.dataset.theme  = theme;
  document.body.dataset.accent = s.accent || 'indigo';
}

// ─── Data ───
async function refresh() {
  const res = await msg({ type: 'GET_STATE' });
  if (!res?.success) return;
  state   = res.state;
  proxies = res.proxies;
  stats   = res.stats || { requests: 0 };
  renderAll();
}

function renderAll() {
  renderHome();
  renderProxyList();
}

// ─── HOME ───
function renderHome() {
  const card = document.getElementById('hero-card');
  const dot  = document.querySelector('.hero-dot');

  if (state.active && state.currentProxy) {
    card.className = 'hero-card state-on';
    document.getElementById('hero-label').textContent = 'PROTECTED';
    document.getElementById('hero-disconnect').classList.remove('hidden');
    document.getElementById('hero-connected').classList.remove('hidden');
    document.getElementById('hero-disconnected').classList.add('hidden');

    // Proxy name
    const p = state.currentProxy;
    document.getElementById('hero-proxy-name').textContent =
      (p.name && p.name.trim()) ? p.name.trim() : `${p.host}:${p.port}`;

    // IP — fetch async, show dash if proxy is down
    document.getElementById('hero-ip').textContent = '…';
    msg({ type: 'GET_IP' }, 5000).then(r => {
      document.getElementById('hero-ip').textContent = r?.success ? r.ip : '—';
    });

    // Timer
    startTimer(state.connectedAt);

    // Quick connect — hide when already connected
    document.getElementById('quick-connect').classList.add('hidden');
  } else {
    card.className = 'hero-card state-off';
    document.getElementById('hero-label').textContent = 'DIRECT';
    document.getElementById('hero-disconnect').classList.add('hidden');
    document.getElementById('hero-connected').classList.add('hidden');
    document.getElementById('hero-disconnected').classList.remove('hidden');
    stopTimer();

    // Quick connect — only show if proxy still exists in saved list
    const qc = document.getElementById('quick-connect');
    const last = state.lastUsedProxy;
    const lastStillExists = last && proxies.some(p => p.id === last.id);
    if (lastStillExists) {
      document.getElementById('qc-name').textContent = last.name || 'Last used proxy';
      document.getElementById('qc-addr').textContent = `${last.type?.toUpperCase() || 'HTTP'} · ${last.host}:${last.port}`;
      qc.classList.remove('hidden');
    } else {
      qc.classList.add('hidden');
    }
  }

  // Stats
  document.getElementById('stat-requests').textContent = stats.requests > 999
    ? (stats.requests / 1000).toFixed(1) + 'k' : String(stats.requests);
  document.getElementById('stat-proxies').textContent  = String(proxies.length);
  document.getElementById('stat-proto').textContent    =
    state.active ? (state.currentProxy?.type?.toUpperCase() || '—') : '—';

  const elapsed = state.connectedAt ? Math.floor((Date.now() - state.connectedAt) / 1000) : 0;
  document.getElementById('stat-time').textContent = elapsed > 0 ? formatDuration(elapsed) : '—';
}

// ─── Timer ───
function startTimer(connectedAt) {
  stopTimer();
  if (!connectedAt) return;
  function tick() {
    const elapsed = Math.floor((Date.now() - connectedAt) / 1000);
    document.getElementById('session-timer').textContent = formatTimer(elapsed);
    document.getElementById('stat-time').textContent = formatDuration(elapsed);
  }
  tick();
  timerInterval = setInterval(tick, 1000);
}
function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  const el = document.getElementById('session-timer');
  if (el) el.textContent = '00:00:00';
}
function formatTimer(secs) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}
function formatDuration(secs) {
  if (secs < 60) return secs + 's';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
function pad(n) { return String(n).padStart(2, '0'); }

// ─── Proxy list ───
function renderProxyList() {
  const list    = document.getElementById('proxy-list');
  const empty   = document.getElementById('empty-state');
  const actCtrl = document.getElementById('active-controls');

  list.innerHTML = '';
  if (!proxies.length) {
    empty.classList.remove('hidden');
    actCtrl.classList.add('hidden');
    return;
  }
  empty.classList.add('hidden');
  proxies.forEach(p => list.appendChild(buildItem(p)));
  if (state.active) actCtrl.classList.remove('hidden');
  else actCtrl.classList.add('hidden');
}

function buildItem(proxy) {
  const isActive = state.active && state.currentProxy?.id === proxy.id;
  const el = document.createElement('div');
  el.className = 'proxy-item' + (isActive ? ' is-active' : '');

  const badge = document.createElement('span');
  badge.className = 'proxy-badge';
  badge.textContent = proxy.type?.toUpperCase() || 'HTTP';

  const info = document.createElement('div');
  info.className = 'proxy-info';
  const name = document.createElement('div');
  name.className = 'proxy-name';
  name.textContent = proxy.name || 'Unnamed';
  const host = document.createElement('div');
  host.className = 'proxy-host';
  host.textContent = `${proxy.host}:${proxy.port}` + (proxy.username ? ' 🔒' : '');
  info.appendChild(name);
  info.appendChild(host);

  if (proxy.tags?.length) {
    const tagsEl = document.createElement('div');
    tagsEl.className = 'proxy-tags';
    proxy.tags.slice(0, 3).forEach(t => {
      const tag = document.createElement('span');
      tag.className = 'proxy-tag';
      tag.textContent = t;
      tagsEl.appendChild(tag);
    });
    info.appendChild(tagsEl);
  }

  const connectBtn = document.createElement('button');
  connectBtn.className = 'connect-btn' + (isActive ? ' active' : '');
  connectBtn.innerHTML = isActive
    ? `<svg width="7" height="7" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="currentColor"/></svg> Active`
    : `<svg width="7" height="7" viewBox="0 0 8 8"><polygon points="1,1 7,4 1,7" fill="currentColor"/></svg> Use`;
  if (!isActive) connectBtn.onclick = e => { e.stopPropagation(); doConnect(proxy); };

  const actions = document.createElement('div');
  actions.className = 'item-actions';

  const editBtn = document.createElement('button');
  editBtn.className = 'icon-btn';
  editBtn.title = 'Edit';
  editBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  editBtn.onclick = e => { e.stopPropagation(); openEdit(proxy); };

  const dupBtn = document.createElement('button');
  dupBtn.className = 'icon-btn';
  dupBtn.title = 'Duplicate';
  dupBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none"><rect x="9" y="9" width="13" height="13" rx="2" stroke="currentColor" stroke-width="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" stroke="currentColor" stroke-width="2"/></svg>`;
  dupBtn.onclick = async e => {
    e.stopPropagation();
    await msg({ type: 'SAVE_PROXY', proxy: { ...proxy, id: null, name: (proxy.name || 'Proxy') + ' Copy' } });
    await refresh();
  };

  const delBtn = document.createElement('button');
  delBtn.className = 'icon-btn del';
  delBtn.title = 'Delete';
  delBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none"><polyline points="3 6 5 6 21 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  delBtn.onclick = async e => {
    e.stopPropagation();
    if (confirm(`Delete "${proxy.name || proxy.host}"?`)) {
      await msg({ type: 'DELETE_PROXY', id: proxy.id });
      await refresh();
    }
  };

  actions.appendChild(editBtn);
  actions.appendChild(dupBtn);
  actions.appendChild(delBtn);
  el.appendChild(badge);
  el.appendChild(info);
  el.appendChild(connectBtn);
  el.appendChild(actions);
  return el;
}

// ─── Connect / Disconnect ───
async function doConnect(proxy) {
  showOverlay('Connecting...');
  try {
    const res = await msg({ type: 'CONNECT_PROXY', proxy }, 10000);
    hideOverlay();
    if (res?.success) {
      await refresh();
      switchTab('home');
    } else {
      showConnectError(res?.error || 'Connection failed');
    }
  } catch (e) {
    hideOverlay();
    showConnectError(e.message || 'Unexpected error');
  }
}

function showConnectError(msg) {
  const bar = document.getElementById('status-bar') || document.getElementById('hero-card');
  const text = document.getElementById('status-text') || document.getElementById('hero-label');
  if (text) { text.textContent = '⚠ ' + msg; text.style.color = 'var(--danger)'; }
  setTimeout(() => { if (text) text.style.color = ''; refresh(); }, 3000);
}

// ─── Form ───
function setupForm() {
  document.getElementById('proxy-form').addEventListener('submit', async e => {
    e.preventDefault();
    await saveProxy();
  });
  document.getElementById('btn-test').addEventListener('click', runTest);
  document.getElementById('btn-detect').addEventListener('click', runDetect);
  document.getElementById('btn-cancel').addEventListener('click', () => { resetForm(); switchTab('home'); });
  document.getElementById('btn-eye').addEventListener('click', () => {
    const inp = document.getElementById('proxy-pass');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });
  document.getElementById('empty-add-btn').addEventListener('click', () => { resetForm(); switchTab('add'); });
}

function openEdit(proxy) {
  document.getElementById('proxy-id').value   = proxy.id || '';
  document.getElementById('proxy-name').value = proxy.name || '';
  document.getElementById('proxy-type').value = proxy.type || 'http';
  document.getElementById('proxy-host').value = proxy.host || '';
  document.getElementById('proxy-port').value = proxy.port || '';
  document.getElementById('proxy-user').value = proxy.username || '';
  document.getElementById('proxy-pass').value = proxy.password || '';
  document.getElementById('proxy-tags').value = (proxy.tags || []).join(', ');
  document.getElementById('tab-add-label').textContent = '✎ Edit';
  hideTestResult();
  switchTab('add');
}

function resetForm() {
  document.getElementById('proxy-id').value = '';
  document.getElementById('proxy-form').reset();
  document.getElementById('tab-add-label').textContent = '+ Add';
  hideTestResult();
}

function getFormProxy() {
  const tags = document.getElementById('proxy-tags').value
    .split(',').map(t => t.trim()).filter(Boolean);
  return {
    id:       document.getElementById('proxy-id').value || null,
    name:     document.getElementById('proxy-name').value.trim(),
    type:     document.getElementById('proxy-type').value,
    host:     document.getElementById('proxy-host').value.trim(),
    port:     document.getElementById('proxy-port').value.trim(),
    username: document.getElementById('proxy-user').value.trim(),
    password: document.getElementById('proxy-pass').value,
    tags
  };
}

async function saveProxy() {
  const proxy = getFormProxy();
  if (!proxy.host || !proxy.port) return;
  await msg({ type: 'SAVE_PROXY', proxy });
  resetForm();
  await refresh();
  switchTab('proxies');
}

async function runDetect() {
  const host = document.getElementById('proxy-host').value.trim();
  const port = document.getElementById('proxy-port').value.trim();
  if (!host || !port) { showTestResult('err', 'Enter host and port first.'); return; }

  const btn = document.getElementById('btn-detect');
  btn.classList.add('detecting');
  btn.disabled = true;
  showTestResult('loading', 'Detecting protocol (testing HTTP, SOCKS5, HTTPS)…');

  const username = document.getElementById('proxy-user').value.trim();
  const password = document.getElementById('proxy-pass').value;

  const res = await msg({ type: 'DETECT_PROTOCOL', host, port, username, password });

  btn.classList.remove('detecting');
  btn.disabled = false;

  if (res?.success) {
    document.getElementById('proxy-type').value = res.type;
    showTestResult('ok', `✓ Detected: ${res.type.toUpperCase()} — IP: ${res.ip}`);
  } else {
    showTestResult('err', '✗ ' + (res?.error || 'Detection failed'));
  }
}

async function runTest() {
  const proxy = getFormProxy();
  if (!proxy.host || !proxy.port) { showTestResult('err', 'Enter host and port first.'); return; }
  showTestResult('loading', 'Testing…');
  const res = await msg({ type: 'TEST_PROXY', proxy });
  if (res?.success) showTestResult('ok', `✓ Connected — your IP: ${res.ip}`);
  else showTestResult('err', '✗ ' + (res?.error || 'Failed'));
}

function showTestResult(type, text) {
  const el = document.getElementById('test-result');
  el.className = 'test-result ' + type;
  el.textContent = text;
  el.classList.remove('hidden');
}
function hideTestResult() { document.getElementById('test-result').classList.add('hidden'); }

// ─── Buttons ───
function setupButtons() {
  document.getElementById('fab-add').addEventListener('click', () => { resetForm(); switchTab('add'); });

  document.getElementById('hero-disconnect').addEventListener('click', async () => {
    showOverlay('Disconnecting…');
    await msg({ type: 'DISCONNECT' });
    hideOverlay();
    await refresh();
  });

  document.getElementById('btn-disconnect-list').addEventListener('click', async () => {
    showOverlay('Disconnecting…');
    await msg({ type: 'DISCONNECT' });
    hideOverlay();
    await refresh();
  });

  document.getElementById('btn-settings').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('options.html#general') });
  });

  document.getElementById('btn-quick-connect').addEventListener('click', async () => {
    const last = state.lastUsedProxy;
    if (last) await doConnect(last);
  });

  document.getElementById('btn-copy-ip').addEventListener('click', async () => {
    const ip = document.getElementById('hero-ip').textContent;
    if (!ip || ip === '…' || ip === '—') return;
    try {
      await navigator.clipboard.writeText(ip);
      const btn = document.getElementById('btn-copy-ip');
      btn.classList.add('copied');
      setTimeout(() => btn.classList.remove('copied'), 1500);
    } catch {}
  });
}

// ─── Tabs ───
function setupTabs() {
  document.querySelectorAll('.tab').forEach(t => {
    t.addEventListener('click', () => switchTab(t.dataset.tab));
  });
}
function switchTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.toggle('active', c.id === 'tab-' + name));
  if (name === 'home') refresh();
}

// ─── Overlay ───
function showOverlay(text) {
  document.getElementById('overlay-text').textContent = text;
  document.getElementById('overlay').classList.remove('hidden');
}
function hideOverlay() { document.getElementById('overlay').classList.add('hidden'); }

// ─── Messaging — with timeout so the overlay never hangs forever ───
function msg(m, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve({ success: false, error: 'Service worker timed out. Try reloading the extension.' });
    }, timeoutMs);

    chrome.runtime.sendMessage(m, (response) => {
      clearTimeout(timer);
      if (chrome.runtime.lastError) {
        // SW was asleep — wake it and retry once
        console.warn('SW error, retrying:', chrome.runtime.lastError.message);
        setTimeout(() => {
          chrome.runtime.sendMessage(m, (response2) => {
            clearTimeout(timer);
            resolve(response2 || { success: false, error: chrome.runtime.lastError?.message || 'No response' });
          });
        }, 500);
        return;
      }
      resolve(response || { success: false, error: 'No response from background' });
    });
  });
}
