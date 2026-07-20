// options.js — Cloak settings page

const SETTINGS_KEY = 'user_settings';
const PROXIES_KEY  = 'proxy_list';
const STATE_KEY    = 'proxy_state';

let settings = { theme: 'dark', accent: 'indigo', badge: 'ON', startup: 'restore' };
let proxies  = [];

const AD_KEY = 'antidetect_settings';
const AD_DEFAULTS = { webrtc: true, canvas: true, webgl: true, navigator: true, audio: true, timezone: '' };

document.addEventListener('DOMContentLoaded', async () => {
  await load();
  applyTheme();
  renderSettings();
  renderProxyList();
  renderSidebarStatus();
  renderStats();
  setupNav();
  setupGeneral();
  setupProxyForm();
  setupAntiDetect();
  setupDangerZone();
});

// ─── Load ───
async function load() {
  const [s, p] = await Promise.all([
    chrome.storage.local.get(SETTINGS_KEY),
    chrome.storage.local.get(PROXIES_KEY)
  ]);
  settings = { theme: 'dark', accent: 'indigo', badge: 'ON', startup: 'restore', ...(s[SETTINGS_KEY] || {}) };
  proxies  = p[PROXIES_KEY] || [];
}

async function saveSettings() {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  applyTheme();
  chrome.runtime.sendMessage({ type: 'SETTINGS_UPDATED', settings }).catch(() => {});
}

function applyTheme() {
  const theme = settings.theme === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : settings.theme;
  document.body.dataset.theme  = theme;
  document.body.dataset.accent = settings.accent || 'indigo';
}

// ─── Sidebar status ───
async function renderSidebarStatus() {
  const { [STATE_KEY]: state } = await chrome.storage.local.get(STATE_KEY);
  const dot  = document.querySelector('.sidebar-dot');
  const text = document.getElementById('sidebar-status-text');
  if (state?.active && state.currentProxy) {
    dot.className = 'sidebar-dot on';
    const cp = state.currentProxy;
    text.textContent = (cp.name && cp.name.trim()) ? cp.name.trim() : `${cp.host}:${cp.port}`;
  } else {
    dot.className = 'sidebar-dot off';
    text.textContent = 'No proxy active';
  }
}

// ─── Stats ───
async function renderStats() {
  const [stateRes, statsRes] = await Promise.all([
    chrome.storage.local.get(STATE_KEY),
    chrome.storage.local.get('session_stats')
  ]);
  const state = stateRes[STATE_KEY] || {};
  const stats = statsRes['session_stats'] || { requests: 0 };

  const requests = stats.requests || 0;
  document.getElementById('opt-stat-requests').textContent =
    requests > 999 ? (requests / 1000).toFixed(1) + 'k' : String(requests);

  document.getElementById('opt-stat-proxies').textContent = String(proxies.length);

  document.getElementById('opt-stat-proto').textContent =
    state.active ? (state.currentProxy?.type || 'HTTP').toUpperCase() : '—';

  if (state.active && state.connectedAt) {
    const secs = Math.floor((Date.now() - state.connectedAt) / 1000);
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    document.getElementById('opt-stat-time').textContent = h > 0 ? `${h}h ${m}m` : `${m}m`;
  } else {
    document.getElementById('opt-stat-time').textContent = '—';
  }
}

// ─── Nav ───
function setupNav() {
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
      document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
      item.classList.add('active');
      document.getElementById('sec-' + item.dataset.section).classList.add('active');
    });
  });

  // Honor hash in URL e.g. options.html#proxies
  const hash = location.hash.replace('#', '');
  if (hash) {
    const target = document.querySelector(`[data-section="${hash}"]`);
    if (target) target.click();
  }
}

// ─── General / Appearance ───
function renderSettings() {
  // Theme
  document.querySelectorAll('#theme-group .option-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.val === settings.theme);
  });
  // Accent
  document.querySelectorAll('#accent-group .color-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.val === settings.accent);
  });
  // Badge
  document.querySelectorAll('#badge-group .option-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.val === settings.badge);
  });
  // Startup
  document.querySelectorAll('#startup-group .option-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.val === settings.startup);
  });
}

