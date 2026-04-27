// ═══════════════════════════════════════════════
// WeAchieve — Shared App State, Utilities & API Layer
// ═══════════════════════════════════════════════

const API_BASE = 'http://localhost:5000/api';

// ── Auth helpers ──
function getToken()    { return localStorage.getItem('wa_token'); }
function getUser()     { const u = localStorage.getItem('wa_user'); return u ? JSON.parse(u) : null; }
function setUser(u)    { localStorage.setItem('wa_user', JSON.stringify(u)); }
function setToken(t)   { localStorage.setItem('wa_token', t); }
function clearAuth()   { localStorage.removeItem('wa_token'); localStorage.removeItem('wa_user'); }
function isLoggedIn()  { return !!getToken(); }

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${getToken()}`
  };
}

// ── API wrapper ──
// All fetch calls follow this pattern. When backend is ready,
// remove the mock block and uncomment the fetch block.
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
  // TODO: PATCH /api/users/points { delta: amount }
  // try { await apiCall('PATCH', '/users/points', { delta: amount }); } catch(e){}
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
    // TODO: POST /api/users/badges { badge }
    // try { await apiCall('POST', '/users/badges', { badge }); } catch(e){}
  }
}

// ── Streak ──
function getStreak() { const u = getUser(); return u ? (u.streak || 0) : 0; }
async function incrementStreak() {
  const u = getUser(); if (!u) return;
  u.streak = (u.streak || 0) + 1; setUser(u);
  if (u.streak >= 7) await awardBadge('7-Day Streak 🗓️');
  // TODO: PATCH /api/users/streak
  // try { await apiCall('PATCH', '/users/streak'); } catch(e){}
}

// ── Friends & Requests (moved logic to individual pages or API) ──
// Data removed. Use real API calls.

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

