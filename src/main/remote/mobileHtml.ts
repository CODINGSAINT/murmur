/**
 * Self-contained mobile remote web client served directly by Murmur over LAN.
 * Zero external CDNs or dependencies — works 100% locally on Wi-Fi / hotspot.
 */
export function renderMobileRemoteHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="theme-color" content="#090a0f" />
  <title>murmur Remote</title>
  <style>
    :root {
      --bg: #090a0f;
      --surface: #12141d;
      --surface-2: #191c28;
      --border: rgba(255, 255, 255, 0.09);
      --text: #f3f5fa;
      --muted: #8f96ad;
      --accent: #7c6df0;
      --accent-soft: rgba(124, 109, 240, 0.16);
      --green: #34d399;
      --red: #f87171;
      --amber: #fbbf24;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0; padding: 0; height: 100%; width: 100%;
      background: var(--bg); color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      overscroll-behavior: none;
    }
    .app {
      display: flex; flex-direction: column; height: 100dvh; width: 100%;
      padding-top: env(safe-area-inset-top);
      padding-bottom: env(safe-area-inset-bottom);
    }
    /* Pairing / Status Screen */
    .center-screen {
      flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 28px 22px; text-align: center; gap: 16px;
    }
    .brand-dot {
      width: 52px; height: 52px; border-radius: 16px;
      background: linear-gradient(135deg, #7c6df0, #38bdf8);
      display: flex; align-items: center; justify-content: center;
      font-weight: 700; font-size: 22px; color: #fff;
      box-shadow: 0 12px 32px rgba(124, 109, 240, 0.35);
    }
    .title { font-size: 20px; font-weight: 650; margin: 0; letter-spacing: -0.02em; }
    .subtitle { font-size: 14px; color: var(--muted); margin: 0; max-width: 300px; line-height: 1.45; }
    .code-box {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 34px; font-weight: 700; letter-spacing: 0.25em;
      padding: 14px 24px 14px 30px; border-radius: 16px;
      background: var(--surface); border: 1px solid var(--border);
      color: #fff;
    }
    .btn {
      border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
      padding: 11px 18px; border-radius: 12px; font-size: 14px; font-weight: 600;
      cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
    }
    .btn.primary { background: var(--accent); border-color: transparent; color: #fff; }
    .btn.danger { background: rgba(248, 113, 113, 0.14); border-color: rgba(248, 113, 113, 0.3); color: var(--red); }
    .btn:disabled { opacity: 0.45; }

    /* Top Bar */
    .topbar {
      display: flex; align-items: center; gap: 10px;
      padding: 10px 12px; border-bottom: 1px solid var(--border);
      background: rgba(18, 20, 29, 0.92); backdrop-filter: blur(12px);
      flex-shrink: 0;
    }
    .icon-btn {
      width: 36px; height: 36px; border-radius: 10px; border: 1px solid var(--border);
      background: var(--surface-2); color: var(--text);
      display: flex; align-items: center; justify-content: center;
      cursor: pointer; font-size: 16px; flex-shrink: 0;
    }
    .icon-btn.active { background: var(--accent-soft); border-color: var(--accent); color: #c4bcff; }
    .topbar-info { flex: 1; min-width: 0; }
    .topbar-title {
      font-size: 15px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .topbar-sub {
      font-size: 11.5px; color: var(--muted); display: flex; align-items: center; gap: 6px;
    }
    .dot { width: 7px; height: 7px; border-radius: 999px; background: var(--green); display: inline-block; }
    .dot.busy { background: var(--amber); animation: pulse 1.2s infinite; }
    .dot.off { background: var(--red); }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }

    /* Messages */
    .messages {
      flex: 1; overflow-y: auto; padding: 14px 12px 18px;
      display: flex; flex-direction: column; gap: 10px;
      -webkit-overflow-scrolling: touch;
    }
    .msg {
      max-width: 88%; padding: 10px 13px; border-radius: 16px;
      font-size: 14.5px; line-height: 1.48; word-break: break-word; white-space: pre-wrap;
    }
    .msg.user {
      align-self: flex-end; background: var(--accent); color: #fff;
      border-bottom-right-radius: 5px;
    }
    .msg.agent {
      align-self: flex-start; background: var(--surface); border: 1px solid var(--border);
      border-bottom-left-radius: 5px;
    }
    .msg.system {
      align-self: center; background: transparent; color: var(--muted);
      font-size: 12px; text-align: center; padding: 4px 10px;
    }
    .msg-head {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      margin-bottom: 4px; font-size: 11.5px; font-weight: 600; color: var(--muted);
    }
    .msg-actions {
      display: flex; align-items: center; gap: 8px; margin-top: 8px;
    }
    .mini-btn {
      border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
      padding: 4px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 600;
      cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
    }
    .mini-btn.stop { border-color: rgba(248, 113, 113, 0.35); color: var(--red); }
    .streaming-tag { color: var(--amber); font-size: 11px; font-weight: 600; }

    /* Composer */
    .composer-wrap {
      border-top: 1px solid var(--border); background: var(--surface);
      padding: 8px 10px 10px; flex-shrink: 0;
    }
    .voice-hint {
      font-size: 11.5px; color: var(--muted); margin: 0 2px 6px;
      display: flex; align-items: center; justify-content: space-between;
    }
    .voice-hint.recording { color: var(--red); font-weight: 600; }
    .composer {
      display: flex; align-items: flex-end; gap: 8px;
    }
    .composer textarea {
      flex: 1; resize: none; border: 1px solid var(--border); background: var(--surface-2);
      color: var(--text); border-radius: 14px; padding: 10px 12px;
      font-size: 15px; line-height: 1.35; max-height: 120px; min-height: 42px;
      outline: none; font-family: inherit;
    }
    .composer textarea:focus { border-color: var(--accent); }
    .mic-btn {
      width: 42px; height: 42px; border-radius: 14px; border: 1px solid var(--border);
      background: var(--surface-2); color: var(--text); font-size: 18px;
      display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;
    }
    .mic-btn.recording {
      background: var(--red); border-color: var(--red); color: #fff;
      animation: pulse 0.9s infinite;
    }
    .send-btn {
      width: 42px; height: 42px; border-radius: 14px; border: none;
      background: var(--accent); color: #fff; font-size: 17px; font-weight: 700;
      display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;
    }
    .send-btn:disabled { opacity: 0.4; }

    /* Drawer */
    .drawer-backdrop {
      position: fixed; inset: 0; background: rgba(0, 0, 0, 0.58); z-index: 40;
      display: none;
    }
    .drawer-backdrop.open { display: flex; }
    .drawer {
      width: min(82vw, 310px); height: 100%; background: var(--surface);
      border-right: 1px solid var(--border); display: flex; flex-direction: column;
      padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom);
    }
    .drawer-head {
      padding: 14px 14px 10px; border-bottom: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between;
    }
    .drawer-list { flex: 1; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 4px; }
    .conv-item {
      width: 100%; text-align: left; border: 1px solid transparent; background: transparent;
      color: var(--text); padding: 10px 12px; border-radius: 12px; cursor: pointer;
    }
    .conv-item.active { background: var(--accent-soft); border-color: rgba(124, 109, 240, 0.35); }
    .conv-name { font-size: 14px; font-weight: 600; display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .conv-prev {
      font-size: 12px; color: var(--muted); margin-top: 2px;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .badge {
      background: var(--accent); color: #fff; font-size: 10.5px; font-weight: 700;
      padding: 1px 6px; border-radius: 999px;
    }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <div class="app">
    <!-- Pairing / Disconnected View -->
    <div id="pairScreen" class="center-screen">
      <div class="brand-dot">m</div>
      <h1 id="pairTitle" class="title">Connecting to murmur…</h1>
      <p id="pairSub" class="subtitle">Checking connection with your laptop.</p>
      <div id="pairCodeBox" class="code-box hidden">----</div>
      <div id="pairActions" class="hidden">
        <button id="retryPairBtn" class="btn primary" type="button">Try Again</button>
      </div>
    </div>

    <!-- Connected Chat View -->
    <div id="chatScreen" class="app hidden" style="padding:0">
      <header class="topbar">
        <button id="menuBtn" class="icon-btn" type="button" aria-label="Chats">☰</button>
        <div class="topbar-info">
          <div id="convTitle" class="topbar-title">murmur</div>
          <div class="topbar-sub">
            <span id="connDot" class="dot"></span>
            <span id="connText">Direct LAN connected</span>
          </div>
        </div>
        <button id="autoSpeakBtn" class="icon-btn" type="button" title="Auto-speak replies (Talkover)" aria-label="Auto-speak replies">🔊</button>
        <button id="disconnectBtn" class="icon-btn" type="button" title="Disconnect" aria-label="Disconnect">⏻</button>
      </header>

      <main id="messagesEl" class="messages"></main>

      <div class="composer-wrap">
        <div id="voiceHint" class="voice-hint hidden"></div>
        <div class="composer">
          <button id="micBtn" class="mic-btn" type="button" title="Tap to talk" aria-label="Tap to talk">🎤</button>
          <textarea id="inputEl" rows="1" placeholder="Message or tap mic to talk…"></textarea>
          <button id="sendBtn" class="send-btn" type="button" aria-label="Send">↑</button>
        </div>
      </div>
    </div>
  </div>

  <!-- Conversations Drawer -->
  <div id="drawerBackdrop" class="drawer-backdrop">
    <aside class="drawer">
      <div class="drawer-head">
        <strong>Chats</strong>
        <button id="closeDrawerBtn" class="icon-btn" type="button" aria-label="Close">✕</button>
      </div>
      <div id="convListEl" class="drawer-list"></div>
    </aside>
  </div>

  <script>
    (function () {
      const STORAGE_KEY = 'murmur_remote_session_v1';
      let sessionToken = localStorage.getItem(STORAGE_KEY) || '';
      let agents = [];
      let conversations = [];
      let presence = {};
      let activeConvId = null;
      let messagesByConv = {};
      let eventSource = null;
      let autoSpeak = false;
      let spokenIds = new Set();
      let currentAudio = null;

      // Voice recording state
      let isRecording = false;
      let mediaStream = null;
      let audioCtx = null;
      let processor = null;
      let recordedChunks = [];
      let recordSampleRate = 16000;

      const pairScreen = document.getElementById('pairScreen');
      const pairTitle = document.getElementById('pairTitle');
      const pairSub = document.getElementById('pairSub');
      const pairCodeBox = document.getElementById('pairCodeBox');
      const pairActions = document.getElementById('pairActions');
      const retryPairBtn = document.getElementById('retryPairBtn');

      const chatScreen = document.getElementById('chatScreen');
      const convTitle = document.getElementById('convTitle');
      const connDot = document.getElementById('connDot');
      const connText = document.getElementById('connText');
      const messagesEl = document.getElementById('messagesEl');
      const inputEl = document.getElementById('inputEl');
      const sendBtn = document.getElementById('sendBtn');
      const micBtn = document.getElementById('micBtn');
      const voiceHint = document.getElementById('voiceHint');
      const autoSpeakBtn = document.getElementById('autoSpeakBtn');
      const disconnectBtn = document.getElementById('disconnectBtn');

      const menuBtn = document.getElementById('menuBtn');
      const closeDrawerBtn = document.getElementById('closeDrawerBtn');
      const drawerBackdrop = document.getElementById('drawerBackdrop');
      const convListEl = document.getElementById('convListEl');

      function showPairScreen(title, sub, code, showRetry) {
        chatScreen.classList.add('hidden');
        pairScreen.classList.remove('hidden');
        pairTitle.textContent = title;
        pairSub.textContent = sub;
        if (code) {
          pairCodeBox.textContent = code;
          pairCodeBox.classList.remove('hidden');
        } else {
          pairCodeBox.classList.add('hidden');
        }
        pairActions.classList.toggle('hidden', !showRetry);
      }

      function showChatScreen() {
        pairScreen.classList.add('hidden');
        chatScreen.classList.remove('hidden');
      }

      function showHint(text, isRec) {
        if (!text) {
          voiceHint.classList.add('hidden');
          voiceHint.classList.remove('recording');
          voiceHint.textContent = '';
          return;
        }
        voiceHint.textContent = text;
        voiceHint.classList.toggle('recording', Boolean(isRec));
        voiceHint.classList.remove('hidden');
      }

      async function apiFetch(path, opts) {
        const headers = Object.assign({}, (opts && opts.headers) || {});
        if (sessionToken) headers['Authorization'] = 'Bearer ' + sessionToken;
        const res = await fetch(path, Object.assign({}, opts, { headers }));
        if (res.status === 401) {
          clearSession('Disconnected', 'Session ended on laptop. Scan the QR code on your laptop to reconnect.');
          throw new Error('Unauthorized');
        }
        return res;
      }

      function clearSession(title, sub) {
        if (eventSource) { eventSource.close(); eventSource = null; }
        sessionToken = '';
        localStorage.removeItem(STORAGE_KEY);
        showPairScreen(title, sub, '', false);
      }

      async function startPairing(pairToken) {
        showPairScreen('Requesting approval…', 'Sending pairing request to your laptop.', '', false);
        try {
          const res = await fetch('/api/pair/request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pairToken })
          });
          const data = await res.json();
          if (!res.ok) {
            showPairScreen('QR Code Expired', data.error || 'Scan the latest QR code on your laptop.', '', false);
            return;
          }
          showPairScreen(
            'Approve on your laptop',
            'Click Approve in murmur on your laptop and confirm this code matches:',
            data.code,
            false
          );
          pollPairing(data.requestId);
        } catch (err) {
          showPairScreen('Connection failed', 'Make sure your phone and laptop are on the same Wi-Fi.', '', true);
        }
      }

      function pollPairing(requestId) {
        const timer = setInterval(async () => {
          try {
            const res = await fetch('/api/pair/status?requestId=' + encodeURIComponent(requestId));
            const data = await res.json();
            if (data.status === 'approved' && data.sessionToken) {
              clearInterval(timer);
              sessionToken = data.sessionToken;
              localStorage.setItem(STORAGE_KEY, sessionToken);
              // Clean ?pair= from URL bar
              try { window.history.replaceState({}, '', '/'); } catch {}
              await bootConnected();
            } else if (data.status === 'denied') {
              clearInterval(timer);
              showPairScreen('Connection Denied', 'The pairing request was denied on your laptop.', '', false);
            } else if (data.status === 'expired' || res.status === 404) {
              clearInterval(timer);
              showPairScreen('Request Expired', 'Scan the QR code on your laptop to try again.', '', false);
            }
          } catch {
            // Keep polling briefly on transient network hiccup
          }
        }, 1200);
      }

      function getAgent(id) {
        return agents.find((a) => a.id === id) || null;
      }

      function renderConversations() {
        convListEl.innerHTML = '';
        const sorted = [...conversations].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        for (const conv of sorted) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'conv-item' + (conv.id === activeConvId ? ' active' : '');
          const nameRow = document.createElement('div');
          nameRow.className = 'conv-name';
          const titleSpan = document.createElement('span');
          titleSpan.textContent = conv.title || 'Chat';
          nameRow.appendChild(titleSpan);
          if (conv.unread > 0) {
            const badge = document.createElement('span');
            badge.className = 'badge';
            badge.textContent = String(conv.unread);
            nameRow.appendChild(badge);
          }
          const prev = document.createElement('div');
          prev.className = 'conv-prev';
          prev.textContent = conv.lastMessagePreview || 'No messages yet';
          btn.appendChild(nameRow);
          btn.appendChild(prev);
          btn.onclick = () => {
            drawerBackdrop.classList.remove('open');
            void selectConversation(conv.id);
          };
          convListEl.appendChild(btn);
        }
      }

      function updateHeader() {
        const conv = conversations.find((c) => c.id === activeConvId);
        convTitle.textContent = conv ? conv.title : 'murmur';
        const busy = Object.values(presence).some((p) => p === 'thinking' || p === 'working');
        connDot.className = 'dot' + (busy ? ' busy' : '');
        connText.textContent = busy ? 'Agent working…' : 'Direct LAN connected';
      }

      function renderMessages(scrollBottom) {
        const list = (activeConvId && messagesByConv[activeConvId]) || [];
        messagesEl.innerHTML = '';
        if (list.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'msg system';
          empty.textContent = 'No messages yet. Type or tap the mic to talk.';
          messagesEl.appendChild(empty);
          return;
        }
        for (const msg of list) {
          const box = document.createElement('div');
          box.className = 'msg ' + (msg.role === 'user' ? 'user' : msg.role === 'agent' ? 'agent' : 'system');

          if (msg.role === 'agent') {
            const head = document.createElement('div');
            head.className = 'msg-head';
            const ag = getAgent(msg.agentId);
            const name = document.createElement('span');
            name.textContent = ag ? ag.name : 'Agent';
            if (ag && ag.color) name.style.color = ag.color;
            head.appendChild(name);
            if (msg.status === 'streaming' || msg.status === 'pending') {
              const st = document.createElement('span');
              st.className = 'streaming-tag';
              st.textContent = 'Thinking…';
              head.appendChild(st);
            }
            box.appendChild(head);
          }

          const body = document.createElement('div');
          body.textContent = msg.text || (msg.status === 'streaming' ? '…' : msg.error ? msg.error.message : '');
          box.appendChild(body);

          if (msg.role === 'agent') {
            const actions = document.createElement('div');
            actions.className = 'msg-actions';
            if (msg.status === 'streaming' || msg.status === 'pending') {
              const stopBtn = document.createElement('button');
              stopBtn.type = 'button';
              stopBtn.className = 'mini-btn stop';
              stopBtn.textContent = '■ Stop';
              stopBtn.onclick = () => { void apiFetch('/api/runs/' + encodeURIComponent(msg.id) + '/cancel', { method: 'POST' }); };
              actions.appendChild(stopBtn);
            } else if (msg.status === 'done' && msg.text && msg.text.trim()) {
              const speakBtn = document.createElement('button');
              speakBtn.type = 'button';
              speakBtn.className = 'mini-btn';
              speakBtn.textContent = '🔊 Speak';
              speakBtn.onclick = () => { void playMessageVoice(msg.id, speakBtn); };
              actions.appendChild(speakBtn);
            }
            if (actions.children.length > 0) box.appendChild(actions);
          }

          messagesEl.appendChild(box);
        }
        if (scrollBottom) {
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
      }

      async function playMessageVoice(messageId, btnEl) {
        const prevLabel = btnEl ? btnEl.textContent : '';
        if (btnEl) { btnEl.disabled = true; btnEl.textContent = '🔊 Loading…'; }
        try {
          const res = await apiFetch('/api/voice/speak/' + encodeURIComponent(messageId), { method: 'POST' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Voice playback failed.');
          if (currentAudio) { currentAudio.pause(); currentAudio = null; }
          const audio = new Audio(data.audio);
          currentAudio = audio;
          if (btnEl) btnEl.textContent = '🔊 Playing…';
          audio.onended = () => { if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevLabel; } };
          audio.onerror = () => { if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevLabel; } };
          await audio.play();
        } catch (err) {
          showHint(err && err.message ? err.message : 'Could not play voice reply.', false);
          if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevLabel; }
        }
      }

      async function selectConversation(id) {
        activeConvId = id;
        renderConversations();
        updateHeader();
        try {
          const res = await apiFetch('/api/conversations/' + encodeURIComponent(id) + '/messages');
          const data = await res.json();
          messagesByConv[id] = data.messages || [];
          renderMessages(true);
        } catch {}
      }

      function connectEvents() {
        if (eventSource) eventSource.close();
        eventSource = new EventSource('/api/events?token=' + encodeURIComponent(sessionToken));
        eventSource.addEventListener('disconnected', () => {
          clearSession('Disconnected', 'Laptop ended the remote session.');
        });
        eventSource.onmessage = (ev) => {
          let event;
          try { event = JSON.parse(ev.data); } catch { return; }
          if (event.type === 'agents.changed') {
            agents = event.agents || [];
            renderMessages(false);
          } else if (event.type === 'agent.presence') {
            presence[event.agentId] = event.presence;
            updateHeader();
          } else if (event.type === 'conversation.upserted') {
            const idx = conversations.findIndex((c) => c.id === event.conversation.id);
            if (idx >= 0) conversations[idx] = event.conversation;
            else conversations.unshift(event.conversation);
            renderConversations();
            updateHeader();
          } else if (event.type === 'conversation.deleted') {
            conversations = conversations.filter((c) => c.id !== event.conversationId);
            if (activeConvId === event.conversationId) {
              activeConvId = conversations[0] ? conversations[0].id : null;
            }
            renderConversations();
            renderMessages(false);
          } else if (event.type === 'message.upserted') {
            const m = event.message;
            const list = messagesByConv[m.conversationId] || (messagesByConv[m.conversationId] = []);
            const idx = list.findIndex((x) => x.id === m.id);
            if (idx >= 0) list[idx] = m;
            else list.push(m);
            if (m.conversationId === activeConvId) renderMessages(true);
            if (autoSpeak && m.role === 'agent' && m.status === 'done' && !spokenIds.has(m.id)) {
              spokenIds.add(m.id);
              void playMessageVoice(m.id, null);
            }
          } else if (event.type === 'message.delta') {
            const list = messagesByConv[event.conversationId];
            if (!list) return;
            const m = list.find((x) => x.id === event.messageId);
            if (m && event.text) {
              m.text = (m.text || '') + event.text;
              if (event.conversationId === activeConvId) renderMessages(true);
            }
          }
        };
        eventSource.onerror = () => {
          connDot.className = 'dot off';
          connText.textContent = 'Reconnecting…';
        };
      }

      async function bootConnected() {
        const res = await apiFetch('/api/bootstrap');
        if (!res.ok) return;
        const data = await res.json();
        agents = data.agents || [];
        conversations = data.conversations || [];
        presence = data.presence || {};
        autoSpeak = Boolean(data.voice && data.voice.autoSpeak);
        autoSpeakBtn.classList.toggle('active', autoSpeak);
        showChatScreen();
        connectEvents();
        const first = [...conversations].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
        if (first) await selectConversation(first.id);
        else { renderConversations(); updateHeader(); renderMessages(false); }
      }

      async function sendText() {
        const text = inputEl.value.trim();
        if (!text || !activeConvId) return;
        inputEl.value = '';
        inputEl.style.height = 'auto';
        sendBtn.disabled = true;
        try {
          const res = await apiFetch('/api/conversations/' + encodeURIComponent(activeConvId) + '/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text })
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            showHint(err.error || 'Failed to send message.', false);
          } else {
            showHint('', false);
          }
        } finally {
          sendBtn.disabled = false;
        }
      }

      // Encode 16kHz 16-bit mono PCM WAV (matches murmur's validateVoiceWav)
      function encodeWav16k(chunks, sampleRate) {
        let total = 0;
        for (const c of chunks) total += c.length;
        const merged = new Float32Array(total);
        let off = 0;
        for (const c of chunks) { merged.set(c, off); off += c.length; }
        const rate = 16000;
        const count = Math.min(rate * 60, Math.floor((merged.length * rate) / sampleRate));
        const bytes = new Uint8Array(44 + count * 2);
        const view = new DataView(bytes.buffer);
        const writeStr = (o, s) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
        writeStr(0, 'RIFF');
        view.setUint32(4, bytes.length - 8, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, rate, true);
        view.setUint32(28, rate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, count * 2, true);
        for (let i = 0; i < count; i++) {
          const start = Math.floor((i * sampleRate) / rate);
          const end = Math.max(start + 1, Math.floor(((i + 1) * sampleRate) / rate));
          let sum = 0;
          for (let s = start; s < end; s++) sum += merged[s] || 0;
          const v = Math.max(-1, Math.min(1, sum / (end - start)));
          view.setInt16(44 + i * 2, v < 0 ? v * 32768 : v * 32767, true);
        }
        return bytes;
      }

      async function toggleRecording() {
        if (isRecording) {
          isRecording = false;
          micBtn.classList.remove('recording');
          if (processor) { processor.disconnect(); processor = null; }
          if (audioCtx) { void audioCtx.close(); audioCtx = null; }
          if (mediaStream) { mediaStream.getTracks().forEach((t) => t.stop()); mediaStream = null; }
          if (recordedChunks.length === 0) { showHint('', false); return; }
          showHint('Transcribing on laptop…', false);
          try {
            const wav = encodeWav16k(recordedChunks, recordSampleRate);
            recordedChunks = [];
            const res = await apiFetch('/api/voice/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: wav
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not transcribe.');
            if (data.text && data.text.trim()) {
              inputEl.value = (inputEl.value ? inputEl.value + ' ' : '') + data.text.trim();
              showHint('Heard you — tap ↑ to send.', false);
              inputEl.focus();
            } else {
              showHint('Nothing heard. Try speaking closer to the mic.', false);
            }
          } catch (err) {
            showHint(err && err.message ? err.message : 'Voice transcription failed.', false);
          }
          return;
        }

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          showHint('Browser mic needs HTTPS trust — tap your keyboard mic to dictate.', false);
          inputEl.focus();
          return;
        }
        try {
          mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const Ctx = window.AudioContext || window.webkitAudioContext;
          audioCtx = new Ctx();
          recordSampleRate = audioCtx.sampleRate || 16000;
          const source = audioCtx.createMediaStreamSource(mediaStream);
          processor = audioCtx.createScriptProcessor(4096, 1, 1);
          recordedChunks = [];
          processor.onaudioprocess = (e) => {
            if (!isRecording) return;
            recordedChunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
          };
          source.connect(processor);
          processor.connect(audioCtx.destination);
          isRecording = true;
          micBtn.classList.add('recording');
          showHint('Listening… tap 🎤 again to stop', true);
        } catch {
          showHint('Mic permission denied — tap your keyboard mic to dictate.', false);
          inputEl.focus();
        }
      }

      // Wire UI events
      sendBtn.onclick = () => { void sendText(); };
      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          void sendText();
        }
      });
      inputEl.addEventListener('input', () => {
        inputEl.style.height = 'auto';
        inputEl.style.height = Math.min(120, inputEl.scrollHeight) + 'px';
      });
      micBtn.onclick = () => { void toggleRecording(); };
      autoSpeakBtn.onclick = () => {
        autoSpeak = !autoSpeak;
        autoSpeakBtn.classList.toggle('active', autoSpeak);
        showHint(autoSpeak ? 'Talkover ON: replies will play automatically.' : 'Talkover OFF.', false);
      };
      disconnectBtn.onclick = async () => {
        try { await apiFetch('/api/disconnect', { method: 'POST' }); } catch {}
        clearSession('Disconnected', 'Scan the QR code on your laptop to connect again.');
      };
      menuBtn.onclick = () => drawerBackdrop.classList.add('open');
      closeDrawerBtn.onclick = () => drawerBackdrop.classList.remove('open');
      drawerBackdrop.onclick = (e) => { if (e.target === drawerBackdrop) drawerBackdrop.classList.remove('open'); };
      retryPairBtn.onclick = () => window.location.reload();

      // Bootstrap flow
      const params = new URLSearchParams(window.location.search);
      const pairToken = params.get('pair');
      if (pairToken) {
        void startPairing(pairToken);
      } else if (sessionToken) {
        void bootConnected();
      } else {
        showPairScreen('Scan QR Code', 'Open murmur on your laptop, click Remote, and scan the QR code.', '', false);
      }
    })();
  </script>
</body>
</html>`
}