function setupGeneral() {
  document.querySelectorAll('#theme-group .option-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      settings.theme = btn.dataset.val;
      await saveSettings(); renderSettings();
    });
  });
  document.querySelectorAll('#accent-group .color-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      settings.accent = btn.dataset.val;
      await saveSettings(); renderSettings();
    });
  });
  document.querySelectorAll('#badge-group .option-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      settings.badge = btn.dataset.val;
      await saveSettings(); renderSettings();
    });
  });
  document.querySelectorAll('#startup-group .option-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      settings.startup = btn.dataset.val;
      await saveSettings(); renderSettings();
    });
  });
}

// ─── Proxy list ───
function renderProxyList() {
  const container = document.getElementById('opt-proxy-list');
  container.innerHTML = '';

  if (!proxies.length) {
    container.innerHTML = '<p style="color:var(--muted);font-size:13px;padding:4px 0">No proxies saved yet. Click "+ Add Proxy" to create one.</p>';
    return;
  }

  proxies.forEach(proxy => {
    const row = document.createElement('div');
    row.className = 'opt-proxy-row';

    const badge = document.createElement('span');
    badge.className = 'opt-proxy-badge';
    badge.textContent = (proxy.type || 'http').toUpperCase();

    const info = document.createElement('div');
    info.className = 'opt-proxy-info';
    info.innerHTML = `
      <div class="opt-proxy-name">${esc(proxy.name || 'Unnamed')}</div>
      <div class="opt-proxy-addr">${esc(proxy.host)}:${esc(String(proxy.port))}${proxy.username ? ' 🔒' : ''}</div>
    `;

    if (proxy.tags?.length) {
      const tagsEl = document.createElement('div');
      tagsEl.className = 'opt-proxy-tags';
      proxy.tags.forEach(t => {
        const tag = document.createElement('span');
        tag.className = 'opt-proxy-tag';
        tag.textContent = t;
        tagsEl.appendChild(tag);
      });
      info.appendChild(tagsEl);
    }

    const actions = document.createElement('div');
    actions.className = 'opt-proxy-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'icon-btn';
    editBtn.title = 'Edit';
    editBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
    editBtn.onclick = () => openOptEdit(proxy);

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn del';
    delBtn.title = 'Delete';
    delBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><polyline points="3 6 5 6 21 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
    delBtn.onclick = async () => {
      if (confirm(`Delete "${proxy.name || proxy.host}"?`)) {
        proxies = proxies.filter(p => p.id !== proxy.id);
        await chrome.storage.local.set({ [PROXIES_KEY]: proxies });
        renderProxyList();
      }
    };

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    row.appendChild(badge);
    row.appendChild(info);
    row.appendChild(actions);
    container.appendChild(row);
  });
}

function setupProxyForm() {
  document.getElementById('opt-add-btn').addEventListener('click', openOptAdd);

  document.getElementById('opt-proxy-form').addEventListener('submit', async e => {
    e.preventDefault();
    const tags = document.getElementById('opt-tags').value.split(',').map(t => t.trim()).filter(Boolean);
    const proxy = {
      id:       document.getElementById('opt-proxy-id').value || null,
      name:     document.getElementById('opt-name').value.trim(),
      type:     document.getElementById('opt-type').value,
      host:     document.getElementById('opt-host').value.trim(),
      port:     document.getElementById('opt-port').value.trim(),
      username: document.getElementById('opt-user').value.trim(),
      password: document.getElementById('opt-pass').value,
      tags
    };

    if (proxy.id) {
      const i = proxies.findIndex(p => p.id === proxy.id);
      if (i !== -1) proxies[i] = proxy; else proxies.push(proxy);
    } else {
      proxy.id = 'p_' + Date.now();
      proxies.push(proxy);
    }

    await chrome.storage.local.set({ [PROXIES_KEY]: proxies });
    closeOptForm();
    renderProxyList();
  });

  document.getElementById('opt-cancel').addEventListener('click', closeOptForm);

  document.getElementById('opt-btn-detect').addEventListener('click', async () => {
    const host = document.getElementById('opt-host').value.trim();
    const port = document.getElementById('opt-port').value.trim();
    if (!host || !port) { showDetectResult('err', 'Enter host and port first.'); return; }

    const btn = document.getElementById('opt-btn-detect');
    btn.classList.add('detecting');
    btn.disabled = true;
    showDetectResult('loading', 'Detecting protocol…');

    const res = await chrome.runtime.sendMessage({
      type: 'DETECT_PROTOCOL',
      host, port,
      username: document.getElementById('opt-user').value.trim(),
      password: document.getElementById('opt-pass').value
    });

    btn.classList.remove('detecting');
    btn.disabled = false;

    if (res?.success) {
      document.getElementById('opt-type').value = res.type;
      showDetectResult('ok', `✓ Detected: ${res.type.toUpperCase()} — IP: ${res.ip}`);
    } else {
      showDetectResult('err', '✗ ' + (res?.error || 'Detection failed'));
    }
  });
}

