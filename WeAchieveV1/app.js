// ═══════════════════════════════════════════════
// WeAchieve — Shared App State, Utilities & API Layer
// ═══════════════════════════════════════════════

const API_BASE = '/api';

// ── Auth helpers ──
function getToken()    { return localStorage.getItem('wa_token'); }
function getUser()     { const u = localStorage.getItem('wa_user'); return u ? JSON.parse(u) : null; }
function setUser(u)    { localStorage.setItem('wa_user', JSON.stringify(u)); }
function setToken(t)   { localStorage.setItem('wa_token', t); }
function clearAuth()   { localStorage.removeItem('wa_token'); localStorage.removeItem('wa_user'); }
function isLoggedIn()  { return !!getToken(); }

// ── Avatar helper: renders consistent avatar HTML across all pages ──
function renderAvatar(avatarVal, size) {
  size = size || '100%';
  if (!avatarVal) return '👤';
  
  avatarVal = String(avatarVal).trim().replace(/^["']|["']$/g, '');

  if (avatarVal.startsWith('data:') || avatarVal.startsWith('http')) {
    return `<img src="${avatarVal}" alt="Avatar" style="width:${size};height:${size};object-fit:cover;border-radius:50%;">`;
  }
  if (avatarVal.length > 50) {
    return `<img src="data:image/png;base64,${avatarVal}" alt="Avatar" style="width:${size};height:${size};object-fit:cover;border-radius:50%;">`;
  }
  return avatarVal;
}

// ── Global Socket.io Initialization ──
let globalSocket = null;

function initGlobalSocket() {
  if (!isLoggedIn()) return;
  
  // Connect to the backend
  globalSocket = io('/');
  
  const u = getUser();
  if (u) {
    globalSocket.emit('register', u.id);
  }

  // Global listeners for real-time notifications
  globalSocket.on('new_friend_request', () => {
    showToast('You have a new friend request! 👤');
    if (typeof loadRequests === 'function') loadRequests();
  });

  globalSocket.on('friend_request_accepted', () => {
    showToast('Friend request accepted! 🎉');
    if (typeof loadFriends === 'function') loadFriends();
  });

  globalSocket.on('new_message', (msg) => {
    showToast('New message! 💬');
    if (typeof localMsgs !== 'undefined' && msg && msg.sender_id) {
      if (!localMsgs[msg.sender_id]) localMsgs[msg.sender_id] = [];
      let newMsg = { mine: false };
      if (msg.type === 'audio') {
        newMsg.voice = true;
        newMsg.audioUrl = msg.audioUrl;
      } else {
        newMsg.text = msg.text;
        // Detect call invites if sent as text from older clients
        if (msg.text && msg.text.includes('Join here: https://meet.google.com')) {
          newMsg.callType = msg.text.includes('Video') ? 'video' : 'audio';
          newMsg.meetUrl = 'https://meet.google.com/new';
        }
      }
      localMsgs[msg.sender_id].push(newMsg);
      if (typeof activeFriendId !== 'undefined' && activeFriendId === msg.sender_id && typeof renderMsgs === 'function') {
        renderMsgs();
      }
      if (typeof friends !== 'undefined' && typeof renderFriends === 'function') {
        const f = friends.find(x => x.id === msg.sender_id);
        if (f) { f.preview = msg.text; renderFriends(); }
      }
    }
  });

  globalSocket.on('challenges_updated', () => {
    if (typeof loadChallenges === 'function') loadChallenges();
  });

  // Coach assigned a new task to this achiever — add it to their list instantly
  globalSocket.on('new_todo_assigned', (todo) => {
    showToast('📋 Your coach assigned you a new task!');
    if (typeof tasks !== 'undefined' && Array.isArray(tasks)) {
      tasks.unshift(todo);
      if (typeof renderTodos === 'function') renderTodos();
    }
  });

  // Real-time notification for overdue tasks
  globalSocket.on('todo_overdue', (data) => {
    const msg = data.persistent 
        ? `⏰ Reminder: You still haven't completed "${data.name}"!` 
        : `⏰ Time's up: You forgot to complete "${data.name}"!`;
    showToast(msg, 'warning');
    sendBrowserNotification('Task Overdue', msg);
  });

  // A new coaching request arrived (for coaches)
  globalSocket.on('new_coach_request', () => {
    showToast('🔔 You have a new coaching request!');
    if (typeof loadCoachRequests === 'function') loadCoachRequests();
  });

  // Coaches availability updated
  globalSocket.on('coaches_updated', () => {
    if (typeof loadAvailableCoaches === 'function') loadAvailableCoaches();
  });
}

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${getToken()}`
  };
}

// ── API wrapper ──
async function apiCall(method, endpoint, body = null) {
  const options = { method, headers: authHeaders() };
  if (body) options.body = JSON.stringify(body);
  const res = await fetch(`${API_BASE}${endpoint}`, options);
  if (res.status === 401) { clearAuth(); window.location.href = 'login.html'; return; }
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.message || 'Request failed'); }
  return res.json();
}

// ── Points system constants ──
const POINTS = {
  todo_high:    10,
  todo_medium:  7,
  todo_low:     4,
  habit:        2,
  habit_streak: 15,
  goal:         13,
};

function getUserPoints() {
  const u = getUser();
  return u ? (u.points || 0) : 0;
}
async function addPoints(amount) {
  const u = getUser();
  if (!u) return;
  u.points = Math.max(0, (u.points || 0) + amount);
  setUser(u);
  updatePointsDisplay();
}
function updatePointsDisplay() {
  const pts = getUserPoints();
  document.querySelectorAll('.user-points-display').forEach(el => {
    el.textContent = pts.toLocaleString() + ' pts';
  });
}

// ── Badge logic ──
function getBadges() {
  const u = getUser(); return u ? (u.badges || []) : [];
}
async function awardBadge(badge) {
  const u = getUser(); if (!u) return;
  if (!u.badges) u.badges = [];
  if (!u.badges.includes(badge)) {
    u.badges.push(badge); setUser(u);
    showToast('🏅 Badge earned: ' + badge, 'success');
  }
}

// ── Streak ──
function getStreak() { const u = getUser(); return u ? (u.streak || 0) : 0; }
async function incrementStreak() {
  const u = getUser(); if (!u) return;
  u.streak = (u.streak || 0) + 1; setUser(u);
  if (u.streak >= 7) await awardBadge('7-Day Streak 🗓️');
}

// ── Toast notification ──
function showToast(msg, type = 'success') {
  let toast = document.getElementById('globalToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'globalToast';
    toast.className = 'success-toast';
    document.body.appendChild(toast);
  }
  toast.className = 'success-toast show' + (type === 'error' ? ' error-toast' : '');
  toast.textContent = msg;
  setTimeout(() => toast.classList.remove('show'), 3500);
}

// ── Browser Notifications (OS level) ──
function requestNotificationPermission() {
  if (!("Notification" in window)) return;
  if (Notification.permission === "default") {
    Notification.requestPermission();
  }
}

function sendBrowserNotification(title, body) {
  // Always show in-page toast as a reliable fallback
  showToast('🔔 ' + title + ': ' + body);

  if (!("Notification" in window)) return;

  if (Notification.permission === "granted") {
    try {
      const n = new Notification(title, { body: body, icon: 'favicon.ico' });
      n.onclick = () => { window.focus(); n.close(); };
    } catch (e) {
      console.error("Notification error:", e);
    }
  } else if (Notification.permission === "default") {
    // Try to ask for permission on the spot, then send
    Notification.requestPermission().then(perm => {
      if (perm === "granted") {
        new Notification(title, { body: body, icon: 'favicon.ico' });
      }
    });
  }
  // If "denied", toast above is already shown
}

// ── Push Notifications ──
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function subscribeToPushNotifications() {
  if (!('serviceWorker' in navigator)) {
    console.warn('Your browser does not support Service Workers (Localhost or HTTPS required).');
    return false;
  }
  if (!('PushManager' in window)) {
    console.warn('Your browser does not support Push notifications.');
    return false;
  }

  const permission = await Notification.requestPermission();
  if (permission === 'denied') {
    console.warn('Notification permission denied! Please enable it from your browser settings (lock icon next to the URL).');
    return false;
  } else if (permission !== 'granted') {
    console.warn('Notification permission not granted.');
    return false;
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    if (!registration) {
      console.warn('Service Worker registration not found.');
      return false;
    }
    
    // Get VAPID public key
    const { publicKey } = await apiCall('GET', '/notifications/vapid-public-key');
    const applicationServerKey = urlBase64ToUint8Array(publicKey);

    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey
    });

    // Save subscription to backend
    await apiCall('POST', '/notifications/subscribe', subscription);
    console.log('✅ Push notification subscription successful');
    return true;
  } catch (err) {
    console.error('❌ Push notification subscription failed:', err);
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      showToast('Push notifications may be blocked by the browser in local environment (localhost).', 'warning');
    } else {
      console.warn('Subscription error: ' + err.message);
    }
    return false;
  }
}



// Automatically initialize socket connection and register service worker if user is logged in
window.addEventListener('DOMContentLoaded', () => {
  if (typeof io !== 'undefined') {
    initGlobalSocket();
  }

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js')
      .then(reg => console.log('✅ Service Worker registered', reg.scope))
      .catch(err => console.error('❌ Service Worker registration failed', err));
  }
});
