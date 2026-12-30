export const app = window.desktop;
export const isWindows = app.platform === 'win32';
export const $ = (id) => document.getElementById(id);
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

const PREFIX = 'compositor.v1.';
export const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
};

export function emitter() {
  const listeners = new Set();
  return {
    on: (fn) => listeners.add(fn),
    emit: (value) => listeners.forEach((fn) => fn(value))
  };
}

export function debounce(fn, ms) {
  let timer = 0;
  const run = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  run.cancel = () => clearTimeout(timer);
  return run;
}

export const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const slug = (s) => plain(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const isId = (s) => /^\d{15,25}$/.test(String(s ?? ''));
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');

const pad = (n) => String(n).padStart(2, '0');
export const now = () => Math.floor(Date.now() / 1000);
export const dayOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const today = () => dayOf(new Date());

const parts = (day) => /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
export const dayFull = (day) => { const p = parts(day); return p ? `${p[3]}/${p[2]}/${p[1]}` : ''; };
export const dayShort = (day) => { const p = parts(day); return p ? `${p[3]}/${p[2]}` : ''; };
export const dayMid = (day) => { const p = parts(day); return p ? `${p[3]}/${p[2]}/${p[1].slice(2)}` : ''; };
export const toDay = (text) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text || '').trim());
  return m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : '';
};
export const daysUntil = (day) => {
  const p = parts(day);
  if (!p) return null;
  const t = new Date();
  return Math.round((Date.UTC(p[1], p[2] - 1, p[3]) - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5);
};

export function dueLabel(day) {
  const n = daysUntil(day);
  if (n === null) return '';
  if (n < -1) return `atrasada ${-n} dias`;
  return { '-1': 'venceu ontem', 0: 'vence hoje', 1: 'vence amanhã' }[n] ?? (n < 7 ? `vence em ${n} dias` : `até ${dayShort(day)}`);
}

export function ago(seconds) {
  const s = Math.max(0, now() - seconds);
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  if (s < 172800) return 'ontem';
  if (s < 604800) return `há ${Math.floor(s / 86400)} dias`;
  return dayShort(dayOf(new Date(seconds * 1000)));
}

export const clockOf = (seconds) => {
  const d = new Date(seconds * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const whenOf = (seconds) => (dayOf(new Date(seconds * 1000)) === today() ? clockOf(seconds) : ago(seconds));

export const copy = (text) => app.copy(text).then(() => true, () => false);

const KEY_NAMES = { Control: 'Ctrl', Space: 'Espaço', Super: 'Win' };
export const prettyShortcut = (keys) => keys.split('+').map((k) => KEY_NAMES[k] ?? k).join(' + ');