function openOptAdd() {
  document.getElementById('opt-form-title').textContent = 'Add Proxy';
  document.getElementById('opt-proxy-id').value = '';
  document.getElementById('opt-proxy-form').reset();
  showForm();
}

function openOptEdit(proxy) {
  document.getElementById('opt-form-title').textContent = 'Edit Proxy';
  document.getElementById('opt-proxy-id').value = proxy.id;
  document.getElementById('opt-name').value  = proxy.name || '';
  document.getElementById('opt-type').value  = proxy.type || 'http';
  document.getElementById('opt-host').value  = proxy.host || '';
  document.getElementById('opt-port').value  = proxy.port || '';
  document.getElementById('opt-user').value  = proxy.username || '';
  document.getElementById('opt-pass').value  = proxy.password || '';
  document.getElementById('opt-tags').value  = (proxy.tags || []).join(', ');
  showForm();
}

function showForm() {
  const wrap = document.getElementById('opt-proxy-form-wrap');
  wrap.classList.remove('hidden');
  wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function showDetectResult(type, text) {
  let el = document.getElementById('opt-detect-result');
  if (!el) {
    el = document.createElement('div');
    el.id = 'opt-detect-result';
    document.getElementById('opt-proxy-form').insertBefore(el, document.querySelector('.form-actions'));
  }
  el.className = 'detect-result ' + type;
  el.textContent = text;
}

function closeOptForm() {
  document.getElementById('opt-proxy-form-wrap').classList.add('hidden');
  document.getElementById('opt-proxy-form').reset();
}

// ─── Anti-detect ───
async function setupAntiDetect() {
  const { [AD_KEY]: saved } = await chrome.storage.local.get(AD_KEY);
  const ad = { ...AD_DEFAULTS, ...(saved || {}) };

  // Status indicator
  const { [STATE_KEY]: state } = await chrome.storage.local.get(STATE_KEY);
  const dot  = document.getElementById('ad-dot');
  const text = document.getElementById('ad-status-text');
  if (state?.active) {
    dot.className  = 'ad-dot active';
    text.textContent = 'Active — protections running on all tabs';
    text.style.color = 'var(--success)';
  } else {
    dot.className  = 'ad-dot inactive';
    text.textContent = 'Inactive — connect a proxy to enable protections';
    text.style.color = 'var(--muted)';
  }

  // Populate toggles
  const fields = ['webrtc', 'canvas', 'webgl', 'audio', 'navigator'];
  fields.forEach(key => {
    const el = document.getElementById('ad-' + key);
    if (!el) return;
    el.checked = ad[key] !== false;
    el.addEventListener('change', async () => {
      ad[key] = el.checked;
      await chrome.storage.local.set({ [AD_KEY]: ad });
    });
  });

  // Timezone
  const tzEl = document.getElementById('ad-timezone');
  if (tzEl) {
    tzEl.value = ad.timezone || '';
    tzEl.addEventListener('change', async () => {
      ad.timezone = tzEl.value;
      await chrome.storage.local.set({ [AD_KEY]: ad });
    });
  }
}

// ─── Danger zone ───
function setupDangerZone() {
  document.getElementById('btn-reset-all').addEventListener('click', async () => {
    if (confirm('Delete ALL proxies and settings permanently?')) {
      await chrome.storage.local.clear();
      chrome.runtime.sendMessage({ type: 'DISCONNECT' }).catch(() => {});
      location.reload();
    }
  });
}

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, c =>
    ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])
  );
}
