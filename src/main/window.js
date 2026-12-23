const { BrowserWindow, app, screen, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULT = { width: 1120, height: 820 };
const MIN = { minWidth: 400, minHeight: 520 };

let win = null;
let state = { pin: true };
let shown = false;
let timer = null;
let tell = () => {};

const file = () => path.join(app.getPath('userData'), 'janela.json');

function load() {
  try {
    state = { ...state, ...JSON.parse(fs.readFileSync(file(), 'utf8')) };
  } catch {}
}

function save() {
  clearTimeout(timer);
  timer = null;
  try {
    fs.writeFileSync(file(), JSON.stringify(state));
  } catch {}
}

function saveSoon() {
  clearTimeout(timer);
  timer = setTimeout(save, 400);
}

function placement() {
  const b = state.bounds;
  if (!b || !(b.width >= MIN.minWidth) || !(b.height >= MIN.minHeight)) return DEFAULT;
  const size = { width: Math.round(b.width), height: Math.round(b.height) };
  const seen = screen.getAllDisplays().some(({ workArea: a }) => {
    const w = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
    const h = Math.min(b.y + 60, a.y + a.height) - Math.max(b.y, a.y);
    return w >= 160 && h >= 30;
  });
  return seen ? { ...size, x: Math.round(b.x), y: Math.round(b.y) } : size;
}

const view = () => ({ pin: !!state.pin, max: !!win && win.isMaximized() });

function remember() {
  if (!win || win.isMinimized() || !win.isVisible()) return;
  state.max = win.isMaximized();
  state.bounds = win.getNormalBounds();
  saveSoon();
}

function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (!shown && state.max) win.maximize();
  shown = true;
  win.show();
  win.focus();
}

function create({ icon, preload, page, hidden, onState }) {
  load();
  tell = onState;
  win = new BrowserWindow({
    ...placement(),
    ...MIN,
    frame: false,
    alwaysOnTop: !!state.pin,
    show: false,
    backgroundColor: '#191d20',
    icon,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, spellcheck: false }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(page);
  win.once('ready-to-show', () => { if (!hidden) show(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  for (const name of ['resize', 'move']) win.on(name, remember);
  for (const name of ['maximize', 'unmaximize']) win.on(name, () => { remember(); tell(view()); });
  win.on('close', () => { if (timer) save(); });
  win.on('closed', () => { win = null; });
  return win;
}

function toggleMax() {
  if (!win) return view();
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
  return view();
}

function pin(on) {
  state.pin = !!on;
  if (win) win.setAlwaysOnTop(state.pin);
  save();
  return view();
}

module.exports = {
  create,
  show,
  view,
  pin,
  toggleMax,
  get: () => win,
  minimize: () => { if (win) win.minimize(); },
  hide: () => { if (win) win.hide(); }
};
