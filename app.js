/* ==========================================================================
   It's Aura — App Controller
   ========================================================================== */

const API_BASE = ['https:/', 'its-aura.pages.dev'].join('/');

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     Fetch Intercept
     ------------------------------------------------------------------------ */
  const nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    if (typeof input === 'string' && input.indexOf('/api/') === 0) {
      input = API_BASE + input;
    } else if (input instanceof Request) {
      const u = input.url;
      if (u.indexOf('/api/') === 0 || (u.indexOf('http') !== 0 && u.indexOf('/api/') !== -1)) {
        input = new Request(API_BASE + (u.indexOf('/api/') === 0 ? u : '/api/' + u.split('/api/')[1]), input);
      }
    }
    return nativeFetch(input, init);
  };

  /* ------------------------------------------------------------------------
     IndexedDB Layer
     ------------------------------------------------------------------------ */
  const DB_NAME = 'AuraDB';
  const DB_VERSION = 1;
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function (e) {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('notes')) {
          const s = db.createObjectStore('notes', { keyPath: 'id', autoIncrement: true });
          s.createIndex('timestamp', 'timestamp');
        }
        if (!db.objectStoreNames.contains('history')) {
          const s = db.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
          s.createIndex('timestamp', 'timestamp');
          s.createIndex('type', 'type');
        }
      };
      req.onsuccess = function (e) { resolve(e.target.result); };
      req.onerror = function (e) { reject(e.target.error); };
    });
    return dbPromise;
  }

  function dbAdd(store, value) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(store, 'readwrite');
        const req = tx.objectStore(store).add(value);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function dbPut(store, value) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(store, 'readwrite');
        const req = tx.objectStore(store).put(value);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function dbGetAll(store) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).getAll();
        req.onsuccess = function () {
          const arr = req.result || [];
          arr.sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
          resolve(arr);
        };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function dbDelete(store, id) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(store, 'readwrite');
        const req = tx.objectStore(store).delete(id);
        req.onsuccess = function () { resolve(); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function dbClear(store) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(store, 'readwrite');
        const req = tx.objectStore(store).clear();
        req.onsuccess = function () { resolve(); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  /* ------------------------------------------------------------------------
     Icon Templates
     ------------------------------------------------------------------------ */
  const ICONS = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    call: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    screen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
  };

  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined) n.innerHTML = html;
    return n;
  }

  function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) +
      ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  /* ------------------------------------------------------------------------
     DOM References
     ------------------------------------------------------------------------ */
  const modelSwitcher = document.getElementById('modelSwitcher');
  const modelSelector = document.getElementById('modelSelector');
  const navButtons = document.querySelectorAll('.nav-btn');
  const views = document.querySelectorAll('.view');

  /* ------------------------------------------------------------------------
     Dynamic Model Loading
     ------------------------------------------------------------------------ */
  let chatModels = [];
  let liveModels = [];
  const CHAT_PREFERRED = ['gemini-3.5-flash', 'gemini-4-hydrogen'];
  const LIVE_PREFERRED = ['gemini-4-live'];

  function normalizeModelEntry(entry) {
    if (typeof entry === 'string') {
      return { id: entry, label: entry };
    }
    if (entry && typeof entry === 'object') {
      const id = entry.id || entry.name || entry.model || entry.value || '';
      const label = entry.label || entry.displayName || entry.title || id;
      return { id: id, label: label };
    }
    return null;
  }

  function normalizeModelList(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    list.forEach(function (item) {
      const norm = normalizeModelEntry(item);
      if (norm && norm.id) out.push(norm);
    });
    return out;
  }

  async function loadModels() {
    try {
      const res = await fetch('/api/models', { method: 'GET' });
      const data = await res.json().catch(function () { return null; });
      if (!res.ok || !data) return;

      const rawChat = data.chatModels || data.chat || data.models || [];
      const rawLive = data.liveModels || data.live || [];

      chatModels = normalizeModelList(rawChat);
      liveModels = normalizeModelList(rawLive);

      if (chatModels.length === 0 && data.models && Array.isArray(data.models)) {
        chatModels = normalizeModelList(data.models);
      }
    } catch (e) {
      chatModels = [];
      liveModels = [];
    }
  }

  function populateModelSelector(which) {
    modelSelector.innerHTML = '';
    const list = which === 'live' ? liveModels : chatModels;
    if (list.length === 0) {
      const opt = document.createElement('option');
      opt.value = which === 'live' ? 'gemini-2.5-flash-native-audio-preview-09-2025' : 'gemini-2.5-flash';
      opt.textContent = which === 'live' ? 'Aura Live (default)' : 'Aura Flash 2.5';
      modelSelector.appendChild(opt);
      return;
    }
    list.forEach(function (m) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label;
      modelSelector.appendChild(opt);
    });
    const prefs = which === 'live' ? LIVE_PREFERRED : CHAT_PREFERRED;
    for (let i = 0; i < prefs.length; i++) {
      const match = list.find(function (m) { return m.id === prefs[i]; });
      if (match) {
        modelSelector.value = match.id;
        return;
      }
    }
    modelSelector.value = list[0].id;
  }

  /* ------------------------------------------------------------------------
     Navigation
     ------------------------------------------------------------------------ */
  let activeViewId = 'view-chat';

  function switchView(targetId) {
    if (!targetId) return;
    activeViewId = targetId;

    views.forEach(function (v) {
      if (v.id === targetId) v.classList.add('active');
      else v.classList.remove('active');
    });

    navButtons.forEach(function (b) {
      if (b.getAttribute('data-target') === targetId) b.classList.add('active');
      else b.classList.remove('active');
    });

    if (targetId === 'view-chat') {
      populateModelSelector('chat');
      modelSwitcher.classList.add('visible');
    } else if (targetId === 'view-call') {
      populateModelSelector('live');
      modelSwitcher.classList.add('visible');
    } else {
      modelSwitcher.classList.remove('visible');
    }

    if (targetId === 'view-notes') renderNotes();
    if (targetId === 'view-history') renderHistory();
  }

  navButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      switchView(btn.getAttribute('data-target'));
    });
  });

  /* ========================================================================
     VIEW 1 — TEXT CHAT
     ======================================================================== */
  const chatMessages = document.getElementById('chatMessages');
  const chatInput = document.getElementById('chatInput');
  const sendChatBtn = document.getElementById('sendChatBtn');

  let chatHistory = [];
  let chatSending = false;
  let currentChatRecordId = null;

  function autoResizeChatInput() {
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + 'px';
  }
  chatInput.addEventListener('input', autoResizeChatInput);

  function scrollChatToBottom() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function appendUserBubble(text) {
    const row = el('div', 'msg-row user');
    const bubble = el('div', 'msg-bubble');
    bubble.textContent = text;
    row.appendChild(bubble);
    chatMessages.appendChild(row);
    scrollChatToBottom();
  }

  function renderAssistantText(container, text) {
    container.textContent = '';
    const parts = String(text || '').split(/```/);
    parts.forEach(function (part, i) {
      if (i % 2 === 1) {
        const pre = el('pre');
        const code = el('code');
        const nl = part.indexOf('\n');
        let lang = '';
        let body = part;
        if (nl !== -1) {
          lang = part.slice(0, nl).trim();
          body = part.slice(nl + 1);
        }
        code.textContent = body.replace(/\n$/, '');
        if (lang) code.setAttribute('data-lang', lang);
        pre.appendChild(code);
        container.appendChild(pre);
      } else {
        if (!part) return;
        const chunks = part.split(/(`[^`]+`)/g);
        chunks.forEach(function (c) {
          if (!c) return;
          if (c.charAt(0) === '`' && c.charAt(c.length - 1) === '`' && c.length >= 2) {
            const cEl = el('code');
            cEl.textContent = c.slice(1, -1);
            container.appendChild(cEl);
          } else {
            container.appendChild(document.createTextNode(c));
          }
        });
      }
    });
  }

  function appendAssistantBubble() {
    const row = el('div', 'msg-row assistant');
    const bubble = el('div', 'msg-bubble');
    const loader = el('span', 'loading-dots');
    loader.innerHTML = '<span></span><span></span><span></span>';
    bubble.appendChild(loader);
    row.appendChild(bubble);
    chatMessages.appendChild(row);
    scrollChatToBottom();
    return bubble;
  }

  async function persistChatHistory() {
    const userMsgs = chatHistory.filter(function (m) { return m.role === 'user'; });
    if (userMsgs.length === 0) return;
    const firstUser = userMsgs[0].parts[0].text;
    const lastModel = chatHistory.filter(function (m) { return m.role === 'model'; }).pop();
    const summary = lastModel ? lastModel.parts[0].text.slice(0, 220) : '';
    const record = {
      type: 'chat',
      title: (firstUser || 'Chat session').slice(0, 60),
      summary: summary,
      timestamp: Date.now()
    };
    try {
      if (currentChatRecordId) {
        record.id = currentChatRecordId;
        await dbPut('history', record);
      } else {
        currentChatRecordId = await dbAdd('history', record);
      }
    } catch (e) {}
  }

  async function sendChat() {
    const text = chatInput.value.trim();
    if (!text || chatSending) return;
    chatSending = true;
    sendChatBtn.disabled = true;

    appendUserBubble(text);
    chatHistory.push({ role: 'user', parts: [{ text: text }] });
    chatInput.value = '';
    autoResizeChatInput();

    const bubble = appendAssistantBubble();

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: chatHistory,
          model: modelSelector.value
        })
      });

      const data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || typeof data.reply !== 'string') {
        bubble.textContent = 'Unable to get a response. Please try again.';
      } else {
        renderAssistantText(bubble, data.reply);
        chatHistory.push({ role: 'model', parts: [{ text: data.reply }] });
        await persistChatHistory();
      }
    } catch (e) {
      bubble.textContent = 'Network error. Please check your connection.';
    } finally {
      chatSending = false;
      sendChatBtn.disabled = false;
      scrollChatToBottom();
    }
  }

  sendChatBtn.addEventListener('click', sendChat);
  chatInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  });

  /* ========================================================================
     VIEW 2 — LIVE CALL
     ======================================================================== */
  const callVisualizer = document.getElementById('callVisualizer');
  const callStatus = document.getElementById('callStatus');
  const toggleMicBtn = document.getElementById('toggleMicBtn');
  const toggleCamBtn = document.getElementById('toggleCamBtn');
  const startEndCallBtn = document.getElementById('startEndCallBtn');
  const liveCameraPreview = document.getElementById('liveCameraPreview');

  const callState = {
    active: false,
    ws: null,
    audioContext: null,
    playbackContext: null,
    micStream: null,
    micSource: null,
    micProcessor: null,
    micMuted: false,
    camStream: null,
    camActive: false,
    camInterval: null,
    nextPlayTime: 0,
    startedAt: 0,
    model: '',
    _speakTimeout: null
  };

  const MIC_SAMPLE_RATE = 16000;
  const PLAYBACK_SAMPLE_RATE = 24000;

  function base64FromArrayBuffer(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function arrayBufferFromBase64(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function downsampleBuffer(buffer, inRate, outRate) {
    if (outRate === inRate) return buffer;
    const ratio = inRate / outRate;
    const newLength = Math.round(buffer.length / ratio);
    const result = new Float32Array(newLength);
    let oR = 0, oB = 0;
    while (oR < newLength) {
      const next = Math.round((oR + 1) * ratio);
      let sum = 0, count = 0;
      for (let i = oB; i < next && i < buffer.length; i++) {
        sum += buffer[i];
        count++;
      }
      result[oR] = count > 0 ? sum / count : 0;
      oR++;
      oB = next;
    }
    return result;
  }

  function float32ToPCM16Base64(float32) {
    const buffer = new ArrayBuffer(float32.length * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    return base64FromArrayBuffer(buffer);
  }

  function pcm16Base64ToFloat32(b64) {
    const buf = arrayBufferFromBase64(b64);
    const view = new DataView(buf);
    const n = buf.byteLength / 2;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
    return out;
  }

  function setCallStatus(text) { callStatus.textContent = text; }

  function markSpeaking() {
    callVisualizer.classList.add('speaking');
    if (callState._speakTimeout) clearTimeout(callState._speakTimeout);
    callState._speakTimeout = setTimeout(function () {
      callVisualizer.classList.remove('speaking');
    }, 600);
  }

  function sendRealtimeChunk(b64, mimeType) {
    if (!callState.ws || callState.ws.readyState !== WebSocket.OPEN) return;
    const payload = {
      realtimeInput: {
        mediaChunks: [{ mimeType: mimeType, data: b64 }]
      }
    };
    try { callState.ws.send(JSON.stringify(payload)); } catch (e) {}
  }

  function playPCMChunk(b64) {
    const ctx = callState.playbackContext;
    if (!ctx) return;
    const float = pcm16Base64ToFloat32(b64);
    const buffer = ctx.createBuffer(1, float.length, PLAYBACK_SAMPLE_RATE);
    buffer.copyToChannel(float, 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, callState.nextPlayTime || now);
    src.start(startAt);
    callState.nextPlayTime = startAt + buffer.duration;
  }

  async function beginMicCapture() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    callState.micStream = stream;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    await ctx.resume().catch(function () {});
    callState.audioContext = ctx;

    const source = ctx.createMediaStreamSource(stream);
    callState.micSource = source;

    const processor = ctx.createScriptProcessor(4096, 1, 1);
    callState.micProcessor = processor;

    processor.onaudioprocess = function (e) {
      if (!callState.active || callState.micMuted) return;
      const input = e.inputBuffer.getChannelData(0);
      const down = downsampleBuffer(input, ctx.sampleRate, MIC_SAMPLE_RATE);
      const b64 = float32ToPCM16Base64(down);
      sendRealtimeChunk(b64, 'audio/pcm;rate=16000');
    };

    source.connect(processor);
    processor.connect(ctx.destination);

    const playCtx = new AudioCtx({ sampleRate: PLAYBACK_SAMPLE_RATE });
    await playCtx.resume().catch(function () {});
    callState.playbackContext = playCtx;
    callState.nextPlayTime = 0;
  }

  async function startCall() {
    if (callState.active) return;
    startEndCallBtn.disabled = true;
    setCallStatus('Connecting...');

    try {
      const model = modelSelector.value || 'gemini-2.5-flash-native-audio-preview-09-2025';
      callState.model = model;

      const tokenRes = await fetch('/api/live-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model })
      });
      const tokenData = await tokenRes.json().catch(function () { return null; });
      if (!tokenRes.ok || !tokenData || !tokenData.key) {
        throw new Error('Failed to obtain token');
      }

      let wsHost = 'generativelanguage.googleapis.com';
      if (tokenData.wsHost) wsHost = tokenData.wsHost;

      const wsUrl = 'wss://' + wsHost + '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=' + encodeURIComponent(tokenData.key);
      const ws = new WebSocket(wsUrl);
      callState.ws = ws;

      ws.onopen = function () {
        const setup = {
          setup: {
            model: 'models/' + model,
            generationConfig: { responseModalities: ['AUDIO'] }
          }
        };
        try { ws.send(JSON.stringify(setup)); } catch (e) {}
      };

      ws.onmessage = async function (event) {
        let payload = event.data;
        if (payload instanceof Blob) {
          try { payload = await payload.text(); } catch (e) { return; }
        }
        let msg;
        try { msg = JSON.parse(payload); } catch (e) { return; }

        if (msg.serverContent) {
          const sc = msg.serverContent;
          if (sc.interrupted) {
            callState.nextPlayTime = 0;
            if (callState._speakTimeout) clearTimeout(callState._speakTimeout);
          }
          const parts = (sc.modelTurn && sc.modelTurn.parts) || [];
          parts.forEach(function (p) {
            if (p.inlineData && p.inlineData.data) {
              playPCMChunk(p.inlineData.data);
              markSpeaking();
            }
          });
        }
      };

      ws.onerror = function () { setCallStatus('Connection error'); };
      ws.onclose = function () { if (callState.active) endCall(false); };

      await beginMicCapture();

      callState.active = true;
      callState.startedAt = Date.now();
      callVisualizer.classList.add('active');
      startEndCallBtn.classList.add('in-call');
      setCallStatus('Live — speak now');
      startEndCallBtn.disabled = false;
    } catch (e) {
      setCallStatus('Unable to start call');
      startEndCallBtn.disabled = false;
      teardownMedia();
      callState.active = false;
      callVisualizer.classList.remove('active');
      startEndCallBtn.classList.remove('in-call');
    }
  }

  async function toggleCamera() {
    if (callState.camActive) {
      stopCamera();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      callState.camStream = stream;
      liveCameraPreview.srcObject = stream;
      liveCameraPreview.classList.add('visible');
      callState.camActive = true;
      toggleCamBtn.classList.add('muted');
      toggleCamBtn.querySelector('.icon-on').style.display = 'none';
      toggleCamBtn.querySelector('.icon-off').style.display = 'block';

      const canvas = document.createElement('canvas');
      callState.camInterval = setInterval(function () {
        if (!callState.active || !callState.camActive) return;
        const track = stream.getVideoTracks()[0];
        if (!track) return;
        const settings = track.getSettings();
        canvas.width = settings.width || 640;
        canvas.height = settings.height || 480;
        const ctx = canvas.getContext('2d');
        try { ctx.drawImage(liveCameraPreview, 0, 0, canvas.width, canvas.height); } catch (e) { return; }
        const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
        const b64 = dataUrl.split(',')[1];
        if (b64) sendRealtimeChunk(b64, 'image/jpeg');
      }, 1000);
    } catch (e) {}
  }

  function stopCamera() {
    if (callState.camInterval) {
      clearInterval(callState.camInterval);
      callState.camInterval = null;
    }
    if (callState.camStream) {
      callState.camStream.getTracks().forEach(function (t) { t.stop(); });
      callState.camStream = null;
    }
    liveCameraPreview.srcObject = null;
    liveCameraPreview.classList.remove('visible');
    callState.camActive = false;
    toggleCamBtn.classList.remove('muted');
    toggleCamBtn.querySelector('.icon-on').style.display = 'block';
    toggleCamBtn.querySelector('.icon-off').style.display = 'none';
  }

  function teardownMedia() {
    if (callState.micProcessor) {
      try { callState.micProcessor.disconnect(); } catch (e) {}
      callState.micProcessor.onaudioprocess = null;
      callState.micProcessor = null;
    }
    if (callState.micSource) {
      try { callState.micSource.disconnect(); } catch (e) {}
      callState.micSource = null;
    }
    if (callState.audioContext) {
      try { callState.audioContext.close(); } catch (e) {}
      callState.audioContext = null;
    }
    if (callState.playbackContext) {
      try { callState.playbackContext.close(); } catch (e) {}
      callState.playbackContext = null;
    }
    if (callState.micStream) {
      callState.micStream.getTracks().forEach(function (t) { t.stop(); });
      callState.micStream = null;
    }
    stopCamera();
    if (callState._speakTimeout) {
      clearTimeout(callState._speakTimeout);
      callState._speakTimeout = null;
    }
  }

  async function endCall(closeWs) {
    if (!callState.active && !callState.ws) return;
    const duration = callState.startedAt ? Math.round((Date.now() - callState.startedAt) / 1000) : 0;
    callState.active = false;
    callVisualizer.classList.remove('active');
    callVisualizer.classList.remove('speaking');
    startEndCallBtn.classList.remove('in-call');
    setCallStatus('Ready for Live Call');
    teardownMedia();

    if (closeWs !== false && callState.ws) {
      try { callState.ws.close(); } catch (e) {}
    }
    callState.ws = null;

    try {
      await dbAdd('history', {
        type: 'call',
        title: 'Live Call Session',
        summary: 'Duration ' + duration + 's',
        timestamp: Date.now()
      });
    } catch (e) {}

    if (activeViewId === 'view-history') renderHistory();
  }

  startEndCallBtn.addEventListener('click', function () {
    if (callState.active) endCall(true);
    else startCall();
  });

  toggleMicBtn.addEventListener('click', function () {
    if (!callState.micStream) return;
    callState.micMuted = !callState.micMuted;
    callState.micStream.getAudioTracks().forEach(function (t) {
      t.enabled = !callState.micMuted;
    });
    if (callState.micMuted) {
      toggleMicBtn.classList.add('muted');
      toggleMicBtn.querySelector('.icon-on').style.display = 'none';
      toggleMicBtn.querySelector('.icon-off').style.display = 'block';
    } else {
      toggleMicBtn.classList.remove('muted');
      toggleMicBtn.querySelector('.icon-on').style.display = 'block';
      toggleMicBtn.querySelector('.icon-off').style.display = 'none';
    }
  });

  toggleCamBtn.addEventListener('click', toggleCamera);

  /* ========================================================================
     VIEW 3 — SCREEN CO-PILOT
     ======================================================================== */
  const permOverlayStatus = document.getElementById('permOverlayStatus');
  const permScreenStatus = document.getElementById('permScreenStatus');
  const launchBubbleBtn = document.getElementById('launchBubbleBtn');
  const activeGoalText = document.getElementById('activeGoalText');
  const notepadStatusPill = document.getElementById('notepadStatusPill');

  let previousGoal = '';
  let isNotepadActive = false;
  let notepadBuffer = [];

  function updatePermRow(rowEl, granted, customSub) {
    if (!rowEl) return;
    const iconEl = rowEl.querySelector('.perm-icon');
    const badgeEl = rowEl.querySelector('.perm-badge');
    const subEl = rowEl.querySelector('.perm-sub');
    if (granted) {
      iconEl.classList.remove('alert');
      iconEl.classList.add('ok');
      iconEl.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
      badgeEl.classList.remove('off');
      badgeEl.classList.add('on');
      badgeEl.textContent = 'On';
    } else {
      iconEl.classList.remove('ok');
      iconEl.classList.add('alert');
      iconEl.innerHTML = ICONS.empty;
      badgeEl.classList.remove('on');
      badgeEl.classList.add('off');
      badgeEl.textContent = 'Off';
    }
    if (customSub && subEl) subEl.textContent = customSub;
  }

  function refreshPermissions() {
    const bridge = window.AuraNative;
    if (bridge && typeof bridge.checkPermissions === 'function') {
      try {
        const res = bridge.checkPermissions();
        let parsed = res;
        if (typeof res === 'string') { try { parsed = JSON.parse(res); } catch (e) {} }
        if (parsed) {
          updatePermRow(permOverlayStatus, !!parsed.overlay);
          updatePermRow(permScreenStatus, !!parsed.screenCapture);
        }
      } catch (e) {}
    } else {
      updatePermRow(permOverlayStatus, false, 'Native permission unavailable in browser');
      updatePermRow(permScreenStatus, false, 'Native permission unavailable in browser');
    }
  }

  function updateNotepadPill() {
    if (!notepadStatusPill) return;
    if (isNotepadActive) {
      notepadStatusPill.classList.add('active');
      notepadStatusPill.innerHTML = '<span class="pill-dot"></span>Notepad Active — ' + notepadBuffer.length + ' segment(s)';
    } else {
      notepadStatusPill.classList.remove('active');
      notepadStatusPill.innerHTML = '<span class="pill-dot"></span>Notepad Idle';
    }
  }

  function updateActiveGoalCard() {
    if (!activeGoalText) return;
    if (isNotepadActive) {
      activeGoalText.textContent = notepadBuffer.length > 0
        ? 'Notepad capturing: ' + notepadBuffer.join(' ')
        : 'Notepad is open and listening...';
    } else if (previousGoal) {
      activeGoalText.textContent = previousGoal;
    } else {
      activeGoalText.textContent = 'No active goal yet. Launch the co-pilot to begin.';
    }
    updateNotepadPill();
  }

  function speakUrdu(text) {
    if (!text) return;
    const bridge = window.AuraNative;
    if (bridge && typeof bridge.speakWithDucking === 'function') {
      try { bridge.speakWithDucking(text); return; } catch (e) {}
    }
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'ur-PK';
        u.rate = 1.0;
        u.pitch = 1.1;
        const voices = window.speechSynthesis.getVoices();
        let chosen = voices.find(function (v) { return v.lang && v.lang.toLowerCase().indexOf('ur') === 0; });
        if (!chosen) chosen = voices.find(function (v) { return v.lang && v.lang.toLowerCase().indexOf('hi-in') === 0; });
        if (chosen) u.voice = chosen;
        window.speechSynthesis.speak(u);
      } catch (e) {}
    }
  }

  launchBubbleBtn.addEventListener('click', function () {
    const bridge = window.AuraNative;
    if (bridge && typeof bridge.startFloatingCoPilot === 'function') {
      try {
        bridge.startFloatingCoPilot();
        refreshPermissions();
        return;
      } catch (e) {}
    }
    updateActiveGoalCard();
    if (activeGoalText) {
      activeGoalText.textContent = 'Floating Co-Pilot is available inside the Android app. Open It\'s Aura on your phone to launch it.';
    }
  });

  window.onAuraScreenFrame = async function (imageBase64, audioBase64, audioMimeType, isCaptureEnabled) {
    try {
      if (!isCaptureEnabled && audioBase64) {
        speakUrdu('Please pehle capture screen option on karein.');
        return;
      }

      const payload = {
        imageBase64: imageBase64 || '',
        audioBase64: audioBase64 || '',
        audioMimeType: audioMimeType || 'audio/webm',
        previousGoal: previousGoal || '',
        isNotepadActive: isNotepadActive
      };

      const res = await fetch('/api/screen-guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || !data.action) return;

      switch (data.action) {
        case 'NOTEPAD_START':
          isNotepadActive = true;
          notepadBuffer = [];
          updateActiveGoalCard();
          speakUrdu(data.speech || '');
          break;

        case 'NOTEPAD_APPEND':
          if (data.noteText) notepadBuffer.push(data.noteText);
          updateActiveGoalCard();
          if (data.speech) speakUrdu(data.speech);
          break;

        case 'NOTEPAD_STOP':
          if (notepadBuffer.length > 0) {
            try {
              await dbAdd('notes', {
                text: notepadBuffer.join(' ').trim(),
                timestamp: Date.now()
              });
            } catch (e) {}
          }
          isNotepadActive = false;
          notepadBuffer = [];
          updateActiveGoalCard();
          renderNotes();
          speakUrdu(data.speech || '');
          break;

        case 'GUIDE':
          if (data.goal) previousGoal = data.goal;
          updateActiveGoalCard();
          speakUrdu(data.speech || '');
          break;

        default:
          break;
      }

      const bridge = window.AuraNative;
      if (bridge && typeof bridge.signalWaveform === 'function') {
        try { bridge.signalWaveform(); } catch (e) {}
      }
    } catch (e) {}
  };

  /* ========================================================================
     VIEW 4 — NOTES
     ======================================================================== */
  const notesList = document.getElementById('notesList');
  const notesSearch = document.getElementById('notesSearch');

  let notesCache = [];

  async function loadNotes() {
    try { notesCache = await dbGetAll('notes'); }
    catch (e) { notesCache = []; }
  }

  function renderNotes() {
    loadNotes().then(function () {
      const query = (notesSearch.value || '').trim().toLowerCase();
      const filtered = query
        ? notesCache.filter(function (n) { return (n.text || '').toLowerCase().indexOf(query) !== -1; })
        : notesCache;

      notesList.innerHTML = '';

      if (filtered.length === 0) {
        const empty = el('div', 'empty-state');
        empty.innerHTML = ICONS.empty + '<p>' +
          (query ? 'No notes match your search.' : 'No voice notes yet. Say "Open notepad" inside the app to start dictating.') +
          '</p>';
        notesList.appendChild(empty);
        return;
      }

      filtered.forEach(function (note) {
        const card = el('div', 'note-card');
        const textEl = el('div', 'note-text');
        textEl.textContent = note.text || '';
        card.appendChild(textEl);

        const footer = el('div', 'note-footer');
        const time = el('span', 'note-time');
        time.textContent = formatTime(note.timestamp);
        footer.appendChild(time);

        const actions = el('div', 'note-actions');

        const copyBtn = el('button', 'icon-btn');
        copyBtn.setAttribute('aria-label', 'Copy note');
        copyBtn.innerHTML = ICONS.copy;
        copyBtn.addEventListener('click', function () {
          copyToClipboard(note.text || '');
        });
        actions.appendChild(copyBtn);

        const delBtn = el('button', 'icon-btn danger');
        delBtn.setAttribute('aria-label', 'Delete note');
        delBtn.innerHTML = ICONS.trash;
        delBtn.addEventListener('click', function () { deleteNote(note.id); });
        actions.appendChild(delBtn);

        footer.appendChild(actions);
        card.appendChild(footer);
        notesList.appendChild(card);
      });
    });
  }

  function copyToClipboard(text) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () {});
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
    }
  }

  async function deleteNote(id) {
    try {
      await dbDelete('notes', id);
      await loadNotes();
      renderNotes();
    } catch (e) {}
  }

  notesSearch.addEventListener('input', renderNotes);

  /* ========================================================================
     VIEW 5 — HISTORY
     ======================================================================== */
  const historyList = document.getElementById('historyList');
  const historyFilterPills = document.getElementById('historyFilterPills');
  const clearAllHistoryBtn = document.getElementById('clearAllHistoryBtn');

  let historyCache = [];
  let currentHistoryFilter = 'all';

  async function loadHistory() {
    try { historyCache = await dbGetAll('history'); }
    catch (e) { historyCache = []; }
  }

  function renderHistory() {
    loadHistory().then(function () {
      const filtered = currentHistoryFilter === 'all'
        ? historyCache
        : historyCache.filter(function (h) { return h.type === currentHistoryFilter; });

      historyList.innerHTML = '';

      if (filtered.length === 0) {
        const empty = el('div', 'empty-state');
        empty.innerHTML = ICONS.empty + '<p>' +
          (currentHistoryFilter === 'all'
            ? 'No saved sessions yet. Chats, calls and screen guides appear here.'
            : 'No sessions match this filter yet.') +
          '</p>';
        historyList.appendChild(empty);
        return;
      }

      filtered.forEach(function (item) {
        const card = el('div', 'history-card');

        const badge = el('div', 'history-badge' + (item.type === 'call' ? ' call' : item.type === 'screen' ? ' screen' : ''));
        if (item.type === 'call') badge.innerHTML = ICONS.call;
        else if (item.type === 'screen') badge.innerHTML = ICONS.screen;
        else badge.innerHTML = ICONS.chat;
        card.appendChild(badge);

        const body = el('div', 'history-body');
        const title = el('div', 'history-title');
        title.textContent = item.title || (item.type === 'call' ? 'Live Call Session' : item.type === 'screen' ? 'Screen Guide Session' : 'Chat session');
        const meta = el('div', 'history-time');
        meta.textContent = formatTime(item.timestamp);
        body.appendChild(title);
        body.appendChild(meta);
        card.appendChild(body);

        const actions = el('div', 'note-actions');
        const delBtn = el('button', 'icon-btn danger');
        delBtn.setAttribute('aria-label', 'Delete session');
        delBtn.innerHTML = ICONS.trash;
        delBtn.addEventListener('click', function () { deleteHistoryItem(item.id); });
        actions.appendChild(delBtn);
        card.appendChild(actions);

        historyList.appendChild(card);
      });
    });
  }

  async function deleteHistoryItem(id) {
    try {
      await dbDelete('history', id);
      await loadHistory();
      renderHistory();
    } catch (e) {}
  }

  historyFilterPills.addEventListener('click', function (e) {
    const btn = e.target.closest('.filter-pill');
    if (!btn) return;
    historyFilterPills.querySelectorAll('.filter-pill').forEach(function (p) {
      p.classList.remove('active');
    });
    btn.classList.add('active');
    currentHistoryFilter = btn.getAttribute('data-filter');
    renderHistory();
  });

  clearAllHistoryBtn.addEventListener('click', async function () {
    if (!confirm('Clear all saved sessions? This cannot be undone.')) return;
    try {
      await dbClear('history');
      await loadHistory();
      renderHistory();
    } catch (e) {}
  });

  /* ========================================================================
     BOOT
     ======================================================================== */
  async function boot() {
    await loadModels();
    refreshPermissions();
    updateActiveGoalCard();
    loadNotes();
    loadHistory();
    autoResizeChatInput();

    if (activeViewId === 'view-chat') {
      populateModelSelector('chat');
      modelSwitcher.classList.add('visible');
    } else if (activeViewId === 'view-call') {
      populateModelSelector('live');
      modelSwitcher.classList.add('visible');
    } else {
      modelSwitcher.classList.remove('visible');
    }

    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.getVoices(); } catch (e) {}
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.addEventListener('beforeunload', function () {
    if (callState.active) endCall(true);
  });

})();
