import { store } from './base.js';

export const THEMES = [
  { id: 'menta', label: 'Menta', color: '#00f5a9' },
  { id: 'amarelo', label: 'Amarelo', color: '#ffc83d' },
  { id: 'rosa', label: 'Rosa', color: '#ff8fc4' },
  { id: 'branco', label: 'Branco', color: '#ffffff' }
];

const HEX = /^#[0-9a-f]{6}$/i;

function light(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function lift(hex) {
  let [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  let out = hex;
  for (let i = 0; i < 20 && light(out) < 0.18; i++) {
    [r, g, b] = [r, g, b].map((c) => Math.round(c + (255 - c) * 0.12));
    out = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  }
  return out;
}

export function currentTheme() {
  const saved = store.get('tema', null);
  if (saved && (THEMES.some((t) => t.id === saved.id) || HEX.test(saved.color))) return saved;
  return { id: store.get('logo', 'y') === 'w' ? 'branco' : 'menta' };
}

export function applyTheme(theme = currentTheme()) {
  const color = lift(THEMES.find((t) => t.id === theme.id)?.color ?? theme.color);
  document.documentElement.style.setProperty('--acc', color);
}

export function setTheme(theme) {
  store.set('tema', theme);
  applyTheme(theme);
}
